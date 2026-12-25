const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const listeners={},db={},privateTabs=new Set();
const event=k=>({addListener:fn=>listeners[k]=fn});
const browser={
  storage:{local:{get:async()=>db,set:async o=>Object.assign(db,o),remove:async k=>{for(const x of [].concat(k)) delete db[x];}}},
  runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,onMessage:event('message')},
  alarms:{clear:async()=>{},create:()=>{},onAlarm:event('alarm')},
  browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
  webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
  webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
  tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/',incognito:privateTabs.has(id)})}
};
const engine=require('../extension/engine.js');
// Small stand-ins for the built-in lists keep these tests independent of list updates.
const builtIn={'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||bundled-tracker.test^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};
const context=vm.createContext({Engine:engine,browser,console,structuredClone,setTimeout,clearTimeout,URL,crypto:globalThis.crypto,
  fetch:async url=>{
    const u=new URL(url);
    if(u.protocol!=='moz-extension:') throw Error('Unexpected download of '+url);
    const path=u.pathname.slice(1);
    return {text:async()=>builtIn[path]??fs.readFileSync('extension/'+path,'utf8')};
  }});
for (const name of ['syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background']) vm.runInContext(fs.readFileSync('extension/'+name+'.js','utf8'),context);
const msg=(action,extra={})=>listeners.message({id:1,site:'news.test',action,...extra},{id:'test',url:'moz-extension://test/popup.html'});
// Desktop Firefox always says whether a request is third party and private.
const request=(extra={})=>listeners.filter({tabId:1,url:'https://ads.doubleclick.net/pixel',type:'image',thirdParty:true,incognito:false,...extra});
test('a fresh install starts with Fari List on',async()=>{
  const r=await msg('filters');
  assert.ok(r.enabled.includes('Georgian') && r.builtIn.Georgian.inUse);
  assert.ok(request({tabId:5,url:'https://luugy.com/banner.js',type:'script',documentUrl:'https://news.test/'}).cancel);
});
test('startup, per-tab protection, repair, persistence and reset',async()=>{
  await request({url:'https://news.test/',type:'main_frame'});
  listeners.commit({tabId:1,frameId:0,url:'https://news.test/'});
  assert.ok(request().cancel);
  // Private tabs are filtered too. Tab 3 has no page, so nothing is recorded.
  assert.ok(request({tabId:3,incognito:true,documentUrl:'https://news.test/'}).cancel);
  const p=await msg('read'); assert.ok(!p.error,p.error); assert.equal(p.blocked,1);
  assert.ok((await msg('test',{key:p.rows[0].key,seconds:30})).ok);
  assert.equal(request().cancel,undefined);
  assert.ok(request({type:'script'}).cancel);
  assert.ok(request({tabId:2,documentUrl:'https://news.test/'}).cancel);
  await msg('keep');assert.equal(request().cancel,undefined);
  assert.ok((await msg('block',{key:p.rows[0].key})).ok);
  assert.ok(request().cancel);
  assert.equal((await msg('read')).blocks[0],p.rows[0].key);
  await msg('remove',{key:p.rows[0].key});
  assert.equal((await msg('read')).blocks.length,0);
  await msg('forget');assert.ok(request().cancel);
  await msg('profile',{mode:'off',types:[]});assert.equal(request().cancel,undefined);
  await msg('profile',{mode:'strict',types:[]});
  assert.ok(request({url:'https://cdn.test/',type:'script'}).cancel);
  assert.equal((await msg('read')).mode,'strict');
  listeners.closed(1);
  assert.equal((await msg('read')).blocked,0);
});
test('a content script cannot change global settings',async()=>{
  for(const action of ['domains','import']) {
    const r=await listeners.message({action,block:'bad.test',allow:'',flags:{malware:false}},
      {url:'https://news.test/',tab:{id:1},frameId:0});
    assert.equal(r,undefined);assert.deepEqual([...db.config.block],[]);assert.notEqual(db.config.malware,false);
  }
});
// Sets every switch and both domain lists, as a reviewed settings file does.
const settings=({block='',allow='',...extra}={})=>msg('import',{block,allow,flags:{
  ...Object.fromEntries(['auto','clean','fonts','badge','cname','redirects','documents'].map(k=>[k,false])),
  cosmetic:true,popups:true,malware:true,...extra}});
const startPage=()=>{
  const result=request({url:'https://news.test/',type:'main_frame',method:'GET',requestId:'init'});
  listeners.commit({tabId:1,frameId:0,url:'https://news.test/'});
  return result;
};
test('extra rules affect resources, exceptions and page cosmetics through the browser interface',async()=>{
  await msg('forget');await settings({});await startPage();
  const r=await msg('rules',{custom:'||cdn.test/promo.js$script\nnews.test##.paid\nnews.test#@#.ad-banner'});
  assert.equal(r.stats.Personal.network,1);
  assert.ok(request({url:'https://cdn.test/promo.js',type:'script'}).cancel);
  const s=await listeners.message({action:'styles'},{frameId:0,url:'https://news.test/',tab:{id:1}});
  // Without insertCSS both stylesheets come back for the page to add.
  assert.match(s.fallback,/(^|\n)\.paid\{display:none!important\}/);
  assert.doesNotMatch(s.fallback,/(^|\n)\.ad-banner\{/);
  // Selector lists stay in the background. The page gets only what it uses.
  assert.deepEqual(Object.keys(s).sort(),['ads','fallback','marker','tasks']);
  await msg('rules',{custom:''});
  assert.equal(request({url:'https://cdn.test/promo.js',type:'script'}).cancel,undefined);
});
test('DNS alias lookup is opt-in, coalesced and bypassed on trusted sites',async()=>{
  let dns=0;
  browser.dns={resolve:async (h,flags)=>{dns++;return {canonicalName:'a.doubleclick.net.'};}};
  const sub={url:'https://host.news.test/asset',type:'image',thirdParty:false};
  await settings({});await startPage();
  assert.equal((await request(sub)).cancel,undefined);
  assert.equal(dns,0);
  await settings({cname:true});
  const checks=await Promise.all([request(sub),request(sub)]);
  assert.ok(checks.every(x=>x.cancel));assert.equal(dns,1);
  await settings({cname:true,allow:'host.news.test'});
  assert.equal((await request(sub)).cancel,undefined);
  await msg('profile',{mode:'off',types:[]});
  assert.equal((await request({...sub,url:'https://two.news.test/'})).cancel,undefined);
  assert.equal(dns,1);
  await msg('forget');await settings({});
});
test('redirect guard only cancels matched GET redirects and preserves direct navigation',async()=>{
  await settings({redirects:true});await startPage();
  const redirect={tabId:1,requestId:'hop',statusCode:302,method:'GET',type:'main_frame',url:'https://news.test/',redirectUrl:'https://doubleclick.net/x'};
  listeners.redirect(redirect);
  const next={...redirect,url:redirect.redirectUrl};
  assert.ok(request(next).cancel);
  assert.equal(request({...next,requestId:'direct'}).cancel,undefined);
  await startPage();listeners.redirect({...redirect,method:'POST'});
  assert.equal(request(next).cancel,undefined);
  await startPage();await settings({});listeners.redirect(redirect);
  assert.equal(request(next).cancel,undefined);
});
test('an initially blank popup is checked once and attributed to its opener',async()=>{
  await settings({});await startPage();
  await listeners.new({tabId:3,sourceTabId:1,url:'about:blank'});
  const nav={type:'main_frame',tabId:3,url:'https://doubleclick.net/',method:'GET'};
  assert.ok(request(nav).cancel);
  assert.equal((await msg('read')).popups,1);
  assert.equal(request(nav).cancel,undefined);
});

test('only explicit popup filters affect a new tab on an unlisted host',async()=>{
  await settings({});await startPage();
  const url='https://unlisted.test/offers/deal';
  await msg('rules',{custom:'/offers/\n/offers/deal$~image'});
  const open=async()=>{
    await listeners.new({tabId:7,sourceTabId:1,url:'about:blank'});
    return request({type:'main_frame',tabId:7,url,method:'GET'}).cancel;
  };
  assert.equal(await open(),undefined);
  assert.ok(request({type:'script',url}).cancel);
  await msg('rules',{custom:'/offers/deal$popup'});
  assert.ok(await open());
  assert.equal(request({type:'script',url}).cancel,undefined);
  await msg('rules',{custom:'/offers/deal$popup\n@@/offers/deal$popup'});
  assert.equal(await open(),undefined);
  await msg('rules',{custom:''});
  listeners.closed(7);
});

test('ordinary filters cannot cancel a legitimate top-level redirect',async()=>{
  await settings({redirects:true});await startPage();
  await msg('rules',{custom:'/tracking/\n/tracking/$popup'});
  const hop={tabId:1,requestId:'redirect',statusCode:302,method:'GET',type:'main_frame',
    url:'https://news.test/',redirectUrl:'https://shop.example/tracking/order'};
  listeners.redirect(hop);
  assert.equal(request({...hop,url:hop.redirectUrl}).cancel,undefined);
  await msg('rules',{custom:''});await settings({});await startPage();
});

test('a pending popup decision cannot close a tab after its opener navigates',async()=>{
  await settings({});await startPage();
  const old=browser.tabs.get;
  let removed=false;
  browser.tabs.get=async()=>{
    startPage();
    return {url:'https://doubleclick.net/'};
  };
  browser.tabs.remove=async()=>{removed=true;};
  try {
    await listeners.new({tabId:8,sourceTabId:1,url:'https://doubleclick.net/'});
    assert.equal(removed,false);
  } finally {browser.tabs.get=old;delete browser.tabs.remove;}
});

// Firefox reports a new tab before it asks about the tab's first request, and
// says which page a request comes from. tab: what Firefox tells about it.
const newTab=async(tab,work)=>{
  await settings({});await startPage();
  const get=browser.tabs.get, removed=[];
  browser.tabs.get=async id=>id===1?get(id):tab;
  // Firefox reports a closed tab a moment later.
  browser.tabs.remove=async id=>{removed.push(id);setTimeout(()=>listeners.closed(id),2);};
  const visit=(tabId,url,originUrl='https://news.test/')=>request({type:'main_frame',tabId,url,originUrl,thirdParty:false,method:'GET'});
  try {await work({removed,visit,open:(tabId,url)=>listeners.new({tabId,sourceTabId:1,url})});}
  finally {browser.tabs.get=get;delete browser.tabs.remove;}
};
const quiet=()=>new Promise(done=>setTimeout(done,5));
test('a blank popup that is stopped leaves no empty tab',()=>newTab({url:'about:blank'},async({removed,visit,open})=>{
  await open(31,'about:blank');
  assert.ok(visit(31,'https://doubleclick.net/').cancel);
  await quiet();
  assert.deepEqual(removed,[31]);
  assert.equal((await msg('read')).popups,1);
}));
const AD='https://doubleclick.net/';
const once=async()=>{
  const {popups,rows}=await msg('read');
  assert.equal(popups,1);assert.equal(rows.map(r=>r.key+' '+r.count).join(),'doubleclick.net|popup 1');
};
test('a popup that goes straight to an ad site is stopped before the site is asked',()=>newTab({},async({removed,visit,open})=>{
  const closing=open(32,AD), answer=visit(32,AD);
  assert.ok((await answer).cancel,'the request goes out while the tab closes');
  assert.ok((await visit(32,AD)).cancel,'a second try too');
  await closing;await quiet();
  assert.deepEqual(removed,[32]);await once();
}));
test('a straight popup is counted and closed once in either order of events',()=>newTab({},async({removed,visit,open})=>{
  assert.equal(visit(33,AD).cancel,undefined,'nothing known yet');
  await open(33,AD);await quiet();
  assert.deepEqual(removed,[33]);await once();
  // The report came first, and the request while the tab was already closing.
  await startPage();removed.length=0;
  await open(34,AD);
  assert.ok((await visit(34,AD)).cancel);await quiet();
  assert.deepEqual(removed,[34]);await once();
}));
test('a popup that opens with a longer blank address, or javascript:, counts as blank',async()=>{
  for(const first of ['','about:blank#x','about:blank?x','javascript:location="'+AD+'"']) await newTab({},async({removed,visit,open})=>{
    await open(41,first);
    assert.ok(visit(41,AD).cancel,first);await quiet();
    assert.deepEqual(removed,[41],first);await once();
    await open(42,first);
    assert.equal(visit(42,'https://shop.test/').cancel,undefined,first);await quiet();
    assert.deepEqual(removed,[41],first);
  });
});
test('an ad address the person types in a blank popup leaves the tab open',()=>newTab({},async({removed,visit,open})=>{
  await open(43,'about:blank');
  assert.ok(visit(43,AD,'').cancel);await quiet();
  assert.deepEqual(removed,[]);
}));
test('a pinned tab stays: it loads a straight address, and a blank one is only stopped',()=>newTab({pinned:true},async({removed,visit,open})=>{
  const opened=open(44,AD);
  assert.equal((await visit(44,AD))?.cancel,undefined);await opened;
  assert.equal(visit(45,AD).cancel,undefined);await open(45,AD);
  assert.equal((await msg('read')).popups,0);
  await open(46,'about:blank');assert.ok(visit(46,AD).cancel);await quiet();
  assert.deepEqual(removed,[]);
}));
test('a popup stays during a trial from Fix this site and with a saved exception',()=>newTab({},async({removed,visit,open})=>{
  const stays=async()=>{
    const opened=open(47,AD);
    assert.equal((await visit(47,AD)).cancel,undefined);await opened;
    await open(48,'about:blank');assert.equal(visit(48,AD).cancel,undefined);
    await open(49,AD);await quiet();assert.deepEqual(removed,[]);
  };
  await open(50,AD);assert.deepEqual(removed.splice(0),[50]);
  assert.ok((await msg('test',{key:'doubleclick.net|popup',seconds:300})).ok);await stays();
  assert.ok((await msg('keep')).ok);await startPage();await stays();await msg('forget');
}));
test('a new tab on a page of the same site is followed, and closes when that goes on to an ad site',()=>newTab({url:'https://news.test/hop'},async({removed,visit,open})=>{
  const told=[], HOP='https://news.test/hop', SHOP='https://shop.test/';
  browser.tabs.sendMessage=async(id,m)=>{told.push([id,m.action].join());};
  const commit=(tabId,url)=>listeners.commit({tabId,frameId:0,url}), styles=id=>listeners.message({action:'styles'},{frameId:0,url:HOP,tab:{id}});
  const touch=(id,frameId=0)=>listeners.message({action:'touched'},{frameId,url:HOP,tab:{id}});
  const get=browser.tabs.get;
  browser.tabs.get=async id=>id>=60?{url:HOP,pinned:id===69}:get(id);
  const start=async(id,url=HOP)=>{await open(id,url);assert.equal(typeof visit(id,url).then,'undefined','its own page never waits');commit(id,url);};
  try {
    await start(60);assert.deepEqual(told,['60,followed']);
    assert.equal((await styles(60)).followed,true);assert.equal((await styles(1)).followed,undefined);
    assert.ok((await visit(60,AD,HOP)).cancel);await quiet();
    assert.deepEqual(removed.splice(0),[60]);await once();await startPage();
    // By the server, through another site, and after a second page of the site.
    await open(61,HOP);visit(61,HOP);assert.ok((await visit(61,AD)).cancel);await startPage();
    await start(62);assert.equal((await visit(62,SHOP,HOP)).cancel,undefined);assert.ok((await visit(62,AD,HOP)).cancel);await startPage();
    await start(63,'https://www.news.test/a');await start(63,'https://news.test/b');assert.ok((await visit(63,AD,HOP)).cancel);await startPage();
    await open(64,'about:blank');assert.equal(visit(64,HOP).cancel,undefined);assert.ok((await visit(64,AD,HOP)).cancel);await quiet();
    assert.deepEqual(removed.splice(0),[61,62,63,64]);await startPage();
    // These stay: shown another site, clicked, typed an address, pinned.
    await start(65);await visit(65,SHOP,HOP);commit(65,SHOP);assert.equal(visit(65,AD,SHOP).cancel,undefined);
    await start(66);touch(66,5);assert.ok((await visit(66,AD,HOP)).cancel,'a frame has no say');await quiet();assert.deepEqual(removed.splice(0),[66]);await startPage();
    await start(67);touch(67);assert.equal(visit(67,AD,HOP).cancel,undefined);
    await start(68);assert.equal(visit(68,AD,'').cancel,undefined);
    await start(69);assert.equal((await visit(69,AD,HOP)).cancel,undefined);
    await quiet();assert.deepEqual(removed,[]);
    // Nothing is followed from a site set to Off, or with the switch off.
    await settings({popups:false});await startPage();told.length=0;await start(70);assert.deepEqual(told,[]);
  } finally {delete browser.tabs.sendMessage;await settings({});}
}));
test('ordinary new tabs are never held up or closed',()=>newTab({url:'about:blank'},async({removed,visit,open})=>{
  open(34,'https://shop.test/');open(35,'about:blank');open(36,'about:blank');
  // An answer that isn't a promise: Firefox goes on at once.
  for(const [id,url,from] of [[34,'https://shop.test/'],[35,'https://shop.test/'],[37,'https://doubleclick.net/',''],[38,'https://doubleclick.net/','https://other.test/']]) {
    const answer=visit(id,url,from);
    assert.equal(typeof answer.then,'undefined',url);assert.equal(answer.cancel,undefined,url);
  }
  // A blank popup that went to a normal site first is an ordinary tab.
  assert.equal(visit(35,'https://doubleclick.net/').cancel,undefined);
  await quiet();
  assert.deepEqual(removed,[]);
}));
test('a popup stays with the switch off, on a site set to Off, and for a site in Allow',()=>newTab({url:'about:blank'},async({removed,visit,open})=>{
  const both=async()=>{
    await open(39,'https://doubleclick.net/');await open(40,'about:blank');
    assert.equal(visit(39,'https://doubleclick.net/').cancel,undefined);assert.equal(visit(40,'https://doubleclick.net/').cancel,undefined);
    await quiet();assert.deepEqual(removed,[]);
  };
  await settings({popups:false});await both();
  await settings({allow:'doubleclick.net'});await both();
  await settings({});await msg('profile',{mode:'off',types:[]});await both();
  await msg('forget');
}));

test('pending navigation retains old profile, counters and trial until commit', async()=>{
  await msg('forget');await settings({});await startPage();
  const get=browser.tabs.get;
  browser.tabs.get=async id=>({id,active:true,url:'https://other.test/'});
  listeners.commit({tabId:1,frameId:0,url:'https://other.test/'});
  assert.ok((await msg('profile',{site:'other.test',mode:'off',types:[]})).ok);
  browser.tabs.get=get;
  await startPage();
  assert.ok(request().cancel);
  await msg('test',{key:'ads.doubleclick.net|image',seconds:300});
  request({type:'main_frame',url:'https://other.test/download',requestId:'download'});
  assert.ok(request({type:'beacon',frameId:0,documentUrl:'https://news.test/'}).cancel);
  assert.equal(request({type:'image'}).cancel,undefined);
  assert.equal((await msg('read')).blocked,2);
  assert.equal(request({type:'script',frameId:7,frameAncestors:[{frameId:3,url:'https://news.test/'},{frameId:0,url:'https://other.test/'}]}).cancel,undefined);
  listeners.commit({tabId:1,frameId:0,url:'https://other.test/'});
  assert.equal(request().cancel,undefined);
  assert.ok(request({type:'beacon',frameId:0,documentUrl:'https://news.test/'}).cancel);
  await startPage();
  assert.equal((await msg('read')).blocked,0);
  // A step through another site doesn't end the trial: back on news.test it
  // still applies and can still be kept.
  assert.equal(request().cancel,undefined);
  assert.equal((await msg('read')).test.key,'ads.doubleclick.net|image');
  await msg('undo');
  assert.ok(request().cancel);
});

test('shared profile respects private suffixes, exact overrides and reset',async()=>{
  const get=browser.tabs.get;
  async function visit(site,action='read',extra={}) {
    const url='https://'+site+'/';
    browser.tabs.get=async id=>({id,active:true,url});
    listeners.commit({tabId:1,frameId:0,url});
    return msg(action,{site,...extra});
  }
  try {
    await visit('www.alpha.github.io','profile',{family:true,mode:'strict',types:[]});
    assert.equal((await visit('m.alpha.github.io')).mode,'strict');
    assert.equal((await visit('alpha.github.io')).mode,'strict');
    assert.equal((await visit('beta.github.io')).mode,'balanced');
    await visit('m.alpha.github.io','profile',{mode:'off',types:[]});
    assert.equal((await visit('m.alpha.github.io')).mode,'off');
    assert.equal((await visit('www.alpha.github.io')).mode,'strict');
    await msg('forget',{site:'alpha.github.io',family:true});
    assert.equal((await visit('www.alpha.github.io')).mode,'balanced');
    assert.equal((await visit('m.alpha.github.io')).mode,'off');
    assert.equal((await visit('www.site.co.uk')).family,'site.co.uk');
    assert.equal((await visit('127.0.0.1')).family,'127.0.0.1');
  } finally {browser.tabs.get=get;await startPage();}
});

test('commit inserts user CSS once and fresh same-host commit resets counts', async()=>{
  const inserted=[];
  browser.tabs.insertCSS=async(id,options)=>inserted.push(options);
  await startPage();
  const css=await listeners.message({action:'styles'},{frameId:0,url:'https://news.test/',tab:{id:1}});
  assert.equal(css.fallback,'');
  assert.equal(inserted.length,1);
  assert.equal(inserted[0].cssOrigin,'user');
  assert.match(inserted[0].code,/(^|[,\n])\.ad-banner[,{]/);
  // The shared generic sheet keeps the same text on the next page.
  listeners.commit({tabId:1,frameId:0,url:'https://news.test/'});
  await listeners.message({action:'styles'},{frameId:0,url:'https://news.test/',tab:{id:1}});
  assert.equal(inserted.length,2);
  assert.equal(inserted[1].code,inserted[0].code);
  assert.ok(request().cancel);
  await startPage();
  assert.equal((await msg('read')).blocked,0);
  delete browser.tabs.insertCSS;
});

test('daily deadline survives re-enabling and settings dictionaries have no prototype',async()=>{
  const alarms=[];
  browser.alarms.create=(name,opts)=>alarms.push(opts);
  await settings({auto:true});
  assert.ok(alarms[0].when-Date.now()>86390000);
  await settings({auto:false});await settings({auto:true});
  assert.equal(alarms[1].when,alarms[0].when);
  for(const key of ['sites','families','hidden']) assert.equal(Object.getPrototypeOf(db.config[key]),null);
  await settings({});
});

test('text marker stays the same when a page asks before its commit is reported',async()=>{
  const inserted=[];
  browser.tabs.insertCSS=async(id,options)=>inserted.push(options);
  try {
    await msg('forget');await settings({});
    await msg('rules',{custom:'news.test##.label:has-text(Sponsored)'});
    await startPage();
    // The new document's content script reaches the background first and
    // receives the cached result for the same host.
    const early=await listeners.message({action:'styles'},{frameId:0,url:'https://news.test/',tab:{id:1}});
    assert.match(early.marker,/^data-\d+-\d+$/);
    listeners.commit({tabId:1,frameId:0,url:'https://news.test/'});
    await new Promise(resolve=>setTimeout(resolve,0));
    const markers=inserted.map(o=>o.code.match(/\[(data-[\d-]+)\]/)?.[1]).filter(Boolean);
    assert.ok(markers.length>=2);
    for(const marker of markers) assert.equal(marker,early.marker);
  } finally {delete browser.tabs.insertCSS;await msg('rules',{custom:''});}
});

test('a blocked page visit is shown on the current page and can be tested and kept',async()=>{
  try {
    await msg('forget');await settings({documents:true});
    await msg('rules',{custom:'||blocked.test^$document'});
    await startPage();
    const visit=()=>request({type:'main_frame',url:'https://blocked.test/',method:'GET',requestId:'visit'});
    assert.ok(visit().cancel);
    const row=(await msg('read')).rows.find(r=>r.key==='blocked.test|main_frame');
    assert.ok(row,'document block is listed on the page being left');
    assert.ok((await msg('test',{key:row.key,seconds:30})).ok);
    assert.equal(visit().cancel,undefined);
    await msg('keep');
    assert.equal(visit().cancel,undefined);
    await msg('remove',{key:row.key});
    assert.ok(visit().cancel);
  } finally {await msg('forget');await settings({});await msg('rules',{custom:''});}
});
test('built-in lists apply from the first start and turn off and on without downloading',async()=>{
  await msg('forget');await settings({});await startPage();
  const ad=()=>request({url:'https://bundled-ad.test/x.js',type:'script'}).cancel;
  const tracker=()=>request({url:'https://bundled-tracker.test/p.gif',type:'image'}).cancel;
  assert.ok(ad());assert.ok(tracker());
  let r=await msg('filters');
  assert.ok(r.enabled.includes('EasyList') && r.enabled.includes('EasyPrivacy'));
  assert.equal(r.builtIn.EasyList.inUse,true);
  r=await msg('drop',{name:'EasyList'});
  assert.ok(!r.error,r.error);assert.equal(r.enabled.includes('EasyList'),false);
  assert.equal(ad(),undefined);assert.ok(tracker());
  assert.deepEqual({...db.filters.off},{EasyList:true});
  r=await msg('enable',{name:'EasyList'});
  assert.ok(!r.error,r.error);assert.ok(r.enabled.includes('EasyList'));
  assert.ok(ad());
  assert.ok((await msg('enable',{name:'Turkish'})).error);
});
test('private windows are protected, and nothing from them is saved',async()=>{
  await msg('forget');
  privateTabs.add(7);
  listeners.commit({tabId:7,frameId:0,url:'https://news.test/'});
  const saved=JSON.stringify(db);
  const blocked=()=>request({tabId:7,incognito:true}).cancel;
  assert.ok(blocked());
  const send=extra=>listeners.message({id:7,site:'news.test',...extra},{id:'test',url:'moz-extension://test/popup.html'});
  const r=await send({action:'read'});
  assert.ok(!r.error,r.error);assert.equal(r.private,true);assert.equal(r.blocked,1);
  // A temporary test works there and lives only in memory.
  assert.ok((await send({action:'test',key:r.rows[0].key,seconds:30})).ok);
  assert.equal(blocked(),undefined);
  assert.ok((await send({action:'undo'})).ok);
  assert.ok(blocked());
  for(const action of ['profile','keep','block','remove','unhide'])
    assert.match((await send({action,mode:'off',types:[],key:r.rows[0].key})).error,/private window/,action);
  const hide=await listeners.message({action:'hide',selector:'.x'},{url:'https://news.test/',tab:{id:7},frameId:0});
  assert.match(hide.error,/private window/);
  // Element hiding still reaches private pages.
  const css=await listeners.message({action:'styles'},{url:'https://news.test/',tab:{id:7},frameId:0});
  assert.equal(css.ads,true);
  assert.equal(JSON.stringify(db),saved,'nothing written to storage');
  listeners.closed(7);privateTabs.delete(7);
});
test('a malware site gets the warning page, and Continue anyway is per tab',async()=>{
  await msg('forget');await settings({});
  const visit=(tabId)=>request({tabId,url:'https://malware-site.test/get.exe',type:'main_frame',method:'GET'});
  const warned=visit(1);
  assert.equal(warned.redirectUrl,'moz-extension://test/blocked.html#'+encodeURIComponent('https://malware-site.test/get.exe'));
  // Scripts and frames from it are blocked on other pages.
  listeners.commit({tabId:1,frameId:0,url:'https://news.test/'});
  assert.ok(request({url:'https://malware-site.test/x.js',type:'script'}).cancel);
  // Only the extension's own warning page can let it through.
  const page=await listeners.message({action:'pass',url:'https://malware-site.test/get.exe'},{url:'https://news.test/',tab:{id:1},frameId:0});
  assert.equal(page,undefined);
  // Not from another Fari Guard page, and not from the warning page in a frame.
  for(const sender of [{id:'test',url:'moz-extension://test/popup.html',tab:{id:1},frameId:0},
                       {id:'test',url:'moz-extension://test/blocked.html#https://malware-site.test/',tab:{id:1},frameId:4},
                       {id:'test',url:'moz-extension://test/blocked.htmlx',tab:{id:1},frameId:0}]) {
    const refused=await listeners.message({action:'pass',url:'https://malware-site.test/get.exe'},sender);
    assert.match(refused.error,/Nothing to open/,sender.url);
    assert.equal(visit(1).redirectUrl.startsWith('moz-extension://test/blocked.html#'),true,'still warns');
  }
  const pass=await listeners.message({action:'pass',url:'https://malware-site.test/get.exe'},
    {id:'test',url:'moz-extension://test/blocked.html#'+encodeURIComponent('https://malware-site.test/get.exe'),tab:{id:1},frameId:0});
  assert.ok(pass.ok,pass.error);
  assert.deepEqual({...visit(1)},{});
  assert.equal(visit(2).redirectUrl.startsWith('moz-extension://test/blocked.html#'),true,'other tabs still warn');
  const info=await msg('info');
  assert.equal(info.malware.count,121);assert.equal(info.malware.source,'built in');
  // Closing the tab forgets the pass.
  listeners.closed(1);
  assert.ok(visit(1).redirectUrl);
  // The switch turns it off.
  await settings({malware:false});
  assert.equal(visit(1).redirectUrl,undefined);
  await settings({});
});
test('Continue anyway works only for sites Fari Guard warns about',async()=>{
  await msg('forget');await settings({});
  const refused=await listeners.message({action:'pass',url:'https://news.test/'},
    {id:'test',url:'moz-extension://test/blocked.html#https://news.test/',tab:{id:1},frameId:0});
  assert.match(refused.error,/doesn’t warn about this site/);
  const nameless=await listeners.message({action:'pass',url:'https://malware-site.test/'},
    {url:'moz-extension://test/blocked.html',tab:{id:1},frameId:0});
  assert.equal(nameless,undefined);
  const visit=request({tabId:1,url:'https://malware-site.test/',type:'main_frame',method:'GET'});
  assert.ok(visit.redirectUrl);
});

test('a switch saves only itself and leaves the domain lists alone',async()=>{
  await settings({block:'kept-block.test',allow:'kept-allow.test',fonts:true,badge:true});
  const r=await msg('flag',{key:'cosmetic',value:false});
  assert.ok(!r.error,r.error);
  assert.equal(r.config.cosmetic,false);
  assert.equal(r.config.fonts,true);assert.equal(r.config.badge,true);assert.equal(r.config.malware,true);
  assert.deepEqual([...db.config.block],['kept-block.test']);assert.deepEqual([...db.config.allow],['kept-allow.test']);
  assert.match((await msg('flag',{key:'sites',value:true})).error,/Unknown setting/);
  assert.match((await msg('flag',{key:'fonts',value:'yes'})).error,/Unknown setting/);
  // A page can't change settings this way.
  assert.equal(await listeners.message({action:'flag',key:'malware',value:false},{url:'https://news.test/',tab:{id:1}}),undefined);
  assert.equal(db.config.malware,true);
  await settings({});
});

test('each tab gets its own page marker',async()=>{
  const inserted=[];
  browser.tabs.insertCSS=async(id,options)=>inserted.push({id,options});
  try {
    await msg('forget');await settings({});
    await msg('rules',{custom:'news.test##.label:has-text(Sponsored)'});
    const one=await listeners.message({action:'styles'},{frameId:0,url:'https://news.test/',tab:{id:1}});
    request({tabId:8,url:'https://news.test/',type:'main_frame',method:'GET',requestId:'tab8'});
    listeners.commit({tabId:8,frameId:0,url:'https://news.test/'});
    const two=await listeners.message({action:'styles'},{frameId:0,url:'https://news.test/',tab:{id:8}});
    assert.match(one.marker,/^data-\d+-\d+$/);assert.match(two.marker,/^data-\d+-\d+$/);
    assert.notEqual(one.marker,two.marker);
    listeners.closed(8);
  } finally {delete browser.tabs.insertCSS;await msg('rules',{custom:''});}
});

test('an ended trial no longer applies but can be kept for 10 minutes',async()=>{
  const realNow=vm.runInContext('Date.now',context);
  const shift=ms=>{context.__now=realNow;context.__shift=ms;vm.runInContext('Date.now=()=>__now()+__shift',context);};
  try {
    await msg('forget');await settings({});await startPage();
    assert.ok(request().cancel);
    const key=(await msg('read')).rows[0].key;
    assert.ok((await msg('test',{key,seconds:30})).ok);
    assert.equal(request().cancel,undefined);
    shift(60000);
    assert.ok(request().cancel,'the trial ended');
    const r=await msg('read');
    assert.equal(r.test.key,key);assert.equal(r.test.ended,true);
    await msg('keep');
    assert.equal(request().cancel,undefined,'kept after the trial ended');
    await msg('remove',{key});
    assert.ok((await msg('test',{key,seconds:30})).ok);
    shift(20*60000);
    assert.equal((await msg('read')).test,undefined);
    assert.match((await msg('keep')).error,/more than 10 minutes/);
  } finally {
    context.__restore=realNow;vm.runInContext('Date.now=__restore',context);
    await msg('forget');
  }
});

test('Continue anyway skips only the warning; other protections still run',async()=>{
  try {
    await msg('forget');await settings({clean:true});
    await msg('rules',{custom:'||malware-site.test/ads/'});
    const pass=await listeners.message({action:'pass',url:'https://malware-site.test/'},{id:'test',url:'moz-extension://test/blocked.html',tab:{id:1},frameId:0});
    assert.ok(pass.ok);
    // The page opens, but its tracking parameters are still cleaned.
    const visit=request({url:'https://malware-site.test/page?utm_source=mail',type:'main_frame',method:'GET',requestId:'p'});
    assert.equal(visit.redirectUrl,'https://malware-site.test/page');
    listeners.commit({tabId:1,frameId:0,url:'https://malware-site.test/page'});
    // Its own ads are still filtered, while its ordinary files load.
    assert.ok(request({url:'https://malware-site.test/ads/banner.js',type:'script',documentUrl:'https://malware-site.test/page'}).cancel);
    assert.equal(request({url:'https://malware-site.test/app.js',type:'script',documentUrl:'https://malware-site.test/page'}).cancel,undefined);
  } finally {listeners.closed(1);await msg('rules',{custom:''});await settings({});}
});

test('an address stays when its site puts the tracking parameter back',async()=>{
  const visit=(url,requestId,originUrl)=>request({tabId:7,url,type:'main_frame',method:'GET',requestId,originUrl}).redirectUrl;
  const commit=url=>listeners.commit({tabId:7,frameId:0,url});
  const cleaned=async()=>(await msg('read',{id:7})).cleaned;
  try {
    await settings({clean:true});
    // By a redirect: one visit, so the same request.
    assert.equal(visit('https://news.test/a?utm_source=x','1'),'https://news.test/a');
    assert.equal(visit('https://news.test/a','1'),undefined);
    assert.equal(visit('https://news.test/a?utm_source=site','1'),undefined);
    commit('https://news.test/a?utm_source=site');
    assert.ok(!await cleaned(),'and doesn’t count as cleaned');
    // By the page itself.
    commit('https://news.test/b');
    assert.equal(visit('https://news.test/b?utm_source=site','2','https://news.test/b#top'),undefined);
    // Other links on it, and the same link opened again, are cleaned.
    assert.equal(visit('https://news.test/c?utm_source=site','3','https://news.test/b'),'https://news.test/c');
    commit('https://news.test/c');assert.ok(await cleaned());
    assert.equal(visit('https://news.test/c?utm_source=x','4','https://other.test/'),'https://news.test/c');
    // A visit that was given up says nothing about the next.
    assert.equal(visit('https://news.test/c?utm_source=x','5'),'https://news.test/c');
  } finally {listeners.closed(7);await settings({});}
});

test('Use built-in list restores the domain list only and keeps a newer malware list',async()=>{
  const newer=builtIn['malware.txt'].replace('2026-12-20T00:00:00Z','2026-12-21T00:00:00Z');
  db.malware=newer;
  // Start a second copy of the background on the same storage.
  const ctx=vm.createContext({...context});
  const own={};const ev=k=>({addListener:fn=>own[k]=fn});
  ctx.browser={...browser,runtime:{...browser.runtime,onMessage:ev('message')},alarms:{...browser.alarms,onAlarm:ev('alarm')},
    webRequest:{onBeforeRedirect:ev('redirect'),onBeforeRequest:ev('filter')},
    webNavigation:{onCommitted:ev('commit'),onCreatedNavigationTarget:ev('new')},tabs:{...browser.tabs,onRemoved:ev('closed')}};
  for (const name of ['syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background']) vm.runInContext(fs.readFileSync('extension/'+name+'.js','utf8'),ctx);
  const page={id:'test',url:'moz-extension://test/settings.html'};
  const before=await own.message({action:'info'},page);
  assert.equal(before.malware.source,'downloaded');
  const after=await own.message({action:'rollback'},page);
  assert.ok(!after.error,after.error);
  assert.equal(after.malware.source,'downloaded');assert.equal(after.malware.updated,'2026-12-21T00:00:00Z');
  assert.equal(db.malware,newer);
  delete db.malware;
});

test('Firefox for Android: third party and private are worked out when missing',async()=>{
  const android=(extra={})=>{const d={tabId:1,url:'https://ads.doubleclick.net/pixel',type:'image',...extra};delete d.thirdParty;delete d.incognito;return listeners.filter(d);};
  await msg('forget');await settings({});await startPage();
  // Strict blocks third-party scripts: Android gives no thirdParty flag.
  await msg('profile',{mode:'strict',types:[]});
  assert.ok(android({url:'https://cdn.other.test/app.js',type:'script'}).cancel,'third party from another domain');
  assert.equal(android({url:'https://static.news.test/app.js',type:'script'}).cancel,undefined,'same site is first party');
  // Lists still apply.
  assert.ok(android().cancel);
  // The DNS check never runs for a tab whose privacy isn't known.
  let dns=0;
  browser.dns={resolve:async()=>{dns++;return {canonicalName:'a.doubleclick.net.'};}};
  await settings({cname:true});
  assert.equal((await android({url:'https://host.news.test/asset'})).cancel,undefined);
  assert.equal(dns,0);
  delete browser.dns;
  await msg('forget');await settings({});
});
test('Fix this site names the filter, list or setting behind each row, and keeps no address',async()=>{
  await msg('forget');await settings({block:'mine.test'});
  await msg('rules',{custom:'||svc.test/lib-$script\n/widget-*.js$third-party\n||swap.test/x.js$script,redirect=noopjs'});
  await startPage();
  for(const [url,type] of [['https://svc.test/lib-1.js?user=secret','script'],['https://svc.test/a/widget-7.js','script'],['https://svc.test/lib-1.js?user=secret','script'],
    ['https://bundled-tracker.test/collect','ping'],['https://a.mine.test/x.png','image'],['https://swap.test/x.js','script'],['https://www.google-analytics.com/analytics.js','script'],
    ['https://a.bundled-ad.test/x.png','image']]) request({url,type,method:'GET'});
  const r=await msg('read'), by=key=>Array.from(r.rows.find(x=>x.key===key).by,({kind,list,filter})=>[kind,list,filter]);
  assert.deepEqual(by('svc.test|script'),[['mine','My filters','||svc.test/lib-$script'],['mine','My filters','/widget-*.js$third-party']]);
  assert.equal(r.rows.find(x=>x.key==='svc.test|script').count,3);
  assert.deepEqual(by('bundled-tracker.test|ping'),[['privacy','EasyPrivacy','||bundled-tracker.test^']]);
  assert.deepEqual(by('a.bundled-ad.test|image'),[['ads','EasyList','||bundled-ad.test^']]);
  assert.deepEqual(by('a.mine.test|image'),[['mine','Your blocked domains','mine.test']]);
  assert.deepEqual(by('swap.test|script'),[['substitute','My filters','||swap.test/x.js$script,redirect=noopjs']]);
  assert.deepEqual(by('www.google-analytics.com|script'),[['standin','Fari Guard’s ad domains','google-analytics.com']]);
  assert.ok(!/secret|widget-7|collect/.test(JSON.stringify(r)),'no address or query string');
  // The list can change while the page is open: the row still says what blocked it then.
  await msg('rules',{custom:''});
  assert.equal((await msg('read')).rows[0].by.length,2);
  await msg('profile',{mode:'strict',types:[]});await startPage();
  request({url:'https://cdn.plain.test/x.js',type:'script'});request({url:'https://ads.linkedin.com/x.js',type:'script'});
  const strict=Array.from((await msg('read')).rows,x=>x.by[0]);
  assert.deepEqual(strict.map(b=>[b.kind,b.list]),[['profile','Strict profile'],['server','Fari Guard’s ad domains']]);
  await msg('forget');await settings({});
});
test('a trial that is undone is remembered for that tab and site, and forgotten when it is kept',async()=>{
  await startPage();request();
  const key='ads.doubleclick.net|image', tried=async()=>[...(await msg('read')).tried];
  assert.deepEqual(await tried(),[]);
  await msg('test',{key,seconds:300});assert.deepEqual(await tried(),[]);
  await msg('undo');await startPage();
  assert.deepEqual(await tried(),[key]);
  await msg('undo');assert.deepEqual(await tried(),[key]);
  request();await msg('test',{key,seconds:300});await msg('keep');
  assert.deepEqual(await tried(),[]);
  await msg('forget');request();await msg('test',{key,seconds:300});await msg('undo');
  listeners.closed(1);await startPage();
  assert.deepEqual(await tried(),[]);
});

test('the manifest asks for exactly these permissions',()=>{
  const {permissions,optional_permissions,content_security_policy}=JSON.parse(fs.readFileSync('extension/manifest.json','utf8'));
  assert.deepEqual(permissions,['<all_urls>','webRequest','webRequestBlocking','storage','dns','alarms','webNavigation']);
  assert.equal(optional_permissions,undefined);
  assert.match(content_security_policy,/^script-src 'self'; object-src 'self'; frame-ancestors 'self'$/);
});

test('a frame gets the filters for its own site, once, when hiding is on for the page',async()=>{
  const inserted=[], parents={7:{url:'https://player.test/',parentFrameId:0},8:{url:'about:srcdoc',parentFrameId:7}};
  browser.tabs.insertCSS=async(id,o)=>{inserted.push(o);};
  browser.tabs.executeScript=async()=>[['.ad-banner','.not-an-ad','.ad-banner{}*']];
  browser.webNavigation.getFrame=async({frameId})=>frameId?parents[frameId]:{url:'https://news.test/'};
  const frame=async(url,frameId=7,parentFrameId=0)=>{
    inserted.length=0;
    listeners.commit({tabId:1,frameId,parentFrameId,url});
    await new Promise(done=>setTimeout(done,5));
    return inserted.map(o=>o.code).join('\n');
  };
  const before=(await msg('filters')).custom;
  try {
    assert.ok(!(await msg('rules',{custom:'news.test##.of-page\nplayer.test##.of-frame\n@@||calm.test^$elemhide'})).error);
    await startPage();
    const other=await frame('https://player.test/embed');
    assert.ok(other.includes('.of-frame') && !other.includes('.of-page') && other.includes('.ad-banner'));
    assert.ok(inserted.every(o=>o.frameId===7 && o.cssOrigin==='user' && o.matchAboutBlank));
    assert.deepEqual([inserted.length,inserted.at(-1).code],[2,'.ad-banner{display:none!important}']);
    for(const url of ['about:blank','about:srcdoc']) assert.ok((await frame(url)).includes('.of-page'),url);
    assert.ok((await frame('about:srcdoc',9,8)).includes('.of-frame'),'inside a frame of another site');
    for(const url of ['https://calm.test/','moz-extension://test/x.html','data:text/html,x']) assert.equal(await frame(url),'',url);
    await msg('import',{block:'',allow:'',flags:{cosmetic:false}});
    assert.equal(await frame('https://player.test/'),'');
    await msg('import',{block:'',allow:'',flags:{cosmetic:true}});
    await msg('profile',{mode:'off',types:[]});
    assert.equal(await frame('https://player.test/'),'');
    await msg('forget');
  } finally {
    await msg('rules',{custom:before});
    delete browser.tabs.insertCSS;delete browser.webNavigation.getFrame;
  }
});
