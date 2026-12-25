// The service worker against a small stand-in for Chrome's rules and storage:
// what the toolbar says matches the rules, a failed save leaves nothing
// behind, and settings that can't be read are never overwritten.
const test=require('node:test');
const assert=require('node:assert/strict');
const typed=require('../../tests/shared/typed.js');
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
    url:'https://news.test/',alarms:[],downloads:[],failRead:()=>false,failWrite:()=>false,writes:[],removed:[],said:[]};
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
        onStartup:event('startup'),sendMessage:async m=>{p.said.push(m.changed);}},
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
      webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new'),getFrame:async({documentId})=>p.frames?.[documentId]},
      tabs:{onCreated:event('created'),onRemoved:event('closed'),get:async id=>({id,active:true,url:p.url}),remove:async id=>{p.removed.push(id);},update:async(id,{url})=>{p.opened?.push(id+' '+url);},sendMessage:async(id,m)=>{p.told?.push([id,m.action].join());}},
      scripting:{executeScript:async()=>[{result:['.ad-banner','.not-an-ad','.ad-banner{}*']}],insertCSS:async o=>{if(p.gone) throw Error('No document with id');p.inserted?.push(o);}}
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
  p.quit();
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
    ['drop',{name:'Georgian'}],['update',{}],['rollback',{}],['refreshLists',{}]])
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
  await w.send('flag',{key:'auto',value:false});await w.send('flag',{key:'malware',value:false});await w.send('drop',{name:'Georgian'});
  let r=await w.send('domains',{block:'ads.test',allow:'',was:{block:[],allow:[]}});
  assert.equal(r.config.auto,false);assert.equal(r.config.malware,false);
  r=await w.send('rules',{custom:'||one.test^',was:''});
  assert.ok(!r.enabled.includes('Georgian'));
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

// A downloaded EasyList, newer than the packaged one, that runs as dynamic rules.
const download=(n,extra='')=>'[Adblock Plus 2.0]\n! Version: 2026122'+n+'0700\n! Title: EasyList\n||bundled-ad.test^\n||newer'+n+'.test^\n##.newer-'+n+'\n'+extra+
  Array.from({length:110},(_,i)=>'||pad'+i+'.test^').join('\n')+'\n! '+'pad '.repeat(4000)+'\n';
const downloaded=(custom='')=>({lists:{EasyList:download(1)},custom,dates:{EasyList:Date.now()},off:{},links:{}});
const early=p=>[...p.session.values()].filter(r=>r.id>1900000000 && r.id<1900001000);

test('a waking worker reads no list text and asks Chrome for nothing',async()=>{
  const p=profile();p.db.filters=downloaded('||mine.test^');p.db['listStats']={};
  let w=p.start();
  await w.send('info');await w.settled();
  assert.ok(p.files.includes('easylist.txt') && p.calls.includes('read'),'the first worker of a session checks everything');
  assert.ok(blocksPersonal(p,'mine.test'));
  w=p.start();
  const r=await w.send('info');await w.settled();
  assert.equal(r.count,1);assert.equal(r.malware.count,121);assert.ok(r.rules.used>2);
  assert.deepEqual(p.calls,[]);
  assert.ok(!p.reads.includes('filters'));
  assert.deepEqual(p.files.filter(f=>/^(easy|light|malware|public)/.test(f) && f!=='public_suffix_list.dat'),[]);
  // Settings still knows every list.
  const f=await w.send('filters');
  assert.deepEqual(f.enabled,['EasyList','EasyPrivacy','Georgian']);assert.equal(f.builtIn.EasyList.inUse,false);assert.equal(f.custom,'||mine.test^');
});

test('a new filter works at once beside a downloaded list, then moves to the lasting rules',async()=>{
  const p=profile();p.db.filters=downloaded('||old.test^');
  const w=p.start();await w.send('info');await w.settled();
  let release;p.slow=()=>new Promise(done=>{release=done;});
  p.files=[];p.calls=[];
  assert.ok(!(await w.send('rules',{custom:'||old.test^\n||new.test^\nnews.test##.x'})).error);
  assert.ok(early(p).some(r=>r.condition.requestDomains?.includes('new.test')),'answered before Chrome rewrote its rules');
  assert.ok(!blocksPersonal(p,'new.test') && blocksPersonal(p,'old.test'));
  assert.ok(!p.files.includes('easylist.txt'),'no other list was read');
  await w.settled();p.slow=undefined;release();await w.settled();
  assert.ok(blocksPersonal(p,'new.test') && blocksPersonal(p,'old.test'));assert.equal(early(p).length,0);
  assert.ok(!p.calls.includes('read'),'Chrome’s rules were not read back');
  // Taking one out waits for Chrome, so the answer is never early.
  await w.send('rules',{custom:'||new.test^'});
  assert.ok(!blocksPersonal(p,'old.test') && blocksPersonal(p,'new.test'));assert.equal(early(p).length,0);
});

