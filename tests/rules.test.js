const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('../extension/engine.js');
const F=require('../extension/rules.js');
global.Filters=F;
const Feeds=require('../extension/feeds.js');
const decide=text=>E.compile(E.defaults,new Set(),F.compile({Local:text}));
const request=(url,more={})=>({url,thirdParty:true,type:'script',...more});
const blocked=(f,url,more,site='news.example')=>!!f(request(url,more),site,'balanced')?.cancel;

test('domain anchors stay within host labels and never match credentials or query strings',()=>{
  const f=decide('||ads.example^');
  assert.ok(blocked(f,'https://edge.ads.example:444/banner.js'));
  for(const h of ['badads.example','ads.example.test','ads.example@news.test','cdn.test/?x=ads.example']) {
    assert.ok(!blocked(f,'https://'+h));
  }
});
test('resource and domain modifiers restrict matching, including exclusions',()=>{
  const f=decide('||cdn.test/promos/*^ad.js$script,3p,domain=news.example|~safe.news.example');
  const url='https://cdn.test/promos/a/ad.js';
  assert.ok(blocked(f,url));
  assert.ok(!blocked(f,url,{thirdParty:false}));
  assert.ok(!blocked(f,url,{type:'stylesheet'}));
  assert.ok(!blocked(f,url,{},'safe.news.example'));
  assert.ok(!blocked(f,url,{},'elsewhere.test'));
});
test('separator, anchors, case and wildcard matching',()=>{
  const f=decide('|https://example.org/Ad*js|$match-case\n/sponsor^$~image');
  assert.ok(blocked(f,'https://example.org/Ads.js'));
  assert.ok(!blocked(f,'https://example.org/ads.js'));
  assert.ok(!blocked(f,'https://example.org/Ads.js?v=1'));
  assert.ok(blocked(f,'https://foo.org/sponsor?b=3'));
  assert.ok(blocked(f,'https://foo.org/sponsor'));
  assert.ok(!blocked(f,'https://foo.org/sponsor.jpg'));
  assert.ok(!blocked(f,'https://foo.org/sponsor/',{type:'image'}));
});
test('opposing rules, duplicates and exceptions work across independent lists',()=>{
  const x=F.compile({A:'||cdn.test^\n||cdn.test^\n||assets.test^',B:'@@||cdn.test^\n@@||assets.test/help.js$script'});
  assert.equal(x.stats.A.duplicates,1);
  assert.equal(x.stats.B.conflicts,1);
  const f=E.compile(E.defaults,new Set(),x);
  assert.ok(!blocked(f,'https://cdn.test/a'));
  assert.ok(!blocked(f,'https://assets.test/help.js'));
  assert.ok(blocked(f,'https://assets.test/ads.js'));
  assert.ok(blocked(E.compile({...E.defaults,block:['cdn.test']},new Set(),x),'https://cdn.test/a'));
  assert.ok(!blocked(f,'https://assets.test/ads.js',{type:'main_frame'}));
  assert.equal(f(request('https://assets.test/ads.js'),'example.org','off'),null);
});
// What a page ends up hiding: shared generic rules minus this site's
// exceptions, then the site's own rules.
const effective=({generic=[],...s})=>({...s,hide:[...new Set([...generic.filter(g=>!s.show.includes(g)),...s.hide])]});
test('cosmetic exceptions cancel generic selectors on selected sites only',()=>{
  const x=F.compile({Test:'##.slot\nschool.edu#@#.slot\nnews.example,~pro.news.example##aside:has(.ad)\nnews.example##.ad-banner'});
  assert.deepEqual(effective(x.styles('school.edu')),{hide:[],show:['.slot']});
  assert.deepEqual(effective(x.styles('pro.news.example')).hide,['.slot','.ad-banner']);
  assert.ok(x.styles('www.news.example').hide.includes('aside:has(.ad)'));
});
test('unsafe, conditional or unsupported rules fail closed at parse time',()=>{
  const s=['||example.org^$redirect=noop','/ab(c)+/','##+js(alert)','##body{color:red}',
     'example.org#%#alert(1)','||example.org^$badfilter,redirect=noop','##.x:style(color:red)','##.x:has-text(y)',
     '||example.org^$domain=*.foo','||example.org^$script,~script','!#if foo','||example.org^','!#endif'];
  const x=F.compile({Sample:s.join('\n')});
  assert.equal(x.stats.Sample.skipped,11);
  assert.equal(x.stats.Sample.network+x.stats.Sample.cosmetic,0);
});
test('the general Georgian filters stay on .ge websites, and lists come from fixed sources only',async()=>{
  Feeds.install({Georgian:require('node:fs').readFileSync('extension/georgian.txt','utf8')});
  const data={custom:'',off:{Georgian:true},lists:{},dates:{}};
  assert.equal(Feeds.build(data).styles('paper.ge').hide.length,0);
  const {index}=await Feeds.edit(data,{action:'enable',name:'Georgian'});
  assert.ok(index.styles('paper.ge').hide.includes('[aria-label="რეკლამა"]'));
  assert.equal(index.styles('paper.ge.com').hide.includes('[aria-label="რეკლამა"]'),false);
  assert.ok(index.match(request('https://cdn.test/reklama/ads.js'),'paper.ge','cdn.test'));
  assert.equal(index.match(request('https://cdn.test/reklama/ads.js'),'paper.com','cdn.test'),null);
  await assert.rejects(Feeds.edit(data,{action:'fetchList',name:'https://unknown.test'}));
});
test('fixed feeds accept filter data and reject a damaged replacement',async()=>{
  const original=global.fetch;
  const content='! Title: EasyList\n'+Array.from({length:1200},(_,i)=>'||adv'+i+'.example^').join('\n');
  const empty={custom:'',lists:{},dates:{}};
  const m={action:'fetchList',name:'EasyList'};
  try {
    global.fetch=async(url,opts)=>{
      assert.equal(url,'https://easylist.to/easylist/easylist.txt');
      assert.equal(opts.credentials,'omit');
      return new Response(content);
    };
    const {next,index}=await Feeds.edit(empty,m);
    assert.equal(index.stats.EasyList.network,1200);
    global.fetch=async()=>new Response('<html>error</html>');
    await assert.rejects(Feeds.edit(next,m));
    assert.equal(next.lists.EasyList,content);
    const off=await Feeds.edit(next,{action:'drop',name:'EasyList'});
    assert.deepEqual(off.next.lists,{});
  } finally {global.fetch=original;}
});

