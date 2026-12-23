// The report that opens on GitHub. The name of the site stays out of it, also
// inside blocked hosts and filters, unless the person ticked the box.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const about=(page,more)=>({version:'0.7.0',build:'Firefox',browser:'Firefox 162.0',system:'mac',lists:['EasyList','My filters'],links:2,known:['EasyList','AdGuard Base'],page,...more});
const row=(host,filter='',more={})=>({key:host+'|script',host,type:'script',count:2,by:[{kind:'ads',list:'EasyList',filter,...more}]});
for(const [build,file] of [['Firefox','../extension/report.js'],['Chromium','../chromium/src/report.js']]) {
  const Report=require(file), every=r=>r.title+'\n'+r.text+'\n'+decodeURIComponent(r.url);
  const page=(site,family,rows)=>({site,family,mode:'balanced',rows,address:'https://'+site+'/films/one'});
  test(build+': the report has the version, browser, lists, profile and what was blocked',()=>{
    const r=Report.make(about(page('news.example.org','example.org',[row('ads.net','||ads.net^$third-party'),{host:'cdn.net',type:'image',count:1,by:[]}])));
    for(const part of ['Fari Guard 0.7.0 for Firefox','Browser: Firefox 162.0, mac','Lists: EasyList, My filters, 2 added by link','Profile: balanced','- ads.net · script · 2× · EasyList · ||ads.net^$third-party','- cdn.net · image · 1×'])
      assert.ok(r.text.includes(part),part+'\n'+r.text);
    const url=new URL(r.url);
    assert.equal(url.origin+url.pathname,'https://github.com/Father-Web3/FariGuard/issues/new');assert.equal(url.searchParams.get('body'),r.text);assert.equal(url.searchParams.get('title'),r.title);
    assert.ok(!Report.make(about()).text.includes('Blocked'),'from Settings there is no page');
  });
  test(build+': nothing names the site before the box is ticked',()=>{
    const cases=[
      ['www.myvideo.ge','myvideo.ge','myvideo',['myvideo.ge','cdn.myvideo.ge','myvideo-cdn.com','my-video.net','static.net','MYVIDEO.example'],['||static.net/myvideo/ads.js','/ads/*$domain=myvideo.*','||x.net^$domain=a.com|MyVideo.ge','@@||static.net^$domain=my-video.ge']],
      ['shop.co.uk','shop.co.uk','shop',['shop.co.uk','img.shop.co.uk','shop-static.com'],['||a.net^$domain=shop.co.uk']],
      ['john.example.com','example.com','john',['john.example.com','example.com','x.john-files.net'],['||t.net^$domain=~john.example.com']],
      ['www.unknown.zzz','www.unknown.zzz','unknown',['unknown.zzz','unknown-cdn.net'],['||unknown.zzz^']],
      ['x.com','x.com',/(^|[^a-z0-9])x([^a-z0-9]|$)/m,['x.com','api.x.com','x.net'],['||t.net^$domain=x.com']],
      ['bbc.co.uk','bbc.co.uk','bbc',['bbci.co.uk','static.bbc.co.uk'],['||bbci.co.uk^']],
      ['192.168.7.9','192.168.7.9','192.168.7.9',['192.168.7.9'],['||192.168.7.9^']],
      ['localhost','localhost','localhost',['localhost'],['||localhost^']],
      ['[::1]','[::1]','::1',['[::1]'],[]],
      ['xn--node-abc.ge','xn--node-abc.ge',/xn--node|ფილმი/,['xn--node-abc.ge'],['||ads.net^$domain=ფილმი.გე']]];
    for(const [site,family,name,hosts,filters] of cases) {
      const rows=[...hosts.map(h=>row(h,'||'+h+'^')),...filters.map(f=>row('ads.net',f)),row('ads.net','||ads.net^',{kind:'alias',list:'HaGeZi Light',target:hosts[0]})];
      const off=every(Report.make(about(page(site,family,rows)))), on=every(Report.make(about(page(site,family,rows)),true));
      assert.ok(typeof name==='string'?!off.toLowerCase().includes(name):!name.test(off.toLowerCase()),site+' shows in:\n'+off);
      assert.ok(!off.includes('/films/one'));
      if(filters.length) assert.ok(off.includes('- ads.net'),'other hosts stay: '+off);
      assert.ok(on.includes('Page: https://'+site+'/films/one') && on.includes('Problem on '+site),on);
    }
  });
  test(build+': the person’s own filters and the titles of lists they added stay out',()=>{
    const secret=[row('ads.net','||ads.net^$domain=secret.test',{kind:'mine',list:'My filters'}),row('ads.net','secret.test',{kind:'mine',list:'Your blocked domains'}),
      row('ads.net','||ads.net/secret',{kind:'linked',list:'My secret list'}),row('ads.net','||ads.net/secret',{kind:'substitute',list:'My secret list'})];
    for(const named of [false,true]) {
      const text=every(Report.make(about(page('news.example.org','example.org',secret)),named));
      assert.ok(!text.includes('secret'),text);
      assert.ok(text.includes('My filters') && text.includes('A list added by link'));
    }
  });
  test(build+': nothing in it can leave its block of text or break the address',()=>{
    const odd=[row('ads.net','```\n@someone <img src=x> \u202e `x` \ud83d'),row('b.net','x'.repeat(199)+'😀😀')];
    const r=Report.make(about(page('news.example.org','example.org',odd)));
    assert.equal(r.text.match(/```/g).length,2);assert.ok(!/[\u202e\ud83d]\n/.test(r.text));assert.doesNotThrow(()=>decodeURIComponent(r.url));
    assert.ok(r.text.endsWith('```'));
  });
  test(build+': a long report is cut at a whole line and says how much is missing',()=>{
    const rows=Array.from({length:120},(_,i)=>row('server-number-'+i+'.net','||server-number-'+i+'.net^$third-party,domain='+'ა'.repeat(150)));
    const r=Report.make(about({...page('news.example.org','example.org',rows)}));
    assert.ok(r.url.length<=Report.LIMIT,String(r.url.length));
    const shown=r.text.match(/^- server/gm).length;
    assert.ok(shown>0 && r.text.includes(`- and ${120-shown} more`));assert.equal(new URL(r.url).searchParams.get('body'),r.text);
  });
}
test('both builds write the same report',()=>assert.equal(fs.readFileSync('extension/report.js','utf8'),fs.readFileSync('chromium/src/report.js','utf8')));
