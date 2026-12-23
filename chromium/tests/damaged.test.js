'use strict';
// Saved data with a part missing or of another type. What is still readable
// stays in use, the rest starts from its default, and everything can be saved.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=path.join(__dirname,'..','src');
const text=name=>fs.readFileSync(path.join(src,name),'utf8');

const packaged={'light.txt':'# Title: HaGeZi\'s Multi LIGHT\n# Version: 2026.1219.1\nhagezi-ad.test\n',
  'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||bundled-tracker.test^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};

// Chrome's storage returns the keys of every object in alphabetical order.
const stored=v=>Array.isArray(v)?v.map(stored):v && typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stored(v[k])])):v;

// One browser profile. start() runs a worker on it; starting again is what
// happens after Chrome stops an idle worker. quit() closes the browser, which
// clears storage.session and the session rules.
function profile() {
  const p={db:{},kept:{},files:[],reads:[],calls:[],dynamic:new Map(),session:new Map(),rulesets:new Set(['core','easylist','easyprivacy','georgian','hagezi','malware']),
    url:'https://news.test/',alarms:[],downloads:[],failRead:()=>false,failWrite:()=>false,writes:[]};
  p.quit=()=>{p.kept={};p.session.clear();};
  p.start=()=>{
    const listeners={};p.files=[];p.reads=[];p.calls=[];
    const event=name=>({addListener:fn=>{listeners[name]=fn;}});
    const update=map=>async({removeRuleIds=[],addRules=[]})=>{
      const next=new Map(map);
      for(const id of removeRuleIds) next.delete(id);
      for(const r of addRules) {if(next.has(r.id)) throw Error('Rule id '+r.id+' is not unique');next.set(r.id,structuredClone(r));}
      map.clear();for(const [k,v] of next) map.set(k,v);
    };
    const chrome={
      runtime:{id:'ext',dynamicId:'dyn',getManifest:()=>({version:p.version||'1.0'}),getURL:f=>'chrome-extension://ext/'+f,onMessage:event('message'),onInstalled:event('installed'),
        onStartup:event('startup'),sendMessage:async()=>{}},
      storage:{local:{
        get:async keys=>{
          if(p.failRead(keys)) throw Error('storage broken');
          p.reads.push(...[].concat(keys));
          return structuredClone(Object.fromEntries(Object.entries(p.db).filter(([k])=>[].concat(keys).includes(k))));
        },
        set:async o=>{const keys=Object.keys(o).join();p.writes.push(keys);if(p.hold?.(keys)) return new Promise(()=>{});if(p.failWrite(keys,p.writes.length)) throw Error('disk full');Object.assign(p.db,stored(structuredClone(o)));},
        remove:async keys=>{for(const k of [].concat(keys)) delete p.db[k];}},
        session:{get:async()=>structuredClone(p.kept),set:async o=>{Object.assign(p.kept,stored(structuredClone(o)));},
          remove:async k=>{delete p.kept[k];}}},
      declarativeNetRequest:{updateDynamicRules:async change=>{p.calls.push('dynamic');await p.slow?.();if(p.refuse?.()) throw Error('refused');return update(p.dynamic)(change);},
        updateSessionRules:update(p.session),
        getDynamicRules:async()=>{p.calls.push('read');return [...p.dynamic.values()];},getEnabledRulesets:async()=>[...p.rulesets],
        updateEnabledRulesets:async({enableRulesetIds,disableRulesetIds})=>{for(const x of enableRulesetIds) p.rulesets.add(x);for(const x of disableRulesetIds) p.rulesets.delete(x);},
        isRegexSupported:async()=>({isSupported:true})},
      alarms:{clear:async()=>{},create:name=>{p.alarms.push(name);},onAlarm:event('alarm')},
      action:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
      webRequest:{onErrorOccurred:event('error'),onBeforeRedirect:event('redirect'),onBeforeRequest:event('request'),onResponseStarted:event('response')},
      webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new'),onBeforeNavigate:event('before')},
      tabs:{onCreated:event('created'),onRemoved:event('closed'),get:async id=>({id,active:true,url:p.url})},
      scripting:{insertCSS:async()=>{}}
    };
    const context=vm.createContext({chrome,console:{...console,error(){},warn(){}},structuredClone,setTimeout,clearTimeout,URL,TextEncoder,TextDecoder,atob,
      crypto:globalThis.crypto,AbortSignal,
      fetch:async url=>{
        const u=new URL(url);
        if(u.protocol!=='chrome-extension:') {p.downloads.push(url);throw Error('offline');}
        const name=u.pathname.slice(1);
        p.files.push(name);
        if(!(name in packaged) && !fs.existsSync(path.join(src,name))) throw Error('missing');
        return {text:async()=>packaged[name]??text(name)};
      }});
    context.importScripts=(...files)=>{for(const f of files) vm.runInContext(text(f),context);};
    vm.runInContext(text('background.js'),context);
    const send=(action,extra={})=>new Promise(done=>{
      const later=listeners.message({action,...extra},{id:'ext',url:'chrome-extension://ext/settings.html'},r=>done(r&&structuredClone(r)));
      if(!later) done(undefined);
    });
    // Rules follow a message or startup; a no-op list save waits for them.
    const settled=async()=>{for(let i=0;i<20;i++) await new Promise(done=>setImmediate(done));};
    // Each address gets a tab of its own.
    const visit=(action,url,extra)=>{
      p.url=url;p.tabs??=new Map();
      const site=new URL(url).hostname;
      if(!p.tabs.has(site)) p.tabs.set(site,p.tabs.size+1);
      return send(action,{id:p.tabs.get(site),site,...extra});
    };
    const read=url=>visit('read',url);
    const set=(url,extra)=>visit('profile',url,{types:[],clean:false,family:false,...extra});
    return {send,read,set,visit,settled,listeners};
  };
  return p;
}
const Engine=require('../src/engine.js');
const custom='||mine.test^';
const link=['! Title: Linked','||linked.test^'].join('\n');
// What 0.6.0 saves, and Chrome's rules with it.
async function good() {
  const p=profile();
  p.db={config:{...structuredClone(Engine.defaults),auto:false,autoDefault:true,block:['my-block.test'],allow:['my-allow.test'],
    sites:{'news.test':{mode:'balanced',types:[],clean:false,rules:{'shop.test|script':'allow'}}},
    families:{'shop.test':{mode:'strict',types:[],clean:false}},hidden:{'news.test':['#ad']}},
  filters:{lists:{Link1:link},custom,dates:{Link1:1766000000000},off:{},links:{Link1:{url:'https://lists.test/a.txt',title:'Linked'}},over:{}},
  checks:{refused:{},over:{}},retry:{names:['EasyList'],tries:1,daily:1766000000000}};
  const w=p.start();await w.send('info');await w.read('https://news.test/');
  for(let i=0;i<200 && !(p.db.wake && p.db.prepared && p.db.dnr?.slots?.Link1 && p.kept.settled);i++) await new Promise(done=>setTimeout(done,10));
  assert.ok(p.db.wake.saved && p.db.prepared.text && p.kept.settled);return p;
}
let saved;
async function copy() {
  saved??=await good();
  const p=profile();
  p.db=JSON.parse(JSON.stringify(saved.db));p.kept=JSON.parse(JSON.stringify(saved.kept));
  p.dynamic=new Map(structuredClone([...saved.dynamic]));p.rulesets=new Set(saved.rulesets);
  return p;
}