test('a worker stopped before the move leaves it to the next one',async()=>{
  const p=profile();p.db.filters=downloaded();
  const w=p.start();await w.send('info');await w.settled();
  p.slow=()=>new Promise(()=>{});
  await w.send('rules',{custom:'||new.test^'});
  assert.ok(early(p).length);assert.equal(p.kept.settled,undefined);
  p.slow=undefined;
  const again=p.start();await again.send('info');await again.settled();
  assert.ok(blocksPersonal(p,'new.test'));assert.equal(early(p).length,0);
  assert.equal((await again.send('filters')).custom,'||new.test^');
  // The browser closing in between is the same.
  p.slow=()=>new Promise(()=>{});
  await again.send('rules',{custom:'||new.test^\n||newer.test^'});
  p.slow=undefined;p.quit();
  const next=p.start();await next.send('info');await next.settled();
  assert.ok(blocksPersonal(p,'newer.test'));
});

test('My filters beside downloaded lists survive an update and a refused save',async()=>{
  const p=profile();p.db.filters=downloaded();
  let w=p.start();await w.send('info');await w.settled();
  p.failWrite=keys=>keys.includes('wake');
  assert.match((await w.send('rules',{custom:'||lost.test^'})).error,/disk full/);await w.settled();
  assert.equal(early(p).length,0);assert.ok(!blocksPersonal(p,'lost.test'));
  p.failWrite=()=>false;
  await w.send('rules',{custom:'||kept.test^'});await w.settled();
  // Only the small record was written, not the lists.
  assert.equal(p.db.filters.custom,'');assert.equal(p.db.wake.saved.custom,'||kept.test^');
  p.version='2.0';p.quit();
  w=p.start();
  assert.equal((await w.send('filters')).custom,'||kept.test^');await w.settled();
  assert.ok(blocksPersonal(p,'kept.test'));
  // An older version saved its own filters since: those count.
  p.quit();p.db.filters={...p.db.filters,custom:'||older-version.test^'};
  w=p.start();await w.send('info');await w.settled();await w.settled();
  assert.equal((await w.send('filters')).custom,'||older-version.test^');assert.ok(blocksPersonal(p,'older-version.test') && !blocksPersonal(p,'kept.test'));
});

test('a change cut short in Chrome or in storage is checked by the next worker',async()=>{
  // Chrome took the rules, and the worker stopped before the setting was saved.
  const p=profile();p.db.filters=downloaded();
  const w=p.start();await w.send('info');await w.settled();
  const before=snapshot(p);
  p.hold=keys=>keys==='config';
  w.send('flag',{key:'fonts',value:true});await w.settled();
  assert.notEqual(snapshot(p),before);assert.equal(p.kept.settled,undefined);
  p.hold=undefined;
  const again=p.start();await again.send('info');await again.settled();
  assert.equal(snapshot(p),before,'rules follow the saved settings again');
  assert.ok(p.kept.settled);
});

test('the check at each browser start finds nothing to repair, and never refuses a change',async()=>{
  const p=profile();p.db.filters=downloaded('||mine.test^');
  let w=p.start();await w.send('info');await w.settled();
  await w.send('rules',{custom:'||mine.test^\n||two.test^'});await w.settled();
  p.quit();p.writes.length=0;
  w=p.start();await w.send('info');await w.settled();await w.settled();
  assert.ok(p.files.includes('easylist.txt'),'the saved lists were checked');
  assert.deepEqual(p.writes.filter(k=>/wake|prepared|filters/.test(k)),[],'and not made again');
  // When there is something to repair, a change made meanwhile waits.
  p.quit();p.db.filters={...p.db.filters,custom:'||older-version.test^'};
  w=p.start();await w.send('info');
  for(let i=0;i<12;i++) {
    const r=await w.send('rules',{custom:'||after-'+i+'.test^'});
    assert.equal(r.error,undefined);assert.equal(r.custom,'||after-'+i+'.test^');
  }
  await w.settled();
  assert.ok(blocksPersonal(p,'after-11.test') && !blocksPersonal(p,'after-10.test'));
});

// Chrome's reports of blocked and replaced requests, as it sends them.
const reports=(w,tabId,page,docId='doc')=>{
  const base={tabId,frameId:0,parentFrameId:-1,documentId:docId,documentLifecycle:'active',initiator:new URL(page).origin,method:'GET'};
  return {commit:()=>w.listeners.commit({tabId,frameId:0,url:page,documentId:docId}),
    block:(url,type,extra)=>w.listeners.error({...base,error:'net::ERR_BLOCKED_BY_CLIENT',url,type,...extra}),
    redirect:(url,type,redirectUrl)=>w.listeners.redirect({...base,url,type,redirectUrl})};
};
const named=r=>Object.fromEntries(r.rows.map(({key,by})=>[key,by.map(({kind,list,filter,best})=>[kind,list,filter,!!best])]));

