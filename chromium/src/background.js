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
  const origin=api.runtime.getURL('');
  // Increase when dnr.js changes how rules are made: every dynamic slot is
  // then rebuilt once.
  const COMPILER=1;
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
  let stats={}, dnrInfo={used:0,limit:LIMIT,lists:{},fallback:[]};
  let top=true;
  function normalize(c) {
    for(const key of ['sites','families','hidden']) c[key]=Object.assign(Object.create(null),c[key]);
    // Firefox-only switches don't apply here.
    c.cname=false;c.redirects=false;
    return c;
  }
  let lastSite,lastFamily;
  function profile(site) {
    const exact=config.sites[site];
    if(exact?.mode) return exact;
    if(lastSite!==site) {lastSite=site;lastFamily=FilterSyntax.registrable(site);}
    return config.families[lastFamily];
  }
  let danger={set:new Set(),updated:'',source:''}, packagedDanger=danger;
  const compile=()=>{decide=Engine.compile(config,pack?.set,rules,profile,danger.set);};
  const mode=site=>profile(site)?.mode || config.mode;

  // ---------- Filter compiling ----------
  // Element hiding and pop-up rules only. Network filters already live in
  // Chrome as rules, so a waking worker skips them: about four times faster.
  const keepLine=s=>!s || s[0]==='!' || s[0]==='[' || /#@?[$?%]?\??#|#@?\^#/.test(s) ||
    /[$,](?:~?popup|generichide|specifichide|elemhide)\b/.test(s);
  function slim(input) {
    const out={};
    for(const [name,body] of Object.entries(input))
      out[name]=body.split('\n').filter(line=>keepLine(line.trim())).join('\n');
    return out;
  }
  let resources;
  const slimCompiler=input=>Filters.compile(slim(input));
  const fullCompiler=input=>{
    const {index,lists}=Dnr.compileLists(Filters,input,resources);
    index.dnr=lists;
    return index;
  };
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
  let saving;
  function persist() {
    if(saving) return;
    saving=setTimeout(()=>{
      saving=undefined;
      const tabs=[...pages].map(([id,p])=>[id,{site:p.site,blocked:p.blocked,cleaned:p.cleaned,popups:p.popups,rows:[...p.rows.values()]}]);
      session.set({tabs,tests:[...tests],passes:[...passes].map(([id,m])=>[id,[...m]]),markers:[...markers],
        privacy:[...tabPrivacy]}).catch(()=>{});
    },300);
  }
  async function restoreTabs() {
    const s=await session.get(['tabs','tests','passes','markers','privacy']).catch(()=>({}));
    for(const [id,p] of s.tabs||[]) pages.set(id,{...p,rows:new Map(p.rows.map(r=>[r.key,r]))});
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
  function begin(id,site) {
    const p={site,blocked:0,cleaned:0,popups:0,rows:new Map()};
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
  // domain lists and settings, so it can name those. A filter-list rule
  // otherwise shows as a filter.
  function reasonFor(d,site,h) {
    try {
      const hit=decide?.({url:d.url,type:d.type,method:d.method,thirdParty:party(h)!==party(site)},site,mode(site),h,!!passes.get(d.tabId)?.has(h));
      if(hit?.reason) return hit.reason;
    } catch {}
    return 'Filter list';
  }

  // ---------- Startup ----------
  let markers=new Map();
  const ready=(async()=>{
    const read=path=>fetch(api.runtime.getURL(path)).then(r=>r.text());
    const stored=db.get(['config','list','filters','malware','listStats','dnr']).catch(e=>{console.error('Settings unreadable, using defaults',e);return {};});
    const [local,raw,suffixes,easyList,easyPrivacy,malware,georgian,built]=await Promise.all([stored,
      read('light.txt'),read('public_suffix_list.dat').catch(()=>''),
      read('easylist.txt').catch(()=>''),read('easyprivacy.txt').catch(()=>''),read('malware.txt').catch(()=>''),
      read('georgian.txt').catch(()=>''),read('rules/stats.json').then(JSON.parse).catch(()=>({})),restoreTabs()]);
    resources=Dnr.resourceFiles(Filters.substitutes);
    for(const [text,source] of [[malware,'built in'],[local.malware,'downloaded']]) {
      if(!text) continue;
      try {
        const list=Feeds.readMalware(text);
        if(source==='built in') packagedDanger={...list,source};
        if(list.updated>danger.updated) danger={...list,source};
      } catch(e) {console.warn('Malware list unusable',e.message);}
    }
    Feeds.install({EasyList:easyList,EasyPrivacy:easyPrivacy,Georgian:georgian});
    packagedText.EasyList=easyList;packagedText.EasyPrivacy=easyPrivacy;
    try {FilterSyntax.installSuffixes(suffixes);}
    catch {console.warn('Entity filters disabled. Missing public suffix data.');}
    base=pack=Engine.list(raw);
    if(local.list) {
      try { const newer=Engine.list(local.list); if(newer.version>=base.version) pack=newer; } catch {}
    }
    config=normalize({...config,...local.config});
    if(!config.autoDefault) {
      config.auto=true;config.autoDefault=true;
      if(local.config) db.set({config}).catch(e=>console.warn('Could not save settings',e.message));
    }
    stats={...built,...local.listStats};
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
    api.action.setBadgeBackgroundColor({color:'#12634f'}).catch(()=>{});
    top=await supportsTop();
    await schedule().catch(e=>console.warn('Daily check not scheduled',e.message));
  })().catch(e=>{
    console.error('Fari Guard startup',e);
    try {rules ??= Filters.compile({});compile();} catch {}
  }).finally(()=>{loaded=true;sync().catch(e=>console.error('Rules not updated',e));});
  const whenReady=fn=>loaded?fn():ready.then(fn);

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
  const hashText=text=>{
    let h=0x811c9dc5;
    for(let i=0;i<text.length;i++) {h^=text.charCodeAt(i);h=Math.imul(h,0x01000193);}
    return (h>>>0).toString(36)+':'+text.length;
  };
  // Which lists Chrome runs from packaged rule sets, and which from dynamic
  // rules. A downloaded copy newer than the packaged one runs dynamically.
  function layout() {
    const input=Feeds.sources(saved);
    for(const name of Object.keys(rules?.failures||{})) delete input[name];
    const packaged=Feeds.bundled;
    const statics=new Set(['core']), dynamic=new Map();
    for(const [name,body] of Object.entries(input)) {
      if(name==='Georgian') {statics.add('georgian');continue;}
      const id=packaged[name]?.replace(/\.txt$/,'');
      if(id && body===packagedText[name]) {statics.add(id);continue;}
      dynamic.set(name,'list:'+COMPILER+':'+hashText(body)+':'+(config.documents?1:0));
    }
    if(config.documents) for(const id of [...statics]) if(['easylist','easyprivacy'].includes(id)) statics.add(id+'-documents');
    if(pack===base) statics.add('hagezi');
    else dynamic.set('HaGeZi','domains:'+COMPILER+':'+pack.version);
    if(config.malware) {
      if(danger.source==='built in') statics.add('malware');
      else dynamic.set('Malware','domains:'+COMPILER+':'+danger.updated);
    }
    return {input,statics,dynamic};
  }
  // Packaged list texts, to tell a packaged copy from a download.
  const packagedText={};
  // Rules made from a compiled index, or from a domain list.
  function slotRules(name,index) {
    if(name==='HaGeZi') return [Dnr.domainRule(pack.set)];
    if(name==='Malware') return [Dnr.domainRule(danger.set,Dnr.P.malware)];
    const list=index?.dnr?.[name];
    if(!list) return null;
    return config.documents?[...list.rules,...list.documents]:list.rules;
  }
  const settingsRules=()=>Dnr.settings(config,{warningUrl:api.runtime.getURL('blocked.html'),malware:[...danger.set],top});
  const count=list=>({total:list.length,unsafe:Dnr.unsafe(list),regex:list.filter(r=>r.condition.regexFilter).length});
  const add3=(a,b)=>({total:a.total+b.total,unsafe:a.unsafe+b.unsafe,regex:a.regex+b.regex});
  const fits=use=>use.total<=LIMIT-MARGIN && use.unsafe<=UNSAFE && use.regex<=REGEX;
  let syncing=Promise.resolve();
  // Brings Chrome's rules in line with settings and lists. index: a full
  // compile that just happened, if any. strict: throw instead of falling
  // back when the lists don't fit Chrome's limits.
  function sync(index,strict=false) {
    const run=async()=>{
      const state=(await db.get('dnr').catch(()=>({}))).dnr||{};
      state.slots ||= {};
      const {input,statics,dynamic}=layout();
      // Each dynamic list: its rules when they must be (re)made, and its size.
      const fresh=(name,key)=>state.slots[name]?.key===key && state.slots[name]?.compiler===COMPILER;
      if(!index?.dnr && [...dynamic].some(([name,key])=>!fresh(name,key) && !['HaGeZi','Malware'].includes(name)))
        index=fullCompiler(input);
      const planned=new Map();
      for(const [name,key] of dynamic) {
        if(fresh(name,key)) {planned.set(name,{key,size:state.slots[name].size});continue;}
        const list=slotRules(name,index);
        if(list) planned.set(name,{key,list,size:count(list)});
      }
      const zero=settingsRules();
      let use=[...planned.values()].reduce((a,p)=>add3(a,p.size),count(zero));
      // Over Chrome's limits: downloaded copies of the built-in lists step
      // back to their packaged rule sets first.
      const fallback=[];
      for(const name of ['EasyPrivacy','EasyList']) {
        if(fits(use) || !planned.has(name)) continue;
        use=add3(use,{total:-planned.get(name).size.total,unsafe:-planned.get(name).size.unsafe,regex:-planned.get(name).size.regex});
        planned.delete(name);fallback.push(name);
        const id=Feeds.bundled[name].replace(/\.txt$/,'');
        statics.add(id);if(config.documents) statics.add(id+'-documents');
      }
      if(!fits(use)) {
        const message='Chrome has room for '+(LIMIT-MARGIN).toLocaleString()+' rules from downloaded lists and settings, and these need '+
          use.total.toLocaleString()+'. Turn off a list first.';
        if(strict) throw Error(message);
        console.warn(message);
        // Keep what already runs rather than leave Chrome without rules.
        return;
      }
      const remove=[], add=[];
      const ids=(slot,n)=>Array.from({length:n},(_,i)=>slot*Dnr.SLOT+i+1);
      for(const [name,info] of Object.entries(state.slots)) {
        const next=planned.get(name);
        if(next && !next.list) continue;
        remove.push(...ids(info.slot,info.size?.total||0));
        if(!next) delete state.slots[name];
      }
      const used=new Set(Object.values(state.slots).map(x=>x.slot));
      for(const [name,next] of planned) {
        if(!next.list) continue;
        let slot=state.slots[name]?.slot;
        if(!slot) {slot=1;while(used.has(slot)) slot++;used.add(slot);}
        add.push(...Dnr.number(next.list,slot*Dnr.SLOT));
        state.slots[name]={slot,key:next.key,compiler:COMPILER,size:next.size};
      }
      const zeroKey=JSON.stringify(zero);
      if(state.zero!==zeroKey) {
        remove.push(...ids(0,state.zeroCount||0));
        add.push(...Dnr.number(zero,0));
        state.zero=zeroKey;state.zeroCount=zero.length;
      }
      // New dynamic rules first, then the packaged sets they replace, so
      // protection never drops in between.
      if(remove.length || add.length) await net.updateDynamicRules({removeRuleIds:remove,addRules:add});
      const enabled=new Set(await net.getEnabledRulesets());
      const enable=[...statics].filter(id=>!enabled.has(id)), disable=[...enabled].filter(id=>!statics.has(id));
      if(enable.length || disable.length) await net.updateEnabledRulesets({enableRulesetIds:enable,disableRulesetIds:disable});
      dnrInfo={used:use.total,limit:LIMIT-MARGIN,fallback,
        lists:Object.fromEntries(Object.entries(state.slots).map(([n,x])=>[n,x.size.total]))};
      await db.set({dnr:state});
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
  function blocked(d) {
    const id=d.tabId, h=Engine.host(d.url);
    if(!h || (d.documentLifecycle && !['active','prerender'].includes(d.documentLifecycle))) return;
    if(d.type==='main_frame') {
      // A blocked page visit belongs to the page the visitor is leaving.
      const from=pages.get(id);
      if(from && mode(from.site)!=='off') record(id,from,h,'main_frame',reasonFor(d,from.site,h));
      return;
    }
    const p=pages.get(id);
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
      if(d.redirectUrl?.startsWith(origin)) {
        if(d.type==='main_frame') return;
        const p=pages.get(d.tabId);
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
      const s=Engine.host(d.url);
      if(!s) {pages.delete(d.tabId);tests.delete(d.tabId);badge(d.tabId);persist();}
      else {
        const page=begin(d.tabId,s);
        if(cleaned.get(d.tabId)?.site===s) page.cleaned=1;
        inject(d.tabId,page);
      }
      cleaned.delete(d.tabId);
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
  api.webNavigation.onBeforeNavigate.addListener(d=>{
    if(d.frameId!==0 || !targets.has(d.tabId)) return;
    const opener=targets.get(d.tabId);targets.delete(d.tabId);
    whenReady(async()=>{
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
    const rule=Dnr.trial(id,site,key,top);
    const t={site,key,until};
    if(rule) {
      t.rule=await sessionId();
      await net.updateSessionRules({addRules:[{id:t.rule,...rule}]});
    }
    tests.set(id,t);persist();
    if(until) api.alarms.create('trial:'+id,{when:Math.max(until,Date.now()+1000)});
  }
  async function dropTrial(id,keepRecord=false) {
    const t=tests.get(id);
    if(t?.rule) {
      await net.updateSessionRules({removeRuleIds:[t.rule]}).catch(()=>{});
      delete t.rule;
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
      compile();await sync();return info();
    } finally {updating=false;}
  }
  const keepStats=index=>{
    if(!index?.dnr) return;
    stats={...stats,...index.stats};
    db.set({listStats:stats}).catch(()=>{});
  };
  async function changeLists(m) {
    if(writing) throw Error('Another filter update is running');
    writing=true;
    try {
      const {index,next,unchanged}=await full(()=>Feeds.edit(saved,m,rules));
      if(unchanged) return report();
      const before=saved;
      saved=next;
      try {await sync(index,true);}
      catch(e) {saved=before;await sync().catch(()=>{});throw e;}
      await db.set({filters:next});
      rules=index;keepStats(index);compile();
      for(const page of pages.values()) delete page.injection;
      return report();
    } finally {writing=false;}
  }
  async function refreshLists(scheduled=false) {
    if(writing) throw Error('Another filter update is running');
    writing=true;
    try {
      const {index,next,errors,updated}=await full(()=>Feeds.refresh(saved,rules,undefined,scheduled?()=>!config.auto:undefined));
      if(updated.length) {
        const before=saved;
        saved=next;
        try {await sync(index,true);}
        catch(e) {
          // Too many rules for Chrome: keep the copies in use.
          saved=before;await sync().catch(()=>{});
          for(const name of updated) errors[name]=e.message.replace(/\.$/,'');
          return {...report(),errors,updated:[]};
        }
        await db.set({filters:next});
        rules=index;keepStats(index);compile();
        for(const page of pages.values()) delete page.injection;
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
    if(a.name!=='list' || !config.auto) return;
    await db.set({nextUpdate:Date.now()+86400000});
    await update().catch(e=>console.warn('List unchanged',e.message));
    if(config.auto) await refreshLists(true).catch(e=>console.warn('Lists unchanged',e.message));
  }));
  const info=()=>({version:pack?.version || 'Unavailable',count:pack?.set.size || 0,config,platform:'chromium',
    malware:{count:danger.set.size,updated:danger.updated,source:danger.source},rules:dnrInfo});
  function report() {
    const r=Feeds.report(saved,{...rules,stats:{...stats,...(rules?.dnr?rules.stats:{})},failures:rules?.failures||{}});
    for(const [name,s] of Object.entries(r.stats)) if(dnrInfo.lists[name]!==undefined) r.stats[name]={...s,chrome:dnrInfo.lists[name]};
    return {...r,platform:'chromium',canAddLinks:true,maxLinks:Feeds.MAX_LINKS,rules:dnrInfo};
  }
  async function save(next) {
    const previous=config.auto;
    await db.set({config:next});config=next;compile();
    if(config.auto!==previous) await schedule();
    await sync();
    for(const id of pages.keys()) badge(id);
  }
  function domains(s) {
    if(typeof s!=='string' || s.length>200000) throw Error('Rule list too long');
    return [...Engine.list(s,false).set];
  }
  const flagKeys=['auto','clean','cosmetic','popups','fonts','badge','documents','malware'];
  async function handle(m,sender) {
    await ready;
    const internal=sender.url?.startsWith(origin);
    if(internal && m.action==='filters') return report();
    if(internal && m.action==='pass') {
      const tabId=sender.tab?.id, h=Engine.host(m.url);
      if(!Number.isInteger(tabId) || !h) throw Error('Nothing to open');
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
      if(m.action==='settings') {
        for(const key of flagKeys) next[key]=m[key]===true;
        next.block=domains(m.block);next.allow=domains(m.allow);
        const allowed=new Set(next.allow);
        if(next.block.some(x=>allowed.has(x))) throw Error('Remove domains present in both lists');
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
      const page=pages.get(id);
      if(page?.site===site) return inject(id,page);
      return inject(id,{site});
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
    const family=FilterSyntax.registrable(site), selected=profile(site);
    const pref=(next||config).sites[site] || {rules:{}};
    const test=recentTest(id,site);
    if(m.action==='read') return {site,private:!!tab.incognito,mode:mode(site),blocked:p.blocked,popups:p.popups,cleaned:p.cleaned,
      rows:[...p.rows.values()],test:test&&{site:test.site,key:test.key,until:test.until,ended:!!test.until&&test.until<=Date.now()},family,exact:!!pref.mode,shared:!!config.families[family]?.mode,types:selected?.types||[],rules:Object.keys(pref.rules),blocks:Object.keys(pref.rules).filter(k=>pref.rules[k]==='block'),
      hidden:config.hidden[site]?.length||0,clean:selected?.clean??config.clean,count:pack?.set.size||0};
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
})();
