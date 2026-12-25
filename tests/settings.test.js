// Findings from the 0.4.1 review: one Settings tab must not undo another's
// choices, and settings that can't be read must not be overwritten.
const test=require('node:test');
const assert=require('node:assert/strict');
const typed=require('./shared/typed.js');
const fs=require('node:fs');
const vm=require('node:vm');
const engine=require('../extension/engine.js');

const builtIn={'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||bundled-tracker.test^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};
function start({db={},broken={read:false,write:false}}={}) {
  const listeners={},alarms=[],downloads=[],told=[];
  const event=k=>({addListener:fn=>listeners[k]=fn});
  const browser={
    storage:{local:{
      get:async()=>{if(broken.read) throw Error('storage broken');return structuredClone(db);},
      set:async o=>{if(broken.write) throw Error('disk full');Object.assign(db,structuredClone(o));},
      remove:async()=>{}}},
    runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,onMessage:event('message'),sendMessage:async m=>{told.push(m.changed);}},
    alarms:{clear:async()=>{},create:name=>alarms.push(name),onAlarm:event('alarm')},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'})}
  };
  const context=vm.createContext({Engine:engine,browser,console:{...console,error(){},warn(){}},structuredClone,setTimeout,clearTimeout,URL,
    crypto:globalThis.crypto,AbortSignal,TextDecoder,
    fetch:async url=>{
      const u=new URL(url);
      if(u.protocol!=='moz-extension:') {downloads.push(url);throw Error('offline');}
      const path=u.pathname.slice(1);
      return {text:async()=>builtIn[path]??fs.readFileSync('extension/'+path,'utf8')};
    }});
  for(const name of ['syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background'])
    vm.runInContext(fs.readFileSync('extension/'+name+'.js','utf8'),context);
  const send=(action,extra={})=>listeners.message({action,...extra},{id:'test',url:'moz-extension://test/settings.html'});
  const blocks=host=>!!listeners.filter({tabId:1,url:'https://'+host+'/x.js',type:'script',thirdParty:true,documentUrl:'https://news.test/'})?.cancel;
  return {db,broken,listeners,alarms,downloads,told,send,blocks};
}
const list=x=>[...x];

test('saving domains from an older tab leaves every switch alone, in both orders',async()=>{
  const s=start(), old=(await s.send('info')).config;
  await s.send('flag',{key:'auto',value:false});
  await s.send('flag',{key:'malware',value:false});
  // The older tab still shows both switches on and saves its domain list.
  let r=await s.send('domains',{block:'ads.test',allow:'',was:{block:list(old.block),allow:list(old.allow)}});
  assert.ok(!r.error,r.error);
  assert.equal(s.db.config.auto,false);assert.equal(s.db.config.malware,false);
  assert.deepEqual(list(s.db.config.block),['ads.test']);
  // The other way round: a switch saved after the domains keeps the domains.
  r=await s.send('flag',{key:'malware',value:true});
  assert.equal(r.config.malware,true);assert.deepEqual(list(s.db.config.block),['ads.test']);
  assert.ok(s.told.includes('config'),'other Settings tabs hear about it');
});

test('Block and Allow take links, *.names and names in any script, and say which line is wrong',()=>typed.judge(assert,start().send));

test('two tabs editing the domain lists keep both sets of edits',async()=>{
  const s=start();
  await s.send('domains',{block:'a.test\nb.test',allow:'ok.test',was:{block:[],allow:[]}});
  const was={block:['a.test','b.test'],allow:['ok.test']};
  // One tab adds c and removes a; the other, opened before, adds d.
  await s.send('domains',{block:'b.test\nc.test',allow:'ok.test',was});
  await s.send('domains',{block:'a.test\nb.test\nd.test',allow:'',was});
  assert.deepEqual(list(s.db.config.block),['b.test','c.test','d.test']);
  assert.deepEqual(list(s.db.config.allow),[]);
  const clash=await s.send('domains',{block:'a.test\nb.test',allow:'ok.test\nc.test',was});
  assert.match(clash.error,/both lists/);
  assert.deepEqual(list(s.db.config.block),['b.test','c.test','d.test'],'nothing was saved');
});

test('a settings file changes only the switches it names',async()=>{
  const s=start();
  await s.send('flag',{key:'auto',value:false});await s.send('flag',{key:'documents',value:true});
  const r=await s.send('import',{block:'x.test',allow:'',flags:{fonts:true,sites:true,badge:'yes'}});
  assert.ok(!r.error,r.error);
  assert.equal(s.db.config.fonts,true);assert.equal(s.db.config.auto,false);assert.equal(s.db.config.documents,true);
  assert.equal(s.db.config.badge,true);assert.equal(Object.keys(s.db.config.sites).length,0);
});

test('saving My filters keeps the Georgian switch and never replaces another tab’s text unasked',async()=>{
  const s=start();
  await s.send('drop',{name:'Georgian'});
  let r=await s.send('rules',{custom:'||one.test^',was:''});
  assert.ok(!r.enabled.includes('Georgian'));assert.equal(s.db.filters.off.Georgian,true);
  r=await s.send('rules',{custom:'||two.test^',was:''});
  assert.equal(r.conflict,true);assert.equal(r.custom,'||one.test^');
  assert.equal(s.db.filters.custom,'||one.test^');assert.ok(s.blocks('one.test'));assert.ok(!s.blocks('two.test'));
  // Having seen the other text, the person can replace it.
  r=await s.send('rules',{custom:'||two.test^',was:'||one.test^'});
  assert.ok(!r.conflict && !r.error);assert.equal(s.db.filters.custom,'||two.test^');
});

test('settings that can’t be read are never overwritten, updated or scheduled',async()=>{
  const saved={config:{mode:'balanced',auto:false,autoDefault:true,block:['mine.test'],allow:[],fonts:false},
    filters:{lists:{},custom:'||personal.test^',ge:false,geDefault:true,dates:{},off:{}}};
  const db=structuredClone(saved), broken={read:true,write:false};
  const s=start({db,broken});
  let r=await s.send('info');
  assert.equal(r.recovery,true);
  assert.ok(s.blocks('bundled-ad.test'),'built-in lists protect meanwhile');
  assert.deepEqual(s.alarms.filter(a=>a==='list'),[],'no daily check is scheduled');
  for(const [action,extra] of [['flag',{key:'fonts',value:true}],['domains',{block:'',allow:''}],['import',{block:'',allow:'',flags:{}}],
    ['rules',{custom:''}],['enable',{name:'Georgian'}],['update',{}],['rollback',{}],['refreshLists',{}],['forget',{site:'news.test'}]]) {
    r=await s.send(action,extra);
    assert.match(r.error||'',/can’t read its saved settings/,action);
  }
  await s.listeners.alarm({name:'list'});
  assert.deepEqual(s.downloads,[]);assert.deepEqual(db,saved);
  // Storage works again: the next request reads the real settings.
  broken.read=false;
  r=await s.send('info');
  assert.equal(r.recovery,false);assert.equal(r.config.auto,false);
  assert.ok(s.blocks('mine.test'));assert.ok(s.blocks('personal.test'));
  assert.deepEqual(s.told,['config','filters']);
  r=await s.send('flag',{key:'fonts',value:true});
  assert.ok(!r.error,r.error);
  assert.deepEqual(list(db.config.block),['mine.test']);assert.equal(db.filters.custom,'||personal.test^');
});

test('a fresh install isn’t mistaken for unreadable settings',async()=>{
  const s=start(), r=await s.send('info');
  assert.equal(r.recovery,false);assert.equal(r.config.auto,true);
  assert.ok(s.alarms.includes('list'));
});
