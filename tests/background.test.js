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
  webRequest:{onBeforeRequest:event('filter')},
  webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
  tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'})}
};
const engine=require('../extension/engine.js');
const context=vm.createContext({Engine:engine,browser,console,structuredClone,setTimeout,clearTimeout,
  fetch:async()=>({text:async()=>fs.readFileSync('extension/light.txt','utf8')})});
vm.runInContext(fs.readFileSync('extension/background.js','utf8'),context);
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