test('a file that Chrome reports under the page before is in the list of the page that asked for it',async()=>{
  const p=profile(), w=p.start(), page='https://news.test/', old=reports(w,1,page,'old');
  const next=(url,docId,time)=>w.listeners.commit({tabId:1,frameId:0,url,documentId:docId,timeStamp:time});
  const answer=(type={})=>w.listeners.response({tabId:1,frameId:0,type:'main_frame',url:page,documentLifecycle:'active',...type});
  const keys=async url=>(await w.read(url)).rows.map(r=>r.key+' '+r.count);
  await w.read(page);old.commit();
  old.block('https://of-old.test/a.js','script',{timeStamp:900});
  answer();
  old.block('https://early.test/a.js','script',{timeStamp:1000});
  next(page,'new',1010);
  old.block('https://just-after.test/a.js','script',{timeStamp:1020});
  old.block('https://of-old.test/late.js','script',{timeStamp:3000});
  old.block('https://of-old.test/other.js','script',{timeStamp:1030,initiator:'https://other.test'});
  await w.settled();
  assert.deepEqual(await keys(page),['early.test|script 1','just-after.test|script 1']);
  // Named correctly by newer versions: once, and only there.
  answer();
  reports(w,1,page,'third').block('https://early.test/a.js','script',{timeStamp:4000,frameId:4,documentLifecycle:undefined});
  next(page,'third',4010);await w.settled();
  assert.deepEqual(await keys(page),['early.test|script 1']);
  // Another site gets nothing of it, and neither does one that is Off.
  answer();reports(w,1,page,'third').block('https://early.test/a.js','script',{timeStamp:5000});
  next('https://else.test/','fourth',5010);await w.settled();
  assert.deepEqual(await keys('https://else.test/'),[]);
  // In a new tab they come under the empty page it starts with.
  const first='https://first.test/', blank=reports(w,2,first,'blank');
  w.listeners.response({tabId:2,frameId:0,type:'main_frame',url:first});
  blank.block('https://early.test/a.js','script',{timeStamp:6000});
  w.listeners.commit({tabId:2,frameId:0,url:first,documentId:'fifth',timeStamp:6010});
  blank.block('https://just-after.test/a.js','script',{timeStamp:6020});
  reports(w,2,first,'fifth').block('https://later.test/a.js','script',{timeStamp:6030});await w.settled();
  assert.deepEqual((await w.visit('read',first,{id:2},2)).rows.map(r=>r.key),['early.test|script','just-after.test|script','later.test|script']);
});

test('Fix this site finds the filter behind each block, says it is a best match, and stores no address',async()=>{
  const p=profile(), w=p.start(), page='https://news.test/', at=reports(w,1,page);
  await w.send('rules',{custom:'||svc.test/lib-$script\n/widget-*.js$third-party\n||frame-only.test^$domain=widget.test\n||swap.test/x.js$script,redirect=noopjs\n||swap.test^\n@@||svc.test/lib-ok'});
  await w.send('domains',{block:'mine.test',allow:'',was:{block:[],allow:[]}});
  await w.read(page);at.commit();
  at.block('https://svc.test/lib-1.js?user=secret','script');at.block('https://svc.test/a/widget-7.js','script');at.block('https://svc.test/lib-1.js?user=secret','script');
  at.block('https://bundled-tracker.test/collect','ping');at.block('https://a.bundled-ad.test/x.png','image');at.block('https://a.mine.test/x.png','image');
  at.block('https://cdn.hagezi-ad.test/x.gif','image');at.block('https://frame-only.test/x.js','script',{frameId:3,parentFrameId:0,initiator:'https://widget.test'});
  at.block('https://elsewhere.test/x.js','script');at.block('https://swap.test/y.js','script');at.redirect('https://swap.test/x.js','image','chrome-extension://ext/resources/noopjs.js');
  at.redirect('https://json.test/a','xmlhttprequest','data:application/json,%7B%7D');at.redirect('https://site.test/a','xmlhttprequest','data:text/plain,other');
  at.redirect('https://www.google-analytics.com/analytics.js','script','chrome-extension://ext/stand-ins/ga.js');
  at.redirect('https://www.googletagmanager.com/gtm.js','script','chrome-extension://ext/stand-ins/gtm.js');at.block('https://www.googletagmanager.com/other.js','script');
  await w.settled();
  const quick=await w.read(page);
  assert.equal(quick.rows.find(r=>r.key==='svc.test|script').count,3);
  assert.equal(quick.rows.find(r=>r.key==='bundled-tracker.test|ping').reason,'Filter list, or another extension');
  const r=await w.visit('explain',page), by=named(r);
  assert.deepEqual(by['svc.test|script'],[['mine','My filters','||svc.test/lib-$script',true],['mine','My filters','/widget-*.js$third-party',true]]);
  assert.deepEqual(by['bundled-tracker.test|ping'],[['privacy','EasyPrivacy','||bundled-tracker.test^',true]]);
  assert.deepEqual(by['a.bundled-ad.test|image'],[['ads','EasyList','||bundled-ad.test^',true]]);
  assert.deepEqual(by['a.mine.test|image'],[['mine','Your blocked domains','mine.test',true]]);
  assert.deepEqual(by['cdn.hagezi-ad.test|image'],[['server','HaGeZi Light','hagezi-ad.test',true]]);
  // Inside a frame, Chrome checks domain= against the frame.
  assert.deepEqual(by['frame-only.test|script'],[['mine','My filters','||frame-only.test^$domain=widget.test',true]]);
  // Nothing here matches: another extension, perhaps.
  assert.deepEqual(by['elsewhere.test|script'],[]);
  assert.deepEqual(by['swap.test|script'],[['mine','My filters','||swap.test^',true]]);
  // Chrome reports what replaced a request itself, so a stand-in is certain.
  assert.deepEqual(by['www.google-analytics.com|script'],[['standin','','',false]]);
  assert.deepEqual(by['www.googletagmanager.com|script'],[['standin','','',false]]);
  assert.deepEqual(by['json.test|xmlhttprequest'],[['substitute','A filter list','',false]]);assert.ok(!by['site.test|xmlhttprequest']);
  assert.equal(r.rows.find(x=>x.key==='json.test|xmlhttprequest').count,1);
  assert.ok(r.rows.every(x=>x.named));
  await new Promise(done=>setTimeout(done,400));
  const kept=JSON.stringify([p.kept,p.db.wake,r]);
  assert.ok(kept.includes('svc.test/lib-$script') && !/secret|lib-1|widget-7|collect|elsewhere\.test\/x/.test(kept),'no address in storage or in the reply');
  // The next worker still has the answers, and doesn't need the lists for them.
  const again=p.start();
  assert.deepEqual(named(await again.visit('explain',page)),by);
  assert.ok(!p.files.includes('easylist.txt'));
});

