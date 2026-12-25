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
 *
 * Waking up has to be quick, so a waking worker reads one small record of the
 * lists in use ("wake") and their prepared element-hiding index. List texts
 * and domain lists load only when something needs them.
 */
'use strict';
importScripts('compat.js','stand-ins.js','engine.js','syntax.js','layout.js','scriptlets.js','rules.js','feeds.js','backup.js','cosmetics.js','page-fixes.js','fixes.js','dnr.js','explain.js');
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
  const copies=new Set(Filters.substitutes.values());
  const ownPage=(url,name)=>local(url) && new URL(url).pathname==='/'+name;
  // Where the malware rule sends a visit. The per-session ID changes when the
  // browser restarts; the worker rewrites the rule when it starts, and a rule
  // still naming an old ID stops the visit with an error page instead.
  const warningUrl='chrome-extension://'+(chrome.runtime.dynamicId||api.runtime.id)+'/blocked.html';
  // Increase when dnr.js changes how rules are made: every dynamic slot is
  // then rebuilt once.
  const COMPILER=4;
  // Chrome allows 30,000 dynamic rules, 5,000 of them redirects. A margin
  // stays free for settings and saved sites.
  const LIMIT=30000, MARGIN=1500, UNSAFE=5000, REGEX=1000;
  const pages=new Map(), tests=new Map(), timers=new Map(), passes=new Map(), passing=new Map();
  const types=['script','sub_frame','image','media','font','xmlhttprequest','websocket','beacon','ping','object'];
  // saved.lists is null while the downloaded texts are still in storage only.
  const fresh=()=>({lists:{},custom:'',dates:{},off:{},links:{}});
  let saved=fresh(), rules=null;
  const targets=new Map();
  let writing=false;
  let config=structuredClone(Engine.defaults), decide=null, loaded=false, updating=false;
  // cleaned: the last visit in a tab whose address Chrome cleaned. shown: the
  // address of its page. leaves: sites whose addresses stay there, and their rules.
  const cleaned=new Map(), shown=new Map(), leaves=new Map();
  // Rule counts per list from the last full compile, and from the build.
  let stats={}, dnrInfo={used:0,limit:LIMIT-MARGIN,lists:{},fallback:[]};
  function normalize(c) {
    for(const key of ['sites','families','hidden']) c[key]=Object.assign(Object.create(null),c[key]);
    // Firefox-only switches don't apply here.
    c.cname=false;c.redirects=false;
    return c;
  }
  // The profile Chrome's rules apply to this site, inherited ones included.
  const profile=site=>Dnr.governing(config,site)?.profile;
  // HaGeZi's domains and the malware hosts. Chrome blocks them from its rules.
  // Here they name the reason for a block, find pop-ups to close and make new
  // rules, so set stays empty until one of those needs it.
  let pack={version:'',count:0,source:'built in'}, danger={updated:'',count:0,source:'built in'};
  let mine, mineOf;
  // What My filters lets through although a scam or malware list names it.
  const exceptions=(custom=saved.custom)=>mineOf===custom?mine:mine=Engine.exceptions(mineOf=custom);
  const compile=()=>{decide=Engine.compile(config,pack.set,rules,profile,danger.set,facts?.scams,exceptions());};
  const mode=site=>profile(site)?.mode || config.mode;
  // The scriptlets for a site. They stop with Off and with the hiding switch.
  const fixes=Fixes(api), scriptsFor=site=>config.cosmetic && mode(site)!=='off'?rules.scripts(site):null;

  // ---------- Lists in use ----------
  const read=path=>fetch(api.runtime.getURL(path)).then(r=>r.text());
  // One attempt at a time, kept once it works.
  const once=load=>{let job;return ()=>job??=load().catch(e=>{job=undefined;throw e;});};
  // The build describes the packaged lists here, so using them as they are
  // never means reading them: fingerprints, versions, sizes and the key of the
  // prepared index in prepared/index.json.
  const kit=once(()=>read('prepared/lists.json').then(text=>({...JSON.parse(text),id:Dnr.hashText(text)})));
  // Packaged list texts, to compile them and to tell them from a download.
  const packagedTexts=once(async()=>{
    const [EasyList,EasyPrivacy,Georgian]=await Promise.all(['easylist.txt','easyprivacy.txt','georgian.txt'].map(f=>read(f).catch(()=>'')));
    Feeds.install({EasyList,EasyPrivacy,Georgian});
  });
  const storedTexts=once(async()=>Feeds.tidy((await db.get('filters')).filters)?.lists||{});
  // The same settings with every list text in place.
  async function whole(s=saved) {
    await packagedTexts();
    return s.lists?s:{...s,lists:await storedTexts()};
  }
  const holdsTexts=s=>!s.lists || Object.keys(s.lists).length>0;
  // Loads a domain list once and keeps it on the list itself.
  const filled=(list,load)=>list.set?Promise.resolve(list):list.loading??=load(list).then(set=>{
    list.set=set;compile();return list;
  }).finally(()=>{delete list.loading;});
  // Downloads were checked in full before they were saved, and the packaged
  // copies when the package was built, so a plain split is enough here.
  const packInFull=(from=pack)=>filled(from,async list=>{
    if(list.source==='downloaded') {
      const t=Dnr.trustedDomains(String((await db.get('list').catch(()=>({}))).list||''));
      if(t.version===list.version && t.set.size===list.count) return t.set;
      console.warn('Downloaded domain list unusable. Using the built-in one.');
    }
    const t=Dnr.trustedDomains(await read('light.txt'));
    if(list.source==='downloaded') {Object.assign(list,{version:t.version,count:t.set.size,source:'built in'});redo();}
    return t.set;
  });
  const dangerInFull=(from=danger)=>filled(from,async list=>{
    if(list.source==='downloaded') try {
      const t=Feeds.readMalware((await db.get('malware')).malware);
      if(t.updated===list.updated) return t.set;
    } catch(e) {console.warn('Downloaded malware list unusable',e.message);}
    const t=Feeds.readMalware(await read('malware.txt'));
    if(list.source==='downloaded') {Object.assign(list,{updated:t.updated,count:t.set.size,source:'built in'});redo();}
    return t.set;
  });
  const names=()=>Promise.all([packInFull().catch(e=>console.warn('Domain list unusable',e.message)),
    dangerInFull().catch(e=>console.warn('Malware list unusable',e.message))]);
  // After falling back to a packaged list: new rules and a new record.
  const redo=()=>{sure=false;setTimeout(()=>changing(async()=>{
    await unsettle();await remember();await sync();
  }).catch(e=>console.error('Rules not updated',e)));};

  // What is known about the lists without their text (Feeds.facts), lists
  // left out at startup because they don't compile, and the index of element
  // hiding and pop-up rules for every list except My filters.
  let facts={enabled:[],builtIn:{},scams:[],used:[]}, failures={}, base={key:'',index:Filters.compile({})};
  const describe=body=>Dnr.describe(body,FilterSyntax,Filters);
  const own=custom=>Filters.compile(custom?{Personal:custom}:{});
  // Everything Chrome's rules are made from, as it is at one moment. A sync
  // works from one of these, so a change made meanwhile can't mix into it.
  const present=()=>({saved,facts,failures,config,pack,danger});
  const usable=({facts,failures})=>facts.used.filter(([name])=>!failures[name]);
  // Network filters already live in Chrome as rules, so the index leaves them
  // out. It depends on the text of the lists and on $badfilter lines in My
  // filters, which cancel rules in the others.
  async function indexFor(next,{used},failed,stored) {
    const bad=failed.Personal?'':Dnr.badfilters(next.custom,FilterSyntax);
    const key=Dnr.indexKey(used.filter(([name])=>!failed[name]),bad);
    const packaged=await kit().catch(()=>null);
    if(packaged?.key===key) try {return {key,packaged:true,index:Filters.load(await read('prepared/index.json'))};}
    catch(e) {console.warn('Prepared lists unusable',e.message);}
    if(stored?.key===key) try {return {key,text:stored.text,index:Filters.load(stored.text)};}
    catch(e) {console.warn('Prepared lists unusable',e.message);}
    const {Personal,...input}=Feeds.sources(await whole(next));
    for(const name of Object.keys(failed)) delete input[name];
    const text=Filters.prepare(Dnr.slimSources(input,bad));
    return {key,text,index:Filters.load(text)};
  }
  // The record a waking worker starts from. Written together with whatever it
  // describes, in one storage call, so the two can't disagree.
  // CODE is this file's own version, the same as in manifest.json. When the files
  // of an unpacked copy are replaced while the browser is closed, it goes on
  // running the scripts it has, and the manifest already names the new version.
  const CODE='0.7.0', WAKE=1, VERSION=CODE+'/'+(api.runtime.getManifest?.().version||'');
  // The fingerprint of the My filters text inside the saved filters. When
  // downloaded lists are saved there too, a change to My filters goes only
  // into the record, instead of writing megabytes of lists again. The
  // fingerprint tells whether the record's text is the newer one.
  let filed, packagedId='';
  const domainInfo=({version,updated,count,source})=>({version,updated,count,source});
  const wakeRecord=()=>{
    const {lists,...rest}=saved;
    return {format:WAKE,version:VERSION,packaged:packagedId,saved:rest,texts:holdsTexts(saved),filed,facts,failures,
      key:base.key,ready:!!base.packaged,pack:domainInfo(pack),danger:domainInfo(danger)};
  };
  let shelved;
  async function remember(extra={}) {
    // The prepared index is big, so it is only written when it changed.
    const text=base.packaged?null:{key:base.key,text:base.text};
    const change=shelved!==(text?.key||'')?{prepared:text}:{};
    await db.set({...extra,...change,wake:wakeRecord()}).catch(unsaved);
    shelved=text?.key||'';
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
  // The styles that pages got. Chrome keeps a page that was left together with
  // its styles, and commits it again on the way back.
  const styled=new Map();
  // Pop-ups that are still blank, or on a page of the same site. Written at once
  // and on their own: Chrome may stop the worker before the pop-up goes anywhere,
  // and a write that waits could bring back one that was used.
  function keepTargets() {
    const now=Date.now();
    for(const [id,t] of targets) if(t.until<=now) targets.delete(id);
    session.set({targets:[...targets].map(([id,t])=>[id,{id:t.id,docId:t.page.docId,until:t.until,own:t.own,shown:t.shown}])}).catch(()=>{});
  }
  let saving;
  function persist() {
    if(saving) return;
    saving=setTimeout(()=>{
      saving=undefined;
      // Only these parts of a page. Its addresses (asked) stay in memory.
      const tabs=[...pages].map(([id,p])=>[id,{site:p.site,docId:p.docId||'',blocked:p.blocked,cleaned:p.cleaned,popups:p.popups,rows:[...p.rows.values()]}]);
      session.set({tabs,tests:[...tests],passes:[...passes].map(([id,m])=>[id,[...m]]),leaves:[...leaves].map(([id,m])=>[id,[...m]]),markers:[...markers],
        privacy:[...tabPrivacy],styled:[...styled],tried:[...tried].map(([id,t])=>[id,{site:t.site,keys:[...t.keys]}])}).catch(()=>{});
    },300);
  }
  // Also returns what an earlier worker of this browser session settled.
  async function restoreTabs() {
    const s=await session.get(['tabs','tests','passes','leaves','markers','privacy','settled','styled','tried','targets']).catch(()=>({}));
    const each=(list,put)=>{if(Array.isArray(list)) for(const x of list) try {put(x);} catch {}};
    each(s.tabs,([id,p])=>{pages.set(id,{...p,docId:p.docId||'',rows:new Map(p.rows.map(r=>[r.key,{by:[],...r}]))});rememberDoc(p.docId);});
    each(s.tests,([id,t])=>{if(plain(t)) tests.set(id,t);});
    each(s.passes,([id,list])=>passes.set(id,new Map(list)));
    each(s.leaves,([id,list])=>leaves.set(id,new Map(list)));
    each(s.markers,([id,m])=>{if(typeof m==='string') markers.set(id,m);});
    each(s.privacy,([id,v])=>tabPrivacy.set(id,v));
    each(s.styled,([docId,had])=>{if(Array.isArray(had)) styled.set(docId,had);});
    each(s.tried,([id,t])=>tried.set(id,{site:t.site,keys:new Set(t.keys)}));
    // Only for the page that opened it, while it is still there.
    each(s.targets,([id,{id:from,docId,until,own,shown}])=>{
      const page=pages.get(from);
      if(Number.isInteger(id) && page?.docId===docId && until>Date.now()) targets.set(id,{id:from,page,until,own:!!own,shown:!!shown});
    });
    const {info,use}=plain(s.settled)?s.settled:{};
    return plain(info) && plain(info.lists) && Array.isArray(info.fallback) && Number.isFinite(info.used) && (use===null || plain(use) && plain(use.total) && plain(use.personal))?s.settled:undefined;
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
  // by: what blocked it, as far as Chrome or Fari Guard knows for certain. d:
  // the request, when there is still something to find out. The settings and
  // domain lists say what they can right away. Filter lists are only searched
  // when Fix this site asks (explain).
  function record(id,p,h,type,by,d) {
    p.blocked++;
    if(type==='popup') p.popups++;
    const key=h+'|'+type;
    let row=p.rows.get(key);
    if(row) row.count++;
    else if(p.rows.size<120) {
      p.rows.set(key,row={key,host:h,type,reason:by?.reason||'',count:1,by:by?[by]:[],named:!d});
      // Naming the list takes the domain lists, which may still be loading.
      if(!by) names().then(()=>{if(!row.reason && !row.explained) Object.assign(row,reasonFor(d,p.site,h));persist();});
    }
    // Up to three addresses of a row, for that search. They are only in the
    // worker's memory, never in storage, and go with the page, after the
    // search, or when the browser stops the worker.
    if(row && d && row.by.length<3) {
      const asked=p.asked??=new Map(), list=asked.get(key)||[], url=d.url.slice(0,8192);
      if(list.length<3 && !list.some(x=>x.url===url)) {
        list.push({url,method:d.method,from:Engine.host(d.initiator),replaced:by?.kind==='substitute'});
        asked.set(key,list);row.named=false;
      }
    }
    badge(id);persist();
  }
  // Services a trial didn't help with, per tab and site, so Fix this site
  // moves on to the next one.
  const tried=new Map();
  function giveUp(id,site,key) {
    if(tried.get(id)?.site!==site) tried.set(id,{site,keys:new Set()});
    tried.get(id).keys.add(key);persist();
  }
  const rowsOf=p=>[...p.rows.values()].map(({key,host,type,reason,count,by,named,missing})=>({key,host,type,reason:reason||UNNAMED,count,by,named,missing}));
  const tabPrivacy=new Map();
  api.tabs.onCreated.addListener(t=>{tabPrivacy.set(t.id,!!t.incognito);persist();});
  const party=h=>{
    try {if(FilterSyntax.entity(h)) return FilterSyntax.registrable(h);} catch {}
    return /^\d+(?:\.\d+){3}$|:/.test(h)?h:h.split('.').slice(-2).join('.');
  };
  const UNNAMED='Filter list, or another extension';
  // What a decision rests on, in words for Fix this site: the kind of cause,
  // the list or setting, and the filter or domain in it. best: worked out
  // here, because Chrome doesn't say what it used.
  function cause({reason,kind,rule},h) {
    if(rule) {
      const list=Feeds.about(saved,rule.name), line=rule.line||'';
      return {kind:kind==='list'?list.kind:kind,list:list.label,filter:line.length>400?line.slice(0,400)+'…':line,best:true};
    }
    switch(kind) {
      case 'mine': return {kind,list:'Your blocked domains',filter:Engine.suffix(h,new Set(config.block)),best:true};
      case 'site': return {kind,list:'Saved for this site',filter:'',best:true};
      case 'malware': return {kind,list:'URLhaus malware list',filter:/^\d+(?:\.\d+){3}$/.test(h)?h:Engine.suffix(h,danger.set),best:true};
      case 'scam': return {kind,list:'Fari List',filter:'||'+Engine.suffix(h,new Set(facts.scams))+'^$document',best:true};
      case 'address': return {kind,list:'Fari Guard’s ad addresses',filter:'',best:true};
      case 'profile': return {kind,list:reason.split(' ')[0]+' profile',filter:'',best:true};
      case 'font': return {kind,list:'Block third-party fonts',filter:'',best:true};
    }
    return server(h);
  }
  function server(h) {
    const own=Engine.suffix(h,Engine.builtin), listed=own||Engine.suffix(h,pack.set);
    return listed?{kind:'server',list:own?'Fari Guard’s ad domains':'HaGeZi Light',filter:listed,best:true}:null;
  }
  // What the settings and domain lists say about a blocked request. Chrome
  // reports a block by a filter list and one by another extension the same way.
  function reasonFor(d,site,h) {
    try {
      const from=Engine.host(d.initiator)||site;
      const hit=decide?.({url:d.url,type:d.type,method:d.method,thirdParty:party(h)!==party(from)},site,mode(site),h,!!passes.get(d.tabId)?.has(h));
      if(hit?.reason) return {reason:hit.reason,by:[cause(hit,h)].filter(Boolean)};
    } catch {}
    return {reason:UNNAMED,by:[]};
  }
  // Every filter in use that could match one of these requests, as Chrome's
  // rules were made from it: list by list, without the ones Chrome can't take.
  async function candidates(requests) {
    const now=present(), {statics,bad}=layout(now), texts=Feeds.sources(await whole(now.saved)), files=await resources(), out=[];
    const packagedCopy=name=>dnrInfo.fallback?.includes(name)?Feeds.current({...now.saved,lists:{}},name):undefined;
    const lists=[...(now.saved.custom && !now.failures.Personal?['Personal']:[]),...usable(now).map(([name])=>name)];
    for(const name of lists) {
      const copy=packagedCopy(name), full=copy??texts[name]??'', picked=Explain.pick(full,requests);
      if(!picked) continue;
      // Which filters of a list are over a limit depends on the lines before them.
      const cut=!copy && dnrInfo.cut?.includes(name), body=cut?full:picked, wanted=cut && new Set(picked.split('\n'));
      // A packaged set was made on its own. The others follow $badfilter lines
      // in every list (see slotRules).
      const alone=copy || statics.has(name.toLowerCase());
      const personal=alone || name==='Personal'?'':bad.filter(([n])=>n==='Personal').map(([,b])=>b).join('\n');
      const external=alone?'':bad.filter(([n])=>n!==name && n!=='Personal').map(([,b])=>b).join('\n');
      Filters.compile({...(personal?{Personal:personal}:{}),...(external?{' others':external}:{}),[name]:body},undefined,(list,line,rule)=>{
        if(list===name && (!wanted || wanted.has(line)) && Dnr.fromFilter(line,rule,files,{}).some(r=>!r.document || now.config.documents)) out.push(rule);
      });
    }
    return out;
  }
  // Finds the best match for every row that has none yet. When the browser
  // stopped the worker since, the addresses are gone, and only a filter for the
  // whole host can still be found.
  async function explain(id,p) {
    const rows=[...p.rows.values()].filter(row=>!row.named);
    if(!rows.length) return;
    const used=new Map(rows.map(row=>[row,p.asked?.get(row.key)?.slice()||[]]));
    const requests=rows.flatMap(row=>(used.get(row).length?used.get(row):[{}]).map(({url,method='GET',from,replaced=row.by[0]?.kind==='substitute'})=>
      ({row,host:row.host,type:row.type,method,replaced,known:!!url,url:url||'https://'+row.host+'/',from:from||p.site})));
    const [filters]=await Promise.all([candidates(requests),names()]);
    const lists=Explain.index(filters,Filters), judge=Engine.compile(config,pack.set,lists,profile,danger.set,facts.scams,exceptions()), found=new Map();
    for(const {row,host,...request} of requests) {
      const d={...request,thirdParty:party(host)!==party(request.from)};
      const hit=judge(d,p.site,mode(p.site),host,!!passes.get(id)?.has(host));
      // Chrome applies the domain lists to the page's own host too.
      const by=hit?cause(hit,host):host===p.site && !lists.match(d,p.site,host)?server(host):null;
      // A stand-in that Chrome reported stays, next to what the search finds.
      const list=found.get(row)||(row.explained?[...row.by]:row.by.filter(x=>x.kind==='standin'));
      if(by && list.length<3 && !list.some(x=>x.list===by.list && x.filter===by.filter)) list.push(by);
      found.set(row,list);
    }
    for(const [row,by] of found) {
      if(by.length) row.by=by;
      row.explained=true;
      // Addresses that came in meanwhile wait for the next time.
      const left=p.asked?.get(row.key)?.filter(x=>!used.get(row).includes(x))||[];
      if(left.length) p.asked.set(row.key,left); else p.asked?.delete(row.key);
      row.named=used.get(row).length>0 && !left.length;
      // missing: a filter that looks at the address, which is gone.
      row.missing=!used.get(row).length && !row.by.length;
    }
    persist();
  }

  // ---------- Startup ----------
  let markers=new Map();
  // Settings that can't be read are not the same as a fresh install. Chrome
  // keeps the rules it already has, and until a read works nothing is saved,
  // scheduled or downloaded, so the stored settings can't be overwritten.
  let unreadable=true;
  const UNREADABLE='Fari Guard can’t read its saved settings right now, so nothing was changed. Protection stays on.';
  const writable=()=>{if(unreadable) throw Error(UNREADABLE);};
  // The reason comes from the browser, in English.
  const unsaved=e=>{throw Error('The browser couldn’t save this: '+e.message);};
  async function readStored(waits,keys=['config','wake','prepared']) {
    for(const wait of waits) {
      if(wait) await new Promise(done=>setTimeout(done,wait));
      try {return await db.get(keys);}
      catch(e) {console.error('Settings unreadable',e);}
    }
    return null;
  }
  // Whether this is the first worker since the browser started, or since Fari
  // Guard was installed or updated. It checks what later ones rely on.
  let first=true;
  const ready=(async()=>{
    const [local,settled,suffixes]=await Promise.all([readStored([0,150,600]),restoreTabs(),read('prepared/suffixes.txt').catch(()=>'')]);
    if(settled) {first=false;sure=marked=true;dnrInfo=settled.info;use=settled.use;}
    try {FilterSyntax.installPrepared(suffixes);}
    catch {
      try {FilterSyntax.installSuffixes(await read('public_suffix_list.dat'));}
      catch {console.warn('Entity filters disabled. Missing public suffix data.');}
    }
    api.action.setBadgeBackgroundColor({color:'#12634f'}).catch(()=>{});
    if(!settled?.https) await httpsOnly().then(()=>{https=true;},e=>console.warn('Downloads not limited to HTTPS, so list links can’t redirect',e.message));
    else https=true;
    Feeds.followRedirects(https);
    await applyStored(local);
  })().catch(e=>{
    console.error('Fari Guard startup',e);
    try {rules ??= own('');compile();} catch {}
  }).finally(()=>{loaded=true;if(!sure) changing(settle);});
  let https=false;
  const whenReady=fn=>loaded?fn():ready.then(fn);
  // The checks a browser session starts with, after Fari Guard is ready.
  async function settle() {
    await sync().catch(e=>console.error('Rules not updated',e));
    // Settings may be open already, with the counts from before.
    announce('config');announce('filters');
    if(first && recalled) await verify().catch(e=>console.warn('Saved lists not checked',e.message));
    if(!recalled && !unreadable) await counts().catch(e=>console.warn('Lists not counted',e.message));
  }
  // Puts stored settings and lists to use, at startup and again when storage
  // that failed can be read after all. null means they couldn't be read: the
  // built-in lists and defaults then run in memory only.
  let recalled=false, untouched;
  async function applyStored(local) {
    unreadable=!local;
    untouched??=!!local && !Object.keys(local).length;
    recalled=!!local && await recall(local);
    let all=null;
    if(local && !recalled) {
      all=await readStored([0,150,600],['config','wake','prepared','filters','list','malware','dnr','checks']);
      unreadable=!all;
    }
    const read=(all||local)?.config, settings=Engine.tidy(read);
    config=normalize({...config,...settings});
    if(!config.autoDefault) {
      config.auto=true;config.autoDefault=true;
      // Damaged settings stay as they are until the person changes something.
      if(read && !unreadable && JSON.stringify(settings)===JSON.stringify(read)) db.set({config}).catch(e=>console.warn('Could not save settings',e.message));
    }
    if(!recalled) {sure=false;await rebuild(all||{});}
    compile();
    if(unreadable) {api.alarms.create('recover',{delayInMinutes:1});return;}
    if(!recalled) remember().catch(e=>console.warn('Prepared lists not saved',e.message));
    // Chrome keeps alarms while the browser runs.
    if(first) schedule().catch(e=>console.warn('Daily check not scheduled',e.message));
  }
  const {plain}=Engine, texts=list=>Array.isArray(list) && list.every(x=>typeof x==='string');
  // Whether every part of a record is what wakeRecord(), or sync(), saves.
  const listed=x=>plain(x) && Number.isFinite(x.count) && ['built in','downloaded'].includes(x.source);
  const soundRecord=({saved:s,facts:f,failures,key,ready,texts:has,pack,danger})=>plain(s) && typeof s.custom==='string' &&
    plain(s.dates) && plain(s.off) && plain(s.links) && Object.values(s.links).every(l=>texts([l?.url,l?.title])) &&
    plain(f) && texts(f.enabled) && texts(f.scams) && plain(f.builtIn) && Object.values(f.builtIn).every(plain) &&
    Array.isArray(f.used) && f.used.every(u=>Array.isArray(u) && texts([u[0],u[1]?.hash,u[1].bad])) &&
    plain(failures) && typeof key==='string' && typeof ready==='boolean' && typeof has==='boolean' &&
    listed(pack) && typeof pack.version==='string' && listed(danger) && typeof danger.updated==='string';
  const counted=x=>plain(x) && ['total','unsafe','regex'].every(k=>Number.isInteger(x[k]));
  const recorded=d=>plain(d) && plain(d.slots) && Object.values(d.slots).every(s=>Number.isInteger(s?.slot) && s.slot>0 && Number.isInteger(s.live) && counted(s.size)) &&
    (d.zero===undefined || typeof d.zero==='string' && Number.isInteger(d.zeroCount) && Number.isInteger(d.zeroLive));
  // Starts from the record of the lists in use. False when there is none for
  // this version, or something it needs is missing.
  async function recall({wake,prepared}) {
    if(wake?.format!==WAKE || wake.version!==VERSION) return false;
    if(!soundRecord(wake)) {console.warn('Record of the lists damaged');return false;}
    if(first && ((await kit().catch(()=>null))?.id||'')!==wake.packaged) return false;
    try {
      const {key,ready:packaged}=wake;
      if(!packaged && prepared?.key!==key) return false;
      const index=Filters.load(packaged?await read('prepared/index.json'):prepared.text);
      rules=Filters.join(own(wake.failures.Personal?'':wake.saved.custom),index);
      base={key,packaged,text:packaged?undefined:prepared.text,index};
    } catch(e) {console.warn('Prepared lists unusable',e.message);return false;}
    saved={...wake.saved,lists:wake.texts?null:{}};
    ({facts,failures,filed}=wake);packagedId=wake.packaged;shelved=base.packaged?'':base.key;
    pack={...wake.pack};danger={...wake.danger};
    return true;
  }
  // Starts from the saved texts: after an install or update, and whenever
  // the record doesn't fit.
  async function rebuild({filters,wake,prepared,list,malware,dnr,checks}) {
    const packaged=await kit().catch(()=>null);
    packagedId=packaged?.id||'';
    pack={...packaged?.domains,source:'built in'};danger={...packaged?.hosts,source:'built in'};
    if(!pack.version) try {
      const t=Dnr.trustedDomains(await read('light.txt'));
      pack={version:t.version,count:t.set.size,source:'built in',set:t.set};
    } catch(e) {console.warn('Domain list unusable',e.message);}
    if(!danger.updated) try {
      const t=Feeds.readMalware(await read('malware.txt'));
      danger={updated:t.updated,count:t.set.size,source:'built in',set:t.set};
    } catch(e) {console.warn('Malware list unusable',e.message);}
    const known=[pack.version,danger.updated], over=Feeds.numbers(checks?.over);
    if(malware) try {
      const t=Feeds.readMalware(malware);
      if(Feeds.keeps(t.updated,danger.updated,over.malware,known)) danger={updated:t.updated,count:t.set.size,source:'downloaded',set:t.set};
    } catch(e) {console.warn('Malware list unusable',e.message);}
    if(list) try {
      const t=Engine.list(list);
      if(t.version===pack.version || Feeds.keeps(t.version,pack.version,over.HaGeZi,known)) pack={version:t.version,count:t.set.size,source:'downloaded',set:t.set};
    } catch {}
    // What Settings shows about Chrome's rules until the first sync finishes.
    if(recorded(dnr)) dnrInfo={...dnrInfo,cut:shortened(dnr.slots),used:Object.values(dnr.slots).reduce((n,x)=>n+(x.size?.total||0),dnr.zeroCount||0),
      lists:Object.fromEntries(Object.entries(dnr.slots).map(([n,x])=>[n,x.size?.total||0]))};
    const next=current(filters,wake), tidied=Feeds.tidy(filters);
    if(tidied && Feeds.upgrade(tidied)!==tidied) db.set({filters:{...next,custom:next.custom||(filters.custom??'')}}).then(()=>{filed=Dnr.hashText(next.custom);},e=>console.warn('Could not save filters',e.message));
    filed=filedAs(filters);
    await adopt(next,!tidied && next.custom==='' && packaged?.facts,prepared);
  }
  // The saved filters, with a newer My filters text from the record if there is one.
  function current(filters,wake) {
    const later=wake?.saved?.custom, known=Feeds.tidy(filters,later);
    if(!known) return fresh();
    const next={...fresh(),...Feeds.upgrade(known)};
    if(typeof later==='string' && wake.filed!==undefined && (typeof wake.filed!=='string' || wake.filed===filedAs(filters))) next.custom=later;
    return next;
  }
  const filedAs=filters=>filters?Dnr.hashText(typeof filters.custom==='string'?filters.custom:''):undefined;
  // Uses these lists. One that doesn't compile is left out and reported, and
  // its text is kept for repair.
  async function adopt(next,known,prepared) {
    let found=known, failed={}, index, personal;
    if(!found) {await packagedTexts();found=Feeds.facts(await whole(next),describe);}
    try {
      personal=own(next.custom);
      index=await indexFor(next,found,failed,prepared);
      rules=Filters.join(personal,index.index);
    } catch(e) {
      console.error('Some filters could not be used',e.message);
      failed=Feeds.restore(await whole(next)).failures||{};
      personal=own(failed.Personal?'':next.custom);
      index=await indexFor(next,found,failed);
      rules=Filters.join(personal,index.index);
    }
    saved=next;facts=found;failures=failed;base=index;
  }
  // Chrome's storage returns the keys of an object in its own order.
  const equal=(a,b)=>{
    const sorted=(_,v)=>v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x<y?-1:1)):v;
    return JSON.stringify(a,sorted)===JSON.stringify(b,sorted);
  };
  // Set while the record is made again. A change waits for it.
  let repairing=null;
  // The record must describe the saved filters. It can only fall behind when
  // an older version of Fari Guard ran in between.
  async function verify() {
    if(writing) return;
    const was=saved, {filters,wake}=await db.get(['filters','wake']);
    const next=current(filters,wake), full=await whole(next);
    if(writing || saved!==was) return;
    const plain=({custom,dates,off,links,over={}})=>[custom,dates,off,links,over];
    const found=Feeds.facts(full,describe);
    if(equal(plain(next),plain(saved)) && equal(found,facts)) return;
    repairing=(async()=>{
      await adopt(next,found);compile();
      filed=filedAs(filters);
      await unsettle();await remember();await sync();
      for(const page of pages.values()) delete page.injection;
      announce('filters');
    })();
    try {await repairing;} finally {repairing=null;}
  }
  let recovering;
  function recover() {
    if(!unreadable) return Promise.resolve();
    return recovering ??= (async()=>{
      const local=await readStored([0]);
      if(!local) {api.alarms.create('recover',{delayInMinutes:1});return;}
      await applyStored(local);
      if(unreadable) return;
      for(const page of pages.values()) delete page.injection;
      for(const id of pages.keys()) badge(id);
      await changing(()=>sync()).catch(e=>console.error('Rules not updated',e));
      announce('config');announce('filters');
    })().finally(()=>{recovering=undefined;});
  }
  // Tells open Settings pages to read again after something changed.
  const announce=changed=>{try {api.runtime.sendMessage({changed})?.catch?.(()=>{});} catch {}};

  // ---------- Chrome rules ----------
  // Fari Guard's own downloads never go out over plain http, even when a
  // list link redirects there. Requests from pages are untouched.
  async function httpsOnly() {
    const id=1999999990;
    await net.updateSessionRules({removeRuleIds:[id],addRules:[{id,priority:9500,action:{type:'upgradeScheme'},
      condition:{urlFilter:'|http://',initiatorDomains:[api.runtime.id],tabIds:[-1]}}]});
  }
  // Which lists Chrome runs from packaged rule sets, and which from dynamic
  // rules. A downloaded copy newer than the packaged one runs dynamically.
  // Each dynamic list's key changes with its own text, page blocking, and
  // the $badfilter lines of every list, so a change to any of those remakes it.
  function layout(now) {
    const {saved:{custom},failures,config,pack,danger,spared=[]}=now, {hash,bad:mine}=describe(custom);
    const used=[...(custom && !failures.Personal?[['Personal',{hash,bad:mine}]]:[]),...usable(now)];
    const statics=new Set(['core']), dynamic=new Map();
    const bad=used.filter(([,f])=>f.bad).map(([n,f])=>[n,f.bad]);
    const shared=Dnr.hashText(bad.map(([n,b])=>n+'\n'+b).join('\n'));
    for(const [name,f] of used) {
      if(f.packaged) {statics.add(name.toLowerCase());continue;}
      dynamic.set(name,'list:'+COMPILER+':'+f.hash+':'+(config.documents?1:0)+':'+shared);
    }
    if(config.documents) for(const id of [...statics]) if(['easylist','easyprivacy','georgian'].includes(id)) statics.add(id+'-documents');
    if(pack.source==='built in') statics.add('hagezi');
    else dynamic.set('HaGeZi','domains:'+COMPILER+':'+pack.version);
    if(config.malware) {
      if(danger.source==='built in' && !spared.length) statics.add('malware');
      else dynamic.set('Malware',['domains',COMPILER,danger.updated,...spared].join(':'));
    }
    return {statics,dynamic,bad};
  }
  // Hosts on the malware list, or above or below one, whose files My filters
  // lets through. The packaged rule set can't leave them out, so the list then
  // runs as a dynamic rule.
  async function sparedFiles({saved,config,danger}) {
    const {visits,files}=exceptions(saved.custom), hosts=[...new Set([...visits,...files])];
    if(!config.malware || !hosts.length) return [];
    const {set}=await dangerInFull(danger), listed=[...set];
    return hosts.filter(h=>Engine.suffix(h,set) || listed.some(x=>x.endsWith('.'+h))).sort();
  }
  const resources=once(async()=>Dnr.resourceFiles(Filters.substitutes));
  // One list's Chrome rules. It compiles alone, with the $badfilter lines of
  // the others, so no list's rules depend on which lists come before it.
  async function slotRules(name,now,bad) {
    if(name==='HaGeZi') return {rules:Dnr.trackerRules((await packInFull(now.pack)).set)};
    if(name==='Malware') return {rules:[Dnr.domainRule((await dangerInFull(now.danger)).set,Dnr.P.malware,now.spared.length?{excludedRequestDomains:now.spared}:{})]};
    const body=name==='Personal'?now.saved.custom:Feeds.sources(await whole(now.saved))[name];
    if(body===undefined) return {rules:[]};
    const personal=name==='Personal'?'':bad.filter(([n])=>n==='Personal').map(([,b])=>b).join('\n');
    const external=bad.filter(([n])=>n!==name && n!=='Personal').map(([,b])=>b).join('\n');
    const {index,lists:{[name]:list}}=Dnr.compileLists(Filters,{...(personal?{Personal:personal}:{}),...(external?{' others':external}:{}),[name]:body},await resources());
    const rules=now.config.documents?[...list.rules,...list.documents]:list.rules;
    return {rules,cut:index.stats[name].limited};
  }
  const settingsRules=async({saved,config,danger,facts})=>Dnr.settings(config,{warningUrl,scams:facts.scams,visits:[...exceptions(saved.custom).visits],
    malware:config.malware?[...(await dangerInFull(danger)).set]:[]});
  const count=list=>({total:list.length,unsafe:Dnr.unsafe(list),regex:list.filter(r=>r.condition.regexFilter).length});
  const add3=(a,b,sign=1)=>({total:a.total+sign*b.total,unsafe:a.unsafe+sign*b.unsafe,regex:a.regex+sign*b.regex});
  const room={total:LIMIT-MARGIN,unsafe:UNSAFE,regex:REGEX};
  const over=use=>Object.keys(room).filter(k=>use[k]>room[k]);
  // The first of Chrome's limits that was passed, in words. Lang knows them.
  function overMessage(use) {
    const k=over(use)[0], n=use[k].toLocaleString(), max=room[k].toLocaleString();
    return 'Downloaded lists, My filters and saved sites need '+(k==='total'?n+' rules, and the browser has room for '+max:
      n+(k==='unsafe'?' redirect rules':' regular-expression rules')+', and the browser allows '+max)+'. Turn off a list first.';
  }
  // Lists with more slow filters than Fari Guard uses, by their slots.
  const shortened=slots=>Object.keys(slots).filter(n=>slots[n].size?.cut);
  let syncing=Promise.resolve(), dropped=0;
  // Set when the record of what Chrome holds couldn't be saved. The next sync
  // then remakes every rule instead of relying on it.
  let distrust=false;
  // Chrome's rules are read in full once per browser session: that takes a
  // quarter of a second when downloaded lists run as dynamic rules. After it,
  // only this worker changes them, so while no change has failed the record is
  // exact. storage.session keeps that across worker restarts ("settled").
  let sure=false, use=null;
  // The mark goes before anything changes in Chrome or in storage. It comes
  // back when no change is under way and both hold the same. A worker that
  // was stopped in the middle is so always followed by a full check.
  let marked=false, busy=0;
  const unsettle=()=>{marked=false;return session.remove('settled').catch(()=>{});};
  async function changing(task) {
    busy++;
    try {return await task();}
    finally {
      busy--;
      if(!busy && sure && !marked && !ahead && !unreadable) {
        marked=true;
        session.set({settled:{https,info:dnrInfo,use}}).catch(()=>{});
      }
    }
  }
  // A rule that regular expressions make unusable for Chrome is left out: it
  // would make Chrome refuse the whole update.
  async function compilable(list) {
    const out=[];
    for(const rule of list) {
      const c=rule.condition;
      if(c.regexFilter) {
        const ok=await net.isRegexSupported({regex:c.regexFilter,isCaseSensitive:!!c.isUrlFilterCaseSensitive,
          requireCapturing:!!rule.action?.redirect?.regexSubstitution}).catch(()=>({isSupported:false}));
        if(!ok.isSupported) continue;
      }
      out.push(rule);
    }
    return out;
  }
  // Brings Chrome's rules in line with settings and lists. strict: throw
  // instead of keeping the current rules when the change doesn't fit or can't
  // be recorded. In a full check, removals come from the rules Chrome actually
  // holds, so a sync that was cut short never leaves stray or duplicate rules.
  function sync(strict=false) {
    const run=async()=>{
      // Without the settings there is nothing to compare Chrome's rules with.
      if(unreadable) return;
      const now=present();
      now.spared=await sparedFiles(now);
      const found=distrust?null:(await db.get('dnr').catch(()=>({}))).dnr, stored=recorded(found)?found:null;
      const state={...stored,slots:{...stored?.slots}};
      const exact=sure && !!stored?.slots;
      sure=false;
      const held=new Map();
      let live;
      if(exact) {
        held.set(0,state.zeroLive||0);
        for(const s of Object.values(state.slots)) held.set(s.slot,s.live);
      } else {
        live=(await net.getDynamicRules()).map(r=>r.id);
        for(const id of live) {const slot=Math.floor(id/Dnr.SLOT);held.set(slot,(held.get(slot)||0)+1);}
      }
      const {statics,dynamic,bad}=layout(now);
      // A recorded list is kept only while Chrome holds as many of its rules
      // as were put in.
      const kept=(name,key)=>{
        const s=state.slots[name];
        return s?.key===key && s.compiler===COMPILER && s.live===(held.get(s.slot)||0);
      };
      const planned=new Map();
      for(const [name,key] of dynamic) {
        if(kept(name,key)) {planned.set(name,{key,size:state.slots[name].size});continue;}
        const {rules:list,cut}=await slotRules(name,now,bad);
        planned.set(name,{key,list,size:{...count(list),...(cut?{cut}:{})}});
      }
      const zero=await settingsRules(now);
      let total=[...planned.values()].reduce((a,p)=>add3(a,p.size),count(zero));
      // Over Chrome's limits: downloaded copies of the built-in lists step
      // back to their packaged rule sets first.
      const fallback=[];
      for(const name of ['EasyPrivacy','EasyList']) {
        if(!over(total).length || !planned.has(name)) continue;
        total=add3(total,planned.get(name).size,-1);
        planned.delete(name);fallback.push(name);
        const id=Feeds.bundled[name].replace(/\.txt$/,'');
        statics.add(id);if(now.config.documents) statics.add(id+'-documents');
      }
      if(over(total).length) {
        const message=overMessage(total);
        // Nothing changed yet, so what is known about Chrome's rules stands.
        // The next worker tries again.
        sure=exact;
        await unsettle();
        if(strict) throw Object.assign(Error(message),{full:true});
        console.warn(message);
        return;
      }
      const zeroKey=JSON.stringify(zero), zeroChanged=state.zero!==zeroKey || state.zeroLive!==(held.get(0)||0);
      // Slots kept as they are, and slots (re)written.
      const same=new Set(), add=[];
      for(const [name,next] of planned) if(!next.list) same.add(state.slots[name].slot);
      const taken=new Set(same);
      const slots={};
      for(const [name,next] of planned) {
        if(!next.list) {slots[name]=state.slots[name];continue;}
        let slot=state.slots[name]?.slot;
        if(!slot || taken.has(slot)) {slot=1;while(taken.has(slot)) slot++;}
        taken.add(slot);
        add.push(...Dnr.number(next.list,slot*Dnr.SLOT));
        slots[name]={slot,key:next.key,compiler:COMPILER,size:next.size};
      }
      if(zeroChanged) add.push(...Dnr.number(zero,0));
      let remove;
      if(live) remove=live.filter(id=>{
        const slot=Math.floor(id/Dnr.SLOT);
        return slot===0?zeroChanged:!same.has(slot);
      });
      else {
        // Chrome ignores numbers it doesn't hold, such as rules left out.
        remove=zeroChanged?Dnr.ids(0,state.zeroCount||0):[];
        for(const s of Object.values(state.slots)) if(!same.has(s.slot)) remove.push(...Dnr.ids(s.slot*Dnr.SLOT,s.size.total));
      }
      const checked=await compilable(add);
      dropped=add.length-checked.length;
      if(dropped) console.warn(dropped+' rules left out: the browser can’t use their regular expressions');
      const put=new Map();
      for(const {id} of checked) {const slot=Math.floor(id/Dnr.SLOT);put.set(slot,(put.get(slot)||0)+1);}
      for(const [name,next] of planned) if(next.list) slots[name].live=put.get(slots[name].slot)||0;
      // First record what is about to change as unknown. If the browser stops
      // halfway, or saving fails afterwards, the next sync remakes those rules.
      const rewrite=remove.length || checked.length;
      // The record can change on its own: a filter that hides an element adds
      // no rule for Chrome.
      const renewed=rewrite || !exact || !equal(slots,state.slots);
      if(renewed) await unsettle();
      if(rewrite) {
        const unknown={...state,slots:Object.fromEntries(Object.entries(slots).filter(([name])=>!planned.get(name).list))};
        if(zeroChanged) {delete unknown.zero;unknown.zeroCount=0;}
        try {await db.set({dnr:unknown});}
        catch(e) {
          if(strict) {sure=exact;unsaved(e);}
          distrust=true;
        }
      }
      // New dynamic rules first, then the packaged sets they replace, so
      // protection never drops in between.
      if(rewrite) try {await net.updateDynamicRules({removeRuleIds:remove,addRules:checked});}
      catch(e) {
        // The record may not say what Chrome holds. Asking Chrome settles it.
        if(!exact) throw e;
        return run();
      }
      state.slots=slots;
      if(zeroChanged) {state.zero=zeroKey;state.zeroCount=zero.length;state.zeroLive=put.get(0)||0;}
      if(renewed) try {await db.set({dnr:state});distrust=false;}
      catch(e) {
        distrust=true;
        if(strict) unsaved(e);
        console.warn('Rule record not saved',e.message);
      }
      const enabled=new Set(await net.getEnabledRulesets());
      const enable=[...statics].filter(id=>!enabled.has(id)), disable=[...enabled].filter(id=>!statics.has(id));
      if((enable.length || disable.length) && marked) await unsettle();
      if(enable.length || disable.length) await net.updateEnabledRulesets({enableRulesetIds:enable,disableRulesetIds:disable});
      dnrInfo={used:total.total,limit:LIMIT-MARGIN,fallback,dropped,cut:shortened(slots),
        lists:Object.fromEntries(Object.entries(slots).map(([n,x])=>[n,x.size.total]))};
      use={total,personal:slots.Personal?.size||count([]),custom:now.saved.custom,lists:Object.keys(slots).some(n=>n!=='Personal')};
      sure=!distrust;
      // My filters that were waiting for this sync are in the dynamic rules
      // now, unless there are newer ones.
      if(saved.custom===now.saved.custom && !staging) {
        if(!exact || ahead) await net.updateSessionRules({removeRuleIds:Dnr.ids(AHEAD,AHEAD_MAX)});
        ahead=false;
      }
    };
    const job=syncing.then(run,run);
    syncing=job.catch(()=>{});
    return job;
  }
  // Chrome rewrites all its dynamic rules for any change to them. With
  // downloaded lists among them that takes up to half a second, so filters
  // that were added to My filters go to work as session rules first, and the
  // dynamic rules follow. Until they do, every line that was there before is
  // still there, so nothing is missing or left over in between.
  const AHEAD=1900000000, AHEAD_MAX=500;
  // ahead: there are such rules. staging: some are being put in just now, so
  // a sync that ends meanwhile leaves them to the next one.
  let ahead=false, staging=0;
  const lineSet=text=>new Set(text.split('\n').map(l=>l.trim()).filter(Boolean));
  async function goAhead(next) {
    staging++;
    try {return await stage(next);} finally {staging--;}
  }
  async function stage(next) {
    if(!sure && !ahead || !use?.lists || failures.Personal || next.custom.includes('!#') || use.custom.includes('!#')) return false;
    const lines=lineSet(next.custom);
    if([...lineSet(saved.custom),...lineSet(use.custom)].some(l=>!lines.has(l))) return false;
    const now=present(), bad=usable(now).filter(([,f])=>f.bad).map(([n,f])=>[n,f.bad]);
    const rulesOf=custom=>slotRules('Personal',{...now,saved:{...next,custom}},bad);
    const {rules:list,cut}=await rulesOf(next.custom), before=await rulesOf(use.custom);
    // Over a limit, a new line can take the place of an earlier one.
    if(cut || before.cut) return false;
    const total=add3(add3(use.total,use.personal,-1),count(list));
    if(over(total).length) throw Error(overMessage(total));
    const had=new Set(before.rules.map(r=>JSON.stringify(r)));
    const extra=await compilable(list.filter(r=>!had.has(JSON.stringify(r))));
    if(extra.length>AHEAD_MAX) return false;
    await unsettle();
    ahead=true;
    await net.updateSessionRules({removeRuleIds:Dnr.ids(AHEAD,AHEAD_MAX),addRules:Dnr.number(extra,AHEAD)});
    return true;
  }

  // ---------- Request events ----------
  // Chrome reports what its rules blocked as ERR_BLOCKED_BY_CLIENT. That
  // feeds the blocked count and Fix this site.
  api.webRequest.onErrorOccurred.addListener(d=>{
    if(d.tabId<0) return;
    // Such redirects can be over before the worker has said that the address
    // stays. Then the page opens now, once: this visit is what added the rule.
    if(d.error==='net::ERR_TOO_MANY_REDIRECTS' && d.type==='main_frame') whenReady(async()=>{
      const visit=cleaned.get(d.tabId), last=()=>visit?.requestId===d.requestId && cleaned.get(d.tabId)===visit;
      if(!last() || !await visit.added || !last()) return;
      cleaned.delete(d.tabId);
      api.tabs.update(d.tabId,{url:d.url}).catch(()=>{});
    });
    if(d.error!=='net::ERR_BLOCKED_BY_CLIENT') return;
    whenReady(()=>blocked(d));
  },{urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']});
  // Subresource requests from Chrome's preload scanner can arrive before
  // webNavigation.onCommitted. Key the page by Chrome's documentId so the
  // first event starts the page once and onCommitted keeps its recorded rows.
  // Chrome 145 can still give such a request the documentId of the page before,
  // when both are on one site, or of the empty page a new tab starts with. So what is blocked between the answer for a page
  // and its commit is kept here, and the new page gets it when it commits.
  const early=new Map();
  api.webRequest.onResponseStarted.addListener(d=>{
    if(d.tabId<0 || d.frameId!==0 || d.documentLifecycle==='prerender') return;
    whenReady(()=>early.set(d.tabId,[]));
  },{urls:['http://*/*','https://*/*'],types:['main_frame']});
  function pageForRequest(d) {
    let p=pages.get(d.tabId);
    // Before commit, Chrome's pending main frame can have a non-zero frameId
    // with parentFrameId === -1 while already carrying the new documentId.
    const topFrame=d.frameId===0 || (d.parentFrameId===-1 && d.frameType!=='fenced_frame');
    if(topFrame && d.documentId && p?.docId!==d.documentId && d.documentLifecycle!=='prerender') {
      // It can also come just after the commit.
      const seen=seenDocs.has(d.documentId);
      if(d.frameId===0 && !early.has(d.tabId) && d.timeStamp-p?.since<1000 && Engine.host(d.initiator)===p.site && (!seen || p.before===d.documentId)) return p;
      if(seen) return null;
      const s=Engine.host(d.initiator);
      if(s) p=begin(d.tabId,s,d.documentId);
    }
    return p;
  }
  function recordRequest(d,h,by,asked) {
    const p=pageForRequest(d), list=d.frameId===0 && early.get(d.tabId);
    if(p && mode(p.site)!=='off') record(d.tabId,p,h,d.type,by,asked);
    if(list && list.length<120) list.push([d,h,by,asked]);
  }
  function blocked(d) {
    const id=d.tabId, h=Engine.host(d.url);
    if(!h || (d.documentLifecycle && !['active','prerender'].includes(d.documentLifecycle))) return;
    if(d.type==='main_frame') {
      // A blocked page visit belongs to the page the visitor is leaving.
      const from=pages.get(id);
      if(from && mode(from.site)!=='off') record(id,from,h,'main_frame',null,d);
      return;
    }
    recordRequest(d,h,null,d);
  }
  // Redirects to Fari Guard's own files: a local stand-in or substitute.
  // Chrome's own link cleaning shows as an internal redirect on the page.
  api.webRequest.onBeforeRedirect.addListener(d=>{
    if(d.tabId<0) return;
    whenReady(()=>{
      const h=Engine.host(d.url);
      if(!h) return;
      if(local(d.redirectUrl) || copies.has(d.redirectUrl)) {
        if(d.type==='main_frame' || (d.documentLifecycle && !['active','prerender'].includes(d.documentLifecycle))) return;
        // Chrome reports these redirects, so what replaced the request is
        // certain. Which filter asked for an empty copy is a best match.
        if(d.redirectUrl.includes('/stand-ins/')) recordRequest(d,h,{kind:'standin',list:'',filter:'',reason:'Local compatibility script'});
        else recordRequest(d,h,{kind:'substitute',list:'A filter list',filter:'',reason:'Filter list · local substitute'},d);
        return;
      }
      if(d.type!=='main_frame') return;
      // own: Chrome cleaned the address. It reports only the first time in a row
      // of redirects. back: a site sends the visit to an address to clean.
      const id=d.tabId, bare=url=>url.split('#')[0], to=bare(Engine.clean(d.redirectUrl)), site=Engine.host(to);
      const own=site===h && to===bare(d.redirectUrl) && Engine.clean(d.url)!==d.url && new URL(to).search.length<new URL(d.url).search.length;
      const back=!!site && to!==bare(d.redirectUrl) && !!(profile(site)?.clean ?? config.clean);
      if(!own && !back) return;
      // A site can put the parameter back, by a redirect or from the page
      // itself. Chrome would clean it again without end.
      const same=cleaned.get(id)?.requestId===d.requestId?cleaned.get(id):undefined, asked=[...same?.asked||[],bare(d.url)];
      const left=back?asked.includes(to):Engine.host(d.initiator)===h && shown.get(id)===to;
      const added=same?.added || (left && !leaves.get(id)?.has(site)?leave(id,site).catch(e=>console.warn('Address not left alone',e.message)):undefined);
      cleaned.set(id,{requestId:d.requestId,site,asked:[...asked,to],added});
    });
  },{urls:['http://*/*','https://*/*']});
  api.tabs.onRemoved.addListener(id=>{
    cleaned.delete(id);shown.delete(id);fixes.gone(id);
    whenReady(()=>{
      early.delete(id);
      const blank=targets.size;
      targets.delete(id);
      for(const [key,t] of targets) if(t.id===id) targets.delete(key);
      if(targets.size!==blank) keepTargets();
      dropTrial(id);dropPasses(id);
      pages.delete(id);tests.delete(id);tried.delete(id);markers.delete(id);tabPrivacy.delete(id);clearTimeout(timers.get(id));timers.delete(id);
      persist();
    });
  });
  const markersFor=id=>{
    if(!markers.has(id)) {markers.set(id,'data-'+crypto.getRandomValues(new Uint32Array(2)).join('-'));persist();}
    return markers.get(id);
  };
  async function insert(id,code,documentId) {
    if(!code) return '';
    try {
      await api.scripting.insertCSS({target:{tabId:id,...documentId?{documentIds:[documentId]}:{frameIds:[0]}},css:code,origin:'USER'});
      return '';
    } catch {return code;}
  }
  // Another copy of styles that a page already has would make it slower. The
  // general styles only change with the lists, so their length tells them apart.
  async function dress(id,docId,{generic,specific}) {
    if(!docId) return Promise.all([insert(id,generic),insert(id,specific)]);
    const marks=[generic.length,Dnr.hashText(specific)], had=styled.get(docId)||[];
    const failed=await Promise.all([generic,specific].map((code,i)=>marks[i]===had[i]?'':insert(id,code,docId)));
    styled.delete(docId);
    if(styled.size>=200) styled.delete(styled.keys().next().value);
    styled.set(docId,marks.map((mark,i)=>failed[i]?null:mark));
    persist();
    return failed;
  }
  function inject(id,page) {
    if(page.injection) return page.injection;
    fixes.run(id,page.docId,page.site,scriptsFor(page.site));
    const enabled=mode(page.site)!=='off', ads=enabled && config.cosmetic;
    const extra=ads?rules.styles(page.site):{hide:[],show:[]};
    const hidden=enabled?config.hidden[page.site]||[]:[];
    const marker=extra.tasks?.some(t=>t.base)?markersFor(id):'';
    const css=Cosmetics.build({extra,ads,hidden,marker});
    const injection=dress(id,page.docId,css)
      .then(failed=>({ads,tasks:ads?extra.tasks:undefined,marker,fallback:failed.filter(Boolean).join('\n')}));
    Object.defineProperty(page,'injection',{value:injection,configurable:true,writable:true,enumerable:false});
    return injection;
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
  // Goes up from a frame, one page at a time.
  const around=f=>api.webNavigation.getFrame({documentId:f.parentDocumentId}).catch(()=>null);
  // A frame without an address of its own belongs to the page around it.
  async function frameSite(d,page) {
    for(let f=d;f;f=await around(f)) {
      const site=Engine.host(f.url);
      if(site || !/^(?:about|blob|data):/.test(f.url)) return site;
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
  async function skim(d,light) {
    const target={tabId:d.tabId,documentIds:[d.documentId]}, done=new Set();
    for(const wait of LOOKS) {
      if(wait) await new Promise(next=>setTimeout(next,wait));
      const [reply]=await api.scripting.executeScript({target,func:Cosmetics.names,injectImmediately:true}).catch(()=>[]);
      const names=reply?.result;
      if(!Array.isArray(names)) return;
      insert(d.tabId,light.pick(names.filter(s=>!done.has(s))),d.documentId);
      for(const s of names) done.add(s);
    }
  }
  // The site in the address bar decides whether anything is hidden, and the
  // frame's own site decides what. A page that Chrome loads ahead of a visit
  // isn't in the address bar yet.
  async function injectFrame(d) {
    let page=pages.get(d.tabId);
    if(d.documentLifecycle==='prerender') {
      let top=d;
      while(top?.parentDocumentId) top=await around(top);
      page={site:Engine.host(top?.url)};
    }
    if(!page?.site || !config.cosmetic || mode(page.site)==='off') return;
    const site=await frameSite(d,page);
    if(!site) return;
    const css=look(site);
    insert(d.tabId,css.all,d.documentId);
    if(css.light) skim(d,css.light);
  }
  api.webNavigation.onCommitted.addListener(d=>{
    if(d.tabId<0) return;
    // Without a parent it is a page loaded ahead, or a fenced frame.
    if(d.frameId!==0) {if(d.parentFrameId>=0) whenReady(()=>injectFrame(d));return;}
    // A site whose own service worker answers makes no request, so a pop-up that
    // went there is found here.
    popupGoes(d,['link','form_submit'].includes(d.transitionType) && !d.transitionQualifiers?.includes('from_address_bar'),true);
    whenReady(()=>{
      const s=Engine.host(d.url), id=d.tabId, docId=d.documentId||'';
      // A trial ends when the tab leaves the web. On another site it only
      // pauses, as on Firefox.
      if(!s && tests.has(id)) dropTrial(id);
      if(!s) {pages.delete(id);badge(id);persist();}
      else {
        // Pre-commit subresource events or content.js may have started this
        // document first; keep its recorded rows and stylesheet injection.
        const current=pages.get(id);
        const page=docId && current?.docId===docId && current.site===s ? current : begin(id,s,docId);
        if(docId) {
          page.before=current?.docId;page.since=d.timeStamp;
          if(mode(s)!=='off') for(const [r,h,by,asked] of early.get(id)||[])
            if(r.documentId!==docId && Engine.host(r.initiator)===s) record(id,page,h,r.type,by,asked);
        }
        if(cleaned.get(id)?.site===s && Engine.clean(d.url)===d.url) {page.cleaned=1;persist();}
        inject(id,page);
      }
      cleaned.delete(id);early.delete(id);shown.set(id,d.url.split('#')[0]);
    });
  });
  // A new tab that opens on a page of the same site is followed: some of those
  // pages go on to an ad site by themselves. For 5 seconds from when it shows
  // (OPENING: if it ever does), and only until the person does something there.
  const OPENING=15000, FOLLOW=5000;
  const related=(h,site)=>party(h)===party(site);
  function follow(id,opener) {
    targets.set(id,{id:opener.id,page:opener.page,until:Date.now()+OPENING,own:true});keepTargets();
    // Its page may have asked for its styles already.
    api.tabs.sendMessage(id,{action:'followed'},{frameId:0}).catch(()=>{});
  }
  // The person clicked or typed in the tab, so where it goes is up to them.
  function touched(id) {
    if(targets.get(id)?.own) {targets.delete(id);keepTargets();}
  }
  const isBlank=url=>!url || /^about:blank(?:[?#]|$)/.test(url);
  // Close new tabs Chrome reports with a known source and a blocked destination.
  api.webNavigation.onCreatedNavigationTarget.addListener(d=>whenReady(async()=>{
    if(!config.popups || d.tabId===d.sourceTabId) return;
    const p=pages.get(d.sourceTabId), h=Engine.host(d.url);
    if(!p || mode(p.site)==='off') return;
    if(isBlank(d.url)) {
      targets.set(d.tabId,{id:d.sourceTabId,page:p,until:Date.now()+2500});keepTargets();return;
    }
    if(!h || mode(h)==='off') return;
    // Followed before the check, which can take a moment.
    const near=related(h,p.site);
    if(near) follow(d.tabId,{id:d.sourceTabId,page:p});
    if(h!==p.site && await popup(d.tabId,d.sourceTabId,p,h,d.url) && near) touched(d.tabId);
  }));
  // Resolves to whether it is a pop-up to close.
  async function popup(tabId,sourceId,p,h,url,own) {
    await names();
    const hit=decide({url,type:'popup',thirdParty:true},p.site,'balanced',h,!!passes.get(sourceId)?.has(h));
    if(!hit?.cancel || currentTest(sourceId,p.site)?.key===h+'|popup' || own && targets.get(tabId)!==own) return false;
    try {
      const tab=await api.tabs.get(tabId);
      if(!config.popups || p!==pages.get(sourceId) || mode(p.site)==='off' ||
         mode(h)==='off' || currentTest(sourceId,p.site)?.key===h+'|popup') return true;
      // For a site on the warning list, the tab may be at the warning page by now.
      const there=u=>Engine.host(u)===h || u===api.runtime.getURL('blocked.html')+'#'+url;
      if(tab.pinned || (!isBlank(tab.url) && !there(tab.url) && !there(tab.pendingUrl) && !(own && related(Engine.host(tab.url),p.site)))) return true;
      await api.tabs.remove(tabId);
      // Fari Guard closed this one itself, so it knows why.
      const by={...cause(hit,h),reason:hit.reason};delete by.best;
      record(sourceId,p,h,'popup',by);
    } catch {}
    return true;
  }
  // The first address a blank pop-up goes to, and each one while a pop-up is
  // followed. A tab the person sent there stays. Checked after startup: a waking
  // worker adds the target in its own queued handler, which runs first.
  // committed: the page is there, not only asked for.
  const popupGoes=(d,byPage,committed)=>whenReady(async()=>{
    const opener=targets.get(d.tabId), {own}=opener||{};
    if(!opener || isBlank(d.url)) return;
    const h=Engine.host(d.url), near=!!h && related(h,opener.page.site), forget=()=>{targets.delete(d.tabId);keepTargets();};
    if(!byPage || !config.popups || !h || opener.until<Date.now() || opener.page!==pages.get(opener.id) ||
       mode(opener.page.site)==='off' || mode(h)==='off') return forget();
    if(own && near) {
      if(committed && !opener.shown) {opener.shown=true;opener.until=Date.now()+FOLLOW;keepTargets();}
      return;
    }
    if(!own) {
      forget();
      if(near) follow(d.tabId,opener);
      if(h!==opener.page.site) await popup(d.tabId,opener.id,opener.page,h,d.url);
      return;
    }
    // A normal site may redirect to an ad site before it shows anything.
    if((await popup(d.tabId,opener.id,opener.page,h,d.url,opener) || committed) && targets.get(d.tabId)===opener) forget();
  });
  // Only a request a page made names an initiator, not one from the address bar.
  api.webRequest.onBeforeRequest.addListener(d=>{
    if(d.frameId!==0) return;
    fixes.load(d.tabId,Engine.host(d.url),d.method);popupGoes(d,!!d.initiator);
  },
    {urls:['http://*/*','https://*/*'],types:['main_frame']});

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
    const list=Dnr.trial(id,site,key), t={site,key,until,rules:[]};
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
    for(const map of [passes,leaves]) {
      const list=map.get(id);
      if(list?.size) await net.updateSessionRules({removeRuleIds:[...list.values()]}).catch(()=>{});
      map.delete(id);
    }
  }
  // Link cleaning leaves this site's addresses alone, in this tab.
  async function leave(id,h) {
    const rule=await sessionId();
    await net.updateSessionRules({addRules:[{id:rule,...Dnr.leave(id,h)}]});
    const old=leaves.get(id)?.get(h);
    if(old) await net.updateSessionRules({removeRuleIds:[old]});
    if(!leaves.has(id)) leaves.set(id,new Map());
    leaves.get(id).set(h,rule);persist();
    return true;
  }

  // ---------- Lists and updates ----------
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
  // refused: since when a list's publisher has served a copy that looks wrong.
  // over: the packaged version that the saved domain or malware list replaced.
  let earlier;
  const loadChecks=once(async()=>{
    const {checks}=await db.get('checks');
    const found={refused:Feeds.numbers(checks?.refused),over:Feeds.numbers(checks?.over),earlier:Feeds.copies(checks?.earlier)};
    earlier=found.earlier;
    Feeds.overtaken(earlier,Feeds.inUse(facts,{HaGeZi:pack.source==='built in'?pack.version:'',malware:danger.source==='built in'?danger.updated:''}));
    return found;
  });
  // earlier: which lists have a copy to go back to (Feeds.keep).
  // The copies the person went back from, to know them when a publisher still
  // has them. Mostly there are none, and nothing is read.
  async function leftCopies(checks) {
    const names=Object.keys(checks.earlier).filter(n=>checks.earlier[n].undo && !['HaGeZi','malware'].includes(n));
    const found=names.length?await db.get(names.map(Feeds.copyKey)):{};
    return Object.fromEntries(names.map(n=>[n,found[Feeds.copyKey(n)]]));
  }
  async function earlierCopy(checks,name) {
    const entry=Object.hasOwn(checks.earlier,name)?checks.earlier[name]:undefined, text=entry && (await db.get(Feeds.copyKey(name)))[Feeds.copyKey(name)];
    if(typeof text!=='string') throw Error('There is no earlier copy of this list');
    return {...entry,text};
  }
  // Runs with these, and saves them when they changed.
  async function judged(work) {
    writable();
    const checks=await loadChecks(), before=JSON.stringify(checks);
    try {return await work(checks);}
    finally {if(JSON.stringify(checks)!==before) await db.set({checks}).catch(e=>console.warn('Refused lists not saved',e.message));}
  }
  // The versions of the packaged domain and malware lists.
  const shipped=once(async()=>{
    const {domains,hosts}=await kit().catch(()=>({}));
    return {HaGeZi:domains?.version || Dnr.trustedDomains(await read('light.txt')).version,
      malware:hosts?.updated || Feeds.readMalware(await read('malware.txt')).updated};
  });
  // The domain or malware list in use, to keep when another takes its place.
  async function domainCopy(name) {
    const domains=name==='HaGeZi', list=domains?pack:danger, key=domains?'list':'malware', version=domains?list.version:list.updated;
    const text=list.source==='downloaded'?(await db.get(key))[key]:await read(domains?'light.txt':'malware.txt');
    return {text,version,date:Feeds.published(version)};
  }
  const notLeft=({earlier},name,version)=>{
    if(earlier[name]?.undo && earlier[name].version===version) throw Error('The publisher still has the copy you went back from');
  };
  const backDomains=name=>changing(()=>judged(async checks=>{
    if(updating) throw Error('Update in progress');
    updating=true;
    try {
      const {text,undo}=await earlierCopy(checks,name), was=await domainCopy(name);
      const t=name==='HaGeZi'?Engine.list(text):Feeds.readMalware(text), next={count:t.set.size,source:'downloaded',set:t.set};
      delete checks.refused[name];
      if(name==='HaGeZi') await swap('pack',{version:t.version,...next},{list:text},checks,{HaGeZi:was},{undo:!undo});
      else await swap('danger',{updated:t.updated,...next},{malware:text},checks,{malware:was},{undo:!undo});
      await sync();announce('config');return info();
    } finally {updating=false;}
  }));
  async function refreshMalware(checks) {
    const text=await Feeds.downloadMalware(), next=Feeds.readMalware(text), built=await shipped();
    if(next.updated===danger.updated) {delete checks.refused.malware;return;}
    notLeft(checks,'malware',next.updated);
    if(!Feeds.takes('malware',next.updated,danger.updated,Object.values(built),checks.refused)) return;
    const was=await domainCopy('malware');
    await swap('danger',{updated:next.updated,count:next.set.size,source:'downloaded',set:next.set},{malware:text},checks,{malware:was});
  }
  // Uses another domain or malware list, saved together with the record.
  // replaced: the copy that was in use, to go back to. What the new one replaced
  // (over) counts only once the list itself is saved.
  async function swap(which,next,extra,checks,replaced,options) {
    const before=which==='pack'?pack:danger;
    const put=list=>{if(which==='pack') pack=list; else danger=list;};
    put(next);
    await unsettle();
    try {
      if(replaced) {
        const name=which==='pack'?'HaGeZi':'malware', built=await shipped(), over=Feeds.surpassed(built[name],Object.values(built));
        await Feeds.keep(db,checks,x=>remember({...extra,...x,checks:{...checks,over:{...checks.over,[name]:over}}}),replaced,options);
        checks.over[name]=over;
      } else await remember(extra);
    } catch(e) {put(before);throw e;}
    compile();
  }
  // only: just these two lists or one of them. failed gets the names of those
  // that couldn't be downloaded.
  const update=(reset,only,failed)=>changing(()=>judged(checks=>updateDomains(checks,reset,only,failed)));
  // The reply says why the malware list wasn't updated, when it wasn't.
  async function updateDomains(checks,reset=false,only=['HaGeZi','malware'],failed=[]) {
    writable();
    if(updating) throw Error('Update in progress');
    updating=true;
    let unchanged;
    try {
      if(reset) {
        const t=Dnr.trustedDomains(await read('light.txt'));
        // Emptied in the same call as what is known about them, so that a worker
        // that stops halfway leaves no button for a copy that is gone.
        const copy=Feeds.copyKey('HaGeZi');
        await swap('pack',{version:t.version,count:t.set.size,source:'built in',set:t.set},{list:null,[copy]:null,checks:Feeds.without(checks,'HaGeZi')});
        for(const map of Object.values(checks)) delete map.HaGeZi;
        await db.remove(['list',copy]).catch(()=>{});
      }
      else {
        const note=name=>e=>{if(e.download) failed.push(name);throw e;};
        const domains=!only.includes('HaGeZi')?null:(async()=>{
          const raw=await Feeds.readBase();
          const candidate=Engine.list(raw);
          if(candidate.version===pack.version) {delete checks.refused.HaGeZi;return;}
          const built=await shipped();
          notLeft(checks,'HaGeZi',candidate.version);
          if(!Feeds.takes('HaGeZi',candidate.version,pack.version,Object.values(built),checks.refused)) throw Error('Older list rejected');
          const was=await domainCopy('HaGeZi');
          await swap('pack',{version:candidate.version,count:candidate.set.size,source:'downloaded',set:candidate.set},{list:raw},checks,{HaGeZi:was});
        })().catch(note('HaGeZi'));
        const malware=config.malware && only.includes('malware')?refreshMalware(checks).catch(note('malware')).catch(e=>{console.warn('Malware list unchanged',e.message);unchanged=e.message;}):null;
        const [result]=await Promise.allSettled([domains,malware]);
        if(result.status==='rejected') {compile();await sync();throw result.reason;}
      }
      compile();await sync();announce('config');return {...info(),unchanged};
    } finally {updating=false;}
  }
  // Rule counts per list, from the build and from the last full compile. Only
  // Settings shows them. made: the version of Fari Guard and its lists that
  // counted. Another one may use lines of the same texts that this one skips.
  const maker=()=>VERSION+'/'+packagedId;
  const counts=once(async()=>{
    const [built,{listStats}]=await Promise.all([read('rules/stats.json').then(JSON.parse).catch(()=>({})),db.get('listStats')]);
    const full=s=>texts(s?.examples) && ['network','cosmetic','duplicates','skipped'].every(k=>Number.isFinite(s[k]));
    const old=!unreadable && listStats?.made!==maker(), known=old?await recount():listStats;
    stats={...built,...Object.fromEntries(Object.entries(plain(known)?known:{}).filter(([,s])=>full(s))),...stats};
    if(old && Object.keys(known).length) await db.set({listStats:{...stats,made:maker()}}).catch(()=>{});
  });
  // Counts the lists that the build has no counts for: downloaded ones and My filters.
  async function recount() {
    const mine=saved.custom && !failures.Personal?['Personal']:[], others=facts.used.filter(([name,f])=>!f.packaged && !failures[name]).map(([name])=>name);
    if(!mine.length && !others.length) return {};
    const input=others.length?Feeds.sources(await whole()):{Personal:saved.custom};
    for(const name of Object.keys(failures)) delete input[name];
    const {stats}=Filters.compile(input);
    return Object.fromEntries([...mine,...others].map(name=>[name,stats[name]]));
  }
  async function keepStats(changed) {
    await counts();
    // Counts of lists that were removed go with them.
    const known=[...(saved.custom?['Personal']:[]),...facts.used.map(([name])=>name),...Object.keys(Feeds.bundled)];
    stats=Object.fromEntries(Object.entries({...stats,...changed}).filter(([name])=>known.includes(name)));
    await db.set({listStats:{...stats,made:maker()}});
  }
  // Puts changed lists to use only when Chrome took their rules and they are
  // saved. If either fails, the lists and rules from before come back.
  const commit=(...change)=>changing(()=>apply(...change));
  // extra: what is saved in the same call. Settings in it (config) are used too.
  // copies: the ones this change replaces or drops, for Feeds.keep.
  async function apply(next,change,counted,{copies,...extra}={}) {
    const before={saved,rules,facts,failures,base,filed,config};
    // The settings only when this change set them: they can be saved meanwhile.
    const back=()=>{({saved,rules,facts,failures,base,filed}=before);if(extra.config) config=before.config;compile();};
    const light=!holdsTexts(next);
    // My filters also goes into the saved filters while those are small.
    // A text that is damaged in storage, so that My filters shows none, stays
    // there until the person writes a new one.
    const kept=async()=>{
      const custom=next.custom || before.saved.custom?next.custom:(await db.get('filters')).filters?.custom??'';
      return {...next,lists:next.lists||{},custom};
    };
    const store=async()=>{
      const all=change.facts || light;
      if(all) filed=Dnr.hashText(next.custom);
      const data={...extra,...(all?{filters:await kept()}:{})};
      return copies?Feeds.keep(db,await loadChecks(),x=>remember({...data,...x}),copies.replaced,copies.options):remember(data);
    };
    let quick=false;
    try {
      quick=!change.facts && await goAhead(next);
      saved=next;({rules,facts=facts,failures=failures,base=base}=change);
      if(extra.config) {config=extra.config;compile();}
      if(quick) await store();
      else {await sync(true);await store();}
    } catch(e) {
      back();
      if(quick) await goAhead(saved).catch(()=>{});
      await sync().catch(()=>{});throw e;
    }
    if(quick) changing(()=>sync()).catch(e=>console.error('Rules not updated',e));
    keepStats(counted).catch(()=>{});
    compile();
    for(const page of pages.values()) delete page.injection;
    if(extra.config) await showConfig(before.config);
    announce('filters');
  }
  // My filters on their own: the other lists stay compiled as they are.
  // Null when the text can cancel rules in other lists, before or after, or
  // when the limits over all lists together need an exact count.
  function personalOnly(custom) {
    const next={...saved,custom}, mine=describe(custom), left={...failures};
    delete left.Personal;
    const others=usable({facts,failures:left}).map(([,f])=>f);
    if(custom.includes('badfilter') || saved.custom.includes('badfilter')) return null;
    const index=Filters.compile(custom?{Personal:custom}:{});
    if(others.reduce((n,f)=>n+f.regexes,mine.regexes)>256 || others.reduce((n,f)=>n+f.lines,mine.lines)>1000000) return null;
    return {next,change:{rules:Filters.join(index,base.index),failures:left},stats:index.stats};
  }
  async function changeLists(m) {
    writable();
    if(repairing) await repairing.catch(()=>{});
    if(writing) throw Error('Another filter update is running');
    // My filters is one text. If another Settings page saved it since this
    // one loaded, neither text may silently replace the other.
    if(m.action==='rules' && typeof m.was==='string' && m.was!==saved.custom && m.custom!==saved.custom)
      return {conflict:true,custom:saved.custom};
    writing=true;
    try {
      if(m.action==='rules') {
        Feeds.checkPersonal(m.custom);
        const alone=personalOnly(m.custom);
        if(alone) {await commit(alone.next,alone.change,alone.stats);return await report();}
      }
      const texts=await whole();
      const checks=await loadChecks(), copy=m.action==='goBack'?await earlierCopy(checks,m.name):undefined;
      const setup=m.action==='setup';
      const {index,next,unchanged,replaced,errors,gone=['drop','removeLink'].includes(m.action)?[m.name]:[]}=await judged(async({refused})=>
        setup?Feeds.adopt(texts,{lists:[...Feeds.active(texts).filter(n=>!m.drop.includes(n)),...m.lists]},{failures},refused):Feeds.edit(texts,{...m,copy},{failures},refused,await leftCopies(checks)));
      if(!unchanged) await commit(next,await changed(next,index),index.stats,
        {...(setup?await m.language():{}),copies:{replaced,options:{gone,...(copy?{undo:!copy.undo}:{})}}});
      return setup?{failed:Object.keys(errors)}:await report();
    } finally {writing=false;}
  }
  // What follows from a changed set of lists, once all of them compile.
  async function changed(next,{failures={}}) {
    const found=Feeds.facts(next,describe), index=await indexFor(next,found,failures);
    return {rules:Filters.join(own(failures.Personal?'':next.custom),index.index),facts:found,failures,base:index};
  }
  async function refreshLists(scheduled=false,only) {
    writable();
    if(repairing) await repairing.catch(()=>{});
    if(writing) throw Error('Another filter update is running');
    writing=true;
    try {
      const texts=await whole();
      const {index,next,errors,failed,updated,replaced}=await judged(async checks=>
        Feeds.refresh(texts,{failures},undefined,scheduled?()=>!config.auto:undefined,{refused:checks.refused,only,left:await leftCopies(checks)}));
      if(updated.length) {
        try {await commit(next,await changed(next,index),index.stats,{copies:{replaced}});}
        catch(e) {
          // Too many rules for Chrome, or not saved: keep the copies in use.
          for(const name of updated) errors[name]=e.message.replace(/\.$/,'');
          return {...await report(),errors,failed,updated:[]};
        }
      }
      return {...await report(),errors,failed,updated};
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
    // A check that is cut short is followed by a full one a day later.
    // A retry that comes when the daily check is due as well, because the browser
    // was closed, is a full check.
    const {retry}=await db.get('retry'), failed=[], last=retry?.daily>Date.now()?retry:undefined;
    const names=Array.isArray(last?.names) && last.names.length?last.names:undefined;
    await db.set({nextUpdate:Date.now()+DAY});await db.remove(['retry']);
    await update(false,names,failed).catch(e=>console.warn('List unchanged',e.message));
    if(config.auto) await refreshLists(true,names).then(r=>failed.push(...r.failed),e=>console.warn('Lists unchanged',e.message));
    await plan(failed,last);
  }));
  const info=()=>({version:pack.version || 'Unavailable',count:pack.count || 0,config,platform:'chromium',code:CODE,
    malware:{count:danger.count || 0,updated:danger.updated,source:danger.source},scams:facts.scams,rules:dnrInfo,recovery:unreadable,earlier});
  async function report() {
    await Promise.all([counts(),loadChecks()]).catch(()=>{});
    // Only lists that are on have rules in use.
    const on=new Set([...(saved.custom?['Personal']:[]),...facts.used.map(([name])=>name)]);
    const r=Feeds.report(saved,{stats:Object.fromEntries(Object.entries(stats).filter(([name])=>on.has(name))),failures},facts);
    for(const [name,s] of Object.entries(r.stats)) if(dnrInfo.lists[name]!==undefined) r.stats[name]={...s,chrome:dnrInfo.lists[name]};
    return {...r,platform:'chromium',canAddLinks:true,maxLinks:Feeds.MAX_LINKS,rules:dnrInfo,earlier};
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
        while(repairing || writing || updating) await new Promise(done=>setTimeout(done,100));
        const now=await current();
        if(!(repairing || writing || updating)) return now;
      }
    };
    const was=await free(), language=async()=>code && await current()===was?{language:code}:{};
    const failed=[], before=facts.enabled, unlike=lists.some(n=>!before.includes(n)) || drop.some(n=>before.includes(n));
    if(unlike) {
      try {failed.push(...(await changeLists({action:'setup',lists,drop,language})).failed);}
      // Nothing is saved then. The page says it in words of its own.
      catch(e) {if(e.full) return {full:true};throw e;}
    }
    else if(code) await db.set(await language()).catch(unsaved);
    const domains=['HaGeZi','malware'].filter(newest), names=before.filter(newest);
    await free();
    if(domains.length) await update(false,domains,failed).catch(e=>console.warn('List unchanged',e.message));
    await free();
    if(names.length) await refreshLists(false,names).then(r=>failed.push(...r.failed),e=>console.warn('Lists unchanged',e.message));
    if(!failed.length) await db.set({setup:'done'}).catch(()=>{});
    return {failed};
  }
  // Settings change only once Chrome has taken their rules and they are
  // saved. If either fails, the previous settings and rules come back.
  // extra: what is saved in the same call.
  const save=(next,extra)=>changing(()=>saveConfig(next,extra));
  async function saveConfig(next,extra) {
    writable();
    const before=config;
    config=next;compile();
    try {await sync(true);await db.set({config:next,...extra}).catch(unsaved);}
    catch(e) {
      config=before;compile();
      await sync().catch(()=>{});
      throw e;
    }
    await showConfig(before);
  }
  async function showConfig(before) {
    if(config.auto!==before.auto) await schedule().catch(e=>console.warn('Daily check not scheduled',e.message));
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
  async function review({block,allow,data={}}) {
    const file=Backup.read(data);
    // Lines that don't fit together are refused here, not after the review.
    if(file.custom) Filters.compile({Personal:file.custom});
    const change=(now,text)=>{
      const next=domains(text), before=new Set(now), after=new Set(next);
      return {added:next.filter(d=>!before.has(d)),removed:now.filter(d=>!after.has(d))};
    };
    const blocked=change(config.block,block), allowed=change(config.allow,allow);
    const malware=(await dangerInFull()).set, scams=facts?.scams||[], listed=new Set([...malware,...scams]), was=Backup.open(config,saved.custom);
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
    if(filters && repairing) await repairing.catch(()=>{});
    if(filters && writing) throw Error('Another filter update is running');
    if(filters) writing=true;
    try {
      const lists=filters?await judged(async({refused})=>Feeds.adopt(await whole(),file,{failures},refused)):null;
      const change=lists && await changed(lists.next,lists.index);
      return await inTurn(async()=>{
        const next=normalize(Backup.merge(structuredClone(config),file)), extra=file.language?{language:file.language}:{};
        for(const key of flagKeys) if(typeof m.flags?.[key]==='boolean') next[key]=m.flags[key];
        setDomains(next,block,allow);
        if(lists) await commit(lists.next,change,lists.index.stats,{config:next,...extra,copies:{options:{gone:lists.gone}}});
        else await save(next,extra);
        return {...info(),failed:Object.entries(lists?.errors||{}).map(([name,why])=>({name:Feeds.about(saved,name).label,why}))};
      });
    } finally {if(filters) writing=false;}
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
      // site on the malware list or one of Fari List's scam sites. Anything else
      // could open a hole for any site.
      const tabId=sender.tab?.id, h=Engine.host(m.url);
      if(sender.frameId!==0 || !ownPage(sender.url,'blocked.html') || !Number.isInteger(tabId) || !h)
        throw Error('Nothing to open');
      const {set}=await dangerInFull();
      if(!(/^\d+(?:\.\d+){3}$/.test(h)?set.has(h):Engine.suffix(h,set)||Engine.suffix(h,new Set(facts.scams)))) throw Error('Fari Guard doesn’t warn about this site');
      if(!passes.has(tabId)) passes.set(tabId,new Map());
      // Asked twice at once, there is still one rule, so closing the tab
      // removes all there is.
      const mine=passes.get(tabId), key=tabId+' '+h;
      if(!mine.has(h)) {
        if(!passing.has(key)) passing.set(key,(async()=>{
          const rule=await sessionId();
          await net.updateSessionRules({addRules:[{id:rule,...Dnr.pass(tabId,h)}]});
          mine.set(h,rule);persist();
        })().finally(()=>passing.delete(key)));
        await passing.get(key);
      }
      return {ok:true};
    }
    if(internal && m.action==='goBack' && ['HaGeZi','malware'].includes(m.name)) return backDomains(m.name);
    if(internal && ['rules','fetchList','goBack','drop','enable','addLink','removeLink'].includes(m.action)) return changeLists(m);
    if(internal && m.action==='refreshLists') return refreshLists();
    if(internal && m.action==='setup') {
      if(sender.frameId!==0 || !ownPage(sender.url,'setup.html')) throw Error('Unknown request');
      return setUp(m);
    }
    if(internal && m.action==='import') return importFile(m);
    const next=['styles','again','info','read','explain','update','rollback','idle'].includes(m.action)?null:normalize(structuredClone(config));
    if(internal) {
      if(m.action==='info') return info();
      // Settings wants to restart Fari Guard: not in the middle of a change.
      if(m.action==='idle') {
        for(let i=0;i<100 && (busy || writing || updating);i++) await new Promise(done=>setTimeout(done,100));
        if(busy || writing || updating) throw Error('Another filter update is running');
        return {ok:true};
      }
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
        for(const [id,t] of tests) if(t.site===m.site) await dropTrial(id);
        await save(next);return info();
      }
    }
    const id=internal ? m.id : sender.tab?.id;
    if(!Number.isInteger(id) || id<0) throw Error('No active tab');
    // The popup sends the tab along when it opens.
    const tab=internal && m.action==='read' && m.tab || await api.tabs.get(id), site=Engine.host(tab.url);
    if(!site || Object.hasOwn(Object.prototype,site) || (m.site && site!==m.site)) throw Error('Open a regular website and try again.');
    if(!internal && (sender.frameId!==0 || Engine.host(sender.url)!==site)) return;
    if(tab.incognito && ['hide','profile','keep','block','remove','unhide'].includes(m.action))
      throw Error('Changes can’t be saved from a private window. Open this site in a normal window to change its settings.');
    if(!internal && m.action==='again') return fixes.again(id,site,scriptsFor(site));
    if(!internal && m.action==='styles') {
      const docId=sender.documentId||'';
      let page=pages.get(id);
      if((docId && page?.docId!==docId) || (!docId && page?.site!==site)) {
        page=!docId || !seenDocs.has(docId)?begin(id,site,docId):{site};
      }
      const styles=await inject(id,page);
      return targets.get(id)?.own?{...styles,followed:true}:styles;
    }
    if(!internal && m.action==='hide') {
      if(typeof m.selector!=='string' || !m.selector || m.selector.length>800 || /[{}@;\\]|\/\*|\*\//.test(m.selector)) throw Error('This item can’t be hidden');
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
    // Rows still waiting for the domain lists to say why they were blocked.
    if(m.action==='read' && [...p.rows.values()].some(r=>!r.reason)) await names();
    if(m.action==='explain') {
      await explain(id,p);
      return {rows:rowsOf(p)};
    }
    if(m.action==='read') return {site,private:!!tab.incognito,mode:mode(site),blocked:p.blocked,popups:p.popups,cleaned:p.cleaned,
      rows:rowsOf(p),tried:tried.get(id)?.site===site?[...tried.get(id).keys]:[],test:test&&{site:test.site,key:test.key,until:test.until,ended:!!test.until&&test.until<=Date.now()},family,exact:!!pref.mode,shared:!!config.families[family]?.mode,types:selected?.types||[],rules:Object.keys(pref.rules),blocks:Object.keys(pref.rules).filter(k=>pref.rules[k]==='block'),
      hidden:config.hidden[site]?.length||0,clean:selected?.clean??config.clean,count:pack.count||0,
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
      case 'undo': if(test) giveUp(id,site,test.key);await dropTrial(id);return {ok:true};
      case 'keep':
        if(!test) throw Error('That trial ended more than 10 minutes ago. Try it again.');
        pref.rules[test.key]='allow';next.sites[site]=pref;await dropTrial(id);tried.get(id)?.keys.delete(test.key);break;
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
  api.runtime.onMessage.addListener((m,sender)=>{
    if(m?.action==='touched') {if(sender.frameId===0) whenReady(()=>touched(sender.tab?.id));return;}
    const run=()=>handle(m,sender).catch(e=>({error:e.message}));
    if(['read','explain','styles','again','info','idle','update','rollback','filters','import','goBack','fetchList','drop','enable','rules','refreshLists','setup','pass','addLink','removeLink'].includes(m?.action)) return run();
    return inTurn(run);
  });
  // A new install opens the setup page (setup.html), once. That is saved first,
  // so nothing can open it a second time. Without a window for it (due), the
  // next start of the browser tries again.
  async function openSetup() {
    await db.set({setup:'open'});
    await api.tabs.create({url:api.runtime.getURL('setup.html')}).catch(()=>db.set({setup:'due'}));
  }
  const newHere=async()=>untouched && !Object.keys(await db.get(['setup','language','filters'])).length;
  const setupFailed=e=>console.warn('Setup page not opened',e.message);
  api.runtime.onInstalled.addListener(({reason}={})=>whenReady(()=>{
    if(reason==='install') newHere().then(yes=>yes && openSetup()).catch(setupFailed);
    return changing(()=>sync()).catch(e=>console.error('Rules not updated',e));
  }));
  // Wake with the browser, so the warning rule gets this session's address
  // before the first pages load. Startup itself runs the sync.
  api.runtime.onStartup.addListener(()=>whenReady(async()=>{
    if((await db.get('setup')).setup==='due') await openSetup();
  }).catch(setupFailed));
})();
