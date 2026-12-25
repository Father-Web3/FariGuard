// Prepared lists must act exactly like freshly compiled ones, be used at the
// next start without reading any list text, and never outlive a change.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const engine=require('../extension/engine.js');
global.FilterSyntax=require('../extension/syntax.js');
const Filters=require('../extension/rules.js');
const text=name=>fs.readFileSync('extension/'+name,'utf8');
FilterSyntax.installSuffixes(text('public_suffix_list.dat'));

const mine=['||mine.test^','||shared.test^$third-party','@@||ok.test^$script','##.everywhere','#@#.ad-banner','news.test##.promo','news.test#@#.promo',
  'google.*##.x-ad','||ad*.host.test^$popup','/regexp-[0-9]+\\.js$/$script','||name.*/path/$script','@@||quiet.test^$generichide','||all.test^$all',
  'news.test#$#.a { height: 0 !important; }','news.test##.foo:has-text(Ad)','||swap.test/x.js$script,redirect=noopjs','||swap.test/x.js$script',
  '||cut.test^$script,domain=news.test|other.test','||gone.test^','/banner/*/img^','||doc.test^$document'].join('\n');
const other=['||cut.test^$script,domain=other.test,badfilter','||gone.test^$badfilter','||shared.test^$third-party','news.test##.second'].join('\n');
const lists={Personal:mine,Georgian:text('georgian.txt'),EasyList:text('easylist.txt').slice(0,400000).replace(/[^\n]*$/,''),EasyPrivacy:other};

test('prepared lists give the decisions and page styles of a compile',()=>{
  const fresh=Filters.compile(lists), back=Filters.load(Filters.prepare(lists),fresh.stats);
  const show=r=>r&&[r.name,r.priority,r.allow,r.substitute||'',!!r.all,...(r.yes||[])];
  const hosts=['mine.test','a.shared.test','ok.test','adx.host.test','name.co.uk','all.test','swap.test','cut.test','gone.test','doc.test','cdn.test',
    ...[...lists.EasyList.matchAll(/^\|\|([a-z0-9.-]+)\^/gm)].filter((_,i)=>i%40===0).map(m=>m[1])];
  let hits=0;
  for(const host of hosts) for(const path of ['/x.js','/path/a.js','/regexp-12.js','/banner/1/img?x']) for(const type of ['script','image','popup','main_frame'])
    for(const site of ['news.test','other.test']) for(const thirdParty of [true,false]) {
      const d={url:'https://'+host+path,type,thirdParty,method:'GET'}, a=show(fresh.match(d,site,host));
      if(a) hits++;
      assert.deepEqual(show(back.match(d,site,host)),a,type+' '+d.url+' on '+site);
    }
  assert.ok(hits>1000);
  for(const site of ['news.test','www.news.test','quiet.test','www.google.de','asvla.com','unknown.test'])
    assert.deepEqual(back.styles(site),fresh.styles(site),site);
  assert.equal(back.stats,fresh.stats);
  assert.throws(()=>Filters.load('{"format":0}'),/another format/);
});

test('lists that change are compiled in short steps, with the same result',async()=>{
  const all={...lists,EasyList:text('easylist.txt'),EasyPrivacy:text('easyprivacy.txt')};
  const fresh=Filters.compile(all), real=setTimeout;
  let breaks=0;
  globalThis.setTimeout=(fn,ms)=>{breaks++;return real(fn,ms);};
  try {
    const slow=await Filters.compileGently(all);
    assert.ok(breaks>=2,breaks+' breaks');
    assert.deepEqual(slow.stats,fresh.stats);
    for(const site of ['news.test','quiet.test','www.google.de']) assert.deepEqual(slow.styles(site),fresh.styles(site),site);
    for(const host of ['mine.test','adx.host.test','swap.test','cut.test','gone.test']) {
      const d={url:'https://'+host+'/x.js',type:'script',thirdParty:true,method:'GET'}, name=r=>r&&[r.name,r.priority,r.allow];
      assert.deepEqual(name(slow.match(d,'news.test',host)),name(fresh.match(d,'news.test',host)),host);
    }
    // What stops a compile stops this one too.
    const many={Personal:Array.from({length:300},(_,i)=>'/regexp-'+i+'-[0-9]+/$script').join('\n')};
    assert.throws(()=>Filters.compile(many),/Too many regular/);await assert.rejects(Filters.compileGently(many),/Too many regular/);
    // Every way to change lists takes its breaks.
    global.Filters=Filters;global.Engine=engine;
    const Feeds=require('../extension/feeds.js');
    Feeds.install({EasyList:text('easylist.txt'),EasyPrivacy:text('easyprivacy.txt'),Georgian:text('georgian.txt')});
    const saved=Feeds.tidy({}), before=Filters.compile({});
    const body=text('easylist.txt').replace(/^! Version: .*$/m,'! Version: 202712240000')+'||newer.test^\n';
    for(const change of [()=>Feeds.edit(saved,{action:'rules',custom:'||new.test^'},before),()=>Feeds.adopt(saved,{custom:'||new.test^'},before),
      ()=>Feeds.refresh(saved,before,async()=>body,undefined,{only:['EasyList']})]) {
      breaks=0;const {index}=await change();
      assert.ok(breaks>=2,change+' took '+breaks+' breaks');assert.ok(index.stats.EasyList.network>10000);
    }
  } finally {globalThis.setTimeout=real;}
});

