// Settings saved by an earlier version: daily updates come on once, and a
// later choice to turn them off stays.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const engine=require('../extension/engine.js');

function start(stored) {
  const listeners={},db=structuredClone(stored);
  const event=k=>({addListener:fn=>listeners[k]=fn});
  const browser={
    storage:{local:{get:async()=>db,set:async o=>Object.assign(db,o),remove:async()=>{}}},
    runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,onMessage:event('message')},
    alarms:{clear:async()=>{},create:()=>{},onAlarm:event('alarm')},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'})}
  };
  const context=vm.createContext({Engine:engine,browser,console,structuredClone,setTimeout,clearTimeout,URL,crypto:globalThis.crypto,
    fetch:async url=>({text:async()=>fs.readFileSync('extension/'+new URL(url).pathname.slice(1),'utf8')})});
  for(const name of ['syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background'])
    vm.runInContext(fs.readFileSync('extension/'+name+'.js','utf8'),context);
  const info=()=>listeners.message({action:'info'},{id:'test',url:'moz-extension://test/settings.html'});
  return {db,info};
}

test('a fresh install checks for updates daily',async()=>{
  const {info}=start({});
  assert.equal((await info()).config.auto,true);
});
test('settings from an earlier version get daily updates once',async()=>{
  const {db,info}=start({config:{auto:false,mode:'balanced'}});
  assert.equal((await info()).config.auto,true);
  assert.equal(db.config.auto,true);assert.equal(db.config.autoDefault,true);
});
test('turning daily updates off afterwards stays off',async()=>{
  const {db,info}=start({config:{auto:false,autoDefault:true,mode:'balanced'}});
  assert.equal((await info()).config.auto,false);
  assert.equal(db.config.auto,false);
});
