// A Fari Guard to run the cases in tests/shared against: the Chromium build's
// service worker, with stand-ins for Chrome's rules and storage and for the list
// publishers. Only hosts are looked up in the packaged rule sets.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {winner,outcome}=require('./model.js');
const src=path.join(__dirname,'..','src'), page='chrome-extension://ext/';
const text=name=>fs.readFileSync(path.join(src,name),'utf8');
// The packaged rule sets, and the list each is made from.
const packagedSets={easylist:'easylist.txt',easyprivacy:'easyprivacy.txt',georgian:'georgian.txt',hagezi:'light.txt',malware:'malware.txt'};
// Chrome's storage returns the keys of every object in alphabetical order.
const stored=v=>Array.isArray(v)?v.map(stored):v && typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stored(v[k])])):v;

module.exports=async function start({now,files,db={}}) {
  const g={};
  let moved=0, listeners, version=1;
  const alarms=new Map(), asked=[], opened=[], serve={}, clock=()=>now+moved, dynamic=new Map(), session=new Map(), sets=new Set(['core',...Object.keys(packagedSets)]);
  const read=()=>Object.fromEntries(Object.entries(packagedSets).map(([set,file])=>[set,new Set(files[file].split('\n').map(l=>l.replace(/^\|\||\^$/g,'')))]));
  let lines=read();
  const event=k=>({addListener:fn=>{listeners[k]=fn;}});
  const update=map=>async({removeRuleIds=[],addRules=[]})=>{
    for(const id of removeRuleIds) map.delete(id);
    for(const r of addRules) {if(map.has(r.id)) throw Error('Rule id '+r.id+' is not unique');map.set(r.id,structuredClone(r));}
  };
  const area=(data,full=()=>false,room=()=>{})=>({get:async keys=>structuredClone(Object.fromEntries([].concat(keys).filter(k=>k in data).map(k=>[k,data[k]]))),
    set:async o=>{await room();if(full(Object.keys(o))) throw Error('disk full');Object.assign(data,stored(structuredClone(o)));},remove:async keys=>{await room();for(const k of [].concat(keys)) delete data[k];}});
  const chrome={
    runtime:{id:'ext',getManifest:()=>({version:version+'.0'}),getURL:f=>page+f,onMessage:event('message'),onInstalled:event('installed'),onStartup:event('startup'),sendMessage:async()=>{}},
    storage:{local:area(db,keys=>g.full?.(keys),()=>g.stop===undefined || g.stop-->0?undefined:new Promise(()=>{}))},
    declarativeNetRequest:{updateDynamicRules:update(dynamic),updateSessionRules:update(session),getDynamicRules:async()=>[...dynamic.values()],getEnabledRulesets:async()=>[...sets],
      updateEnabledRulesets:async({enableRulesetIds,disableRulesetIds})=>{for(const x of enableRulesetIds) sets.add(x);for(const x of disableRulesetIds) sets.delete(x);},
      isRegexSupported:async()=>({isSupported:true})},
    alarms:{clear:async name=>alarms.delete(name),onAlarm:event('alarm'),create:(name,{when,delayInMinutes=0,periodInMinutes=0})=>{
      alarms.set(name,{when:when??clock()+delayInMinutes*60000,period:periodInMinutes*60000});}},
    action:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onErrorOccurred:event('error'),onBeforeRedirect:event('redirect'),onBeforeRequest:event('request'),onResponseStarted:event('response')},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onCreated:event('created'),onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'}),create:async({url})=>{if(g.noWindow) throw Error('No current window');opened.push(url);}},
    scripting:{insertCSS:async()=>{}}
  };
  async function fetch(address) {
    if(address.startsWith(page)) {
      const name=address.slice(page.length);
      if(!(name in files) && !fs.existsSync(path.join(src,name))) throw Error('missing');
      return {text:async()=>files[name]??text(name)};
    }
    asked.push(address);
    const kept=serve[address], found=(typeof kept==='function'?await kept():kept)??null;
    if(found===null) throw TypeError('Failed to fetch');
    return typeof found==='number'?new Response('',{status:found}):new Response(found);
  }
  const later=(fn,ms)=>{const t=setTimeout(fn,ms);t.unref();return t;};
  const settled=async()=>{for(let i=0;i<30;i++) await new Promise(done=>setImmediate(done));};
  const say=(sender,action,extra={})=>new Promise(done=>{
    if(!listeners.message({action,...extra},{id:'ext',frameId:0,tab:{id:9},...sender},r=>done(r && structuredClone(r)))) done(undefined);
  }).then(async r=>{await settled();return r;});
  const send=(action,extra)=>say({url:page+'settings.html'},action,extra);
  async function restart() {
    listeners={};alarms.clear();session.clear();chrome.storage.session=area({});
    const context=vm.createContext({chrome,fetch,clock,console:{...console,warn(){}},structuredClone,setTimeout:later,clearTimeout,URL,TextEncoder,TextDecoder,atob,AbortSignal,crypto:globalThis.crypto});
    vm.runInContext('{const Real=Date;Date=class extends Real {constructor(...a) {super(...(a.length?a:[clock()]));}static now() {return clock();}};}',context);
    context.importScripts=(...names)=>{for(const f of names) vm.runInContext(text(f),context);};
    vm.runInContext(text('background.js'),context);
    listeners.startup?.();
    await send('info');
  }
  // Goes to each alarm in turn, as Chrome would.
  async function pass(ms) {
    const end=moved+ms;
    for(;;) {
      const [name,due]=[...alarms].sort(([,a],[,b])=>a.when-b.when)[0]||[];
      if(!due || due.when>now+end) break;
      moved=Math.max(moved,due.when-now);
      if(due.period) due.when+=due.period; else alarms.delete(name);
      await listeners.alarm({name});
      // Settings answers after everything the alarm started.
      await send('info');
    }
    moved=end;
  }
  // allow, block or warn, as in tests/shared/decisions.json.
  const does=(url,type)=>{
    const rule=winner([...dynamic.values()],{url,type,site:'news.test'});
    return !rule && type!=='main_frame' && sets.has('malware') && lines.malware.has(new URL(url).hostname)?'block':outcome(rule,url);
  };
  await restart();
  // A newer Fari Guard with these lists takes over.
  const upgrade=next=>{files=next;lines=read();version++;return restart();};
  Object.assign(g,{page,opened,say,install:async reason=>{await listeners.installed({reason});await settled();await send('info');},send,pass,restart,closed:ms=>{moved+=ms;return restart();},upgrade,db,serve,asked,moved:()=>moved,next:()=>Math.min(...[...alarms.values()].map(a=>a.when)),
    does,uses:host=>[...sets].some(set=>lines[set]?.has(host)) || does('https://'+host+'/x.js','script')==='block'});
  return g;
};