test('the built-in domain list reads the same with and without the full check',()=>{
  const full=engine.list(text('light.txt')), quick=engine.checked(text('light.txt'));
  assert.equal(quick.version,full.version);assert.equal(quick.set.size,full.set.size);
  assert.ok([...full.set].every(d=>quick.set.has(d)));
  assert.throws(()=>engine.checked(text('light.txt').slice(0,100000)),/Incomplete/);
});

const builtIn={'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n##.easy-ad\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||bundled-tracker.test^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};
function start(db,{version='1.0',network={},fail=()=>false,slow}={}) {
  const listeners={}, files=[], reads=[], warnings=[];
  const event=k=>({addListener:fn=>{(listeners[k]??=[]).push(fn);}});
  const browser={
    storage:{local:{get:async keys=>{reads.push(...[].concat(keys));return structuredClone(Object.fromEntries(Object.entries(db).filter(([k])=>[].concat(keys).includes(k))));},
      set:async o=>{if(fail(o)) throw Error('disk full');Object.assign(db,structuredClone(o));await slow?.(o);},remove:async k=>{for(const x of [].concat(k)) delete db[x];}}},
    runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,getManifest:()=>({version}),onMessage:event('message'),onInstalled:event('installed'),sendMessage:async()=>{}},
    alarms:{clear:async()=>{},create:()=>{},onAlarm:event('alarm')},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'})}
  };
  const requests=[];
  const context=vm.createContext({Engine:engine,browser,console:{...console,warn:(...a)=>warnings.push(a.join(' ')),error(){}},structuredClone,setTimeout:(f,ms)=>setTimeout(f,ms>=1000?0:ms),clearTimeout,URL,
    crypto:globalThis.crypto,AbortSignal,TextDecoder,Response,
    fetch:async(url,options)=>{
      const u=new URL(url);
      if(u.protocol==='moz-extension:') {const f=u.pathname.slice(1);files.push(f);return {text:async()=>builtIn[f]??text(f)};}
      requests.push([url,options.redirect,listeners.filter[0]({tabId:-1,url:'http://lists.test/next',originUrl:'moz-extension://test/_generated_background_page.html'})]);
      if(network[url]===undefined) throw Error('offline');
      return new Response(network[url]);
    }});
  for(const name of ['syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background']) vm.runInContext(text(name+'.js'),context);
  const send=(action,extra={})=>listeners.message[0]({action,...extra},{id:'test',url:'moz-extension://test/settings.html'});
  const filter=d=>listeners.filter.at(-1)({tabId:1,type:'script',thirdParty:true,incognito:false,documentUrl:'https://news.test/',...d});
  const blocks=async host=>!!(await filter({url:'https://'+host+'/x.js'})).cancel;
  const settled=async()=>{for(let i=0;i<60;i++) await new Promise(done=>setImmediate(done));};
  return {send,blocks,settled,files,reads,listeners,requests,warnings};
}

test('the next start uses the prepared lists and reads no list text',async()=>{
  const db={};
  let s=start(db);
  await s.send('rules',{custom:'||mine.test^\nnews.test##.promo'});await s.settled();
  assert.ok(db.prepared?.text);assert.ok(s.files.includes('easylist.txt'));
  s=start(db);
  for(const host of ['mine.test','bundled-ad.test','bundled-tracker.test']) assert.ok(await s.blocks(host),host);
  assert.equal(await s.blocks('fine.test'),false);
  assert.ok(!s.files.includes('easylist.txt') && !s.reads.includes('filters'),'no list text was read');
  const r=await s.send('filters');
  assert.equal(r.custom,'||mine.test^\nnews.test##.promo');assert.deepEqual([...r.enabled],['EasyList','EasyPrivacy','Georgian']);
  assert.equal(r.stats.Personal.network,1);assert.equal(r.builtIn.EasyList.inUse,true);
  // Changes from here start from the stored texts and are prepared again.
  await s.send('drop',{name:'Georgian'});await s.send('drop',{name:'EasyList'});await s.settled();
  s=start(db);
  assert.equal(await s.blocks('bundled-ad.test'),false);assert.ok(await s.blocks('mine.test'));
  assert.ok(!(await s.send('filters')).enabled.includes('Georgian'));
});