test('once the browser stopped the worker, only filters for a whole host are still found',async()=>{
  const p=profile();
  p.db.config={autoDefault:true,auto:false};
  p.db.filters={lists:{Link1:'[Adblock]\n! Title: Linked\n/widget-*.js$third-party\n'},custom:'',dates:{},off:{},links:{Link1:{url:'https://l.test/x',title:'Linked'}}};
  const w=p.start(), page='https://news.test/', at=reports(w,1,page);
  await w.read(page);at.commit();
  at.block('https://cdn.plain.test/a/widget-7.js','script');at.block('https://bundled-tracker.test/collect','ping');
  await w.settled();await new Promise(done=>setTimeout(done,400));
  const again=p.start(), r=await again.visit('explain',page), row=key=>r.rows.find(x=>x.key===key);
  assert.deepEqual(named(r)['bundled-tracker.test|ping'],[['privacy','EasyPrivacy','||bundled-tracker.test^',true]]);
  assert.deepEqual([row('cdn.plain.test|script').by.length,row('cdn.plain.test|script').missing,row('cdn.plain.test|script').named],[0,true,false]);
  // Refreshing the page brings the address back.
  const fresh=reports(again,1,page,'doc2');
  fresh.commit();fresh.block('https://cdn.plain.test/a/widget-7.js','script');await again.settled();
  assert.deepEqual(named(await again.visit('explain',page))['cdn.plain.test|script'],[['linked','Linked','/widget-*.js$third-party',true]]);
});

