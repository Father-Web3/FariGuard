/* Fari Guard for Chromium • GPL-3.0 • Service worker.
 *
 * Chrome does the blocking itself, from declarativeNetRequest rules: packaged
 * rule sets for the built-in lists, dynamic rules for settings and for lists
 * downloaded or added later, and session rules for Fix this site trials.
 * This worker keeps those rules in step with settings and lists, and handles
 * what rules can't: element hiding, closing pop-ups, the blocked count and
 * the list of blocked requests in Fix this site.
 *
 * Chrome stops an idle worker after about 30 seconds. Rules stay in Chrome.
 * Per-tab activity lives in storage.session, which is kept in memory and
 * cleared when the browser closes.
 */
'use strict';
importScripts('compat.js','stand-ins.js','engine.js','syntax.js','layout.js','rules.js','feeds.js','cosmetics.js','dnr.js');
(() => {
  const api=browser, db=api.storage.local, session=api.storage.session, net=chrome.declarativeNetRequest;
  // The warning page, stand-ins and substitutes load from a per-session
  // address (use_dynamic_url), so pages can't probe for them to tell that
  // Fari Guard is installed.
  // Recognised by the extension's own IDs, fixed or per session, since
  // browser versions differ in which one the address carries.
  const ownIds=new Set([api.runtime.id,chrome.runtime.dynamicId,new URL(api.runtime.getURL('stand-ins/')).host].filter(Boolean));
  const local=url=>{
    try {
      const u=new URL(url);
      return u.protocol==='chrome-extension:' && ownIds.has(u.host);
    } catch {return false;}
  };
  const ownPage=(url,name)=>local(url) && new URL(url).pathname==='/'+name;
  // Where the malware rule sends a visit. The per-session ID changes when the
  // browser restarts; the worker rewrites the rule when it starts, and a rule
  // still naming an old ID stops the visit with an error page instead.
  const warningUrl='chrome-extension://'+(chrome.runtime.dynamicId||api.runtime.id)+'/blocked.html';
  // Increase when dnr.js changes how rules are made: every dynamic slot is
  // then rebuilt once.
  const COMPILER=2;
  // Chrome allows 30,000 dynamic rules, 5,000 of them redirects. A margin
  // stays free for settings and saved sites.
  const LIMIT=30000, MARGIN=1500, UNSAFE=5000, REGEX=1000;
  const pages=new Map(), tests=new Map(), timers=new Map(), passes=new Map();
  const types=['script','sub_frame','image','media','font','xmlhttprequest','websocket','beacon','ping','object'];
  let saved={lists:{},custom:'',ge:true,geDefault:true,dates:{},off:{},links:{}}, rules=null;
  const targets=new Map();
  let writing=false;
  let config=structuredClone(Engine.defaults), pack, base, decide=null, loaded=false, updating=false;
  const cleaned=new Map();
  // Rule counts per list from the last full compile, and from the build.
  let stats={}, dnrInfo={used:0,limit:LIMIT-MARGIN,lists:{},fallback:[]};
  let top=true;
  function normalize(c) {
    for(const key of ['sites','families','hidden']) c[key]=Object.assign(Object.create(null),c[key]);
    // Firefox-only switches don't apply here.
    c.cname=false;c.redirects=false;
    return c;
  }
  // The profile Chrome's rules apply to this site, inherited ones included.
  const profile=site=>Dnr.governing(config,site)?.profile;
  let danger={set:new Set(),updated:'',source:''}, packagedDanger=danger;
  const compile=()=>{decide=Engine.compile(config,pack?.set,rules,profile,danger.set);};
  const mode=site=>profile(site)?.mode || config.mode;

  // ---------- Filter compiling ----------
  // Element hiding and pop-up rules only. Network filters already live in
  // Chrome as rules, so a waking worker skips them: about four times faster.
  // The build writes these lines of the packaged lists to cosmetic/, so a
  // waking worker reads them instead of filtering the whole list.
  const packagedSlim={};
  function slim(input) {
    const out={};
    for(const [name,body] of Object.entries(input))
      out[name]=packagedSlim[name]!==undefined && body===packagedText[name] ? packagedSlim[name] : Dnr.slimList(body);
    return out;
  }
  let resources;
  const slimCompiler=input=>Filters.compile(slim(input));
  // Lists that change compile in full, for counts and checks. Their Chrome
  // rules are made per list when sync() needs them.
  const fullCompiler=input=>Object.assign(Filters.compile(input),{full:true});
  Feeds.useCompiler(slimCompiler);
  // Runs one Feeds call with the full compiler, so the result carries the
  // Chrome rules for every list.
  async function full(task) {
    Feeds.useCompiler(fullCompiler);
    try {return await task();}
    finally {Feeds.useCompiler(slimCompiler);}
  }

  // ---------- Per-tab state ----------
  const KEEP_AFTER=600000;
  function recentTest(id,site) {
    const t=tests.get(id);
    if(t?.until && t.until+KEEP_AFTER<=Date.now()) {tests.delete(id);persist();return;}
    return t?.site===site?t:undefined;
  }
  const currentTest=(id,site)=>{
    const t=recentTest(id,site);
    return t && (!t.until || t.until>Date.now())?t:undefined;
  };
  const seenDocs=new Set();
  function rememberDoc(docId) {
    if(!docId) return;
    if(seenDocs.size>=500) seenDocs.delete(seenDocs.values().next().value);
    seenDocs.add(docId);
  }
  let saving;
  function persist() {
    if(saving) return;
    saving=setTimeout(()=>{
      saving=undefined;
      const tabs=[...pages].map(([id,p])=>[id,{site:p.site,docId:p.docId||'',blocked:p.blocked,cleaned:p.cleaned,popups:p.popups,rows:[...p.rows.values()]}]);
      session.set({tabs,tests:[...tests],passes:[...passes].map(([id,m])=>[id,[...m]]),markers:[...markers],
        privacy:[...tabPrivacy]}).catch(()=>{});
    },300);
  }
  async function restoreTabs() {
    const s=await session.get(['tabs','tests','passes','markers','privacy']).catch(()=>({}));
    for(const [id,p] of s.tabs||[]) {pages.set(id,{...p,docId:p.docId||'',rows:new Map(p.rows.map(r=>[r.key,r]))});rememberDoc(p.docId);}
    for(const [id,t] of s.tests||[]) tests.set(id,t);
    for(const [id,list] of s.passes||[]) passes.set(id,new Map(list));
    for(const [id,m] of s.markers||[]) markers.set(id,m);
    for(const [id,v] of s.privacy||[]) tabPrivacy.set(id,v);
  }
  function badge(id) {
    if(timers.has(id)) return;
    timers.set(id,setTimeout(()=>{
      timers.delete(id);
      const p=pages.get(id);
      const text=!p || !config.badge ? '' : mode(p.site)==='off' ? 'OFF' :
        p.blocked ? (p.blocked>999?'999+':String(p.blocked)) : '';
      api.action.setBadgeText({tabId:id,text}).catch(()=>{});
    },120));
  }
  function begin(id,site,docId='') {
    rememberDoc(docId);
    const p={site,docId,blocked:0,cleaned:0,popups:0,rows:new Map()};
    pages.set(id,p);
    badge(id);persist();return p;
  }
  function record(id,p,h,type,reason) {
    p.blocked++;
    if(type==='popup') p.popups++;
    const key=h+'|'+type;
    const row=p.rows.get(key);
    if(row) row.count++;
    else if(p.rows.size<120) p.rows.set(key,{key,host:h,type,reason,count:1});
    badge(id);persist();
  }
  const tabPrivacy=new Map();
  api.tabs.onCreated.addListener(t=>{tabPrivacy.set(t.id,!!t.incognito);persist();});
  const party=h=>{
    try {if(FilterSyntax.entity(h)) return FilterSyntax.registrable(h);} catch {}
    return /^\d+(?:\.\d+){3}$|:/.test(h)?h:h.split('.').slice(-2).join('.');
  };
  // Why Chrome blocked a request, for Fix this site. The worker keeps the
  // domain lists and settings, so it can name those. Chrome reports a block by
  // a filter list and one by another extension the same way.
  function reasonFor(d,site,h) {
    try {
      const hit=decide?.({url:d.url,type:d.type,method:d.method,thirdParty:party(h)!==party(site)},site,mode(site),h,!!passes.get(d.tabId)?.has(h));
      if(hit?.reason) return hit.reason;
    } catch {}
    return 'Filter list, or another extension';
  }

  // ---------- Startup ----------
  let markers=new Map();
  // Settings that can't be read are not the same as a fresh install. Chrome
  // keeps the rules it already has, and until a read works nothing is saved,
  // scheduled or downloaded, so the stored settings can't be overwritten.
  let unreadable=true;
  const UNREADABLE='Fari Guard can’t read its saved settings right now, so nothing was changed. Protection stays on.';
  const writable=()=>{if(unreadable) throw Error(UNREADABLE);};
  async function readStored(waits) {
    for(const wait of waits) {
      if(wait) await new Promise(done=>setTimeout(done,wait));
      try {
        return await db.get(['config','list','filters','malware','listStats','dnr']);
      } catch(e) {console.error('Settings unreadable',e);}
    }
    return null;
  }
  const ready=(async()=>{
    const read=path=>fetch(api.runtime.getURL(path)).then(r=>r.text());
    const stored=readStored([0,150,600]);
    const [local,raw,suffixes,easyList,easyPrivacy,malware,georgian,built,slimEasyList,slimEasyPrivacy,slimGeorgian]=await Promise.all([stored,
      read('light.txt'),read('public_suffix_list.dat').catch(()=>''),
      read('easylist.txt').catch(()=>''),read('easyprivacy.txt').catch(()=>''),read('malware.txt').catch(()=>''),
      read('georgian.txt').catch(()=>''),read('rules/stats.json').then(JSON.parse).catch(()=>({})),
      read('cosmetic/easylist.txt').catch(()=>undefined),read('cosmetic/easyprivacy.txt').catch(()=>undefined),
      read('cosmetic/georgian.txt').catch(()=>undefined),restoreTabs()]);
    Object.assign(packagedSlim,{EasyList:slimEasyList,EasyPrivacy:slimEasyPrivacy,Georgian:slimGeorgian});
    packagedText.Georgian=georgian;
    resources=Dnr.resourceFiles(Filters.substitutes);
    try {packagedDanger={...Feeds.readMalware(malware),source:'built in'};}
    catch(e) {console.warn('Malware list unusable',e.message);}
    Feeds.install({EasyList:easyList,EasyPrivacy:easyPrivacy,Georgian:georgian});
    packagedText.EasyList=easyList;packagedText.EasyPrivacy=easyPrivacy;
    try {FilterSyntax.installSuffixes(suffixes);}
    catch {console.warn('Entity filters disabled. Missing public suffix data.');}
    // The packaged domain list was checked when the package was built.
    base=Dnr.trustedDomains(raw);
    stats={...built};
    api.action.setBadgeBackgroundColor({color:'#12634f'}).catch(()=>{});
    top=await supportsTop();
    await httpsOnly().then(()=>Feeds.followRedirects(true),e=>console.warn('Downloads not limited to HTTPS, so list links can’t redirect',e.message));
    await applyStored(local);
  })().catch(e=>{
    console.error('Fari Guard startup',e);
    try {rules ??= Filters.compile({});compile();} catch {}
  }).finally(()=>{loaded=true;sync().catch(e=>console.error('Rules not updated',e));});
  const whenReady=fn=>loaded?fn():ready.then(fn);
  // Puts stored settings and lists to use, at startup and again when storage
  // that failed can be read after all. null means they couldn't be read: the
  // built-in lists and defaults then run in memory only.
  async function applyStored(local) {
    unreadable=!local;
    local ||= {};
    pack=base;danger=packagedDanger;
    if(local.malware) try {
      const list=Feeds.readMalware(local.malware);
      if(list.updated>danger.updated) danger={...list,source:'downloaded'};
    } catch(e) {console.warn('Malware list unusable',e.message);}
    if(local.list) {
      try { const newer=Engine.list(local.list); if(newer.version>=base.version) pack=newer; } catch {}
    }
    config=normalize({...config,...local.config});
    if(!config.autoDefault) {
      config.auto=true;config.autoDefault=true;
      if(local.config) db.set({config}).catch(e=>console.warn('Could not save settings',e.message));
    }
    stats={...stats,...local.listStats};
    // What Settings shows about Chrome's rules until the first sync finishes.
    if(local.dnr?.slots) dnrInfo={...dnrInfo,used:Object.values(local.dnr.slots).reduce((n,x)=>n+(x.size?.total||0),local.dnr.zeroCount||0),
      lists:Object.fromEntries(Object.entries(local.dnr.slots).map(([n,x])=>[n,x.size?.total||0]))};
    try {
      if(local.filters) {
        const upgraded=Feeds.upgrade(local.filters);
        saved={links:{},...upgraded};
        rules=Feeds.restore(saved);
        if(upgraded!==local.filters) db.set({filters:upgraded}).catch(e=>console.warn('Could not save filters',e.message));
      }
      else rules=Feeds.restore(saved);
    } catch(e) {console.error('Could not restore extra lists',e.message);rules=Filters.compile({});}
    compile();
    if(unreadable) {api.alarms.create('recover',{delayInMinutes:1});return;}
    await schedule().catch(e=>console.warn('Daily check not scheduled',e.message));
  }
  let recovering;
  function recover() {
    if(!unreadable) return Promise.resolve();
    return recovering ??= (async()=>{
      const local=await readStored([0]);
      if(!local) {api.alarms.create('recover',{delayInMinutes:1});return;}
      await applyStored(local);
      for(const page of pages.values()) delete page.injection;
      for(const id of pages.keys()) badge(id);
      await sync().catch(e=>console.error('Rules not updated',e));
      announce('config');announce('filters');
    })().finally(()=>{recovering=undefined;});
  }
  // Tells open Settings pages to read again after something changed.
  const announce=changed=>{try {api.runtime.sendMessage({changed})?.catch?.(()=>{});} catch {}};

  // ---------- Chrome rules ----------
  // topDomains (Chrome 145+) scopes a rule to the site in the address bar,
  // like Firefox. Older versions scope to the requesting frame.
  async function supportsTop() {
    const probe={id:1999999999,priority:1,action:{type:'allow'},condition:{topDomains:['fari-guard.invalid'],requestDomains:['fari-guard.invalid']}};
    try {
      await net.updateSessionRules({removeRuleIds:[probe.id],addRules:[probe]});
      await net.updateSessionRules({removeRuleIds:[probe.id]});
      return true;
    } catch {return false;}
  }
  // Fari Guard's own downloads never go out over plain http, even when a
  // list link redirects there. Requests from pages are untouched.
  async function httpsOnly() {
    const id=1999999990;
    await net.updateSessionRules({removeRuleIds:[id],addRules:[{id,priority:9500,action:{type:'upgradeScheme'},
      condition:{urlFilter:'|http://',initiatorDomains:[api.runtime.id],tabIds:[-1]}}]});
  }
  const hashText=text=>{
    let h=0x811c9dc5;
    for(let i=0;i<text.length;i++) {h^=text.charCodeAt(i);h=Math.imul(h,0x01000193);}
    return (h>>>0).toString(36)+':'+text.length;
  };
  // $badfilter lines cancel rules in other lists, so each list's Chrome
  // rules depend on them. Cached per list text.
  const badCache=new Map();
  function badfilters(body) {
    if(!body.includes('badfilter')) return '';
    if(!badCache.has(body)) {
      if(badCache.size>40) badCache.clear();
      badCache.set(body,Dnr.badfilters(body,FilterSyntax));
    }
    return badCache.get(body);
  }
  // Which lists Chrome runs from packaged rule sets, and which from dynamic
  // rules. A downloaded copy newer than the packaged one runs dynamically.
  // Each dynamic list's key changes with its own text, page blocking, and
  // the $badfilter lines of every list, so a change to any of those remakes it.
  function layout() {
    const input=Feeds.sources(saved);
    for(const name of Object.keys(rules?.failures||{})) delete input[name];
    const packaged=Feeds.bundled;
    const statics=new Set(['core']), dynamic=new Map();
    const bad=Object.entries(input).map(([n,b])=>[n,badfilters(b)]).filter(([,b])=>b);
    const shared=hashText(bad.map(([n,b])=>n+'\n'+b).join('\n'));
    for(const [name,body] of Object.entries(input)) {
      if(name==='Georgian' && body===packagedText.Georgian) {statics.add('georgian');continue;}
      const id=packaged[name]?.replace(/\.txt$/,'');
      if(id && body===packagedText[name]) {statics.add(id);continue;}
      dynamic.set(name,'list:'+COMPILER+':'+hashText(body)+':'+(config.documents?1:0)+':'+shared);
    }
    if(config.documents) for(const id of [...statics]) if(['easylist','easyprivacy'].includes(id)) statics.add(id+'-documents');
    if(pack===base) statics.add('hagezi');
    else dynamic.set('HaGeZi','domains:'+COMPILER+':'+pack.version);
    if(config.malware) {
      if(danger.source==='built in') statics.add('malware');
      else dynamic.set('Malware','domains:'+COMPILER+':'+danger.updated);
    }
    return {input,statics,dynamic,bad};
  }
  // Packaged list texts, to tell a packaged copy from a download.
  const packagedText={};
  // One list's Chrome rules. It compiles alone, with the $badfilter lines of
  // the others, so no list's rules depend on which lists come before it.
  function slotRules(name,input,bad) {
    if(name==='HaGeZi') return [Dnr.domainRule(pack.set)];
    if(name==='Malware') return [Dnr.domainRule(danger.set,Dnr.P.malware)];
    const body=input[name];
    if(body===undefined) return [];
    const personal=name==='Personal'?'':bad.filter(([n])=>n==='Personal').map(([,b])=>b).join('\n');
    const external=bad.filter(([n])=>n!==name && n!=='Personal').map(([,b])=>b).join('\n');
    const list=Dnr.compileLists(Filters,{...(personal?{Personal:personal}:{}),...(external?{' others':external}:{}),[name]:body},resources).lists[name];
    return config.documents?[...list.rules,...list.documents]:list.rules;
  }
  const settingsRules=()=>Dnr.settings(config,{warningUrl,malware:[...danger.set],top});
  const count=list=>({total:list.length,unsafe:Dnr.unsafe(list),regex:list.filter(r=>r.condition.regexFilter).length});
  const add3=(a,b,sign=1)=>({total:a.total+sign*b.total,unsafe:a.unsafe+sign*b.unsafe,regex:a.regex+sign*b.regex});
  const room={total:LIMIT-MARGIN,unsafe:UNSAFE,regex:REGEX};
  const over=use=>Object.keys(room).filter(k=>use[k]>room[k]);
  // What went over Chrome's limits, in words.
  function overMessage(use) {
    const parts=over(use).map(k=>k==='total'?(use.total.toLocaleString()+' rules, and the browser has room for '+room.total.toLocaleString()):
      k==='unsafe'?(use.unsafe.toLocaleString()+' redirect rules, over the browser’s '+UNSAFE.toLocaleString()):
      (use.regex.toLocaleString()+' regular-expression rules, over the browser’s '+REGEX.toLocaleString()));
    return 'Downloaded lists, My filters and saved sites need '+parts.join(' and ')+'. Turn off a list first.';
  }
  let syncing=Promise.resolve(), dropped=0;
  // Set when the record of what Chrome holds couldn't be saved. The next sync
  // then remakes every rule instead of relying on it.
  let distrust=false;
  // Brings Chrome's rules in line with settings and lists. strict: throw
  // instead of keeping the current rules when the change doesn't fit or can't
  // be recorded. Removals come from the rules Chrome actually holds, so a sync
  // that was cut short never leaves stray or duplicate rules behind.
  function sync(strict=false) {
    const run=async()=>{
      // Without the settings there is nothing to compare Chrome's rules with.
      if(unreadable) return;
      const stored=distrust?{}:(await db.get('dnr').catch(()=>({}))).dnr||{};
      const state={...stored,slots:{...stored.slots}};
      const live=await net.getDynamicRules(), held=new Map();
      for(const {id} of live) {const slot=Math.floor(id/Dnr.SLOT);held.set(slot,(held.get(slot)||0)+1);}
      const {input,statics,dynamic,bad}=layout();
      // A recorded list is kept only while Chrome holds as many of its rules
      // as were put in.
      const fresh=(name,key)=>{
        const s=state.slots[name];
        return s?.key===key && s.compiler===COMPILER && s.live===(held.get(s.slot)||0);
      };
      const planned=new Map();
      for(const [name,key] of dynamic) {
        if(fresh(name,key)) {planned.set(name,{key,size:state.slots[name].size});continue;}
        const list=slotRules(name,input,bad);
        planned.set(name,{key,list,size:count(list)});
      }
      const zero=settingsRules();
      let use=[...planned.values()].reduce((a,p)=>add3(a,p.size),count(zero));
      // Over Chrome's limits: downloaded copies of the built-in lists step
      // back to their packaged rule sets first.
      const fallback=[];
      for(const name of ['EasyPrivacy','EasyList']) {
        if(!over(use).length || !planned.has(name)) continue;
        use=add3(use,planned.get(name).size,-1);
        planned.delete(name);fallback.push(name);
        const id=Feeds.bundled[name].replace(/\.txt$/,'');
        statics.add(id);if(config.documents) statics.add(id+'-documents');
      }
      if(over(use).length) {
        const message=overMessage(use);
        if(strict) throw Error(message);
        console.warn(message);
        return;
      }
      const zeroKey=JSON.stringify(zero), zeroChanged=state.zero!==zeroKey || state.zeroLive!==(held.get(0)||0);
      // Slots kept as they are, and slots (re)written.
      const kept=new Set(), add=[];
      for(const [name,next] of planned) if(!next.list) kept.add(state.slots[name].slot);
      const used=new Set(kept);
      const slots={};
      for(const [name,next] of planned) {
        if(!next.list) {slots[name]=state.slots[name];continue;}
        let slot=state.slots[name]?.slot;
        if(!slot || used.has(slot)) {slot=1;while(used.has(slot)) slot++;}
        used.add(slot);
        add.push(...Dnr.number(next.list,slot*Dnr.SLOT));
        slots[name]={slot,key:next.key,compiler:COMPILER,size:next.size};
      }
      if(zeroChanged) add.push(...Dnr.number(zero,0));
      const remove=live.map(r=>r.id).filter(id=>{
        const slot=Math.floor(id/Dnr.SLOT);
        return slot===0?zeroChanged:!kept.has(slot);
      });
      // A regular expression Chrome can't compile would make it refuse the
      // whole update. Leave such rules out.
      const checked=[];dropped=0;
      for(const rule of add) {
        const c=rule.condition;
        if(c.regexFilter) {
          const ok=await net.isRegexSupported({regex:c.regexFilter,isCaseSensitive:!!c.isUrlFilterCaseSensitive,
            requireCapturing:!!rule.action?.redirect?.regexSubstitution}).catch(()=>({isSupported:false}));
          if(!ok.isSupported) {dropped++;continue;}
        }
        checked.push(rule);
      }
      if(dropped) console.warn(dropped+' rules left out: the browser can’t use their regular expressions');
      const put=new Map();
      for(const {id} of checked) {const slot=Math.floor(id/Dnr.SLOT);put.set(slot,(put.get(slot)||0)+1);}
      for(const [name,next] of planned) if(next.list) slots[name].live=put.get(slots[name].slot)||0;
      // First record what is about to change as unknown. If the browser stops
      // halfway, or saving fails afterwards, the next sync remakes those rules.
      if(remove.length || checked.length) {
        const record={...state,slots:Object.fromEntries(Object.entries(slots).filter(([name])=>!planned.get(name).list))};
        if(zeroChanged) {delete record.zero;record.zeroCount=0;}
        try {await db.set({dnr:record});}
        catch(e) {
          if(strict) throw e;
          distrust=true;
        }
      }
      // New dynamic rules first, then the packaged sets they replace, so
      // protection never drops in between.
      if(remove.length || checked.length) await net.updateDynamicRules({removeRuleIds:remove,addRules:checked});
      state.slots=slots;
      if(zeroChanged) {state.zero=zeroKey;state.zeroCount=zero.length;state.zeroLive=put.get(0)||0;}
      try {await db.set({dnr:state});distrust=false;}
      catch(e) {
        distrust=true;
        if(strict) throw e;
        console.warn('Rule record not saved',e.message);
      }
      const enabled=new Set(await net.getEnabledRulesets());
      const enable=[...statics].filter(id=>!enabled.has(id)), disable=[...enabled].filter(id=>!statics.has(id));
      if(enable.length || disable.length) await net.updateEnabledRulesets({enableRulesetIds:enable,disableRulesetIds:disable});
      dnrInfo={used:use.total,limit:LIMIT-MARGIN,fallback,dropped,
        lists:Object.fromEntries(Object.entries(slots).map(([n,x])=>[n,x.size.total]))};
    };
    const job=syncing.then(run,run);
    syncing=job.catch(()=>{});
    return job;
  }

  // ---------- Request events ----------
  // Chrome reports what its rules blocked as ERR_BLOCKED_BY_CLIENT. That
  // feeds the blocked count and Fix this site.
  api.webRequest.onErrorOccurred.addListener(d=>{
    if(d.error!=='net::ERR_BLOCKED_BY_CLIENT' || d.tabId<0) return;
    whenReady(()=>blocked(d));
  },{urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']});
  // Subresource requests from Chrome's preload scanner can arrive before
  // webNavigation.onCommitted. Key the page by Chrome's documentId so the
  // first event starts the page once and onCommitted keeps its recorded rows.
  function pageForRequest(d) {
    let p=pages.get(d.tabId);
    // Before commit, Chrome's pending main frame can have a non-zero frameId
    // with parentFrameId === -1 while already carrying the new documentId.
    const topFrame=d.frameId===0 || (d.parentFrameId===-1 && d.frameType!=='fenced_frame');
    if(topFrame && d.documentId && p?.docId!==d.documentId && d.documentLifecycle!=='prerender') {
      if(seenDocs.has(d.documentId)) return null;
      const s=Engine.host(d.initiator);
      if(s) p=begin(d.tabId,s,d.documentId);
    }
    return p;
  }
  function blocked(d) {
    const id=d.tabId, h=Engine.host(d.url);
    if(!h || (d.documentLifecycle && !['active','prerender'].includes(d.documentLifecycle))) return;
    if(d.type==='main_frame') {
      // A blocked page visit belongs to the page the visitor is leaving.
      const from=pages.get(id);
      if(from && mode(from.site)!=='off') record(id,from,h,'main_frame',reasonFor(d,from.site,h));
      return;
    }
    const p=pageForRequest(d);
    if(!p || mode(p.site)==='off') return;
    record(id,p,h,d.type,reasonFor(d,p.site,h));
  }
  // Redirects to Fari Guard's own files: a local stand-in or substitute.
  // Chrome's own link cleaning shows as an internal redirect on the page.
  api.webRequest.onBeforeRedirect.addListener(d=>{
    if(d.tabId<0) return;
    whenReady(()=>{
      const h=Engine.host(d.url);
      if(!h) return;
      if(local(d.redirectUrl)) {
        if(d.type==='main_frame' || (d.documentLifecycle && !['active','prerender'].includes(d.documentLifecycle))) return;
        const p=pageForRequest(d);
        if(p && mode(p.site)!=='off') record(d.tabId,p,h,d.type,d.redirectUrl.includes('/stand-ins/')?'Local compatibility script':'Filter list · local substitute');
        return;
      }
      if(d.type==='main_frame' && Engine.host(d.redirectUrl)===h && Engine.clean(d.url)!==d.url &&
         new URL(d.redirectUrl).search.length<new URL(d.url).search.length) cleaned.set(d.tabId,{site:h});
    });
  },{urls:['http://*/*','https://*/*']});
  api.tabs.onRemoved.addListener(id=>{
    cleaned.delete(id);targets.delete(id);
    for(const [key,t] of targets) if(t.id===id) targets.delete(key);
    whenReady(()=>{
      dropTrial(id);dropPasses(id);
      pages.delete(id);tests.delete(id);markers.delete(id);tabPrivacy.delete(id);clearTimeout(timers.get(id));timers.delete(id);
      persist();
    });
  });
  const markersFor=id=>{
    if(!markers.has(id)) {markers.set(id,'data-fari-'+crypto.getRandomValues(new Uint32Array(2)).join('-'));persist();}
    return markers.get(id);
  };
  async function insert(id,code) {
    if(!code) return '';
    try {
      await api.scripting.insertCSS({target:{tabId:id,frameIds:[0]},css:code,origin:'USER'});
      return '';
    } catch {return code;}
  }
  function inject(id,page) {
    if(page.injection) return page.injection;
    const enabled=mode(page.site)!=='off', ads=enabled && config.cosmetic;
    const extra=ads?rules.styles(page.site):{hide:[],show:[]};
    const hidden=enabled?config.hidden[page.site]||[]:[];
    const marker=extra.tasks?.some(t=>t.base)?markersFor(id):'';
    const css=Cosmetics.build({extra,ads,hidden,marker});
    const injection=Promise.all([insert(id,css.generic),insert(id,css.specific)])
      .then(failed=>({ads,tasks:ads?extra.tasks:undefined,marker,fallback:failed.filter(Boolean).join('\n')}));
    Object.defineProperty(page,'injection',{value:injection,configurable:true,writable:true,enumerable:false});
    return injection;
  }
  api.webNavigation.onCommitted.addListener(d=>{
    if(d.frameId!==0 || d.tabId<0) return;
    whenReady(()=>{
      const s=Engine.host(d.url), id=d.tabId, docId=d.documentId||'';
      // A trial ends when the tab leaves the web. On a site of its own it
      // only pauses, as on Firefox, unless Chrome can't scope it to its site.
      const t=tests.get(id);
      if(t && (!s || (!top && t.site!==s))) dropTrial(id);
      if(!s) {pages.delete(id);badge(id);persist();}
      else {
        // Pre-commit subresource events or content.js may have started this
        // document first; keep its recorded rows and stylesheet injection.
        const current=pages.get(id);
        const page=docId && current?.docId===docId && current.site===s ? current : begin(id,s,docId);
        if(cleaned.get(id)?.site===s) {page.cleaned=1;persist();}
        inject(id,page);
      }
      cleaned.delete(id);
    });
  });
  // Close new tabs Chrome reports with a known source and a blocked destination.
  api.webNavigation.onCreatedNavigationTarget.addListener(d=>whenReady(async()=>{
    if(!config.popups || d.tabId===d.sourceTabId) return;
    const p=pages.get(d.sourceTabId), h=Engine.host(d.url);
    if(!p || mode(p.site)==='off') return;
    if(!h && (!d.url || d.url==='about:blank')) {
      targets.set(d.tabId,{id:d.sourceTabId,page:p,until:Date.now()+2500});return;
    }
    if(!h || h===p.site || mode(h)==='off') return;
    await popup(d.tabId,d.sourceTabId,p,h,d.url);
  }));
  async function popup(tabId,sourceId,p,h,url) {
    const hit=decide({url,type:'popup',thirdParty:true},p.site,'balanced',h,!!passes.get(sourceId)?.has(h));
    if(!hit?.cancel || currentTest(sourceId,p.site)?.key===h+'|popup') return;
    try {
      const tab=await api.tabs.get(tabId);
      if(!config.popups || p!==pages.get(sourceId) || mode(p.site)==='off' ||
         mode(h)==='off' || currentTest(sourceId,p.site)?.key===h+'|popup') return;
      if(tab.pinned || (tab.url && tab.url!=='about:blank' && Engine.host(tab.url)!==h && Engine.host(tab.pendingUrl)!==h)) return;
      await api.tabs.remove(tabId);
      record(sourceId,p,h,'popup',hit.reason);
    } catch {}
  }
  // A pop-up that opened blank and then navigates.
  // Checked after startup: a waking worker adds the target in its own
  // queued handler, which runs first.
  api.webNavigation.onBeforeNavigate.addListener(d=>{
    if(d.frameId!==0) return;
    whenReady(async()=>{
      if(!targets.has(d.tabId)) return;
      const opener=targets.get(d.tabId);targets.delete(d.tabId);
      const h=Engine.host(d.url);
      if(!config.popups || !h || opener.until<Date.now() || opener.page!==pages.get(opener.id) ||
         mode(opener.page.site)==='off' || h===opener.page.site || mode(h)==='off') return;
      await popup(d.tabId,opener.id,opener.page,h,d.url);
    });
  });

  // ---------- Fix this site trials and malware passes ----------
  let nextSession;
  async function sessionId() {
    if(nextSession===undefined) nextSession=(await session.get('nextRule').catch(()=>({}))).nextRule||1;
    const id=nextSession++;
    session.set({nextRule:nextSession}).catch(()=>{});
    return id;
  }
  async function startTrial(id,site,key,until) {
    await dropTrial(id);
    const list=Dnr.trial(id,site,key,top), t={site,key,until,rules:[]};
    if(!list.length && !key.endsWith('|popup')) throw Error('The browser can’t allow this service on its own');
    for(let i=0;i<list.length;i++) t.rules.push(await sessionId());
    if(list.length) await net.updateSessionRules({addRules:list.map((rule,i)=>({id:t.rules[i],...rule}))});
    tests.set(id,t);persist();
    if(until) api.alarms.create('trial:'+id,{when:Math.max(until,Date.now()+1000)});
  }
  async function dropTrial(id,keepRecord=false) {
    const t=tests.get(id);
    if(t?.rules?.length) {
      await net.updateSessionRules({removeRuleIds:t.rules}).catch(()=>{});
      t.rules=[];
    }
    api.alarms.clear('trial:'+id).catch(()=>{});
    if(!keepRecord) tests.delete(id);
    persist();
  }
  async function dropPasses(id) {
    const list=passes.get(id);
    if(list?.size) await net.updateSessionRules({removeRuleIds:[...list.values()]}).catch(()=>{});
    passes.delete(id);
  }

  // ---------- Lists and updates ----------
  async function schedule() {
    await api.alarms.clear('list');
    if(!config.auto) return;
    const now=Date.now(), {nextUpdate}=await db.get('nextUpdate');
    const when=Number.isFinite(nextUpdate)?Math.min(now+86400000,Math.max(now+1000,nextUpdate)):now+86400000;
    await db.set({nextUpdate:when});
    api.alarms.create('list',{when,periodInMinutes:1440});
  }
  async function refreshMalware() {
    const text=await Feeds.downloadMalware(), next=Feeds.readMalware(text);
    if(next.updated<=danger.updated) return;
    await db.set({malware:text});danger={...next,source:'downloaded'};compile();
  }
  async function update(reset=false) {
    writable();
    if(updating) throw Error('Update in progress');
    updating=true;
    try {
      if(reset) {await db.remove(['list']);pack=base;}
      else {
        const domains=(async()=>{
          const raw=await Feeds.readBase();
          const candidate=Engine.list(raw);
          if(candidate.version<pack.version) throw Error('Older list rejected');
          if(candidate.version===pack.version) return;
          await db.set({list:raw});pack=candidate;
        })();
        const malware=config.malware?refreshMalware().catch(e=>console.warn('Malware list unchanged',e.message)):null;
        const [result]=await Promise.allSettled([domains,malware]);
        if(result.status==='rejected') {compile();await sync();throw result.reason;}
      }
      compile();await sync();announce('config');return info();
    } finally {updating=false;}
  }
  const keepStats=index=>{
    if(!index?.full) return;
    // Counts of lists that were removed go with them.
    const known=[...Object.keys(Feeds.sources(saved)),...Object.keys(Feeds.bundled),'Georgian'];
    stats=Object.fromEntries(Object.entries({...stats,...index.stats}).filter(([name])=>known.includes(name)));
    db.set({listStats:stats}).catch(()=>{});
  };
  // Puts a changed list set to use only when Chrome took its rules and it is
  // saved. If either fails, the lists and rules from before come back.
  async function commit(next,index) {
    const before=saved, used=rules;
    saved=next;rules=index;
    try {await sync(true);await db.set({filters:next});}
    catch(e) {saved=before;rules=used;await sync().catch(()=>{});throw e;}
    keepStats(index);compile();
    for(const page of pages.values()) delete page.injection;
    announce('filters');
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
      const {index,next,unchanged}=await full(()=>Feeds.edit(saved,m,rules));
      if(!unchanged) await commit(next,index);
      return report();
    } finally {writing=false;}
  }
  async function refreshLists(scheduled=false) {
    writable();
    if(writing) throw Error('Another filter update is running');
    writing=true;
    try {
      const {index,next,errors,updated}=await full(()=>Feeds.refresh(saved,rules,undefined,scheduled?()=>!config.auto:undefined));
      if(updated.length) {
        try {await commit(next,index);}
        catch(e) {
          // Too many rules for Chrome, or not saved: keep the copies in use.
          for(const name of updated) errors[name]=e.message.replace(/\.$/,'');
          return {...report(),errors,updated:[]};
        }
      }
      return {...report(),errors,updated};
    } finally {writing=false;}
  }
  api.alarms.onAlarm.addListener(a=>whenReady(async()=>{
    if(a.name.startsWith('trial:')) {
      const id=Number(a.name.slice(6)), t=tests.get(id);
      if(t?.until && t.until<=Date.now()+1000) await dropTrial(id,true);
      return;
    }
    if(a.name==='recover') return recover();
    if(a.name!=='list' || unreadable || !config.auto) return;
    await db.set({nextUpdate:Date.now()+86400000});
    await update().catch(e=>console.warn('List unchanged',e.message));
    if(config.auto) await refreshLists(true).catch(e=>console.warn('Lists unchanged',e.message));
  }));
  const info=()=>({version:pack?.version || 'Unavailable',count:pack?.set.size || 0,config,platform:'chromium',
    malware:{count:danger.set.size,updated:danger.updated,source:danger.source},rules:dnrInfo,recovery:unreadable});
  function report() {
    // Only lists that are on have rules in use.
    const on=Feeds.sources(saved), counts={...stats,...(rules?.full?rules.stats:{})};
    const r=Feeds.report(saved,{...rules,stats:Object.fromEntries(Object.entries(counts).filter(([name])=>Object.hasOwn(on,name))),failures:rules?.failures||{}});
    for(const [name,s] of Object.entries(r.stats)) if(dnrInfo.lists[name]!==undefined) r.stats[name]={...s,chrome:dnrInfo.lists[name]};
    return {...r,platform:'chromium',canAddLinks:true,maxLinks:Feeds.MAX_LINKS,rules:dnrInfo};
  }
  // Settings change only once Chrome has taken their rules and they are
  // saved. If either fails, the previous settings and rules come back.
  async function save(next) {
    writable();
    const before=config;
    config=next;compile();
    try {await sync(true);await db.set({config:next});}
    catch(e) {
      config=before;compile();
      await sync().catch(()=>{});
      throw e;
    }
    if(next.auto!==before.auto) await schedule().catch(e=>console.warn('Daily check not scheduled',e.message));
    for(const id of pages.keys()) badge(id);
    announce('config');
  }
  function domains(s) {
    if(typeof s!=='string' || s.length>200000) throw Error('Rule list too long');
    return [...Engine.list(s,false).set];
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
  const flagKeys=['auto','clean','cosmetic','popups','fonts','badge','documents','malware'];
  async function handle(m,sender) {
    await ready;
    // Fari Guard's own pages, by either of its IDs. Content scripts report
    // the web page's address instead.
    const internal=sender.id===api.runtime.id && local(sender.url);
    if(internal && unreadable) await recover();
    if(internal && m.action==='filters') return report();
    if(internal && m.action==='pass') {
      // Only the warning page itself, as the page in a tab, and only for a
      // site on the malware list. Anything else could open a hole for any site.
      const tabId=sender.tab?.id, h=Engine.host(m.url);
      if(sender.frameId!==0 || !ownPage(sender.url,'blocked.html') || !Number.isInteger(tabId) || !h)
        throw Error('Nothing to open');
      if(!(/^\d+(?:\.\d+){3}$/.test(h)?danger.set.has(h):Engine.suffix(h,danger.set))) throw Error('This site isn’t on the malware list');
      if(!passes.has(tabId)) passes.set(tabId,new Map());
      if(!passes.get(tabId).has(h)) {
        const rule=await sessionId();
        await net.updateSessionRules({addRules:[{id:rule,...Dnr.pass(tabId,h)}]});
        passes.get(tabId).set(h,rule);persist();
      }
      return {ok:true};
    }
    if(internal && ['rules','georgian','fetchList','drop','enable','addLink','removeLink'].includes(m.action)) return changeLists(m);
    if(internal && m.action==='refreshLists') return refreshLists();
    const next=['styles','info','read','update','rollback'].includes(m.action)?null:normalize(structuredClone(config));
    if(internal) {
      if(m.action==='info') return info();
      if(m.action==='update' || m.action==='rollback') return update(m.action==='rollback');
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
      // A settings file, reviewed by the person. Switches it doesn't name keep
      // their saved value.
      if(m.action==='import') {
        for(const key of flagKeys) if(typeof m.flags?.[key]==='boolean') next[key]=m.flags[key];
        setDomains(next,domains(m.block),domains(m.allow));
        await save(next);return info();
      }
      if(m.action==='forget') {
        if(m.family) delete next.families[m.site];
        else {delete next.sites[m.site];delete next.hidden[m.site];}
        for(const [id,t] of tests) if(t.site===m.site) await dropTrial(id);
        await save(next);return info();
      }
    }
    const id=internal ? m.id : sender.tab?.id;
    if(!Number.isInteger(id) || id<0) throw Error('No active tab');
    const tab=await api.tabs.get(id), site=Engine.host(tab.url);
    if(!site || Object.hasOwn(Object.prototype,site) || (m.site && site!==m.site)) throw Error('Open a regular website and try again.');
    if(!internal && (sender.frameId!==0 || Engine.host(sender.url)!==site)) return;
    if(tab.incognito && ['hide','profile','keep','block','remove','unhide'].includes(m.action))
      throw Error('Changes can’t be saved from a private window. Open this site in a normal window to change its settings.');
    if(!internal && m.action==='styles') {
      const docId=sender.documentId||'';
      let page=pages.get(id);
      if((docId && page?.docId!==docId) || (!docId && page?.site!==site)) {
        if(!docId || !seenDocs.has(docId)) page=begin(id,site,docId);
        else return inject(id,{site});
      }
      return inject(id,page);
    }
    if(!internal && m.action==='hide') {
      if(typeof m.selector!=='string' || !m.selector || m.selector.length>800 || /[{}@;\\]|\/\*|\*\//.test(m.selector)) throw Error('Invalid selector');
      const list=next.hidden[site]||[];
      if(list.length>=100) throw Error('100 hidden items reached');
      next.hidden[site]=[...new Set([...list,m.selector])];
      await save(next);
      return {ok:true,fallback:await insert(id,m.selector+'{display:none!important}')};
    }
    if(!internal) return;
    const p=pages.get(id) || begin(id,site);
    if(p.site!==site) throw Error('Wait for navigation to finish.');
    const family=FilterSyntax.registrable(site), rule=Dnr.governing(config,site), selected=rule?.profile;
    const pref=(next||config).sites[site] || {rules:{}};
    const test=recentTest(id,site);
    if(m.action==='read') return {site,private:!!tab.incognito,mode:mode(site),blocked:p.blocked,popups:p.popups,cleaned:p.cleaned,
      rows:[...p.rows.values()],test:test&&{site:test.site,key:test.key,until:test.until,ended:!!test.until&&test.until<=Date.now()},family,exact:!!pref.mode,shared:!!config.families[family]?.mode,types:selected?.types||[],rules:Object.keys(pref.rules),blocks:Object.keys(pref.rules).filter(k=>pref.rules[k]==='block'),
      hidden:config.hidden[site]?.length||0,clean:selected?.clean??config.clean,count:pack?.set.size||0,
      // Where the profile and any exceptions come from, when not this host.
      from:rule?.name||'',inherited:Dnr.names(site).slice(1).flatMap(name=>Object.entries(config.sites[name]?.rules||{})
        .filter(([key])=>!Object.hasOwn(pref.rules,key)).map(([key,value])=>({key,value,name}))),
      fixed:!Dnr.isSite(site),recovery:unreadable};
    if(!tab.active) throw Error('Tab changed');
    if(['profile','keep','block'].includes(m.action) && !Dnr.isSite(site)) throw Error('The browser can’t keep separate settings for this address.');
    switch(m.action) {
      case 'profile':
        if(!Engine.modes.includes(m.mode)) throw Error('Invalid mode');
        {
          const values={mode:m.mode,types:types.filter(t=>m.types.includes(t)),clean:!!m.clean};
          if(m.family===true) {
            next.families[family]=values;
            // A profile saved on the domain itself or on this host would win
            // over the shared one, so the shared one replaces both.
            for(const name of [family,site]) {
              const own=next.sites[name];
              if(own && Object.keys(own.rules||{}).length) next.sites[name]={rules:own.rules};
              else delete next.sites[name];
            }
          } else next.sites[site]={...pref,...values};
          await dropTrial(id);break;
        }
      case 'test':
        if(!p.rows.has(m.key) || ![30,300,3600,0].includes(m.seconds)) throw Error('Refresh and try again');
        await startTrial(id,site,m.key,m.seconds?Date.now()+1000*m.seconds:0);return {ok:true};
      case 'undo': await dropTrial(id);return {ok:true};
      case 'keep':
        if(!test) throw Error('That trial ended more than 10 minutes ago. Try it again.');
        pref.rules[test.key]='allow';next.sites[site]=pref;await dropTrial(id);break;
      case 'block':
        if(pref.rules[m.key]!=='allow') throw Error('Select a saved exception');
        pref.rules[m.key]='block';next.sites[site]=pref;break;
      case 'remove': delete pref.rules[m.key];next.sites[site]=pref;break;
      case 'unhide':
        next.hidden[site]?.pop();if(!next.hidden[site]?.length) delete next.hidden[site];break;
      default: throw Error('Unknown request');
    }
    await save(next);return {ok:true};
  }
  let queue=Promise.resolve();
  api.runtime.onMessage.addListener((m,sender)=>{
    const run=()=>handle(m,sender).catch(e=>({error:e.message}));
    if(['read','styles','info','update','rollback','filters','fetchList','drop','enable','rules','georgian','refreshLists','pass','addLink','removeLink'].includes(m?.action)) return run();
    queue=queue.then(run,run);return queue;
  });
  api.runtime.onInstalled.addListener(()=>whenReady(()=>sync().catch(e=>console.error('Rules not updated',e))));
  // Wake with the browser, so the warning rule gets this session's address
  // before the first pages load. Startup itself runs the sync.
  api.runtime.onStartup.addListener(()=>{});
})();
