const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const E=require('../extension/engine.js');
const raw=fs.readFileSync('extension/light.txt','utf8');
const list=E.list(raw);
const site='news.example';
const filter=E.compile(E.defaults,list.set);
const req=(url,mode='balanced',type='script',extra={})=>filter({url,thirdParty:true,type,...extra},site,mode);
test('bundled data is intact',()=>{
  assert.ok(list.set.size>20000);
  const hash=crypto.createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0'+raw).digest('hex');
  assert.equal(hash,fs.readFileSync('extension/NOTICE.md','utf8').match(/[a-f0-9]{40}/)[0]);
});
test('reject truncated or substituted files',()=>{
  assert.throws(()=>E.list(raw.slice(0,500)));
  assert.throws(()=>E.list('<html>no list</html>'));
  assert.throws(()=>E.list('*.com',false));
});
test('suffixes use DNS label boundaries',()=>{
  assert.equal(E.suffix('a.b.example.org',new Set(['example.org'])),'example.org');
  assert.equal(E.suffix('badexample.org',new Set(['example.org'])),'');
  assert.equal(E.host('https://FOO.example.org./a'),'foo.example.org');
  assert.equal(E.host('about:config'),'');
});
test('block common networks and a listed domain',()=>{
  assert.ok(req('https://x.doubleclick.net/a').cancel);
  assert.ok(req('https://'+[...list.set][0]+'/asset').cancel);
  assert.equal(req('https://notdoubleclick.net/a'),null);
  assert.equal(req('https://doubleclick.net/','balanced','main_frame'),null);
  assert.equal(req('https://doubleclick.net/ad','off'),null);
});
test('profiles, first party and Firefox tracker flags',()=>{
  const url='https://cdn.example.org/lib.js';
  assert.equal(req(url),null);
  assert.ok(req(url,'strict').cancel);
  assert.equal(req(url,'strict','script',{thirdParty:false}),null);
  assert.equal(req(url,'streaming','media'),null);
  assert.ok(req(url,'streaming','beacon').cancel);
  assert.ok(req(url,'maximum','media').cancel);
  assert.ok(req(url,'balanced','image',{urlClassification:{thirdParty:['fingerprinting']}}).cancel);
  assert.ok(req('https://news.example/pagead/a','balanced','script',{thirdParty:false}).cancel);
});
test('rules and exceptions are scoped by hostname and request type',()=>{
  const f=E.compile({...E.defaults,block:['example.net'],allow:['cdn.example.net'],
    sites:{[site]:{types:['media'],rules:{'a.example.net|script':'allow'}}}});
  const d={url:'https://a.example.net',type:'script',thirdParty:true};
  assert.equal(f(d,site,'balanced'),null);
  assert.ok(f(d,'other.example','balanced').cancel);
  assert.ok(f({...d,type:'image'},site,'balanced').cancel);
  assert.equal(f({...d,url:'https://cdn.example.net'},site,'balanced'),null);
  assert.ok(f({...d,url:'https://video.example.org',type:'media'},site,'custom').cancel);
});
test('link cleaning preserves fragments, repeated values, signatures and POST',()=>{
  assert.equal(E.clean('https://x.test/?utm_a=A&y=1%20b&y=2&gclid=b#c#d'),'https://x.test/?y=1%20b&y=2#c#d');
  for(const k of ['X-Amz-Signature','sig','state','code','token','%xy']){
    const u='https://x.test/?utm_x=a&'+k+'=z';assert.equal(E.clean(u),u);
  }
  const f=E.compile({...E.defaults,clean:true});
  const d={url:'https://x.test/?utm_source=x',type:'main_frame',method:'POST'};
  assert.equal(f(d,site,'balanced'),null);
  assert.equal(f({...d,method:'GET'},site,'balanced').redirectUrl,'https://x.test/');
});
test('default video rules allow player and segment requests while blocking separate ad URLs',()=>{
  for (const [page,url,type] of [
    ['www.youtube.com','https://www.youtube.com/youtubei/v1/player','xmlhttprequest'],
    ['www.youtube.com','https://rr1.example.googlevideo.com/videoplayback?range=100-299','media'],
    ['www.youtube.com','https://rr2.example.googlevideo.com/videoplayback?range=300-499','xmlhttprequest'],
    ['vimeo.com','https://player.vimeo.com/video/76979871','sub_frame'],
    ['player.vimeo.com','https://vod-adaptive-ak.vimeocdn.com/segments/1.m4s','xmlhttprequest']
  ]) {
    assert.equal(filter({url,type,thirdParty:E.host(url)!==page},page,'balanced'), null, url);
    const ad='https://pubads.g.doubleclick.net/gampad/ads?output=vast';
    assert.ok(filter({url:ad,type:'xmlhttprequest',thirdParty:true},page,'balanced').cancel);
  }
});

test('scoped exceptions bypass bundled rules but preserve explicit user blocks',()=>{
  const rules=require('../extension/rules.js').compile({Personal:'@@||www.google-analytics.com/analytics.js$script,domain=news.example'});
  const d={url:'https://www.google-analytics.com/analytics.js',method:'GET',type:'script',thirdParty:true};
  const f=E.compile(E.defaults,list.set,rules);
  assert.equal(f(d,site,'balanced'),null);
  assert.ok(f(d,'another.example','balanced').redirectUrl);
  assert.ok(f({...d,type:'image'},site,'balanced').cancel);
  assert.ok(E.compile({...E.defaults,block:['google-analytics.com']},list.set,rules)(d,site,'balanced').cancel);
});
test('local stand-ins run queued callbacks and preserve exact script boundaries',()=>{
  const vm=require('node:vm');
  const extra=require('../extension/rules.js').compile({Personal:'||www.googletagmanager.com/gtm.js$script'});
  const f=E.compile(E.defaults,list.set,extra);
  let calls=0;
  const hit=()=>calls++;
  const window={ga:{q:[['send',{hitCallback:hit}]]},dataLayer:[{eventCallback:hit}],googletag:{cmd:[hit]}};
  for(const path of ['www.google-analytics.com/analytics.js','www.googletagmanager.com/gtm.js','securepubads.g.doubleclick.net/tag/js/gpt.js']){
    const d={url:'https://'+path+'?id=sample',method:'GET',type:'script',thirdParty:true};
    const result=f(d,site,'balanced');
    assert.match(result.redirectUrl,/^data:application\/javascript,/);
    vm.runInNewContext(decodeURIComponent(result.redirectUrl.split(',')[1]),{window,setTimeout:fn=>fn()});
    assert.ok(!f({...d,method:'POST'},site,'balanced')?.redirectUrl);
    assert.ok(!f({...d,url:'https://'+path+'.fake'},site,'balanced')?.redirectUrl);
  }
  assert.equal(calls,3);
});