// The order of events in Chrome 145, 159 and 161 for window.open('about:blank')
// with an address set later: the new tab, a commit of about:blank, then the
// request, which names the page that made it, and its commit. by: 'page', the
// 'person' in the address bar, or 'worker' for a site whose own service worker
// answers, where Chrome reports no request.
const popups=async()=>{
  const p=profile(), w=p.start();
  const start=()=>w.listeners.commit({tabId:1,frameId:0,url:'https://news.test/',documentId:'news'});
  await w.send('info');start();await w.settled();
  const go=async(url,worker=w,by='page')=>{
    const tab={tabId:9,frameId:0,url};
    p.url=/^http/.test(url)?url:undefined;
    if(p.url && by!=='worker') worker.listeners.request({...tab,type:'main_frame',...(by==='page'?{initiator:'https://news.test'}:{})});
    await worker.settled();
    worker.listeners.commit({...tab,documentId:url,transitionType:'link',transitionQualifiers:by==='person'?['from_address_bar']:[]});await worker.settled();
  };
  const open=async(url='about:blank')=>{w.listeners.new({tabId:9,sourceTabId:1,url});await w.settled();await go(url||'about:blank');};
  return {p,w,go,open};
};
test('a pop-up that opens blank and then goes to an ad site closes',async()=>{
  for(const first of ['about:blank','','about:blank#x','about:blank?x']) for(const by of ['page','worker']) {
    const {p,w,go,open}=await popups();
    await open(first);
    assert.deepEqual(p.removed,[],'blank so far');
    await go('https://doubleclick.net/',w,by);
    assert.deepEqual(p.removed,[9],first+' '+by);
    const {popups:count,rows}=await w.read('https://news.test/');
    assert.equal(count,1);assert.deepEqual(rows.map(r=>r.key),['doubleclick.net|popup']);
  }
});
test('it closes too when Chrome stopped the worker while it was blank',async()=>{
  const {p,go,open}=await popups();
  await open();
  await new Promise(done=>setTimeout(done,350));
  const next=p.start();
  await go('https://doubleclick.net/',next);
  assert.deepEqual(p.removed,[9]);
});
test('a blank pop-up stays when the person goes to an ad site in it',async()=>{
  const {p,w,go,open}=await popups();
  await open();await go('https://doubleclick.net/',w,'person');
  assert.deepEqual(p.removed,[]);
});
test('a blank pop-up to a site on the warning list closes, also once Chrome shows the warning page',async()=>{
  const url='https://malware-site.test/', {p,w,open}=await popups();
  await open();
  p.url='chrome-extension://ext/blocked.html#'+url;
  w.listeners.request({tabId:9,frameId:0,url,type:'main_frame',initiator:'https://news.test'});await w.settled();
  assert.deepEqual(p.removed,[9]);
  await open();
  p.url='chrome-extension://ext/blocked.html#https://other.test/';
  w.listeners.request({tabId:9,frameId:0,url,type:'main_frame',initiator:'https://news.test'});await w.settled();
  assert.deepEqual(p.removed,[9],'the warning page of another address');
});
test('what is saved about blank pop-ups never comes back once used, closed, too old or damaged',async()=>{
  const {p,w,go,open}=await popups(), wait=()=>new Promise(done=>setTimeout(done,350));
  const kept=()=>p.kept.targets.map(([id])=>id);
  await open();assert.deepEqual(kept(),[9]);
  await go('https://shop.test/');assert.deepEqual(kept(),[],'used');
  await wait();assert.deepEqual(kept(),[],'also after the other parts were saved');
  await go('https://doubleclick.net/',p.start());assert.deepEqual(p.removed,[]);
  await open();w.listeners.closed(9);await w.settled();assert.deepEqual(kept(),[],'the tab closed');
  await open();w.listeners.closed(1);await w.settled();assert.deepEqual(kept(),[],'its opener closed');
  w.listeners.commit({tabId:1,frameId:0,url:'https://news.test/',documentId:'news'});await w.settled();await wait();
  // Only a complete, fresh record of the same page counts.
  const good={id:1,docId:'news',until:Date.now()+2000};
  for(const [targets,closes] of [[[[9,good]],[9]],[[[9,{...good,until:Date.now()-1}]],[]],[[[9,{...good,docId:'other'}]],[]],[[[9,{...good,id:2}]],[]],
    [[[9,{id:1,docId:'news'}]],[]],[[null,7,[9],[9,null],['9',good]],[]],['x',[]],[{a:1},[]],[null,[]]]) {
    p.kept.targets=targets;p.removed.length=0;
    const next=p.start();
    await go('https://doubleclick.net/',next);
    assert.deepEqual(p.removed,closes,JSON.stringify(targets));
  }
});
test('a blank pop-up stays when it goes to a normal site, also when that leaves for an ad site later',async()=>{
  const {p,go,open}=await popups();
  await open();await go('https://shop.test/');await go('https://doubleclick.net/');
  assert.deepEqual(p.removed,[]);
});
test('a new tab on a page of the same site is followed, and closes when that goes on to an ad site',async()=>{
  const HOP='https://news.test/hop', AD='https://doubleclick.net/', SHOP='https://shop.test/';
  // tab.url is the page that shows, and stays so until the next one commits.
  const start=async(first=HOP)=>{
    const x=await popups(), {p,w,go,open}=x;
    p.told=[];await open(first);
    const ask=async(url,worker=w,initiator='https://news.test')=>{worker.listeners.request({tabId:9,frameId:0,url,type:'main_frame',initiator});await worker.settled();};
    const touch=async(frameId=0,worker=w)=>{worker.listeners.message({action:'touched'},{id:'ext',frameId,url:HOP,tab:{id:9}},()=>{});await worker.settled();};
    return {...x,ask,touch};
  };
  const closes=async(work,first)=>{const x=await start(first);await work(x);assert.deepEqual(x.p.removed,[9],String(work));};
  const stays=async(work,first)=>{const x=await start(first);await work(x);assert.deepEqual(x.p.removed,[],String(work));};
  const x=await start();
  assert.deepEqual(x.p.told,['9,followed']);
  await x.ask(AD);
  const {popups:count,rows}=await x.w.read('https://news.test/');
  assert.deepEqual([x.p.removed,count,rows.map(r=>r.key)],[[9],1,['doubleclick.net|popup']]);
  await closes(async({ask})=>{await ask(SHOP);await ask(AD);});
  await closes(async({go,ask})=>{await go('https://www.news.test/b');await ask(AD);});
  await closes(async({go,ask})=>{await go(HOP);await ask(AD);},'about:blank');
  await closes(async({go})=>go(AD,undefined,'worker'));
  await closes(async({p,ask})=>{await new Promise(done=>setTimeout(done,350));await ask(AD,p.start());});
  await closes(async({touch,ask})=>{await touch(5);await ask(AD);});
  await stays(async({touch,ask})=>{await touch();await ask(AD);});
  await stays(async({go,ask})=>{await go(SHOP);await ask(AD);});
  await stays(async({ask})=>ask(AD),SHOP);
  await stays(async({go})=>go(AD,undefined,'person'));
  await stays(async({w,ask})=>{w.listeners.commit({tabId:1,frameId:0,url:'https://news.test/next',documentId:'next'});await w.settled();await ask(AD);});
});
test('a blank pop-up stays when the page that opened it is gone',async()=>{
  const {p,w,go,open}=await popups();
  await open();w.listeners.commit({tabId:1,frameId:0,url:'https://news.test/next',documentId:'next'});await w.settled();
  await go('https://doubleclick.net/');
  assert.deepEqual(p.removed,[]);
});

