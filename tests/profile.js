// A Fari Guard to run the cases in tests/shared against: the Firefox build's
// background scripts, with stand-ins for the browser and the list publishers.
const fs=require('node:fs');
const vm=require('node:vm');
const page='moz-extension://test/';

module.exports=async function start({now,files,db={}}) {
  const g={}, room=()=>g.stop===undefined || g.stop-->0?undefined:new Promise(()=>{});
  let moved=0, listeners, context, version=1;
  const alarms=new Map(), asked=[], opened=[], serve={}, clock=()=>now+moved;
  const event=k=>({addListener:fn=>{listeners[k]=fn;}});
  const browser={
    storage:{local:{get:async keys=>structuredClone(Object.fromEntries([].concat(keys).filter(k=>k in db).map(k=>[k,db[k]]))),
      set:async o=>{await room();if(g.full?.(Object.keys(o))) throw Error('disk full');Object.assign(db,structuredClone(o));},remove:async keys=>{await room();for(const k of [].concat(keys)) delete db[k];}}},
    runtime:{id:'test',getURL:p=>page+p,getManifest:()=>({version:version+'.0'}),onMessage:event('message'),onInstalled:event('installed'),onStartup:event('startup')},
    alarms:{clear:async name=>alarms.delete(name),onAlarm:event('alarm'),create:(name,{when,delayInMinutes=0,periodInMinutes})=>{
      alarms.set(name,{when:when??clock()+delayInMinutes*60000,period:periodInMinutes*60000});}},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'}),create:async({url})=>{if(g.noWindow) throw Error('No window');opened.push(url);}}
  };
  async function fetch(address) {
    if(address.startsWith(page)) {
      const name=address.slice(page.length);
      return {text:async()=>files[name]??fs.readFileSync('extension/'+name,'utf8')};
    }
    asked.push(address);
    const kept=serve[address], found=(typeof kept==='function'?await kept():kept)??null;
    if(found===null) throw TypeError('NetworkError when attempting to fetch resource.');
    return typeof found==='number'?new Response('',{status:found}):new Response(found);
  }
  const later=(fn,ms)=>{const t=setTimeout(fn,ms);t.unref();return t;};
  const say=(sender,action,extra={})=>listeners.message({action,...extra},{id:'test',frameId:0,tab:{id:9},...sender});
  const send=(action,extra)=>say({url:page+'settings.html'},action,extra);
  async function restart() {
    listeners={};alarms.clear();
    context=vm.createContext({browser,fetch,clock,console:{...console,warn(){}},structuredClone,setTimeout:later,clearTimeout,URL,TextDecoder,AbortSignal,crypto:globalThis.crypto});
    vm.runInContext('{const Real=Date;Date=class extends Real {constructor(...a) {super(...(a.length?a:[clock()]));}static now() {return clock();}};}',context);
    for(const name of ['stand-ins','engine','syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background']) vm.runInContext(fs.readFileSync('extension/'+name+'.js','utf8'),context);
    listeners.startup?.();
    await send('info');
  }
  // Goes to each alarm in turn, as the browser would.
  async function pass(ms) {
    const end=moved+ms;
    for(;;) {
      const [name,due]=[...alarms].sort(([,a],[,b])=>a.when-b.when)[0]||[];
      if(!due || due.when>now+end) break;
      moved=Math.max(moved,due.when-now);
      if(due.period) due.when+=due.period; else alarms.delete(name);
      await listeners.alarm({name});
    }
    moved=end;
  }
  // allow, block or warn, as in tests/shared/decisions.json.
  function does(url,type) {
    const r=listeners.filter({tabId:1,url,type,method:'GET',thirdParty:true,incognito:false,...(type==='main_frame'?{}:{documentUrl:'https://news.test/'})});
    return r?.cancel?'block':r?.redirectUrl?.startsWith(page+'blocked.html#')?'warn':'allow';
  }
  await restart();
  // A newer Fari Guard with these lists takes over.
  const upgrade=next=>{files=next;version++;return restart();};
  Object.assign(g,{page,opened,say,install:async reason=>{await listeners.installed({reason});await send('info');},send,pass,restart,closed:ms=>{moved+=ms;return restart();},upgrade,db,serve,asked,moved:()=>moved,next:()=>Math.min(...[...alarms.values()].map(a=>a.when)),
    does,uses:host=>does('https://'+host+'/x.js','script')==='block'});
  return g;
};
