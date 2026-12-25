'use strict';
// Saved data with a part missing or of another type. What is still readable
// stays in use, the rest starts from its default, and everything can be saved.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const Engine=require('../extension/engine.js');
const text=name=>fs.readFileSync('extension/'+name,'utf8');

const packaged={'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||bundled-tracker.test^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};
const scripts=['syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background'].map(name=>new vm.Script(text(name+'.js'),{filename:name+'.js'}));
const files={'public_suffix_list.dat':text('public_suffix_list.dat'),'georgian.txt':text('georgian.txt'),'light.txt':text('light.txt'),...packaged};
function start(db) {
  const asked=[], listeners={}, event=k=>({addListener:fn=>{(listeners[k]??=[]).push(fn);}});
  const browser={
    storage:{local:{get:async keys=>structuredClone(Object.fromEntries(Object.entries(db).filter(([k])=>[].concat(keys).includes(k)))),
      set:async o=>{Object.assign(db,structuredClone(o));},remove:async k=>{for(const x of [].concat(k)) delete db[x];}}},
    runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,getManifest:()=>({version:'1.0'}),onMessage:event('message'),onInstalled:event('installed'),sendMessage:async()=>{}},
    alarms:{clear:async()=>{},create:()=>{},onAlarm:event('alarm')},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'})}
  };
  const context=vm.createContext({Engine,browser,console:{log(){},warn(){},error(){}},structuredClone,setTimeout:(f,ms)=>setTimeout(f,ms>=1000?0:ms),clearTimeout,URL,
    crypto:globalThis.crypto,AbortSignal,TextDecoder,Response,fetch:async url=>{if(url.startsWith('https:')) asked.push(url);return {text:async()=>files[new URL(url).pathname.slice(1)]};}});
  for(const script of scripts) script.runInContext(context);
  const send=(action,extra={})=>listeners.message[0]({action,...extra},{id:'test',url:'moz-extension://test/settings.html'});
  const blocks=async host=>!!(await listeners.filter.at(-1)({tabId:1,type:'script',thirdParty:true,incognito:false,documentUrl:'https://news.test/',url:'https://'+host+'/x.js'})).cancel;
  const settled=async()=>{for(let i=0;i<30;i++) await new Promise(done=>setImmediate(done));};
  return {send,blocks,settled,asked,listeners};
}

const custom='||mine.test^';
const link=['! Title: Linked','||linked.test^'].join('\n');
// What 0.6.0 saves, with the lists prepared for the next start.
const good=async()=>{
  const db={config:{...structuredClone(Engine.defaults),auto:false,autoDefault:true,block:['my-block.test'],allow:['my-allow.test'],
    sites:{'news.test':{mode:'balanced',types:[],clean:false,rules:{'shop.test|script':'allow'}}},
    families:{'shop.test':{mode:'strict',types:[],clean:false}},hidden:{'news.test':['#ad']}},
  filters:{lists:{Link1:link},custom,dates:{Link1:1766000000000},off:{},links:{Link1:{url:'https://lists.test/a.txt',title:'Linked'}},over:{}},
  checks:{refused:{},over:{}},retry:{names:['EasyList'],tries:1,daily:1766000000000}};
  const s=start(db);await s.send('info');
  for(let i=0;i<200 && !db.prepared;i++) await new Promise(done=>setTimeout(done,10));
  assert.ok(db.prepared.text);return db;
};
let saved;
const copy=async()=>JSON.parse(JSON.stringify(saved??=await good()));

const wrong={null:null,string:'x',number:5,'{}':{},'[]':[],missing:undefined};
// Every wrong value in every one of these places, one at a time.
const cases=(places,values=wrong)=>places.flatMap(place=>Object.entries(values).map(([name,value])=>[place+' '+name,db=>{
  const path=place.split(' '), last=path.pop();
  const parent=path.reduce((o,k)=>o[k],db);
  if(value===undefined) delete parent[last]; else parent[last]=structuredClone(value);
}]));
const strings=a=>Array.isArray(a) && a.every(x=>typeof x==='string');