test('base updates enforce the decoded byte limit even without a length header',async()=>{
  const original=global.fetch;
  let cancelled=false;
  try {
    global.fetch=async url=>{
      assert.ok(url.startsWith('https://raw.githubusercontent.com/hagezi/'));
      return new Response(new ReadableStream({
        start(c){c.enqueue(new Uint8Array(6000001));},
        cancel(){cancelled=true;}
      }));
    };
    await assert.rejects(Feeds.readBase(),/exceeds 6 MB/);
    assert.ok(cancelled);
    global.fetch=async()=>new Response(new Uint8Array([0xc0,0x80]));
    await assert.rejects(Feeds.readBase(),{message:'The download was damaged, or it isn’t text',download:true});
    global.fetch=async()=>new Response('intact');
    assert.equal(await Feeds.readBase(),'intact');
  } finally {global.fetch=original;}
});

test('a list from the internet can’t redirect to this computer or the own network',async t=>{
  const original=global.fetch;let to;
  global.fetch=async()=>({ok:true,url:to,body:null});
  t.after(()=>{global.fetch=original;Feeds.followRedirects(false);});
  Feeds.followRedirects(true);
  const add=url=>Feeds.edit({lists:{},custom:'',dates:{},off:{},links:{}},{action:'addLink',url});
  for(const host of ['127.0.0.1','127.1','2130706433','localhost','localhost.','nas','nas.local','a.localhost','x.internal','router.home.arpa','10.0.0.1','172.16.0.1','192.168.1.8',
    '169.254.169.254','100.64.0.1','0.0.0.0','[::1]','[::]','[::ffff:127.0.0.1]','[::ffff:192.168.1.8]','[64:ff9b::10.0.0.1]','[fe80::1]','[febf::1]','[fd00::1]']) {
    to=new URL('https://'+host+'/a.txt').href;
    await assert.rejects(add('https://lists.test/a.txt'),/private or local address/,host);
    // The person's own network, when they typed it.
    await assert.rejects(add('https://192.168.1.2/a.txt'),/List download failed/,host);
  }
  for(const host of ['cdn.lists.test','8.8.8.8','172.32.0.1','100.128.0.1','[2606:4700::1111]','[::ffff:8.8.8.8]','fdroid.org','local.test']) {
    to=new URL('https://'+host+'/a.txt').href;
    await assert.rejects(add('https://lists.test/a.txt'),/List download failed/,host);
  }
});
