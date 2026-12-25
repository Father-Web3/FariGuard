// How the background script reads the types of requests Firefox reports.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const builtIn={'light.txt':'# Title: HaGeZi\'s Multi LIGHT\n# Version: 2026.1219.1\n# Number of entries: 1\nhagezi-ad.test\n',
  'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||bundled-tracker.test^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};

// A background script with these filters and settings saved. page() opens a
// site in tab 1, ask() makes a request there, send() is the popup.
async function start({filters=[],config={}}={}) {
  const db={config:{autoDefault:true,auto:false,...config},filters:{lists:{},custom:filters.join('\n'),dates:{},off:{},links:{}}}, on={};
  const event=name=>({addListener(fn) {on[name]=fn;}});
  let site='news.test';
  const browser={
    storage:{local:{get:async keys=>structuredClone(Object.fromEntries(Object.entries(db).filter(([k])=>[].concat(keys).includes(k)))),
      set:async o=>{Object.assign(db,structuredClone(o));},remove:async()=>{}}},
    runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,onMessage:event('message')},alarms:{clear:async()=>{},create(){},onAlarm:event('alarm')},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:{addListener:(fn,{types})=>{if(!types) on.request=fn;}}},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://'+site+'/',incognito:false}),insertCSS:async()=>{}}
  };
  const context=vm.createContext({browser,console,structuredClone,setTimeout:(fn,ms)=>ms<1000?setTimeout(fn,ms):0,clearTimeout,URL,crypto:globalThis.crypto,
    fetch:async url=>({text:async()=>{const name=new URL(url).pathname.slice(1);return builtIn[name]??fs.readFileSync('extension/'+name,'utf8');}})});
  for(const file of JSON.parse(fs.readFileSync('extension/manifest.json','utf8')).background.scripts) vm.runInContext(fs.readFileSync('extension/'+file,'utf8'),context);
  const send=(action,extra={})=>on.message({id:1,site,action,...extra},{id:'test',url:'moz-extension://test/popup.html'});
  await send('info');
  const stopped=r=>!!(r.cancel || r.redirectUrl);
  return {db,send,
    page(next,tabId=1) {site=next;on.commit({tabId,frameId:0,url:'https://'+site+'/'});},
    ask:async(url,type,extra={})=>stopped(await on.request({requestId:'r',tabId:1,frameId:0,parentFrameId:-1,url,type,method:'GET',
      thirdParty:!new URL(url).hostname.endsWith(site),incognito:false,documentUrl:'https://'+site+'/',...extra}))};
}

// Firefox calls a picture from srcset or <picture> an imageset.
test('a filter for images covers pictures from srcset, and one for everything else leaves them alone',async()=>{
  const {ask,page}=await start({filters:['||pics.test^$image','||maps.test^$~image','||wide.test^','@@||wide.test/logo^$image']});
  page('news.test');
  for(const type of ['image','imageset']) {
    assert.equal(await ask('https://pics.test/a.jpg',type),true,type);
    assert.equal(await ask('https://maps.test/a.jpg',type),false,type);
    assert.equal(await ask('https://wide.test/a.jpg',type),true,type);
    assert.equal(await ask('https://wide.test/logo/a.jpg',type),false,type);
  }
  assert.equal(await ask('https://pics.test/a.js','script'),false);
  assert.equal(await ask('https://maps.test/a.js','script'),true);
});
test('Images in the Custom profile covers pictures from srcset',async()=>{
  const {ask,page}=await start({config:{sites:{'news.test':{mode:'custom',types:['image'],clean:false,rules:{}}}}});
  page('news.test');
  assert.equal(await ask('https://cdn.test/a.jpg','imageset'),true);
  assert.equal(await ask('https://cdn.test/a.js','script'),false);
});
test('Fix this site has one row for the images of a server, and an exception covers them all',async()=>{
  const {ask,page,send}=await start({filters:['||pics.test^']});
  page('news.test');
  await ask('https://pics.test/a.jpg','image');await ask('https://pics.test/b.jpg','imageset');
  const {rows}=await send('read');
  assert.deepEqual(Array.from(rows,r=>[r.key,r.count]),[['pics.test|image',2]]);
  assert.ok((await send('test',{key:'pics.test|image',seconds:30})).ok);
  assert.equal(await ask('https://pics.test/b.jpg','imageset'),false,'during a trial');
  assert.ok((await send('keep')).ok);
  assert.equal(await ask('https://pics.test/b.jpg','imageset'),false,'kept');
});
test('an exception saved for an imageset is one for images, unless there is one already',async()=>{
  const rules={'pics.test|imageset':'allow','both.test|imageset':'allow','both.test|image':'block'};
  const {ask,page,send}=await start({filters:['||pics.test^'],config:{sites:{'news.test':{rules}}}});
  page('news.test');
  assert.deepEqual([...(await send('read')).rules].sort(),['both.test|image','pics.test|image']);
  assert.equal(await ask('https://pics.test/a.jpg','image'),false);
  assert.equal(await ask('https://pics.test/a.jpg','imageset'),false);
  assert.equal(await ask('https://both.test/a.jpg','imageset'),true);
});