// Starts on damaged data and gives everything that doesn't work.
async function problems(damage,lost=[]) {
  const db=await copy();damage(db);
  const s=start(db), found=[];
  const works=async(label,job)=>{try {const why=await job();if(why) found.push(label+(why===true?'':': '+why));} catch(e) {found.push(label+': '+e.message);}};
  const blocked=async hosts=>{const missed=[];for(const h of hosts) if(!await s.blocks(h)) missed.push(h);return missed.join(' ');};
  await works('not blocked',()=>blocked(['bundled-ad.test','bundled-tracker.test','asvla.com','malware-site.test','mine.test','my-block.test','linked.test'].filter(h=>!lost.includes(h))));
  await works('info',async()=>{const {error,config}=await s.send('info');return error || (!strings(config.block) || !strings(config.allow)) && 'unusable domain lists' ||
    (Object.values(config.families).some(f=>!f?.mode)) && 'a family without a profile';});
  await works('lists',async()=>{
    const r=await s.send('filters');
    if(r.error) return r.error;
    if(typeof r.custom!=='string') return 'My filters is '+typeof r.custom;
    for(const name of ['EasyList','EasyPrivacy','Georgian']) if(!Array.isArray(r.enabled) || !r.enabled.includes(name)) return name+' shown as off';
    if(Object.values(r.stats).some(x=>!Array.isArray(x?.examples))) return 'counts missing';
    if(r.links.some(l=>typeof l.label!=='string' || typeof l.url!=='string')) return 'a link without a name';
  });
  await works('popup',async()=>{const r=await s.send('read',{id:1});return r.error || !Engine.modes.includes(r.mode) && 'mode '+r.mode || !Array.isArray(r.types) && 'types '+r.types;});
  await works('switch',async()=>(await s.send('flag',{key:'badge',value:false})).error || db.config.badge!==false && 'not saved');
  await works('My domains',async()=>(await s.send('domains',{block:'my-block.test\nnew-block.test',allow:'',was:{block:['my-block.test'],allow:[]}})).error || blocked(['new-block.test']));
  await works('My filters',async()=>(await s.send('rules',{custom:custom+'\n||later.test^'})).error || blocked(['later.test','bundled-ad.test']));
  await s.settled();
  return found.join(', ');
}
async function all(list,lost) {
  const found={};
  for(const [name,damage] of list) {const why=await problems(damage,lost);if(why) found[name]=why;}
  return found;
}

test('data saved by 0.6.0 works and stays as it is',async()=>{
  for(const prepared of [true,false]) {
    const db=await copy();if(!prepared) delete db.prepared;
    const before=structuredClone(db), s=start(db);
    await s.send('info');await s.settled();
    assert.deepEqual(db.config,before.config);assert.deepEqual(db.filters,before.filters);
    assert.equal(await problems(prepared?()=>{}:d=>{delete d.prepared;}),'');
  }
});
const compiled=list=>list.map(([name,damage])=>[name,db=>{damage(db);delete db.prepared;}]);
const named=['__proto__','constructor'].flatMap(name=>['sites','families','hidden'].map(key=>[key+' '+name,db=>{
  Object.defineProperty(db.config[key],name,{value:{mode:'off',types:[],rules:{}},enumerable:true,configurable:true,writable:true});}]));
const mixed=['block','allow'].map(key=>['numbers in '+key,db=>{db.config[key]=[5,null,{},'my-'+key+'.test'];}]);
// [what is damaged, the cases, hosts whose rule is lost with it]
for(const [what,list,lost] of [
  ['settings',cases(['config']),['my-block.test']],
  ['blocked domains',cases(['config block']),['my-block.test']],
  ['allowed domains',cases(['config allow'])],
  ['entries in the domain lists',mixed],
  ['site profiles',cases(['config sites','config sites news.test','config sites news.test rules','config sites news.test types','config sites news.test mode'])],
  ['shared profiles',cases(['config families','config families shop.test'])],
  ['hidden elements',cases(['config hidden','config hidden news.test'])],
  ['site names',named],
  ['default profile',cases(['config mode']).map(([name,damage])=>[name,db=>{damage(db);delete db.config.sites['news.test'];}])],
  ['switches',cases(['config malware','config cosmetic','config auto'])],
  ['filters',compiled(cases(['filters'])),['mine.test','linked.test']],
  ['My filters',compiled(cases(['filters custom'])),['mine.test']],
  ['list texts',compiled(cases(['filters lists','filters lists Link1'])),['linked.test']],
  ['the text of one list',compiled(cases(['filters lists EasyList']))],
  ['list links',compiled(cases(['filters links','filters links Link1'])),['linked.test']],
  ['the name or address of a link',compiled(cases(['filters links Link1 title','filters links Link1 url']))],
  ['list dates and switches',compiled(cases(['filters dates','filters dates Link1','filters off']))],
  ['prepared lists',cases(['prepared','prepared saved','prepared facts','prepared failures','prepared stats','prepared text'])],
  ['parts of the prepared lists',cases(['enabled','builtIn','scams'].map(k=>'prepared facts '+k).concat(['custom','dates','off','links'].map(k=>'prepared saved '+k)))
    // An empty list of lists is also what turning every list off saves.
    .filter(([name])=>name!=='prepared facts enabled []')],
  ['downloads and times',cases(['list','malware','nextUpdate','language','checks','checks refused','checks over','retry'])],
  ['the note on replaced copies',compiled(cases(['filters over']))]
]) test('damaged: '+what,async()=>assert.deepEqual(await all(list,lost),{}));