test('a profile shows as the cause only when no list matches, and a trial that didn’t help is remembered',async()=>{
  const p=profile(), w=p.start(), page='https://shop.test/';
  await w.set(page,{mode:'strict'});
  const at=reports(w,1,page);at.commit();
  at.block('https://js.pay.test/v3.js','script');at.block('https://x.bundled-ad.test/a.js','script');
  await w.settled();
  const by=named(await w.visit('explain',page));
  assert.deepEqual(by['js.pay.test|script'],[['profile','Strict profile','',true]]);
  assert.deepEqual(by['x.bundled-ad.test|script'],[['ads','EasyList','||bundled-ad.test^',true]]);
  assert.ok((await w.visit('test',page,{key:'js.pay.test|script',seconds:300})).ok);
  assert.deepEqual((await w.read(page)).tried,[]);
  assert.ok((await w.visit('undo',page)).ok);
  await new Promise(done=>setTimeout(done,400));
  const again=p.start();
  assert.deepEqual((await again.read(page)).tried,['js.pay.test|script']);
  again.listeners.closed(1);await again.settled();
  assert.deepEqual((await again.read(page)).tried,[]);
});

test('a packaged list is searched without the $badfilter lines of My filters, a downloaded one with them',async()=>{
  const p=profile();
  p.db.filters={lists:{},custom:'||bundled-ad.test^$badfilter',dates:{},off:{},links:{Link1:{url:'https://l.test/x',title:'Linked'}}};
  p.db.filters.lists.Link1='[Adblock]\n! Title: Linked\n||linked-ad.test^\n||gone.test^\n';p.db.filters.custom+='\n||gone.test^$badfilter';
  p.db.config={autoDefault:true,auto:false};
  const w=p.start(), page='https://news.test/', at=reports(w,1,page);
  await w.read(page);at.commit();
  for(const h of ['bundled-ad.test','linked-ad.test','gone.test']) at.block('https://'+h+'/x.png','image');
  await w.settled();
  const by=named(await w.visit('explain',page));
  assert.deepEqual(by['bundled-ad.test|image'],[['ads','EasyList','||bundled-ad.test^',true]]);
  assert.deepEqual(by['linked-ad.test|image'],[['linked','Linked','||linked-ad.test^',true]]);
  assert.deepEqual(by['gone.test|image'],[]);
});

test('the manifest asks for exactly these permissions',()=>{
  const {permissions,host_permissions,optional_permissions,optional_host_permissions}=JSON.parse(text('manifest.json'));
  assert.deepEqual(permissions,['declarativeNetRequest','storage','unlimitedStorage','alarms','webNavigation','webRequest','scripting']);
  assert.deepEqual(host_permissions,['<all_urls>']);
  assert.deepEqual([optional_permissions,optional_host_permissions],[undefined,undefined]);
});
test('the worker names its own version, the one in the manifest, and no other one uses its record',async()=>{
  const {version}=JSON.parse(text('manifest.json'));
  const p=profile();p.version=version;
  let w=p.start();
  assert.equal((await w.send('info')).code,version);assert.deepEqual(await w.send('idle'),{ok:true});
  await w.settled();await new Promise(done=>setTimeout(done,50));
  // Scripts from before that saved the record under the new manifest.
  p.db.filters={lists:{},custom:'',dates:{},off:{},links:{}};
  p.db.wake={...p.db.wake,version,saved:{...p.db.wake.saved,custom:'||mine.test^'}};delete p.db.wake.filed;
  p.quit();w=p.start();await w.send('info');
  assert.equal((await w.send('filters')).custom,'');
});

