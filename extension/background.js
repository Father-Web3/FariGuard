/* Fari Guard • GPL-3.0 */
'use strict';
(() => {
  const api=browser, db=api.storage.local, session=api.storage.session;
  const pages=new Map(), tests=new Map(), timers=new Map(), markers=new Map();
  const types=['script','sub_frame','image','media','font','xmlhttprequest','websocket','beacon','ping','object'];
  let saved={lists:{},custom:'',dates:{},off:{},links:{}}, rules=Feeds.build(saved);
  const targets=new Map(),redirects=new Map();
  let writing=false;
  let builtInList='';
  let config=structuredClone(Engine.defaults), pack, base, decide=Engine.compile(config), loaded=false, updating=false;
  const cleaned=new Map();
  function normalize(c) {
    for(const key of ['sites','families','hidden']) c[key]=Object.assign(Object.create(null),c[key]);
    return c;
  }
  let lastSite,lastFamily;
  function profile(site) {
    const exact=config.sites[site];
    if(exact?.mode) return exact;
    if(lastSite!==site) {lastSite=site;lastFamily=FilterSyntax.registrable(site);}
    return config.families[lastFamily];
  }
  // Known malware hosts: the packaged copy, or a newer download when daily
  // checks are on. Passes from the warning page are per tab, in session memory.
  let danger={set:new Set(),updated:'',source:''}, packagedDanger=danger;
  const passes=new Map();
  // ---------- Prepared lists ----------
  // Compiling every list takes most of the time Firefox needs before the first
  // page can load. So after each change the compiled lists are prepared in a
  // worker and saved, and the next start reads them back. The record goes
  // whenever the saved filters change, in the same storage call, and only fits
  // the version that made it. Without it, startup compiles the lists' text.
  const PREPARED=1, VERSION=api.runtime.getManifest?.().version||'';
  const read=path=>fetch(api.runtime.getURL(path)).then(r=>r.text());
  // One attempt at a time, kept once it works.
  const once=load=>{let job;return ()=>job??=load().catch(e=>{job=undefined;throw e;});};
  // Texts load at startup only when they are needed. saved.lists is null while
  // the downloaded ones are still in storage.
  const packagedTexts=once(async()=>{
    const [EasyList,EasyPrivacy,Georgian]=await Promise.all(['easylist.txt','easyprivacy.txt','georgian.txt'].map(f=>read(f).catch(()=>'')));
    Feeds.install({EasyList,EasyPrivacy,Georgian});
  });
  // My filters as it is stored, when that isn't text. It stays there until the
  // person writes a new one.
  let unread;
  function stored(filters,custom) {
    unread=typeof filters?.custom==='string'?undefined:filters?.custom??undefined;
    return Feeds.tidy(filters,custom);
  }
  const kept=next=>unread===undefined || next.custom?next:{...next,custom:unread};
  async function whole() {
    await packagedTexts();
    if(!saved.lists) {
      const was=saved, {filters}=await db.get('filters');
      if(saved===was) saved={...was,lists:stored(filters)?.lists||{}};
    }
    return saved;
  }
  let facts;
  const report=()=>({...Feeds.report(saved,rules,facts),earlier:checks.earlier});
  function prepareAway(input) {
    if(typeof Worker==='undefined') return Promise.resolve().then(()=>Filters.prepare(input));
    return new Promise((done,fail)=>{
      const worker=new Worker('prepare.js');
      const end=(settle,value)=>{worker.terminate();settle(value);};
      worker.onmessage=({data})=>data.error?end(fail,Error(data.error)):end(done,data.text);
      worker.onerror=e=>end(fail,Error(e.message||'Worker failed'));
      worker.postMessage(input);
    });
  }
  // replacing: lists are being saved and aren't in use yet. A preparation that
  // began before must not put the lists from before back over them.
  let preparing=0, replacing=0;
  async function replace(write) {
    replacing++;preparing++;
    let done=false;
    try {const result=await write();done=true;return result;}
    finally {replacing--;if(!done) prepareSoon();}
  }
  async function prepare() {
    if(replacing || unreadable || !FilterSyntax.ready) return;
    const turn=++preparing, index=rules, {lists,...rest}=await whole();
    const input=Feeds.sources({lists,...rest}), failures=index.failures||{};
    for(const name of Object.keys(failures)) delete input[name];
    const text=await prepareAway(input);
    // A newer change prepares its own.
    if(turn!==preparing || index!==rules) return;
    await db.set({prepared:{format:PREPARED,version:VERSION,saved:rest,facts,failures,stats:index.stats,text}});
  }
  const prepareSoon=()=>{prepare().catch(e=>console.warn('Lists not prepared',e.message));};
  const {plain}=Engine, texts=list=>Array.isArray(list) && list.every(x=>typeof x==='string');
  // Whether every part of the record is what prepare() saves.
  const soundRecord=({saved:s,facts:f,failures,stats})=>plain(s) && typeof s.custom==='string' && plain(s.dates) && plain(s.off) &&
    plain(s.links) && Object.values(s.links).every(l=>texts([l?.url,l?.title])) &&
    plain(f) && texts(f.enabled) && texts(f.scams) && plain(f.builtIn) && Object.values(f.builtIn).every(plain) &&
    plain(failures) && plain(stats) && Object.values(stats).every(x=>texts(x?.examples));
  // Uses the prepared lists. False when there are none for this version.
  function recall(record) {
    if(record?.format!==PREPARED || record.version!==VERSION) return false;
    if(!soundRecord(record)) {console.warn('Prepared lists damaged');return false;}
    try {rules=Filters.load(record.text,record.stats);}
    catch(e) {console.warn('Prepared lists unusable',e.message);return false;}
    rules.failures=record.failures;facts=record.facts;saved={...record.saved,lists:null};
    return true;
  }
  let mine, mineOf;
  const compile=()=>{
    if(mineOf!==saved.custom) mine=Engine.exceptions(mineOf=saved.custom);
    decide=Engine.compile(config,pack?.set,rules,profile,danger.set,facts?.scams,mine);
    fixes.clear();
  };
  const mode=site=>profile(site)?.mode || config.mode;
  // The scriptlets for a site. They stop with Off and with the hiding switch.
  const fixes=Fixes(api), scriptsFor=site=>config.cosmetic && mode(site)!=='off'?rules.scripts(site):null;
  function answer(d) {
    if(d.tabId<0) return fromWorker(d);
    const result=filter(d);
    if(result.cancel || result.redirectUrl) return result;
    letThrough(d);
    if(d.type!=='main_frame') return result;
    const h=Engine.host(d.url), wait=h && fixes.before(d.tabId,h,d.method,scriptsFor(h),d.requestId);
    return wait?wait.then(()=>result):result;
  }
  function source(d,p) {
    if(d.type==='main_frame') return Engine.host(d.url);
    const top=d.frameAncestors?.find(frame=>frame.frameId===0);
    return Engine.host(top?.url) ||
      ((d.frameId===0 || d.parentFrameId===0 && d.type==='sub_frame') && Engine.host(d.documentUrl)) ||
      p?.site || Engine.host(d.documentUrl) || Engine.host(d.originUrl);
  }
  // A trial applies while it runs and only on its own site. After it ends
  // it can still be kept for 10 minutes, so a slow check isn't lost.
  const KEEP_AFTER=600000;
  function recentTest(id,site) {
    const t=tests.get(id);
    if(t?.until && t.until+KEEP_AFTER<=Date.now()) {tests.delete(id);return;}
    return t?.site===site?t:undefined;
  }
  const currentTest=(id,site)=>{
    const t=recentTest(id,site);
    return t && (!t.until || t.until>Date.now())?t:undefined;
  };
  // Services a trial didn't help with, per tab and site, so Fix this site
  // moves on to the next one.
  const tried=new Map();
  function giveUp(id,site,key) {
    if(tried.get(id)?.site!==site) tried.set(id,{site,keys:new Set()});
    tried.get(id).keys.add(key);persist();
  }
  function badge(id) {
    if(timers.has(id)) return;
    timers.set(id,setTimeout(()=>{
      timers.delete(id);
      const p=pages.get(id);
      const text=!p || !config.badge ? '' : mode(p.site)==='off' ? 'OFF' :
        p.blocked ? (p.blocked>999?'999+':String(p.blocked)) : '';
      api.browserAction.setBadgeText({tabId:id,text}).catch(()=>{});
    },120));
  }
  function begin(id,site) {
    const p={site,blocked:0,cleaned:0,popups:0,rows:new Map()};
    pages.set(id,p);
    badge(id);persist();return p;
  }
  // What blocked a request, in words for Fix this site: the kind of cause, the
  // list or setting, and the filter or domain in it. Firefox asks Fari Guard
  // about every request, so this is the filter that decided, not a guess.
  function cause({reason,kind,rule,target},h) {
    if(rule) {
      const list=Feeds.about(saved,rule.name);
      return {kind:kind==='list'?list.kind:kind,list:list.label,filter:rules.filterOf(rule,h)};
    }
    switch(kind) {
      case 'mine': return {kind,list:'Your blocked domains',filter:Engine.suffix(h,new Set(config.block))};
      case 'site': return {kind,list:'Saved for this site',filter:''};
      case 'malware': return {kind,list:'URLhaus malware list',filter:Engine.suffix(h,danger.set)};
      case 'scam': return {kind,list:'Fari List',filter:'||'+Engine.suffix(h,new Set(facts.scams))+'^$document'};
      case 'address': return {kind,list:'Fari Guard’s ad addresses',filter:''};
      case 'tracker': return {kind,list:'Firefox’s tracker list',filter:''};
      case 'profile': return {kind,list:reason.split(' ')[0]+' profile',filter:''};
      case 'font': return {kind,list:'Block third-party fonts',filter:''};
    }
    // A domain list: for the host itself, or for the name its DNS alias points to.
    const name=target||h, out={kind,list:'Fari Guard’s ad domains',filter:Engine.suffix(name,Engine.builtin)};
    if(!out.filter && (out.filter=Engine.suffix(name,pack?.set))) out.list='HaGeZi Light';
    if(!out.filter) {out.list='Your blocked domains';out.filter=Engine.suffix(name,new Set(config.block));}
    if(target) out.target=target;
    return out;
  }
  // A row names up to three causes. They are worked out when they first show
  // up, so a later change to the lists can't put another name on them, and no
  // address has to be kept.
  function record(id,p,h,type,hit) {
    p.blocked++;
    if(type==='popup') p.popups++;
    const key=h+'|'+type;
    let row=p.rows.get(key);
    if(row) row.count++;
    else if(p.rows.size<120) p.rows.set(key,row={key,host:h,type,reason:hit.reason,count:1,by:[],seen:[]});
    if(row && row.seen.length<3) {
      const mark=hit.rule||hit.reason;
      if(!row.seen.includes(mark)) {
        row.seen.push(mark);
        // A row that came back with its tab has its causes, but not the marks.
        const why=cause(hit,h);
        if(row.by.length<3 && !row.by.some(c=>c.kind===why.kind && c.list===why.list && c.filter===why.filter)) row.by.push(why);
      }
    }
    badge(id);persist();
  }
  function popupHit(p,url,id,type) {
    if(!p || mode(p.site)==='off') return false;
    const h=Engine.host(url);
    if(!h || h===p.site || currentTest(id,p.site)?.key===h+'|'+type) return false;
    const hit=decide({url,type,thirdParty:true},p.site,'balanced');
    if(!hit?.cancel) return false;
    record(id,p,h,type,hit);
    return true;
  }
  // A new tab that opens on a page of the same site is followed: some of those
  // pages go on to an ad site by themselves. For 5 seconds from when it shows
  // (OPENING: if it ever does), and only until the person does something there.
  const OPENING=15000, FOLLOW=5000;
  const related=(h,site)=>party(h)===party(site);
  function follow(id,opener) {
    targets.set(id,{id:opener.id,page:opener.page,until:Date.now()+OPENING,own:true});
    // Its page may have asked for its styles already.
    api.tabs.sendMessage(id,{action:'followed'},{frameId:0}).catch(()=>{});
  }
  // The person clicked or typed in the tab, so where it goes is up to them.
  function touched(id) {
    const opener=targets.get(id);
    if(opener?.own && !opener.closing) targets.delete(id);
  }
  // A request for the page in a new tab that a page opened: the first one, or
  // any while it is followed. Answers only if it may be a blocked pop-up, so no
  // other tab waits for anything.
  function popupRequest(d,h,opener) {
    const id=d.tabId;
    if(opener.closing) return {cancel:true};
    const hit=()=>config.popups && opener.page===pages.get(opener.id) && mode(h)!=='off' && popupHit(opener.page,d.url,opener.id,'popup');
    if(opener.own) {
      // Without an originUrl the person typed the address.
      if(opener.until<=Date.now() || !d.originUrl) targets.delete(id);
      if(!targets.has(id) || related(h,opener.page.site)) return;
    } else if(!opener.host) {
      targets.delete(id);
      if(opener.until<=Date.now()) return;
      if(d.originUrl && related(h,opener.page.site)) follow(id,opener);
      if(!hit()) return;
      // Without an originUrl the person typed the address, so their tab stays.
      if(d.originUrl) {
        opener.closing=true;targets.set(id,opener);
        api.tabs.get(id).then(tab=>tab.pinned?targets.delete(id):api.tabs.remove(id)).catch(()=>targets.delete(id));
      }
      return {cancel:true};
    }
    // Opened straight to a blocked site. Firefox reports the tab before it asks
    // about this request, so the site is never asked. A pinned tab loads it.
    else if(opener.host!==h) return;
    opener.closing=true;
    return api.tabs.get(id).then(tab=>{
      if(tab.pinned || !hit()) {
        // A normal site may redirect to an ad site before it shows anything.
        opener.closing=false;
        if(tab.pinned || !opener.own) targets.delete(id);
        return filter(d,true);
      }
      api.tabs.remove(id).catch(()=>targets.delete(id));
      return {cancel:true};
    },()=>({cancel:true}));
  }
  // Private tabs are filtered like any other. What they record (blocked rows,
  // counters, tests) lives only in memory and goes when the tab closes.
  // Firefox for Android leaves thirdParty and incognito out of request
  // details. Work them out the same way: third party means a different
  // registrable domain from the page, and private comes from the tab. A tab
  // whose privacy isn't known yet counts as private, so nothing optional
  // (like the DNS check) runs for it.
  const tabPrivacy=new Map();
  api.tabs.onCreated?.addListener(t=>{tabPrivacy.set(t.id,!!t.incognito);persist();});
  api.tabs.query?.({}).then(tabs=>{for(const t of tabs) tabPrivacy.set(t.id,!!t.incognito);}).catch(()=>{});
  // Android can stop the background process. Session storage is kept in
  // memory until the browser closes, so the current tab can come back.
  // Private tabs, and those whose privacy isn't known, stay out of that
  // record. Desktop Firefox never stops the process, so it keeps none.
  let saving, keeps=false;
  function persist() {
    if(!keeps || saving) return;
    saving=setTimeout(()=>{
      saving=undefined;
      const open=id=>tabPrivacy.get(id)===false;
      // What a row has seen are the filters themselves, too much to save.
      const tabs=[...pages].filter(([id])=>open(id)).map(([id,p])=>[id,{site:p.site,blocked:p.blocked,cleaned:p.cleaned,popups:p.popups,rows:[...p.rows.values()].map(({seen,...r})=>r)}]);
      session.set({tabs,tests:[...tests].filter(([id])=>open(id)),passes:[...passes].filter(([id])=>open(id)).map(([id,set])=>[id,[...set]]),
        markers:[...markers].filter(([id])=>open(id)),privacy:[...tabPrivacy],
        tried:[...tried].filter(([id])=>open(id)).map(([id,t])=>[id,{site:t.site,keys:[...t.keys]}])}).catch(()=>{});
    },300);
  }
  async function restoreTabs() {
    if(!session || (await api.runtime.getPlatformInfo?.().catch(()=>null))?.os!=='android') return;
    keeps=true;
    const s=await session.get(['tabs','tests','passes','markers','privacy','tried']).catch(()=>({}));
    const each=(list,put)=>{if(Array.isArray(list)) for(const x of list) try {put(x);} catch {}};
    // What happened since the start is newer than the record.
    each(s.privacy,([id,v])=>{if(Number.isInteger(id) && !tabPrivacy.has(id)) tabPrivacy.set(id,!!v);});
    const open=id=>tabPrivacy.get(id)===false;
    each(s.tabs,([id,p])=>{if(Number.isInteger(id) && open(id) && !pages.has(id) && p && typeof p.site==='string') pages.set(id,{site:p.site,blocked:p.blocked||0,cleaned:p.cleaned||0,popups:p.popups||0,rows:new Map((p.rows||[]).map(r=>[r.key,{by:[],...r,seen:[]}]))});});
    each(s.tests,([id,t])=>{if(Number.isInteger(id) && open(id) && t && typeof t==='object') tests.set(id,t);});
    each(s.passes,([id,list])=>{if(Number.isInteger(id) && open(id) && Array.isArray(list)) passes.set(id,new Set(list.filter(h=>typeof h==='string')));});
    each(s.markers,([id,m])=>{if(Number.isInteger(id) && open(id) && !markers.has(id) && typeof m==='string') markers.set(id,m);});
    each(s.tried,([id,t])=>{if(Number.isInteger(id) && open(id) && t && typeof t.site==='string' && Array.isArray(t.keys)) tried.set(id,{site:t.site,keys:new Set(t.keys)});});
    persist();
  }
  // The registrable domain, from the public suffix list. A suffix the list
  // doesn't know follows its default rule: the last label is the suffix.
  const party=h=>{
    try {if(FilterSyntax.entity(h)) return FilterSyntax.registrable(h);} catch {}
    return /^\d+(?:\.\d+){3}$|:/.test(h)?h:h.split('.').slice(-2).join('.');
  };
  function complete(d,site,h) {
    if(d.thirdParty!==undefined && d.incognito!==undefined) return d;
    const filled={...d};
    if(filled.thirdParty===undefined) filled.thirdParty=d.type!=='main_frame' && party(h)!==party(site);
    if(filled.incognito===undefined) filled.incognito=tabPrivacy.get(d.tabId)??true;
    return filled;
  }
  // What pages were allowed to load last. A service worker can pass such a
  // request on, and Firefox then reports it again, as a data request of the
  // worker, whatever it was for the page.
  const through=new Set();
  const passing=(site,url)=>site+' '+url.slice(0,2000);
  function letThrough(d) {
    // A page belongs to its own worker, also in a frame.
    const site=Engine.host(d.type==='main_frame' || d.type==='sub_frame'?d.url:d.documentUrl);
    if(!site) return;
    const key=passing(site,d.url);
    // Asked for again, it counts as the latest.
    through.delete(key);
    if(through.size>=1000) through.delete(through.values().next().value);
    through.add(key);
  }
  // Service workers and shared workers have no tab. The page that starts one, or
  // the worker's own address, gives the site. Fari Guard's own downloads and
  // those of other extensions have none, and a file that is saved from a page has
  // another type.
  const workerTypes=new Set(['script','xmlhttprequest','websocket','beacon','ping']);
  function fromWorker(d) {
    if(!workerTypes.has(d.type)) return {};
    const h=Engine.host(d.url), from=d.documentUrl||d.originUrl, site=Engine.host(from);
    if(!h || from && !site) return {};
    const open=[...pages].filter(([id,p])=>!!tabPrivacy.get(id)===!!d.incognito && (p.site===site || !from));
    // A request without a site of its own can belong to any page that is open,
    // so each of them has to agree.
    const results=(from?[site]:[...new Set(open.map(([,p])=>p.site))]).map(s=>workerAnswer(d,s,h));
    const [result]=results;
    if(!result || results.includes(null)) return {};
    if(from || results.length===1) for(const [id,p] of open) record(id,p,h,d.type,result);
    return result.redirectUrl && from?{redirectUrl:result.redirectUrl}:{cancel:true};
  }
  function workerAnswer(d,site,h) {
    if(mode(site)==='off' || through.has(passing(site,d.url))) return null;
    // Under a frame of another site Firefox calls all of them third party.
    d=complete({...d,thirdParty:undefined},site,h);
    const result=decide(d,site,mode(site),h,[...passes.values()].some(hosts=>hosts.has(h)));
    if(!result) return null;
    const key=h+'|'+d.type;
    for(const id of tests.keys()) if(currentTest(id,site)?.key===key) return null;
    return result;
  }
  // asked: popupRequest has let this one through.
  function filter(d,asked) {
    const id=d.tabId, h=Engine.host(d.url);
    if(!h) return {};
    // Firefox's name for a picture from srcset or <picture>. Filters, profiles
    // and exceptions know it as an image.
    if(d.type==='imageset') d={...d,type:'image'};
    let p=pages.get(id);
    if(d.type==='main_frame') {
      const hop=redirects.get(id);
      redirects.delete(id);
      if(config.redirects && hop && hop.id===d.requestId && hop.to===h && hop.until>Date.now()
        && d.method==='GET' && mode(h)!=='off' && popupHit(p,d.url,id,'redirect')) return {cancel:true};
      const opener=targets.get(id), answer=opener && !asked && popupRequest(d,h,opener);
      if(answer) return answer;
      if(cleaned.get(id)?.requestId!==d.requestId) cleaned.delete(id);
    }
    const site=source(d,p);
    if(!site) return {};
    d=complete(d,site,h);
    // Never attribute an unloading document's activity to its replacement.
    if(p?.site!==site) p=undefined;
    const result=decide(d,site,mode(site),h,!!passes.get(id)?.has(h));
    if(result?.warn) return {redirectUrl:api.runtime.getURL('blocked.html')+'#'+encodeURIComponent(d.url)};
    if(!result) {
      if(config.cname && mode(site)!=='off' && Aliases.eligible(d,site,h) &&
          !decide.permits(h,d.type,site) && currentTest(id,site)?.key!==h+'|'+d.type) {
        return Aliases.resolve(h).then(target=>{
          if(!config.cname || (p && pages.get(id)!==p) || mode(site)==='off' ||
             currentTest(id,site)?.key===h+'|'+d.type || !decide.alias(h,target,d.type,site)) return {};
          if(p) record(id,p,h,d.type,{reason:'CNAME · '+target,kind:'alias',target});
          return {cancel:true};
        });
      }
      return {};
    }
    if(result.redirectUrl && d.type==='main_frame') {
      // A site can put the parameter back, by a redirect or from the page itself.
      // Cleaning again would go on without end, so then its address stays.
      const to=result.redirectUrl, before=cleaned.get(id)?.to||[], bare=url=>url?.split('#')[0];
      const left=before.includes(to) || bare(d.originUrl)===bare(to);
      cleaned.set(id,{requestId:d.requestId,site:h,to:[...before,to],left});
      return left?{}:{redirectUrl:to};
    }
    if(d.type==='main_frame') {
      // A blocked page visit belongs to the page the visitor is leaving.
      // Fix this site can then show it, test it and keep an exception there.
      const from=pages.get(id), key=h+'|main_frame';
      if(currentTest(id,site)?.key===key) return {};
      if(from && (currentTest(id,from.site)?.key===key || config.sites[from.site]?.rules?.[key]==='allow')) return {};
      if(from) record(id,from,h,'main_frame',result);
      return {cancel:true};
    }
    if(currentTest(id,site)?.key===h+'|'+d.type) return {};
    if(p) record(id,p,h,d.type,result);
    return result.redirectUrl?{redirectUrl:result.redirectUrl}:{cancel:true};
  }
  // Storage can fail (a damaged profile, a full disk). Settings that can't be
  // read are not the same as a fresh install: the packaged lists protect, but
  // until a read works nothing is saved, scheduled or downloaded, so the
  // stored settings can't be overwritten.
  let unreadable=true;
  const UNREADABLE='Fari Guard can’t read its saved settings right now, so nothing was changed. Protection stays on.';
  const writable=()=>{if(unreadable) throw Error(UNREADABLE);};
  // The reason comes from the browser, in English.
  const unsaved=e=>{throw Error('The browser couldn’t save this: '+e.message);};
  async function readStored(waits,keys=['config','list','malware','prepared','checks']) {
    for(const wait of waits) {
      if(wait) await new Promise(done=>setTimeout(done,wait));
      try {return await db.get(keys);}
      catch(e) {console.error('Settings unreadable',e);}
    }
    return null;
  }
  const ready=(async()=>{
    const [local,raw,suffixes,malware]=await Promise.all([readStored([0,150,600]),
      read('light.txt'),read('public_suffix_list.dat').catch(()=>''),read('malware.txt').catch(()=>''),restoreTabs()]);
    // Base protection must still start if the optional suffix index is damaged.
    try {FilterSyntax.installSuffixes(suffixes);}
    catch {console.warn('Entity filters disabled. Missing public suffix data.');}
    try {danger=packagedDanger={...Feeds.readMalware(malware),source:'built in'};}
    catch(e) {console.warn('Malware list unusable',e.message);}
    builtInList=raw;
    api.browserAction.setBadgeBackgroundColor({color:'#12634f'}).catch(()=>{});
    await applyStored(local);
  })().catch(e=>{
    // Whatever failed, filter with what is loaded instead of nothing.
    console.error('Fari Guard startup',e);
    try {compile();} catch {}
  }).finally(()=>{loaded=true;});
  // Puts stored settings and lists to use, at startup and again when storage
  // that failed can be read after all. null means they couldn't be read: the
  // built-in lists and defaults then run in memory only.
  const builtIn=()=>base??=Engine.checked(builtInList);
  const domainVersion=text=>/^# Version:\s*([\d.]+)/m.exec(text)?.[1]||'';
  const known=()=>[domainVersion(builtInList),packagedDanger.updated];
  // refused: since when a list's publisher has served a copy that looks wrong.
  // over: the packaged version that the saved domain or malware list replaced.
  // earlier: which lists have a copy to go back to (Feeds.keep).
  let checks={refused:{},over:{},earlier:{}};
  // Runs with the refusals so far, and saves them when they changed.
  async function judged(work) {
    const before=JSON.stringify(checks);
    try {return await work(checks.refused);}
    finally {if(JSON.stringify(checks)!==before) await db.set({checks}).catch(e=>console.warn('Refused lists not saved',e.message));}
  }
  // The copies the person went back from, to know them when a publisher still
  // has them. Mostly there are none, and nothing is read.
  async function leftCopies() {
    const names=Object.keys(checks.earlier).filter(n=>checks.earlier[n].undo && !['HaGeZi','malware'].includes(n));
    const found=names.length?await db.get(names.map(Feeds.copyKey)):{};
    return Object.fromEntries(names.map(n=>[n,found[Feeds.copyKey(n)]]));
  }
  async function earlierCopy(name) {
    const entry=Object.hasOwn(checks.earlier,name)?checks.earlier[name]:undefined, text=entry && (await db.get(Feeds.copyKey(name)))[Feeds.copyKey(name)];
    if(typeof text!=='string') throw Error('There is no earlier copy of this list');
    return {...entry,text};
  }
  let recalled=false, untouched;
  async function applyStored(local) {
    unreadable=!local;
    untouched??=!!local && !Object.keys(local).length;
    local ||= {};
    recalled=recall(local.prepared);
    if(!recalled) {
      const [filters]=await Promise.all([unreadable?null:readStored([0,150,600],['filters']),packagedTexts()]);
      unreadable=!filters;
      local.filters=filters?.filters;
    }
    checks={refused:Feeds.numbers(local.checks?.refused),over:Feeds.numbers(local.checks?.over),earlier:Feeds.copies(local.checks?.earlier)};
    danger=packagedDanger;
    if(local.malware) try {
      const list=Feeds.readMalware(local.malware);
      if(Feeds.keeps(list.updated,danger.updated,checks.over.malware,known())) danger={...list,source:'downloaded'};
    } catch(e) {console.warn('Malware list unusable',e.message);}
    // Only the newer of the two domain lists is read in full.
    const own=domainVersion(builtInList), version=local.list && domainVersion(local.list);
    pack=undefined;
    if(version && (version===own || Feeds.keeps(version,own,checks.over.HaGeZi,known()))) try {pack=Engine.checked(local.list);} catch {}
    pack??=builtIn();
    const settings=Engine.tidy(local.config);
    config=normalize({...config,...settings});
    // 0.3.8 turns daily list updates on by default. Settings saved by an
    // earlier version get them on once; after that the person's choice stays.
    // Saving the marker is best effort: protection starts either way. Damaged
    // settings stay as they are until the person changes something.
    if(!config.autoDefault) {
      config.auto=true;config.autoDefault=true;
      if(local.config && JSON.stringify(settings)===JSON.stringify(local.config)) db.set({config}).catch(e=>console.warn('Could not save settings',e.message));
    }
    // Built-in lists apply on a fresh install too, before anything is saved.
    if(!recalled) restore(local.filters,local.prepared?.saved?.custom);
    Feeds.overtaken(checks.earlier,Feeds.inUse(facts,{HaGeZi:pack?.version===own?own:'',malware:danger===packagedDanger?danger.updated:''}));
    compile();
    if(unreadable) {api.alarms.create('recover',{delayInMinutes:1});return;}
    await schedule().catch(e=>console.warn('Daily check not scheduled',e.message));
  }
  // Compiles the saved texts, when there are no prepared lists to start from.
  function restore(filters,custom) {
    try {
      const known=stored(filters,custom);
      if(known) {
        const upgraded=Feeds.upgrade(known);
        rules=Feeds.restore(upgraded);saved=upgraded;
        if(upgraded!==known) db.set({filters:kept(upgraded)}).catch(e=>console.warn('Could not save filters',e.message));
      }
      else rules=Feeds.restore(saved);
      facts=Feeds.facts(saved);
      // Not while the first pages are loading.
      setTimeout(prepareSoon,1000);
    } catch(e) {console.error('Could not restore extra lists',e.message);}
  }
  // A new install opens the setup page (setup.html), once. That is saved first,
  // so nothing can open it a second time. Without a window for it (due), the
  // next start of the browser tries again.
  async function openSetup() {
    await db.set({setup:'open'});
    await api.tabs.create({url:api.runtime.getURL('setup.html')}).catch(()=>db.set({setup:'due'}));
  }
  const newHere=async()=>untouched && !Object.keys(await db.get(['setup','language','filters'])).length;
  api.runtime.onStartup?.addListener(()=>ready.then(async()=>{
    if((await db.get('setup')).setup==='due') await openSetup();
  }).catch(e=>console.warn('Setup page not opened',e.message)));
  // After any install or update the saved texts decide again. Another version
  // may have changed them without knowing about the prepared lists.
  api.runtime.onInstalled?.addListener(({reason}={})=>ready.then(async()=>{
    if(reason==='install' && await newHere()) await openSetup().catch(e=>console.warn('Setup page not opened',e.message));
    if(!recalled || writing) return;
    writing=true;
    try {
      const {filters}=await db.get('filters');
      await packagedTexts();
      const {custom}=saved;
      saved={lists:{},custom:'',dates:{},off:{},links:{}};
      restore(filters,custom);compile();
      for(const page of pages.values()) delete page.injection;
      announce('filters');
    } finally {writing=false;}
  }).catch(e=>console.warn('Saved lists not checked',e.message)));
  let recovering;
  function recover() {
    if(!unreadable) return Promise.resolve();
    return recovering ??= (async()=>{
      const local=await readStored([0]);
      if(!local) {api.alarms.create('recover',{delayInMinutes:1});return;}
      await applyStored(local);
      for(const page of pages.values()) delete page.injection;
      for(const id of pages.keys()) badge(id);
      announce('config');announce('filters');
    })().finally(()=>{recovering=undefined;});
  }
  // Tells open Settings pages to read again after something changed.
  const announce=changed=>{try {api.runtime.sendMessage?.({changed})?.catch?.(()=>{});} catch {}};
  // A list link may redirect. Each step goes out over HTTPS or not at all.
  // Only Fari Guard's own requests are touched, and only during such a download.
  const ownPages=api.runtime.getURL('');
  api.webRequest.onBeforeRequest.addListener(d=>Feeds.following() && d.tabId<0 && (d.originUrl||d.documentUrl||'').startsWith(ownPages)?{upgradeToSecure:true}:{},
    {urls:['http://*/*'],types:['xmlhttprequest']},['blocking']);
  Feeds.followRedirects(true);
  api.webRequest.onBeforeRequest.addListener(d=>loaded?answer(d):ready.then(()=>answer(d)),
    {urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},['blocking']);
  api.webRequest.onBeforeRedirect.addListener(d=>{
    if(!config.redirects || d.tabId<0 || d.statusCode<300 || d.statusCode>=400 ||
       d.method!=='GET' || d.type!=='main_frame') return;
    const to=Engine.host(d.redirectUrl);
    if(to && to!==Engine.host(d.url)) redirects.set(d.tabId,{id:d.requestId,to,until:Date.now()+10000});
  },{urls:['http://*/*','https://*/*'],types:['main_frame']});
  api.webRequest.onErrorOccurred?.addListener(d=>{
    fixes.failed(d.tabId,d.requestId);
    if(cleaned.get(d.tabId)?.requestId===d.requestId) cleaned.delete(d.tabId);
  },{urls:['http://*/*','https://*/*'],types:['main_frame']});
  api.tabs.onRemoved.addListener(id=>{
    cleaned.delete(id);targets.delete(id);redirects.delete(id);
    for(const [key,t] of targets) if(t.id===id) targets.delete(key);
    pages.delete(id);tests.delete(id);tried.delete(id);passes.delete(id);fixes.gone(id);markers.delete(id);tabPrivacy.delete(id);clearTimeout(timers.get(id));timers.delete(id);
    persist();
  });
  // One random marker per tab. A cached injection from the previous
  // document and the fresh one inserted at commit must always agree, even
  // when the content script asks before Firefox reports the commit. Pages
  // can read it, so it is never shared between tabs or windows: a private
  // window and a normal one can't be linked through it.
  function textMarker(id) {
    if(!markers.has(id)) {markers.set(id,'data-'+crypto.getRandomValues(new Uint32Array(2)).join('-'));persist();}
    return markers.get(id);
  }
  async function insert(id,code,frameId=0) {
    if(!code) return '';
    try {
      await api.tabs.insertCSS(id,{code,cssOrigin:'user',frameId,matchAboutBlank:!!frameId,runAt:'document_start'});
      return '';
    } catch {return code;}
  }
  function inject(id,page) {
    if(page.injection) return page.injection;
    const enabled=mode(page.site)!=='off', ads=enabled && config.cosmetic;
    const extra=ads?rules.styles(page.site):{hide:[],show:[]};
    const hidden=enabled?config.hidden[page.site]||[]:[];
    const marker=extra.tasks?.some(t=>t.base)?textMarker(id):'';
    const css=Cosmetics.build({extra,ads,hidden,marker});
    // The page only needs its text tasks. Selector lists stay here.
    page.injection=Promise.all([insert(id,css.generic),insert(id,css.specific)])
      .then(failed=>({ads,tasks:ads?extra.tasks:undefined,marker,fallback:failed.filter(Boolean).join('\n')}));
    return page.injection;
  }
  // What hides ads on a site, for its frames. The same few sites are framed
  // again and again.
  const looks=new Map();
  let looksOf;
  function look(site) {
    if(looksOf!==rules) {looks.clear();looksOf=rules;}
    let css=looks.get(site);
    if(!css) {
      if(looks.size>=50) looks.delete(looks.keys().next().value);
      const extra=rules.styles(site);
      const light=Cosmetics.light(extra), {specific}=Cosmetics.build({extra,ads:true,hidden:[]});
      looks.set(site,css={light,all:[specific,light?.rest].filter(Boolean).join('\n')});
    }
    return css;
  }
  // A frame without an address of its own belongs to the page around it.
  async function frameSite(d,page) {
    for(let f=d;f;f=await api.webNavigation.getFrame({tabId:d.tabId,frameId:f.parentFrameId}).catch(()=>null)) {
      const site=Engine.host(f.url);
      if(site || !/^(?:about|javascript):/.test(f.url)) return site;
      if(f.parentFrameId===0) return page.site;
    }
    return '';
  }
  // The styles for every site take a browser 3 to 13 MB in each frame, however
  // they are inserted: it shares nothing between documents. So a frame gets only
  // the few that are more than one class or ID. For the others Fari Guard looks
  // which classes and IDs are there: once the frame has been read, and again
  // half a second, 3 and 10 seconds later.
  const LOOKS=[0,500,2500,7000];
  async function skim(d,page,light) {
    const id=d.tabId, frameId=d.frameId, skims=page.skims??=new Map(), done=new Set();
    skims.set(frameId,d);
    for(const wait of LOOKS) {
      if(wait) await new Promise(next=>setTimeout(next,wait));
      const here=()=>pages.get(id)===page && skims.get(frameId)===d;
      if(!here()) return;
      const [names]=await api.tabs.executeScript(id,{code:'('+Cosmetics.names+')()',frameId,matchAboutBlank:true,runAt:'document_end'}).catch(()=>[]);
      if(!here() || !Array.isArray(names)) return;
      insert(id,light.pick(names.filter(s=>!done.has(s))),frameId);
      for(const s of names) done.add(s);
    }
  }
  // The site in the address bar decides whether anything is hidden, and the
  // frame's own site decides what. Firefox lets nobody into a frame from a data:
  // or blob: address, or into a sandboxed one without an address.
  async function injectFrame(d) {
    await ready;
    const page=pages.get(d.tabId);
    if(!page || !config.cosmetic || mode(page.site)==='off') return;
    // On the way back to a page, its frames can be reported before the page.
    // They have their styles since the first visit.
    const top=await api.webNavigation.getFrame({tabId:d.tabId,frameId:0}).catch(()=>null);
    if(Engine.host(top?.url)!==page.site) return;
    const site=await frameSite(d,page);
    if(!site) return;
    const css=look(site);
    insert(d.tabId,css.all,d.frameId);
    if(css.light) skim(d,page,css.light);
  }
  // Before version 153, Firefox reports a frame's document as committed while the
  // one before it is still there. Its next event comes when it has been read.
  const early=(async()=>parseInt((await api.runtime.getBrowserInfo()).version)<153)().catch(()=>false);
  api.webNavigation.onDOMContentLoaded?.addListener(async d=>{
    if(d.frameId===0) fixes.read(d.tabId);
    else if(d.tabId>=0 && await early) injectFrame(d);
  });
  api.webNavigation.onCommitted.addListener(d=>{
    if(d.tabId<0) return;
    if(d.frameId!==0) {early.then(e=>e || injectFrame(d));return;}
    const s=Engine.host(d.url), opener=targets.get(d.tabId);
    if(s && opener?.own && !opener.closing) {
      if(!related(s,opener.page.site)) targets.delete(d.tabId);
      else if(!opener.shown) {opener.shown=true;opener.until=Date.now()+FOLLOW;}
    }
    if(!s) {pages.delete(d.tabId);tests.delete(d.tabId);badge(d.tabId);}
    else {
      fixes.shown(d.tabId,s);
      const page=begin(d.tabId,s);
      const was=cleaned.get(d.tabId);
      if(was?.site===s && !was.left) page.cleaned=1;
      ready.then(()=>{if(pages.get(d.tabId)===page) inject(d.tabId,page);});
    }
    cleaned.delete(d.tabId);
  });
  // Only close new tabs reported by Firefox with a known source and blocked destination.
  api.webNavigation.onCreatedNavigationTarget.addListener(async d=>{
    if(!config.popups || d.tabId===d.sourceTabId) return;
    const p=pages.get(d.sourceTabId), h=Engine.host(d.url);
    if(!p || mode(p.site)==='off') return;
    // Firefox reports a javascript: address as it is. The tab is blank then too.
    if(!d.url || /^(?:about:blank(?:[?#]|$)|javascript:)/.test(d.url)) {
      targets.set(d.tabId,{id:d.sourceTabId,page:p,until:Date.now()+2500});return;
    }
    if(!h || mode(h)==='off') return;
    const hit=h!==p.site && decide({url:d.url,type:'popup',thirdParty:true},p.site,'balanced');
    if(!hit?.cancel) {
      if(related(h,p.site)) follow(d.tabId,{id:d.sourceTabId,page:p});
      return;
    }
    if(currentTest(d.sourceTabId,p.site)?.key===h+'|popup') return;
    // Usually the request comes next and popupRequest closes the tab. If the
    // request came before this report, or there is none, it closes here.
    const target={id:d.sourceTabId,page:p,host:h};
    targets.set(d.tabId,target);
    try {
      const tab=await api.tabs.get(d.tabId);
      if(target.closing) return;
      targets.delete(d.tabId);
      if(!config.popups || p!==pages.get(d.sourceTabId) || mode(p.site)==='off' ||
         mode(h)==='off' || currentTest(d.sourceTabId,p.site)?.key===h+'|popup') return;
      if(tab.pinned || (tab.url && tab.url!=='about:blank' && Engine.host(tab.url)!==h)) return;
      target.closing=true;targets.set(d.tabId,target);
      await api.tabs.remove(d.tabId);
      record(d.sourceTabId,p,h,'popup',hit);
    } catch {targets.delete(d.tabId);}
  });
  const DAY=86400000;
  async function schedule() {
    await api.alarms.clear('list');
    if(!config.auto) return db.remove(['retry']);
    const now=Date.now(), {nextUpdate}=await db.get('nextUpdate');
    const when=Number.isFinite(nextUpdate)?Math.min(now+86400000,Math.max(now+1000,nextUpdate)):now+86400000;
    await db.set({nextUpdate:when});
    api.alarms.create('list',{when,periodInMinutes:1440});
  }
  // After a check: the next one a day later, or sooner for the lists that
  // couldn't be downloaded, after 1, 2 and 4 hours. retry: those lists, the
  // tries so far, and when the daily check is due.
  async function plan(failed,last) {
    if(!config.auto) return;
    const now=Date.now(), tries=last?.tries>0?last.tries:0, daily=last?.daily>now && last.daily<now+DAY?last.daily:now+DAY;
    const soon=failed.length && tries<3?now+3600000*2**tries:0, when=soon && soon<daily?soon:daily;
    if(when===daily) await db.remove(['retry']);
    await db.set({nextUpdate:when,...(when===daily?{}:{retry:{names:failed,tries:tries+1,daily}})});
    if(config.auto) api.alarms.create('list',{when,periodInMinutes:1440});
  }
  // The domain or malware list in use, to keep when another takes its place.
  async function domainCopy(name) {
    const version=name==='HaGeZi'?pack.version:danger.updated, of=name==='HaGeZi'?domainVersion:text=>/^# Updated:\s*(\S+)/m.exec(text.slice(0,2000))?.[1];
    const key=name==='HaGeZi'?'list':'malware', stored=(await db.get(key))[key];
    return {text:typeof stored==='string' && of(stored)===version?stored:name==='HaGeZi'?builtInList:await read('malware.txt'),version,date:Feeds.published(version)};
  }
  const notLeft=(name,version)=>{
    if(checks.earlier[name]?.undo && checks.earlier[name].version===version) throw Error('The publisher still has the copy you went back from');
  };
  // Saves a domain or malware list and the copy it replaced (was). over counts
  // only once the list itself is saved.
  async function saveDomains(name,text,was,options) {
    const domains=name==='HaGeZi', over=Feeds.surpassed(known()[domains?0:1],known());
    await Feeds.keep(db,checks,x=>db.set({[domains?'list':'malware']:text,...x,checks:{...checks,over:{...checks.over,[name]:over}}}),{[name]:was},options);
    checks.over[name]=over;
  }
  async function backDomains(name) {
    writable();
    if(updating) throw Error('Update in progress');
    updating=true;
    try {
      const {text,undo}=await earlierCopy(name), was=await domainCopy(name), domains=name==='HaGeZi';
      const next=domains?Engine.list(text):{...Feeds.readMalware(text),source:'downloaded'};
      delete checks.refused[name];
      await saveDomains(name,text,was,{undo:!undo}).catch(unsaved);
      if(domains) pack=next; else danger=next;
      compile();announce('config');return info();
    } finally {updating=false;}
  }
  async function refreshMalware(refused) {
    const text=await Feeds.downloadMalware(), next=Feeds.readMalware(text);
    if(next.updated===danger.updated) {delete refused.malware;return;}
    notLeft('malware',next.updated);
    if(!Feeds.takes('malware',next.updated,danger.updated,known(),refused)) return;
    const was=await domainCopy('malware');
    await saveDomains('malware',text,was);danger={...next,source:'downloaded'};compile();
  }
  // only: just these two lists or one of them. failed gets the names of those
  // that couldn't be downloaded.
  const update=(reset,only,failed)=>judged(refused=>updateDomains(refused,reset,only,failed));
  // The reply says why the malware list wasn't updated, when it wasn't.
  async function updateDomains(refused,reset=false,only=['HaGeZi','malware'],failed=[]) {
    writable();
    if(updating) throw Error('Update in progress');
    updating=true;
    let unchanged;
    try {
      // Use built-in list restores the domain list only. The malware list
      // keeps its newer download.
      if(reset) {
        // Emptied in the same call as what is known about them, so that a browser
        // that stops halfway leaves no button for a copy that is gone. A full
        // storage may still be able to remove them.
        const copy=Feeds.copyKey('HaGeZi'), emptied=await db.set({list:null,[copy]:null,checks:Feeds.without(checks,'HaGeZi')}).then(()=>true,()=>false);
        await db.remove(['list',copy]).catch(e=>{if(!emptied) throw e;});
        pack=builtIn();for(const map of Object.values(checks)) delete map.HaGeZi;
      }
      else {
        // The domain list and the malware list update independently, so one
        // failing never holds back the other. Each is downloaded once.
        const note=name=>e=>{if(e.download) failed.push(name);throw e;};
        const domains=!only.includes('HaGeZi')?null:(async()=>{
          const raw=await Feeds.readBase();
          const candidate=Engine.list(raw);
          // The same version again: nothing to store.
          if(candidate.version===pack.version) {delete refused.HaGeZi;return;}
          notLeft('HaGeZi',candidate.version);
          if(!Feeds.takes('HaGeZi',candidate.version,pack.version,known(),refused)) throw Error('Older list rejected');
          const was=await domainCopy('HaGeZi');
          await saveDomains('HaGeZi',raw,was).catch(unsaved);pack=candidate;
        })().catch(note('HaGeZi'));
        const malware=config.malware && only.includes('malware')?refreshMalware(refused).catch(note('malware')).catch(e=>{console.warn('Malware list unchanged',e.message);unchanged=e.message;}):null;
        const [result]=await Promise.allSettled([domains,malware]);
        if(result.status==='rejected') {compile();throw result.reason;}
      }
      compile();announce('config');return {...info(),unchanged};
    } finally {updating=false;}
  }
  async function changeLists(m) {
    writable();
    if(writing) throw Error('Another filter update is running');
    // My filters is one text. If another Settings page saved it since this
    // one loaded, neither text may silently replace the other.
    if(m.action==='rules' && typeof m.was==='string' && m.was!==saved.custom && m.custom!==saved.custom)
      return {conflict:true,custom:saved.custom};
    writing=true;
    try {
      const texts=await whole();
      const copy=m.action==='goBack'?await earlierCopy(m.name):undefined;
      const setup=m.action==='setup';
      const {index,next,unchanged,replaced,errors,gone=['drop','removeLink'].includes(m.action)?[m.name]:[]}=await judged(async refused=>
        setup?Feeds.adopt(texts,{lists:[...Feeds.active(texts).filter(n=>!m.drop.includes(n)),...m.lists]},rules,refused):Feeds.edit(texts,{...m,copy},rules,refused,await leftCopies()));
      if(unchanged) return report();
      const more=setup?await m.language():{};
      await replace(()=>Feeds.keep(db,checks,x=>db.set({filters:m.action==='rules'?next:kept(next),prepared:null,...more,...x}),replaced,
        {gone,...(copy?{undo:!copy.undo}:{})})).catch(unsaved);
      if(m.action==='rules') unread=undefined;
      saved=next;rules=index;facts=Feeds.facts(next);compile();prepareSoon();
      for(const page of pages.values()) delete page.injection;
      announce('filters');
      return setup?{failed:Object.keys(errors)}:report();
    } finally {writing=false;}
  }
  // Done on the setup page. What was chosen there is downloaded first, and then
  // saved in one go with the language. A list that fails is left out and named.
  // After that the lists in use get their newest copies, as with the daily check.
  // Settings can be open too: this waits for a download there, and a language
  // chosen there in the meantime stays.
  // drop: saved by an earlier try, and taken out since. again: only these failed.
  // Two tabs with the page take turns, and the last one's language counts.
  let settingUp=Promise.resolve();
  function setUp(m) {
    const job=settingUp.then(()=>setUpNow(m));
    settingUp=job.catch(()=>{});
    return job;
  }
  async function setUpNow(m) {
    writable();
    if((await db.get('setup')).setup===undefined) throw Error('Unknown request');
    const named=list=>Array.isArray(list)?list.filter(n=>typeof n==='string'):[], known=list=>Feeds.names.filter(n=>named(list).includes(n));
    const {language:code}=Backup.read({language:m.language});
    const lists=known(m.lists), drop=known(m.drop), again=Array.isArray(m.again)?named(m.again):undefined, newest=n=>!again || again.includes(n);
    const current=async()=>(await db.get('language')).language;
    // Waits until nothing else changes the lists, and answers the language then.
    const free=async()=>{
      for(;;) {
        while(writing || updating) await new Promise(done=>setTimeout(done,100));
        const now=await current();
        if(!(writing || updating)) return now;
      }
    };
    const was=await free(), language=async()=>code && await current()===was?{language:code}:{};
    const failed=[], before=facts?.enabled||[], unlike=lists.some(n=>!before.includes(n)) || drop.some(n=>before.includes(n));
    if(unlike) failed.push(...(await changeLists({action:'setup',lists,drop,language})).failed);
    else if(code) await db.set(await language()).catch(unsaved);
    const domains=['HaGeZi','malware'].filter(newest), names=before.filter(newest);
    await free();
    if(domains.length) await update(false,domains,failed).catch(e=>console.warn('List unchanged',e.message));
    await free();
    if(names.length) await refreshLists(false,names).then(r=>failed.push(...r.failed),e=>console.warn('Lists unchanged',e.message));
    if(!failed.length) await db.set({setup:'done'}).catch(()=>{});
    return {failed};
  }
  // Downloads every list that is on and compiles once at the end.
  async function refreshLists(scheduled=false,only) {
    writable();
    if(writing) throw Error('Another filter update is running');
    writing=true;
    try {
      const texts=await whole();
      const {index,next,errors,failed,updated,replaced}=await judged(async refused=>
        Feeds.refresh(texts,rules,undefined,scheduled?()=>!config.auto:undefined,{refused,only,left:await leftCopies()}));
      if(updated.length) {
        await replace(()=>Feeds.keep(db,checks,x=>db.set({filters:kept(next),prepared:null,...x}),replaced)).catch(unsaved);
        saved=next;rules=index;facts=Feeds.facts(next);compile();prepareSoon();
        for(const page of pages.values()) delete page.injection;
        announce('filters');
      }
      return {...report(),errors,failed,updated};
    } finally {writing=false;}
  }
  api.alarms.onAlarm.addListener(async a=>{
    if(a.name==='recover') return recover();
    if(a.name!=='list' || unreadable || !config.auto) return;
    // A check that is cut short is followed by a full one a day later.
    // A retry that comes when the daily check is due as well, because the browser
    // was closed, is a full check.
    const {retry}=await db.get('retry'), failed=[], last=retry?.daily>Date.now()?retry:undefined;
    const names=Array.isArray(last?.names) && last.names.length?last.names:undefined;
    await db.set({nextUpdate:Date.now()+DAY});await db.remove(['retry']);
    await update(false,names,failed).catch(e=>console.warn('List unchanged',e.message));
    if(config.auto) await refreshLists(true,names).then(r=>failed.push(...r.failed),e=>console.warn('Lists unchanged',e.message));
    await plan(failed,last);
  });
  const info=()=>({version:pack?.version || 'Unavailable',count:pack?.set.size || 0,config,
    malware:{count:danger.set.size,updated:danger.updated,source:danger.source},scams:facts?.scams||[],recovery:unreadable,earlier:checks.earlier});
  // extra: what is saved in the same call. then puts it to use. gone: lists that
  // are off with this change.
  async function save(next,extra,then,gone) {
    writable();
    const previous=config.auto;
    await Feeds.keep(db,checks,x=>db.set({config:next,...extra,...x}),{},{gone}).catch(unsaved);config=next;then?.();compile();
    if(!config.cname) Aliases.clear();
    if(config.auto!==previous) await schedule();
    for(const id of pages.keys()) badge(id);
    announce('config');
  }
  function domains(s) {
    if(typeof s!=='string' || s.length>200000) throw Error('Rule list too long');
    return Engine.typed(s);
  }
  // What a settings file would change in the domain lists, and what else it
  // holds that can be used (file). warned: the sites that get the warning page
  // today, or have one below them, and wouldn't with this file.
  function review({block,allow,data={}}) {
    const file=Backup.read(data);
    // Lines that don't fit together are refused here, not after the review.
    if(file.custom) Filters.compile({Personal:file.custom});
    const change=(now,text)=>{
      const next=domains(text), before=new Set(now), after=new Set(next);
      return {added:next.filter(d=>!before.has(d)),removed:now.filter(d=>!after.has(d))};
    };
    const blocked=change(config.block,block), allowed=change(config.allow,allow);
    const malware=danger.set, scams=facts?.scams||[], listed=new Set([...malware,...scams]), was=Backup.open(config,saved.custom);
    const fresh=new Set([...Backup.open({...Backup.merge(config,file),allow:domains(allow)},file.custom??saved.custom)].filter(d=>!was.has(d)));
    const warned=new Set([...fresh].filter(d=>Engine.suffix(d,listed)));
    if(fresh.size) for(const h of listed) {const d=Engine.suffix(h,fresh);if(d) warned.add(d);}
    // Scam sites that only Fari List names, when the file turns it off.
    if(file.lists && !file.lists.includes('Georgian')) for(const h of scams) if(!Engine.suffix(h,malware) && !Engine.suffix(h,was)) warned.add(h);
    return {block:blocked,allow:allowed,warned:[...warned],file};
  }
  // Applies one editor's changes to a saved domain list: what was added and
  // removed there since it loaded (was). Changes saved elsewhere stay.
  function merged(current,text,was) {
    const mine=domains(text);
    if(!Array.isArray(was)) return mine;
    const before=new Set(was), kept=new Set(mine);
    return [...new Set([...current.filter(d=>kept.has(d) || !before.has(d)),...mine.filter(d=>!before.has(d))])];
  }
  function setDomains(next,block,allow) {
    next.block=block;next.allow=allow;
    const allowed=new Set(allow);
    if(block.some(x=>allowed.has(x))) throw Error('Remove domains present in both lists');
  }
  // Changes to the settings, one after the other.
  let queue=Promise.resolve();
  const inTurn=run=>queue=queue.then(run,run);
  // A settings file, reviewed by the person. Switches it doesn't name, and parts
  // it doesn't have, keep what is saved. Lists that aren't here yet download
  // first. Then all of it is saved in one go, or none of it.
  async function importFile(m) {
    writable();
    const file=Backup.read(m.data||{}), block=domains(m.block), allow=domains(m.allow);
    setDomains({},block,allow);
    const filters=file.custom!==undefined || !!file.lists || !!file.links;
    if(filters && writing) throw Error('Another filter update is running');
    if(filters) writing=true;
    try {
      const lists=filters?await judged(async refused=>Feeds.adopt(await whole(),file,rules,refused)):null;
      return await inTurn(async()=>{
        const next=normalize(Backup.merge(structuredClone(config),file)), extra=file.language?{language:file.language}:{};
        for(const key of flagKeys) if(typeof m.flags?.[key]==='boolean') next[key]=m.flags[key];
        setDomains(next,block,allow);
        if(lists) Object.assign(extra,{filters:file.custom===undefined?kept(lists.next):lists.next,prepared:null});
        const put=()=>save(next,extra,()=>{
          if(!lists) return;
          if(file.custom!==undefined) unread=undefined;
          saved=lists.next;rules=lists.index;facts=Feeds.facts(saved);
        },lists?.gone);
        await (lists?replace(put):put());
        if(lists) {
          prepareSoon();
          for(const page of pages.values()) delete page.injection;
          announce('filters');
        }
        return {...info(),failed:Object.entries(lists?.errors||{}).map(([name,why])=>({name:Feeds.about(saved,name).label,why}))};
      });
    } finally {if(filters) writing=false;}
  }
  const flagKeys=['auto','clean','cosmetic','popups','fonts','badge','cname','redirects','documents','malware'];
  async function handle(m,sender) {
    await ready;
    const internal=sender.id===api.runtime.id && sender.url?.startsWith(api.runtime.getURL(''));
    if(internal && unreadable) await recover();
    if(internal && m.action==='filters') return report();
    // The warning page's Continue anyway: this host, this tab, until it closes.
    // Only the warning page itself may ask, as the page in a tab, and only
    // for a site on the malware list or one of Fari List's scam sites.
    if(internal && m.action==='pass') {
      const tabId=sender.tab?.id, h=Engine.host(m.url), page=api.runtime.getURL('blocked.html');
      if(sender.frameId!==0 || (sender.url!==page && !sender.url.startsWith(page+'#')) || !Number.isInteger(tabId) || !h)
        throw Error('Nothing to open');
      const set=danger.set, scams=new Set(facts?.scams||[]);
      if(!(/^\d+(?:\.\d+){3}$/.test(h)?set.has(h):Engine.suffix(h,set)||Engine.suffix(h,scams))) throw Error('Fari Guard doesn’t warn about this site');
      if(!passes.has(tabId)) passes.set(tabId,new Set());
      passes.get(tabId).add(h);persist();return {ok:true};
    }
    if(internal && m.action==='goBack' && ['HaGeZi','malware'].includes(m.name)) return backDomains(m.name);
    if(internal && ['rules','fetchList','goBack','drop','enable','addLink','removeLink'].includes(m.action)) return changeLists(m);
    if(internal && m.action==='refreshLists') return refreshLists();
    if(internal && m.action==='setup') {
      if(sender.frameId!==0 || sender.url!==api.runtime.getURL('setup.html')) throw Error('Unknown request');
      return setUp(m);
    }
    if(internal && m.action==='import') return importFile(m);
    const next=['styles','again','info','read','update','rollback'].includes(m.action)?null:normalize(structuredClone(config));
    if(internal) {
      if(m.action==='info') return info();
      if(m.action==='update' || m.action==='rollback') return update(m.action==='rollback');
      // A switch changes only its own setting. Domain lists and every other
      // switch keep their saved values, even if Settings hasn't loaded yet.
      if(m.action==='flag') {
        if(!flagKeys.includes(m.key) || typeof m.value!=='boolean') throw Error('Unknown setting');
        next[m.key]=m.value;
        await save(next);return info();
      }
      // The domain editors save only the two lists, and only their own edits.
      if(m.action==='domains') {
        setDomains(next,merged(config.block,m.block,m.was?.block),merged(config.allow,m.allow,m.was?.allow));
        await save(next);return info();
      }
      if(m.action==='review') return review(m);
      // One hidden item comes back, whatever else changed since the page loaded.
      if(m.action==='show') {
        const left=(next.hidden[m.site]||[]).filter(s=>s!==m.selector);
        if(left.length) next.hidden[m.site]=left; else delete next.hidden[m.site];
        await save(next);return info();
      }
      if(m.action==='forget') {
        if(m.family) delete next.families[m.site];
        else {delete next.sites[m.site];delete next.hidden[m.site];}
        for(const [id,t] of tests) if(t.site===m.site) tests.delete(id);
        await save(next);return info();
      }
    }
    const id=internal ? m.id : sender.tab?.id;
    if(!Number.isInteger(id) || id<0) throw Error('No active tab');
    // The popup sends the tab along when it opens.
    const tab=internal && m.action==='read' && m.tab || await api.tabs.get(id), site=Engine.host(tab.url);
    if(!site || Object.hasOwn(Object.prototype,site) || (m.site && site!==m.site)) throw Error('Open a regular website and try again.');
    if(!internal && (sender.frameId!==0 || Engine.host(sender.url)!==site)) return;
    // Nothing from a private window is written to disk, and saved changes
    // would store the site's name. Temporary tests still work there.
    if(tab.incognito && ['hide','profile','keep','block','remove','unhide'].includes(m.action))
      throw Error('Changes can’t be saved from a private window. Open this site in a normal window to change its settings.');
    if(!internal && m.action==='again') return fixes.again(id,site,scriptsFor(site));
    if(!internal && m.action==='styles') {
      const page=pages.get(id), styles=await inject(id,page?.site===site?page:{site});
      return targets.get(id)?.own?{...styles,followed:true}:styles;
    }
    if(!internal && m.action==='hide') {
      if(typeof m.selector!=='string' || !m.selector || m.selector.length>800 || /[{}@;\\]|\/\*|\*\//.test(m.selector)) throw Error('This item can’t be hidden');
      const saved=next.hidden[site]||[];
      if(saved.length>=100) throw Error('100 hidden items reached');
      next.hidden[site]=[...new Set([...saved,m.selector])];
      await save(next);
      return {ok:true,fallback:await insert(id,m.selector+'{display:none!important}')};
    }
    if(!internal) return;
    const p=pages.get(id) || begin(id,site);
    if(p.site!==site) throw Error('Wait for navigation to finish.');
    const family=FilterSyntax.registrable(site), selected=profile(site);
    const pref=(next||config).sites[site] || {rules:{}};
    const test=recentTest(id,site);
    if(m.action==='read') return {site,private:!!tab.incognito,mode:mode(site),blocked:p.blocked,popups:p.popups,cleaned:p.cleaned,
      rows:[...p.rows.values()].map(({seen,...row})=>row),tried:tried.get(id)?.site===site?[...tried.get(id).keys]:[],test:test&&{...test,ended:!!test.until&&test.until<=Date.now()},family,exact:!!pref.mode,shared:!!config.families[family]?.mode,types:selected?.types||[],rules:Object.keys(pref.rules),blocks:Object.keys(pref.rules).filter(k=>pref.rules[k]==='block'),
      hidden:config.hidden[site]?.length||0,clean:selected?.clean??config.clean,count:pack?.set.size||0,recovery:unreadable};
    if(!tab.active) throw Error('Tab changed');
    switch(m.action) {
      case 'profile':
        if(!Engine.modes.includes(m.mode)) throw Error('Invalid mode');
        {
          const values={mode:m.mode,types:types.filter(t=>m.types.includes(t)),clean:!!m.clean};
          if(m.family===true) {
            next.families[family]=values;
            if(Object.keys(pref.rules).length) next.sites[site]={rules:pref.rules};
            else delete next.sites[site];
          } else next.sites[site]={...pref,...values};
          tests.delete(id);break;
        }
      case 'test':
        if(!p.rows.has(m.key) || ![30,300,3600,0].includes(m.seconds)) throw Error('Refresh and try again');
        tests.set(id,{site,key:m.key,until:m.seconds?Date.now()+1000*m.seconds:0});return {ok:true};
      case 'undo': if(test) giveUp(id,site,test.key);tests.delete(id);return {ok:true};
      case 'keep':
        if(!test) throw Error('That trial ended more than 10 minutes ago. Try it again.');
        pref.rules[test.key]='allow';next.sites[site]=pref;tests.delete(id);tried.get(id)?.keys.delete(test.key);break;
      case 'block':
        if(pref.rules[m.key]!=='allow') throw Error('Select a saved exception');
        pref.rules[m.key]='block';next.sites[site]=pref;break;
      case 'remove':
        delete pref.rules[m.key];next.sites[site]=pref;
        // Nothing is left to save for this site.
        if(!pref.mode && !Object.keys(pref.rules).length) delete next.sites[site];
        break;
      case 'unhide':
        next.hidden[site]?.pop();if(!next.hidden[site]?.length) delete next.hidden[site];break;
      default: throw Error('Unknown request');
    }
    await save(next);return {ok:true};
  }
  // What the popup and Settings ask when they open, without a message. Only
  // Fari Guard's own pages can reach this.
  globalThis.answer=m=>['read','info','filters'].includes(m.action)?handle(m,{id:api.runtime.id,url:api.runtime.getURL('')}).catch(e=>({error:e.message})):undefined;
  api.runtime.onMessage.addListener((m,sender)=>{
    if(m.action==='touched') {if(sender.frameId===0) touched(sender.tab?.id);return;}
    const run=()=>handle(m,sender).catch(e=>({error:e.message}));
    if(['read','styles','again','info','update','rollback','filters','import','goBack','fetchList','drop','enable','rules','refreshLists','setup','pass','addLink','removeLink'].includes(m.action)) return run();
    return inTurn(run);
  });
})();
