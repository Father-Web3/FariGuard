const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const listeners={},db={};
const event=k=>({addListener:fn=>listeners[k]=fn});
const browser={
  storage:{local:{get:async()=>db,set:async o=>Object.assign(db,o)}},
  runtime:{getURL:p=>'moz-extension://test/'+p,onMessage:event('message')},
  alarms:{clear:async()=>{},onAlarm:event('alarm')},
  browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
  webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
  webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
  tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'})}
};
const engine=require('../extension/engine.js');
const context=vm.createContext({Engine:engine,browser,console,structuredClone,setTimeout,clearTimeout,URL,
  fetch:async url=>({text:async()=>fs.readFileSync('extension/'+new URL(url).pathname.slice(1),'utf8')})});
for (const name of ['syntax','layout','rules','dns','feeds','background']) vm.runInContext(fs.readFileSync('extension/'+name+'.js','utf8'),context);
const msg=(action,extra={})=>listeners.message({id:1,site:'news.test',action,...extra},{url:'moz-extension://test/popup.html'});
const request=(extra={})=>listeners.filter({tabId:1,url:'https://ads.doubleclick.net/pixel',type:'image',thirdParty:true,...extra});
test('startup, per-tab protection, repair, persistence and reset',async()=>{
  await request({url:'https://news.test/',type:'main_frame'});
  assert.ok(request().cancel);
  assert.equal(request({incognito:true}).cancel,undefined);
  const p=await msg('read'); assert.ok(!p.error,p.error); assert.equal(p.blocked,1);
  assert.ok((await msg('test',{key:p.rows[0].key,seconds:30})).ok);
  assert.equal(request().cancel,undefined);
  assert.ok(request({type:'script'}).cancel);
  assert.ok(request({tabId:2,documentUrl:'https://news.test/'}).cancel);
  await msg('keep');assert.equal(request().cancel,undefined);
  await msg('forget');assert.ok(request().cancel);
  await msg('profile',{mode:'off',types:[]});assert.equal(request().cancel,undefined);
  await msg('profile',{mode:'strict',types:[]});
  assert.ok(request({url:'https://cdn.test/',type:'script'}).cancel);
  assert.equal((await msg('read')).mode,'strict');
  listeners.closed(1);
  assert.equal((await msg('read')).blocked,0);
});
test('a content script cannot change global settings',async()=>{
  const r=await listeners.message({action:'settings',block:'bad.test',allow:''},
    {url:'https://news.test/',tab:{id:1},frameId:0});
  assert.equal(r,undefined);assert.deepEqual(db.config.block,[]);
});
const settings=extra=>msg('settings',{block:'',allow:'',cosmetic:true,popups:true,...extra});
const startPage=()=>request({url:'https://news.test/',type:'main_frame',method:'GET',requestId:'init'});
test('extra rules affect resources, exceptions and page cosmetics through the browser interface',async()=>{
  await msg('forget');await settings({});await startPage();
  const r=await msg('rules',{custom:'||cdn.test/promo.js$script\nnews.test##.paid\nnews.test#@#.ad-banner'});
  assert.equal(r.stats.Personal.network,1);
  assert.ok(request({url:'https://cdn.test/promo.js',type:'script'}).cancel);
  const s=await listeners.message({action:'styles'},{frameId:0,url:'https://news.test/',tab:{id:1}});
  assert.ok(s.extra.hide.includes('.paid') && s.extra.show.includes('.ad-banner'));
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