test('a frame gets the filters for its own site, once, when hiding is on for the page',async()=>{
  const p=profile(), w=p.start();
  p.inserted=[];
  p.frames={top:{url:'https://news.test/',parentFrameId:-1},player:{url:'https://player.test/',parentFrameId:0,parentDocumentId:'top'},ahead:{url:'https://off.test/',parentFrameId:-1}};
  assert.ok(!(await w.send('rules',{custom:'news.test##.of-page\nplayer.test##.of-frame\n@@||calm.test^$elemhide'})).error);
  await w.set('https://off.test/',{mode:'off'});
  const commit=async d=>{
    p.inserted.length=0;
    w.listeners.commit({tabId:9,documentLifecycle:'active',...d});
    await w.settled();
    return p.inserted.map(o=>o.css).join('\n');
  };
  const page=url=>commit({frameId:0,parentFrameId:-1,url,documentId:'top'});
  const frame=(url,extra)=>commit({frameId:7,parentFrameId:0,parentDocumentId:'top',documentId:'d',url,...extra});
  await page('https://news.test/');
  const other=await frame('https://player.test/embed');
  assert.ok(other.includes('.of-frame') && !other.includes('.of-page') && other.includes('.ad-banner'));
  assert.equal(p.inserted.at(-1).css,'.ad-banner{display:none!important}');
  assert.ok(p.inserted.length===2 && p.inserted.every(o=>o.origin==='USER' && o.target.documentIds[0]==='d' && !o.target.frameIds));
  for(const url of ['about:blank','about:srcdoc','blob:https://news.test/1','data:text/html,x']) assert.ok((await frame(url)).includes('.of-page'),url);
  assert.ok((await frame('about:srcdoc',{parentFrameId:7,parentDocumentId:'player'})).includes('.of-frame'),'inside a frame of another site');
  for(const url of ['https://calm.test/','chrome-error://chromewebdata/']) assert.equal(await frame(url),'',url);
  // A page that Chrome loads ahead has its own site, whatever the tab shows.
  assert.equal(await frame('https://player.test/',{documentLifecycle:'prerender',parentDocumentId:'ahead'}),'');
  assert.equal(await commit({frameId:12,parentFrameId:-1,documentLifecycle:'prerender',documentId:'ahead',url:'https://news.test/'}),'','the page itself waits for the visit');
  await page('https://off.test/');
  assert.equal(await frame('https://player.test/'),'');
  assert.ok((await frame('https://player.test/',{documentLifecycle:'prerender'})).includes('.of-frame'));
  await page('https://news.test/');
  await w.send('flag',{key:'cosmetic',value:false});
  assert.equal(await frame('https://player.test/'),'');
});

// Chrome keeps a page that was left, with its styles, and commits it again on the
// way back.
test('a page that comes back gets only the styles it doesn’t have yet',async()=>{
  const p=profile();let w=p.start();
  p.inserted=[];
  assert.ok(!(await w.send('rules',{custom:'news.test##.of-page\n##.on-every-page'})).error);
  const commit=async(url,documentId)=>{
    p.inserted.length=0;
    w.listeners.commit({tabId:1,frameId:0,parentFrameId:-1,documentLifecycle:'active',url,documentId});
    await w.settled();
    return p.inserted.map(o=>o.css.includes('.on-every-page')?'general':o.css.includes('.of-page')?'own':o.css);
  };
  const first=()=>commit('https://news.test/','one'), second=()=>commit('https://other.test/','two');
  assert.deepEqual(await first(),['general','own']);
  assert.ok(p.inserted.every(o=>o.target.documentIds[0]==='one'),'and no other page can get them');
  assert.deepEqual(await second(),['general']);
  assert.deepEqual(await first(),[],'back');
  assert.deepEqual(await second(),[],'forward');
  // Chrome stops the worker after half a minute.
  await new Promise(done=>setTimeout(done,350));
  w=p.start();await w.send('info');
  assert.deepEqual(await first(),[],'after a new start of the worker');
  p.db.config={...p.db.config,hidden:{'news.test':['#side']}};
  w=p.start();await w.send('info');
  await second();
  assert.deepEqual(await first(),['own'],'with an item hidden since');
  assert.ok(p.inserted[0].css.includes('#side'));
  assert.deepEqual(await commit('https://news.test/','three'),['general','own'],'loaded again');
});
test('styles that didn’t reach a page are tried again when it comes back',async()=>{
  const p=profile(), w=p.start();
  p.inserted=[];
  await w.send('info');
  const commit=async documentId=>{w.listeners.commit({tabId:1,frameId:0,parentFrameId:-1,documentLifecycle:'active',url:'https://news.test/',documentId});await w.settled();};
  p.gone=true;await commit('one');
  p.gone=false;await commit('two');
  p.inserted.length=0;await commit('one');
  assert.equal(p.inserted.length,1);
});

test('Settings that opened with the browser hears when the rules are ready',async()=>{
  const p=profile();p.db.filters=downloaded('||mine.test^');
  let w=p.start();await w.send('info');await w.settled();
  const {used}=(await w.send('info')).rules;
  assert.ok(used>0);
  p.quit();p.said=[];
  w=p.start();
  const early=(await w.send('info')).rules.used;
  await w.settled();
  assert.equal((await w.send('info')).rules.used,used);
  assert.deepEqual(p.said,['config','filters'],early+' rules at first');
  // Later workers of the same browser session know it already.
  p.said=[];w=p.start();
  assert.equal((await w.send('info')).rules.used,used);await w.settled();assert.deepEqual(p.said,[]);
});

test('after an update the counts of each list are made again, with what this version can use',async()=>{
  const p=profile();p.db.filters=downloaded('||mine.test^\n||also-mine.test^');
  let w=p.start();await w.send('info');await w.settled();
  // As a version left them that could use fewer filters.
  const old={network:0,cosmetic:0,duplicates:0,skipped:2,examples:['||mine.test^']};
  p.db.listStats={EasyList:old,Personal:old};
  p.quit();p.version='2.0';w=p.start();
  for(const again of [false,true]) {
    if(again) {p.quit();w=p.start();}
    const {stats}=await w.send('filters');
    assert.deepEqual([stats.Personal.network,stats.Personal.skipped,stats.Personal.examples],[2,0,[]],again?'after a restart':'');
    assert.ok(stats.EasyList.network>100 && stats.EasyList.cosmetic===1 && !stats.EasyList.skipped,JSON.stringify(stats.EasyList));
    await w.settled();
  }
});

