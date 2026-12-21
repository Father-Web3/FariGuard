// The service worker against a small stand-in for Chrome's rules and storage:
// what the toolbar says matches the rules, a failed save leaves nothing
// behind, and settings that can't be read are never overwritten.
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

// One browser profile. start() runs a worker on it; starting again is what
// happens after Chrome stops an idle worker.
function profile() {
  const p={db:{},dynamic:new Map(),session:new Map(),rulesets:new Set(['core','easylist','easyprivacy','georgian','hagezi','malware']),
    url:'https://news.test/',alarms:[],downloads:[],failRead:()=>false,failWrite:()=>false,writes:[]};
  p.start=()=>{
    const listeners={};
    const event=name=>({addListener:fn=>{listeners[name]=fn;}});
    const update=map=>async({removeRuleIds=[],addRules=[]})=>{
      const next=new Map(map);
      for(const id of removeRuleIds) next.delete(id);
      for(const r of addRules) {if(next.has(r.id)) throw Error('Rule id '+r.id+' is not unique');next.set(r.id,structuredClone(r));}
      map.clear();for(const [k,v] of next) map.set(k,v);
    };
    const chrome={
      runtime:{id:'ext',dynamicId:'dyn',getURL:f=>'chrome-extension://ext/'+f,onMessage:event('message'),onInstalled:event('installed'),
        onStartup:event('startup'),sendMessage:async()=>{}},
      storage:{local:{
        get:async()=>{if(p.failRead()) throw Error('storage broken');return structuredClone(p.db);},
        set:async o=>{const keys=Object.keys(o).join();p.writes.push(keys);if(p.failWrite(keys,p.writes.length)) throw Error('disk full');Object.assign(p.db,structuredClone(o));},
        remove:async()=>{}},
        session:{get:async()=>({}),set:async()=>{}}},
      declarativeNetRequest:{updateDynamicRules:update(p.dynamic),updateSessionRules:update(p.session),
        getDynamicRules:async()=>[...p.dynamic.values()],getEnabledRulesets:async()=>[...p.rulesets],
        updateEnabledRulesets:async({enableRulesetIds,disableRulesetIds})=>{for(const x of enableRulesetIds) p.rulesets.add(x);for(const x of disableRulesetIds) p.rulesets.delete(x);},
        isRegexSupported:async()=>({isSupported:true})},
      alarms:{clear:async()=>{},create:name=>{p.alarms.push(name);},onAlarm:event('alarm')},
      action:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
      webRequest:{onErrorOccurred:event('error'),onBeforeRedirect:event('redirect')},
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
    return {send,read,set,settled,listeners};
  };
  return p;
}
const covers=(names,host)=>names.some(n=>host===n || host.endsWith('.'+n));
// Whether Chrome's own rules switch everything off for a page on this host.
const offInChrome=(p,host)=>[...p.dynamic.values()].some(r=>r.action.type==='allowAllRequests' &&
  covers(r.condition.requestDomains,host) && !covers(r.condition.excludedRequestDomains||[],host));
const blocksPersonal=(p,host)=>[...p.dynamic.values()].some(r=>r.id>=100000 && r.action.type==='block' && r.condition.requestDomains?.includes(host));
const snapshot=p=>JSON.stringify([...p.dynamic.values()].map(({id,...r})=>JSON.stringify(r)).sort());

test('the toolbar and Chrome’s rules agree on every inherited profile',async()=>{
  const p=profile(), w=p.start();
  const agree=async(url,mode,from)=>{
    const r=await w.read(url), host=new URL(url).hostname;
    assert.equal(r.mode,mode,host);assert.equal(r.from,from,host);
    assert.equal(offInChrome(p,host),mode==='off','rules for '+host);
  };
  assert.ok((await w.set('https://news.test/',{mode:'off'})).ok);
  await agree('https://news.test/','off','news.test');
  await agree('https://sub.news.test/','off','news.test');
  await agree('https://a.sub.news.test/','off','news.test');
  await agree('https://other.test/','balanced','');
  await agree('https://fakenews.test/','balanced','');
  // A subdomain with its own profile keeps it, for everything below it too.
  assert.ok((await w.set('https://sub.news.test/',{mode:'balanced'})).ok);
  await agree('https://sub.news.test/','balanced','sub.news.test');
  await agree('https://a.sub.news.test/','balanced','sub.news.test');
  await agree('https://www.news.test/','off','news.test');
  // Off inside a stricter domain, and a one-word host.
  assert.ok((await w.set('https://www.shop.co.uk/',{mode:'strict',family:true})).ok);
  assert.ok((await w.set('https://pay.shop.co.uk/',{mode:'off'})).ok);
  await agree('https://shop.co.uk/','strict','shop.co.uk');
  await agree('https://pay.shop.co.uk/','off','pay.shop.co.uk');
  await agree('https://www.shop.co.uk/','strict','shop.co.uk');
  assert.ok((await w.set('http://localhost/',{mode:'off'})).ok);
  await agree('http://localhost/','off','localhost');
  await agree('http://127.0.0.1/','balanced','');
});

test('a shared profile takes over one saved on the domain itself',async()=>{
  const p=profile(), w=p.start();
  await w.set('https://shop.co.uk/',{mode:'off'});
  await w.set('https://www.shop.co.uk/',{mode:'balanced',family:true});
  assert.equal((await w.read('https://www.shop.co.uk/')).mode,'balanced');
  assert.equal(offInChrome(p,'www.shop.co.uk'),false);
});

test('an address the browser would widen to a whole suffix gets no profile',async()=>{
  const p=profile(), w=p.start();
  assert.equal((await w.read('http://dev/')).fixed,true);
  const r=await w.set('http://dev/',{mode:'off'});
  assert.match(r.error,/can’t keep separate settings/);
  assert.equal(offInChrome(p,'site.dev'),false);
});

test('a save that fails at any step leaves the settings and rules from before, also after a restart',async()=>{
  for(const [action,extra,key] of [['rules',{custom:'||new-block.test^'},'filters'],['flag',{key:'fonts',value:true},'config']]) {
    // How many writes the change takes when all goes well.
    const clean=profile(), cw=clean.start();
    await cw.send('rules',{custom:'||old-block.test^'});
    const from=clean.writes.length;
    assert.ok(!(await cw.send(action,extra)).error);
    const steps=clean.writes.length-from;
    assert.ok(steps>=3,'rule record, new record, settings');
    for(let step=1;step<=steps;step++) for(const lasting of [false,true]) {
      const label=action+' fails at write '+step+' of '+steps+(lasting?' and storage stays full':'');
      const p=profile(), w=p.start();
      await w.send('rules',{custom:'||old-block.test^'});
      const before=snapshot(p), stored=structuredClone(p.db[key]), first=p.writes.length+step;
      p.failWrite=(_,n)=>lasting?n>=first:n===first;
      const r=await w.send(action,extra);
      // listStats and the alarm time come after the change is safely saved.
      if(p.writes[first-1]==='listStats' || p.writes[first-1]==='nextUpdate') {assert.ok(!r.error,label);continue;}
      assert.match(r.error||'',/disk full/,label);
      await w.settled();
      assert.equal(snapshot(p),before,label+': rules');
      assert.deepEqual(p.db[key],stored,label+': saved '+key);
      assert.ok(blocksPersonal(p,'old-block.test'),label);assert.ok(!blocksPersonal(p,'new-block.test'),label);
      // A new worker, with storage working again, agrees.
      p.failWrite=()=>false;
      const again=p.start();
      await again.send('info');await again.settled();
      assert.equal(snapshot(p),before,label+': after a restart');
      // And the same change then works.
      assert.ok(!(await again.send(action,extra)).error,label);
      await again.settled();
      assert.notEqual(snapshot(p),before,label+': applied in the end');
    }
  }
});

test('rules missing from Chrome are put back even when the record says they are there',async()=>{
  const p=profile(), w=p.start();
  await w.send('rules',{custom:'||old-block.test^'});
  for(const id of [...p.dynamic.keys()]) if(id>=100000) p.dynamic.delete(id);
  const again=p.start();
  await again.send('info');await again.settled();
  assert.ok(blocksPersonal(p,'old-block.test'));
});

test('unreadable settings keep Chrome’s rules, save nothing and come back',async()=>{
  const p=profile(), w=p.start();
  await w.send('flag',{key:'auto',value:false});
  await w.send('domains',{block:'mine.test',allow:'',was:{block:[],allow:[]}});
  await w.send('rules',{custom:'||personal.test^'});
  const rules=snapshot(p), stored=structuredClone(p.db);
  p.alarms.length=0;p.failRead=()=>true;
  const broken=p.start();
  let r=await broken.send('info');
  await broken.settled();
  assert.equal(r.recovery,true);
  for(const [action,extra] of [['flag',{key:'fonts',value:true}],['domains',{block:'',allow:''}],['rules',{custom:''}],
    ['georgian',{ge:false}],['update',{}],['rollback',{}],['refreshLists',{}]])
    assert.match((await broken.send(action,extra)).error||'',/can’t read its saved settings/,action);
  await broken.listeners.alarm({name:'list'});await broken.settled();
  assert.deepEqual(p.downloads,[]);assert.ok(!p.alarms.includes('list'));assert.ok(p.alarms.includes('recover'));
  assert.deepEqual(p.db,stored);assert.equal(snapshot(p),rules,'Chrome keeps the rules it had');
  // The retry alarm finds storage working.
  p.failRead=()=>false;
  await broken.listeners.alarm({name:'recover'});await broken.settled();
  r=await broken.send('info');
  assert.equal(r.recovery,false);assert.equal(r.config.auto,false);assert.deepEqual(r.config.block,['mine.test']);
  assert.equal(snapshot(p),rules);
});

test('an older Settings tab can’t undo a newer choice',async()=>{
  const p=profile(), w=p.start();
  await w.send('flag',{key:'auto',value:false});await w.send('flag',{key:'malware',value:false});await w.send('georgian',{ge:false});
  let r=await w.send('domains',{block:'ads.test',allow:'',was:{block:[],allow:[]}});
  assert.equal(r.config.auto,false);assert.equal(r.config.malware,false);
  r=await w.send('rules',{custom:'||one.test^',was:''});
  assert.equal(r.ge,false);
  r=await w.send('rules',{custom:'||two.test^',was:''});
  assert.equal(r.conflict,true);assert.equal(r.custom,'||one.test^');assert.equal(p.db.filters.custom,'||one.test^');
  // The other order, with edits in both tabs.
  await w.send('domains',{block:'ads.test\nx.test',allow:'',was:{block:['ads.test'],allow:[]}});
  r=await w.send('domains',{block:'y.test',allow:'',was:{block:['ads.test'],allow:[]}});
  assert.deepEqual(r.config.block,['x.test','y.test']);
});

test('list counts go away with their list, and the rule budget follows settings',async()=>{
  const p=profile(), w=p.start();
  let r=await w.send('rules',{custom:'||a.test^\n||b.test/x'});
  assert.equal(r.stats.Personal.network,2);
  const used=(await w.send('info')).rules.used;
  r=await w.send('domains',{block:'mine.test',allow:'',was:{block:[],allow:[]}});
  assert.equal(r.rules.used,used+1);
  r=await w.send('rules',{custom:''});
  assert.equal(r.stats.Personal,undefined);
  assert.equal(p.db.listStats.Personal,undefined);
});