const wrong={null:null,string:'x',number:5,'{}':{},'[]':[],missing:undefined};
// Every wrong value in every one of these places, one at a time.
const cases=(places,values=wrong)=>places.flatMap(place=>Object.entries(values).map(([name,value])=>[place+' '+name,db=>{
  const path=place.split(' '), last=path.pop();
  const parent=path.reduce((o,k)=>o[k],db);
  if(value===undefined) delete parent[last]; else parent[last]=structuredClone(value);
}]));
const strings=a=>Array.isArray(a) && a.every(x=>typeof x==='string');

const applies=(p,host)=>[...p.dynamic.values(),...p.session.values()].some(r=>r.action.type==='block' && (r.condition.requestDomains?.includes(host) || r.condition.urlFilter==='||'+host+'^'));
// Starts the browser on damaged data and gives everything that doesn't work.
// waking: only the worker starts again, which also reads storage.session.
async function problems(damage,lost=[],waking=false) {
  const p=await copy();if(!waking) p.quit();
  damage(waking?p.kept:p.db);
  const w=p.start(), found=[];
  const works=async(label,job)=>{try {const why=await job();if(why) found.push(label+(why===true?'':': '+why));} catch(e) {found.push(label+': '+e.message);}};
  const missed=hosts=>hosts.filter(h=>!lost.includes(h) && !applies(p,h)).join(' ');
  await works('info',async()=>{const {error,config,recovery}=await w.send('info');return error || recovery && 'settings unreadable' || (!strings(config.block) || !strings(config.allow)) && 'unusable domain lists' ||
    (Object.values(config.families).some(f=>!f?.mode)) && 'a family without a profile';});
  await w.settled();
  await works('lists off',()=>['easylist','easyprivacy','georgian','hagezi','malware'].filter(x=>!p.rulesets.has(x)).join(' '));
  await works('not blocked',()=>missed(['mine.test','my-block.test','linked.test']));
  await works('no malware warning',()=>![...p.dynamic.values()].some(r=>r.action.redirect?.regexSubstitution));
  await works('lists',async()=>{
    const r=await w.send('filters');
    if(r.error) return r.error;
    if(typeof r.custom!=='string') return 'My filters is '+typeof r.custom;
    for(const name of ['EasyList','EasyPrivacy','Georgian']) if(!Array.isArray(r.enabled) || !r.enabled.includes(name)) return name+' shown as off';
    if(Object.values(r.stats).some(x=>!Array.isArray(x?.examples))) return 'counts missing';
    if(r.links.some(l=>typeof l.label!=='string' || typeof l.url!=='string')) return 'a link without a name';
  });
  await works('popup',async()=>{const r=await w.read('https://news.test/');return r.error || !Engine.modes.includes(r.mode) && 'mode '+r.mode || !Array.isArray(r.types) && 'types '+r.types;});
  await works('switch',async()=>(await w.send('flag',{key:'badge',value:false})).error || p.db.config.badge!==false && 'not saved');
  await works('My domains',async()=>(await w.send('domains',{block:'my-block.test\nnew-block.test',allow:'',was:{block:['my-block.test'],allow:[]}})).error || missed(['new-block.test']));
  await works('My filters',async()=>{const {error}=await w.send('rules',{custom:custom+'\n||later.test^'});await w.settled();return error || missed(['later.test']);});
  return found.join(', ');
}
async function all(list,lost,waking) {
  const found={};
  for(const [name,damage] of list) {const why=await problems(damage,lost,waking);if(why) found[name]=why;}
  return found;
}