const saves=cases(['config','config block','config allow','config sites','config sites news.test','config families shop.test','config hidden','config mode','config malware','config autoDefault',
  'filters','filters custom','filters lists','filters lists Link1','filters links','filters links Link1','filters over','filters dates']);
test('damaged data that was only read stays as it is stored',async()=>{
  // Two of these are what a first version saved. The defaults join it.
  for(const [name,damage] of compiled(saves).filter(([name])=>!['config {}','config autoDefault missing'].includes(name))) {
    const db=await copy();damage(db);
    const before=structuredClone(db), s=start(db);
    await s.send('info');await s.send('read',{id:1});await s.settled();
    assert.deepEqual(db.config,before.config,name);assert.deepEqual(db.filters,before.filters,name);
  }
});
test('My filters that can’t be read come back from the prepared lists, or stay stored until new ones are written',async()=>{
  for(const custom of [null,5,['||old.test^'],{0:'||old.test^'}]) {
    const db=await copy();db.filters.custom=custom;db.prepared.version='another version';
    assert.equal((await start(db).send('filters')).custom,'||mine.test^');
    delete db.prepared;
    const s=start(db);
    assert.equal((await s.send('filters')).custom,'');
    await s.send('drop',{name:'EasyPrivacy'});
    assert.deepEqual(db.filters.custom,custom??'','switching a list keeps the text');assert.equal(db.filters.off.EasyPrivacy,true);
    await s.settled();const next=start(db);
    await next.send('enable',{name:'EasyPrivacy'});
    assert.deepEqual(db.filters.custom,custom??'','also after a restart');
    assert.equal((await next.send('rules',{custom:'||new.test^',was:''})).error,undefined);
    assert.equal(db.filters.custom,'||new.test^');
  }
});
test('a list added by link keeps protecting without its entry',async()=>{
  const db=await copy();db.filters.links=null;delete db.prepared;
  const s=start(db);
  assert.equal(await s.blocks('linked.test'),true);
  assert.equal((await s.send('filters')).links.map(l=>[l.name,l.label,l.url].join()).join(),'Link1,Linked,');
  assert.match((await s.send('fetchList',{name:'Link1'})).error,/full link/);
  assert.equal((await s.send('removeLink',{name:'Link1'})).error,undefined);
  assert.equal(await s.blocks('linked.test'),false);
});
test('a damaged note about the next try means a full check, and the next one a day later at most',async()=>{
  const usual=async change=>{
    const db=await copy();db.config.auto=true;change(db);
    const s=start(db);await s.send('info');
    await s.listeners.alarm[0]({name:'list'});
    assert.ok(db.nextUpdate>Date.now() && db.nextUpdate<=Date.now()+86400000,'next check '+db.nextUpdate);
    return s.asked.sort();
  };
  const all=await usual(db=>{delete db.retry;});
  assert.equal(all.length,6);
  for(const [name,damage] of cases(['retry','retry names'])) assert.deepEqual(await usual(db=>{db.retry={names:['EasyList'],tries:1,daily:Date.now()+3600000};damage(db);}),all,name);
  for(const [name,damage] of cases(['retry tries','retry daily'],{...wrong,'far ahead':1e17})) await usual(db=>{db.retry={names:['EasyList'],tries:1,daily:Date.now()+3600000};damage(db);});
});