// Service workers and shared workers belong to a site and not to a tab. This is
// how Firefox reports them: the script by the page that starts it, and what the
// worker asks for by the worker's own address.
const worker=(site='news.test')=>({tabId:-1,frameId:-1,documentUrl:'https://'+site+'/sw.js',originUrl:'https://'+site+'/sw.js'});
test('a worker’s requests are filtered like those of its site',async()=>{
  const {ask}=await start({filters:['||mine.test^','/sw-ads-$script,~third-party']});
  for(const host of ['mine.test','hagezi-ad.test','bundled-ad.test','malware-site.test']) {
    assert.equal(await ask('https://'+host+'/a.js','script',worker()),true,host);
    assert.equal(await ask('https://'+host+'/a','xmlhttprequest',worker()),true,host);
  }
  assert.equal(await ask('https://news.test/sw-ads-1.js','script',{...worker(),documentUrl:'https://news.test/'}),true,'the script of a worker');
  assert.equal(await ask('https://news.test/sw.js','script',{...worker(),documentUrl:'https://news.test/'}),false);
  assert.equal(await ask('https://cdn.test/a.js','script',worker()),false);
  assert.equal(await ask('https://cdn.test/a','xmlhttprequest',worker()),false);
});
test('a worker’s site decides which profile counts',async()=>{
  const sites={'off.test':{mode:'off',types:[],rules:{}},'strict.test':{mode:'strict',types:[],rules:{}},'max.test':{mode:'maximum',types:[],rules:{}}};
  const {ask}=await start({filters:['||mine.test^'],config:{sites}});
  assert.equal(await ask('https://mine.test/a','xmlhttprequest',worker('off.test')),false);
  assert.equal(await ask('https://cdn.test/a.js','script',worker('strict.test')),true);
  assert.equal(await ask('https://cdn.test/a','xmlhttprequest',worker('strict.test')),false);
  assert.equal(await ask('https://cdn.test/a','xmlhttprequest',worker('max.test')),true);
  // In a frame of another site Firefox calls everything third party.
  assert.equal(await ask('https://max.test/own.js','script',{...worker('max.test'),thirdParty:true}),false);
});
// A service worker can pass on what a page asks for. Firefox then reports the
// request twice: as it is, and once more as a data request of the worker.
test('what a page may load isn’t stopped when its worker passes it on',async()=>{
  const {ask,page}=await start({filters:['||pics.test^$~image','||wide.test^','@@||wide.test^$image','||data.test^$xmlhttprequest','||news.test^','||kept.test^'],
    config:{sites:{'news.test':{rules:{'kept.test|script':'allow'}}}}});
  page('news.test');
  for(const [url,type] of [['https://pics.test/a.jpg','image'],['https://wide.test/a.jpg','image'],['https://data.test/a.css','stylesheet'],['https://kept.test/a.js','script']]) {
    assert.equal(await ask(url,type),false,url);
    assert.equal(await ask(url,'xmlhttprequest',worker()),false,url+' passed on');
  }
  assert.equal(await ask('https://news.test/story','main_frame',{documentUrl:undefined}),false);
  assert.equal(await ask('https://news.test/story','xmlhttprequest',worker()),false,'a page visit passed on');
});
test('what a worker asks for shows in the tabs of its site, where it can be tried and kept',async()=>{
  const {ask,page,send}=await start({filters:['||mine.test^']});
  page('news.test');
  const again=(site,extra)=>ask('https://mine.test/a','xmlhttprequest',{...worker(site),...extra});
  assert.equal(await again('other.test'),true);
  assert.equal(await again('news.test',{incognito:true}),true);
  assert.equal((await send('read')).rows.length,0,'another site, or a private window');
  assert.equal(await again(),true);
  assert.deepEqual(Array.from((await send('read')).rows,r=>[r.key,r.count]),[['mine.test|xmlhttprequest',1]]);
  assert.ok((await send('test',{key:'mine.test|xmlhttprequest',seconds:30})).ok);
  assert.equal(await again(),false,'during a trial');
  assert.equal(await again('other.test'),true);
  assert.ok((await send('keep')).ok);
  assert.equal(await again(),false,'kept');
});
test('a request without a site is stopped only when each open page would stop it',async()=>{
  const {ask,page,send}=await start({filters:['||mine.test^','||some.test^$domain=news.test'],config:{sites:{'off.test':{mode:'off',types:[],rules:{}},'kept.test':{rules:{'mine.test|script':'allow'}}}}});
  const none=(host,type='script',extra)=>ask('https://'+host+'/a',type,{tabId:-1,frameId:-1,documentUrl:undefined,originUrl:undefined,...extra});
  assert.equal(await none('mine.test'),false,'no page is open');
  page('news.test');
  assert.equal(await none('mine.test'),true);assert.equal(await none('some.test'),true);
  assert.equal(await none('cdn.test'),false);assert.equal(await none('mine.test','other'),false);
  assert.equal(await none('mine.test','script',{incognito:true}),false,'a private window, without pages');
  assert.deepEqual(Array.from((await send('read')).rows,r=>r.key).sort(),['mine.test|script','some.test|script']);
  page('other.test',2);
  assert.equal(await none('mine.test'),true);assert.equal(await none('some.test'),false,'for one of the two');
  page('kept.test',2);
  assert.equal(await none('mine.test'),false,'kept on one');assert.equal(await none('mine.test','xmlhttprequest'),true);
  page('off.test',2);
  assert.equal(await none('mine.test','xmlhttprequest'),false,'off on one');
});
test('requests of the browser and of extensions stay as they are',async()=>{
  const {ask}=await start({filters:['||mine.test^']});
  for(const from of [undefined,'moz-extension://test/_generated_background_page.html','moz-extension://other/page.html'])
    assert.equal(await ask('https://mine.test/list.txt','xmlhttprequest',{tabId:-1,frameId:-1,documentUrl:from,originUrl:from}),false,from);
  // Such as a file that is saved from a page.
  for(const type of ['other','image','media','main_frame']) assert.equal(await ask('https://mine.test/file',type,worker()),false,type);
  for(const type of ['websocket','beacon']) assert.equal(await ask('https://mine.test/file',type,worker()),true,type);
});

test('the first 8,192 characters of an address are what filters read',async()=>{
  const {ask,page}=await start({filters:['||mine.test^','-banner-spot-$image','@@-banner-spot-fine-$image']});
  page('news.test');
  const long=n=>'https://cdn.test/a?'+'x'.repeat(n);
  assert.equal(await ask('https://mine.test/a?'+'x'.repeat(20000),'image'),true,'by host');
  assert.equal(await ask(long(8000)+'-banner-spot-','image'),true);
  assert.equal(await ask(long(8000)+'-banner-spot-fine-','image'),false);
  assert.equal(await ask('https://cdn.test/-banner-spot-?'+'x'.repeat(20000),'image'),true);
  assert.equal(await ask(long(9000)+'-banner-spot-','image'),false);
});