test('data saved by 0.6.0 works and stays as it is',async()=>{
  for(const record of [true,false]) {
    const p=await copy();p.quit();if(!record) delete p.db.wake;
    const before=structuredClone(p.db), w=p.start();
    await w.send('info');await w.settled();
    assert.deepEqual(p.db.config,before.config);assert.deepEqual(p.db.filters,before.filters);
    assert.equal(await problems(record?()=>{}:db=>{delete db.wake;}),'');
  }
  assert.equal(await problems(()=>{},[],true),'');
});
const compiled=list=>list.map(([name,damage])=>[name,db=>{damage(db);delete db.wake;}]);
const named=['__proto__','constructor'].flatMap(name=>['sites','families','hidden'].map(key=>[key+' '+name,db=>{
  Object.defineProperty(db.config[key],name,{value:{mode:'off',types:[],rules:{}},enumerable:true,configurable:true,writable:true});}]));
const mixed=['block','allow'].map(key=>['numbers in '+key,db=>{db.config[key]=[5,null,{},'my-'+key+'.test'];}]);
// [what is damaged, the cases, hosts whose rule is lost with it]
for(const [what,list,lost,waking] of [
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
  ['the record a start uses',cases(['wake',...['saved','facts','failures','key','ready','pack','danger','packaged','texts','filed'].map(k=>'wake '+k)])],
  ['parts of that record',cases(['enabled','builtIn','scams','stats','used'].map(k=>'wake facts '+k).concat(['custom','dates','off','links'].map(k=>'wake saved '+k)))
    // These are ordinary values: every list off, and My filters with an x.
    .filter(([name])=>!['wake facts enabled []','wake facts used []','wake saved custom string'].includes(name))],
  ['prepared lists',cases(['prepared','prepared key','prepared text'])],
  ['the record of Chrome’s rules',cases(['dnr','dnr slots','dnr slots Link1','dnr slots Link1 slot','dnr slots Link1 size','dnr zero','dnr zeroCount','dnr zeroLive'])],
  ['downloads and times',cases(['list','malware','nextUpdate','language','listStats','checks','checks refused','checks over','retry'])],
  ['the note on replaced copies',compiled(cases(['filters over']))],
  ['what is kept until the browser closes',cases(['tabs','tests','passes','markers','privacy','settled','tried','targets','nextRule','settled info','settled use']).concat([
    ['a tab without rows',kept=>{kept.tabs=[[1,{site:'news.test',docId:'',blocked:0,cleaned:0,popups:0}]];}],['a tab that is null',kept=>{kept.tabs=[[1,null]];}],
    ['a trial that is null',kept=>{kept.tests=[[1,null]];}],['a tried service that is null',kept=>{kept.tried=[[1,null]];}],['a blank pop-up that is null',kept=>{kept.targets=[[2,null]];}],['passes that are a number',kept=>{kept.passes=[[1,5]];}]]),[],true]
]) test('damaged: '+what,async()=>assert.deepEqual(await all(list,lost,waking),{}));