test('a private tab keeps its count and its trial when the browser stopped the worker',async()=>{
  const p=profile(), w=p.start(), page='https://news.test/', at=reports(w,1,page);
  await w.read(page);
  w.listeners.created({id:1,incognito:true});at.commit();
  at.block('https://ads.bundled-ad.test/a.js','script');await w.settled();
  assert.ok((await w.visit('test',page,{key:'ads.bundled-ad.test|script',seconds:300})).ok);
  await new Promise(done=>setTimeout(done,400));
  const again=p.start(), r=await again.read(page);
  assert.equal(r.blocked,1);assert.equal(r.test?.key,'ads.bundled-ad.test|script');
  const trial=()=>[...p.session.values()].filter(r=>r.condition.tabIds?.includes(1)).length;
  assert.ok(trial());
  await again.visit('undo',page);await again.settled();
  assert.equal(trial(),0,'the trial can still be ended');
  // It was only ever in memory.
  assert.ok(!JSON.stringify(p.db).includes('news.test') && !JSON.stringify(p.db).includes('bundled-ad.test'));
});

// Chrome cleans addresses by itself and tells the worker about the redirects.
test('an address stays in its tab when its site puts the tracking parameter back',async()=>{
  const p=profile(), w=p.start(), on=w.listeners, opened=[];
  const rules=()=>[...p.session.values()].filter(r=>r.condition.requestDomains?.includes('news.test') && r.action.type==='allow').map(r=>r.condition.tabIds[0]);
  const go=(requestId,url,redirectUrl,extra)=>on.redirect({tabId:1,type:'main_frame',requestId,url,redirectUrl,...extra});
  const commit=url=>on.commit({tabId:1,frameId:0,url,documentId:'d'+url,timeStamp:1});
  const tooMany=(requestId,url)=>on.error({tabId:1,type:'main_frame',requestId,url,error:'net::ERR_TOO_MANY_REDIRECTS'});
  p.opened=opened;
  await w.read('https://news.test/');
  assert.ok(!(await w.send('flag',{key:'clean',value:true})).error);
  // An ordinary link, and one from another site's redirect.
  go('1','https://news.test/a?utm_source=x','https://news.test/a');commit('https://news.test/a');
  go('2','https://other.test/','https://news.test/b?utm_source=x');commit('https://news.test/b');
  await w.settled();assert.deepEqual(rules(),[]);
  // Back by a redirect. All of it can be over before the exception is there.
  go('3','https://news.test/c?utm_source=x','https://news.test/c');
  go('3','https://news.test/c','https://news.test/c?utm_source=site');
  tooMany('3','https://news.test/c?utm_source=site');
  await w.settled();
  assert.deepEqual(rules(),[1]);
  assert.deepEqual(opened,['1 https://news.test/c?utm_source=site']);
  // A site that goes in circles by itself isn't opened again and again.
  for(const id of ['4','5']) {
    go(id,'https://news.test/c','https://news.test/c?utm_source=site');go(id,'https://news.test/c?utm_source=site','https://news.test/c');
    go(id,'https://news.test/c','https://news.test/c?utm_source=site');tooMany(id,'https://news.test/c?utm_source=site');await w.settled();
  }
  assert.equal(opened.length,1);assert.deepEqual(rules(),[1]);
  // The exception outlives the worker and ends with the tab.
  await new Promise(done=>setTimeout(done,400));
  const again=p.start();await again.read('https://news.test/');
  assert.deepEqual(rules(),[1]);
  again.listeners.closed(1);await again.settled();
  assert.deepEqual(rules(),[]);
});
test('a page that puts the tracking parameter back itself keeps it',async()=>{
  const p=profile(), w=p.start(), on=w.listeners;
  const left=()=>[...p.session.values()].filter(r=>r.condition.requestDomains?.includes('news.test') && r.action.type==='allow').length;
  const go=(url,redirectUrl,initiator)=>on.redirect({tabId:1,type:'main_frame',requestId:url,url,redirectUrl,initiator});
  await w.read('https://news.test/');assert.ok(!(await w.send('flag',{key:'clean',value:true})).error);
  on.commit({tabId:1,frameId:0,url:'https://news.test/a#top',documentId:'a',timeStamp:1});
  go('https://news.test/b?utm_source=x','https://news.test/b','https://news.test');
  go('https://news.test/a?utm_source=x','https://news.test/a','https://other.test');
  await w.settled();assert.equal(left(),0,'another page, or a link from another site');
  go('https://news.test/a?utm_source=x','https://news.test/a','https://news.test');
  await w.settled();assert.equal(left(),1);
});
test('Block and Allow take links, *.names and names in any script, and say which line is wrong',()=>typed.judge(assert,profile().start().send));