test('a change drops the prepared lists in the same save, and a failed save keeps them',async()=>{
  const db={};
  let s=start(db);await s.settled();
  let full=false;
  s=start(db,{fail:o=>full && 'filters' in o});await s.settled();
  full=true;
  assert.match((await s.send('rules',{custom:'||new.test^'})).error,/disk full/);
  assert.ok(db.prepared.text);assert.equal(await s.blocks('new.test'),false);
  full=false;
  const saves=[];
  s=start(db,{fail:o=>{saves.push(o);return false;}});await s.settled();
  await s.send('rules',{custom:'||new.test^'});
  assert.equal(saves.find(o=>'filters' in o).prepared,null);
  // Firefox closed before the lists were prepared: the next start compiles.
  db.prepared=null;
  s=start(db);
  assert.ok(await s.blocks('new.test'));
});

test('lists that were being prepared never go back over newer ones that are being saved',async()=>{
  const db={}, records=[];
  // The first start prepares its lists while My filters is being saved.
  const s=start(db,{fail:o=>{if(o.prepared) records.push(o.prepared.saved.custom);return false;},
    slow:async o=>{if('filters' in o) await new Promise(done=>setTimeout(done,150));}});
  const saving=s.send('rules',{custom:'||new.test^'});
  await saving;
  assert.ok(!records.includes(''),'nothing from before is written meanwhile');
  await s.settled();
  assert.deepEqual(records,['||new.test^']);assert.equal(db.prepared.saved.custom,'||new.test^');
  assert.ok(await start(db).blocks('new.test'));
});

test('prepared lists from another version, or older than the saved filters, are not used',async()=>{
  const db={};
  let s=start(db);await s.settled();
  db.filters={lists:{},custom:'||added-by-older-version.test^',ge:true,geDefault:true,dates:{},off:{}};
  s=start(db,{version:'1.1'});
  assert.ok(await s.blocks('added-by-older-version.test'),'an update compiles the saved filters');
  await s.settled();
  db.filters={...db.filters,custom:'||added-later.test^'};
  s=start(db,{version:'1.1'});
  s.listeners.installed[0]({reason:'update',previousVersion:'1.0'});await s.settled();
  assert.ok(await s.blocks('added-later.test'),'coming back from another version checks them again');
  db.prepared.text='{';
  s=start(db,{version:'1.1'});
  assert.ok(await s.blocks('added-later.test'),'a damaged record is not used');
});

test('a list added by link blocks, survives a restart, updates and can be removed',async()=>{
  const url='https://lists.test/a.txt', db={};
  const network={[url]:'! Title: My list\n||linked.test^\n','https://lists.test/hosts.txt':'# Title: Hosts\n0.0.0.0 host-a.test\n127.0.0.1 localhost\n',
    'https://lists.test/page.html':'<!doctype html><title>x</title>'};
  let s=start(db,{network});
  for(const [bad,why] of [['http://lists.test/a.txt',/HTTPS/],['https://u:p@lists.test/a.txt',/user name/],['https://lists.test/page.html',/web page/],['nonsense',/full link/]])
    assert.match((await s.send('addLink',{url:bad})).error,why);
  let r=await s.send('addLink',{url});
  assert.equal(r.links[0].label,'My list');assert.ok(await s.blocks('linked.test'));
  // Every step of a redirect is upgraded, only while the list downloads.
  const [,redirect,step]=s.requests.at(-1);
  assert.equal(redirect,'follow');assert.equal(step.upgradeToSecure,true);
  assert.equal(s.listeners.filter[0]({tabId:-1,url:'http://x.test/',originUrl:'moz-extension://test/x'}).upgradeToSecure,undefined);
  assert.match((await s.send('addLink',{url})).error,/already added/);
  // name##selector is a filter for that site, not a host with a comment.
  network['https://lists.test/hide.txt']='! Title: Hide\nnews.test##.ad\nshop.test#@#.promo\nads-only.test # comment\n';
  r=await s.send('addLink',{url:'https://lists.test/hide.txt'});
  assert.equal(await s.blocks('news.test'),false);assert.equal(await s.blocks('shop.test'),false);assert.ok(await s.blocks('ads-only.test'));
  assert.equal(r.stats.Link2.cosmetic,2);await s.send('removeLink',{name:'Link2'});
  await s.send('addLink',{url:'https://lists.test/hosts.txt'});await s.settled();
  assert.ok(await s.blocks('host-a.test'));
  network[url]='! Title: My list\n||linked.test^\n||linked-new.test^\n';
  s=start(db,{network});
  assert.ok(await s.blocks('linked.test'));
  r=await s.send('refreshLists');
  assert.ok(r.updated.includes('Link1'));assert.ok(await s.blocks('linked-new.test'));
  await s.send('removeLink',{name:'Link1'});await s.settled();
  assert.equal(await s.blocks('linked.test'),false);assert.ok(await s.blocks('host-a.test'));
  // A web page can't add one.
  assert.equal((await s.listeners.message[0]({action:'addLink',url},{url:'https://news.test/',tab:{id:1},frameId:0}))?.links,undefined);
});