const saves=cases(['config','config block','config allow','config sites','config sites news.test','config families shop.test','config hidden','config mode','config malware','config autoDefault',
  'filters','filters custom','filters lists','filters lists Link1','filters links','filters links Link1','filters over','filters dates']);
const begin=async p=>{const w=p.start();await w.send('info');await w.settled();return w;};
test('damaged data that was only read stays as it is stored',async()=>{
  // Two of these are what a first version saved. The defaults join it.
  for(const [name,damage] of compiled(saves).filter(([name])=>!['config {}','config autoDefault missing'].includes(name))) {
    const p=await copy();p.quit();damage(p.db);
    const before=structuredClone(p.db), w=await begin(p);
    await w.read('https://news.test/');await w.settled();
    assert.deepEqual(p.db.config,before.config,name);assert.deepEqual(p.db.filters,before.filters,name);
  }
});
test('My filters that can’t be read come back from the record, or stay stored until new ones are written',async()=>{
  for(const custom of [null,5,['||old.test^'],{0:'||old.test^'}]) {
    let p=await copy();p.quit();p.db.filters.custom=custom;p.db.wake.version='another version';
    assert.equal((await (await begin(p)).send('filters')).custom,'||mine.test^');
    p=await copy();p.quit();p.db.filters.custom=custom;delete p.db.wake;
    let w=await begin(p);
    assert.equal((await w.send('filters')).custom,'');
    assert.equal((await w.send('drop',{name:'EasyPrivacy'})).error,undefined);
    assert.deepEqual(p.db.filters.custom,custom??'','switching a list keeps the text');assert.equal(p.db.filters.off.EasyPrivacy,true);
    // Another worker, and then another start of the browser.
    for(const [action,quit] of [['enable',false],['drop',true]]) {
      if(quit) p.quit();
      w=await begin(p);await w.send(action,{name:'EasyPrivacy'});
      assert.deepEqual(p.db.filters.custom,custom??'','also after a restart');
    }
    assert.equal((await w.send('rules',{custom:'||new.test^',was:''})).error,undefined);await w.settled();
    assert.ok(applies(p,'new.test'));assert.equal((await (await begin(p)).send('filters')).custom,'||new.test^');
  }
});
test('a list added by link keeps protecting without its entry',async()=>{
  const p=await copy();p.quit();p.db.filters.links=null;delete p.db.wake;
  const w=await begin(p);
  assert.ok(applies(p,'linked.test'));
  assert.equal((await w.send('filters')).links.map(l=>[l.name,l.label,l.url].join()).join(),'Link1,Linked,');
  assert.match((await w.send('fetchList',{name:'Link1'})).error,/full link/);
  assert.equal((await w.send('removeLink',{name:'Link1'})).error,undefined);await w.settled();
  assert.ok(!applies(p,'linked.test'));
});
test('a damaged note about the next try means a full check, and the next one a day later at most',async()=>{
  const usual=async change=>{
    const p=await copy();p.quit();p.db.config.auto=true;change(p.db);
    const w=await begin(p);
    await w.listeners.alarm({name:'list'});
    assert.ok(p.db.nextUpdate>Date.now() && p.db.nextUpdate<=Date.now()+86400000,'next check '+p.db.nextUpdate);
    return p.downloads.sort();
  };
  const all=await usual(db=>{delete db.retry;});
  assert.equal(all.length,6);
  for(const [name,damage] of cases(['retry','retry names'])) assert.deepEqual(await usual(db=>{db.retry={names:['EasyList'],tries:1,daily:Date.now()+3600000};damage(db);}),all,name);
  for(const [name,damage] of cases(['retry tries','retry daily'],{...wrong,'far ahead':1e17})) await usual(db=>{db.retry={names:['EasyList'],tries:1,daily:Date.now()+3600000};damage(db);});
});
test('a damaged tab leaves the other tabs and their marks alone',async()=>{
  const p=await copy(), name=p.kept.tabs[0];
  p.kept.tabs=[[7,null],[8,{site:'x.test'}],name];p.kept.passes=[[7,5]];p.kept.markers=[[7,{}],[1,'data-1-1']];
  const w=p.start();
  assert.equal((await w.read('https://news.test/')).error,undefined);
  // Not started again: the settled mark still counts.
  assert.ok(!p.calls.includes('read'));
});
