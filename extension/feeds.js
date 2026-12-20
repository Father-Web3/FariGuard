/* Fari Guard • GPL-3.0. Only these fixed sources can supply additional filters. */
'use strict';
const Feeds=(()=>{
  const source='https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt';
  // AdGuard's registry on GitHub publishes its own lists and copies of other
  // well-known lists, compiled to the syntax Fari Guard reads.
  const adguard='https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/';
  const agHome='https://github.com/AdguardTeam/AdGuardFilters';
  // Each optional list: its group, the name shown in Settings, the exact
  // "! Title:" line a download must carry, where it comes from and its home.
  const list=(group,label,title,url,home=agHome)=>Object.freeze({group,label,title,url,home});
  const catalog=Object.freeze({
    EasyList:list('ads','EasyList','EasyList','https://easylist.to/easylist/easylist.txt','https://easylist.to/'),
    AdGuardBase:list('ads','AdGuard Base','AdGuard Base filter',adguard+'2_without_easylist.txt'),
    AdGuardMobile:list('ads','AdGuard Mobile Ads','AdGuard Mobile Ads filter',adguard+'11.txt'),
    EasyPrivacy:list('privacy','EasyPrivacy','EasyPrivacy','https://easylist.to/easylist/easyprivacy.txt','https://easylist.to/'),
    PeterLowe:list('privacy','Peter Lowe’s ad and tracking server list',"Peter Lowe's Blocklist",adguard+'204.txt','https://pgl.yoyo.org/adservers/'),
    // EasyList's cookie-banner list, hosted by its author.
    Cookies:list('cookies','EasyList Cookie List','EasyList Cookie List','https://secure.fanboy.co.nz/fanboy-cookiemonster.txt','https://easylist.to/'),
    AdGuardCookies:list('cookies','AdGuard Cookie Notices','AdGuard Cookie Notices filter',adguard+'18.txt'),
    AdGuardSocial:list('social','AdGuard Social Media','AdGuard Social Media filter',adguard+'4.txt'),
    FanboySocial:list('social','Fanboy’s Social Blocking List',"Fanboy's Social Blocking List",adguard+'123.txt','https://easylist.to/'),
    FanboyAnnoyances:list('annoyances','Fanboy’s Annoyances',"Fanboy's Annoyances",adguard+'122.txt','https://easylist.to/'),
    AdGuardPopups:list('annoyances','AdGuard Popups','AdGuard Popups filter',adguard+'19.txt'),
    AdGuardAppBanners:list('annoyances','AdGuard Mobile App Banners','AdGuard Mobile App Banners filter',adguard+'20.txt'),
    AdGuardWidgets:list('annoyances','AdGuard Widgets','AdGuard Widgets filter',adguard+'22.txt'),
    AdGuardOther:list('annoyances','AdGuard Other Annoyances','AdGuard Other Annoyances filter',adguard+'21.txt'),
    Russian:list('regions','Russian · AdGuard','AdGuard Russian filter',adguard+'1.txt'),
    Ukrainian:list('regions','Ukrainian · AdGuard','AdGuard Ukrainian filter',adguard+'23.txt'),
    Turkish:list('regions','Turkish · AdGuard','AdGuard Turkish filter',adguard+'13.txt'),
    German:list('regions','German · AdGuard','AdGuard German filter',adguard+'6.txt'),
    French:list('regions','French · AdGuard','AdGuard French filter',adguard+'16.txt'),
    Spanish:list('regions','Spanish and Portuguese · AdGuard','AdGuard Spanish/Portuguese filter',adguard+'9.txt'),
    Italian:list('regions','Italian · AdGuard','AdGuard Italian filter',adguard+'26.txt'),
    Polish:list('regions','Polish · AdGuard','AdGuard Polish filter',adguard+'27.txt'),
    Dutch:list('regions','Dutch · AdGuard','AdGuard Dutch filter',adguard+'8.txt'),
    Japanese:list('regions','Japanese · AdGuard','AdGuard Japanese filter',adguard+'7.txt'),
    Chinese:list('regions','Chinese · AdGuard','AdGuard Chinese filter',adguard+'224.txt')
  });
  const escape=t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  // Fari Guard's Georgian filters live in georgian.txt, loaded with the
  // built-in lists. Off until the user turns them on.
  let georgian='';
  // EasyList and EasyPrivacy ship inside the package and are on by default.
  // The packaged copy is used until the user downloads a newer one, and
  // nothing is fetched unless the user asks or turns on daily checks.
  const bundled={EasyList:'easylist.txt',EasyPrivacy:'easyprivacy.txt'};
  const packaged={};
  // EasyList versions read as YYYYMMDDHHMM in UTC. A download without one
  // counts from the moment it was saved.
  const version=body=>Number(/^! Version: (\d{12})\s*$/m.exec(body.slice(0,4000))?.[1] || 0);
  const stamp=ms=>Number.isFinite(ms) ? Number(new Date(ms).toISOString().slice(0,16).replace(/\D/g,'')) : 0;
  // When a list was published, as YYYYMMDDHHMM in UTC: EasyList's version,
  // or AdGuard's TimeUpdated line. 0 when the list doesn't say.
  function issued(body) {
    const head=String(body).slice(0,4000), v=version(head);
    if(v) return v;
    const t=/^! TimeUpdated:\s*(\S+)\s*$/m.exec(head)?.[1], ms=t?Date.parse(t):NaN;
    return Number.isFinite(ms)?stamp(ms):0;
  }
  // A download older than the copy in use is never applied, so a stale
  // mirror can't roll a list back.
  const older=(body,before)=>!!before && issued(body)>0 && issued(before)>0 && issued(body)<issued(before);
  // 0.3.7 turns the Georgian filters on by default. Settings saved by an
  // earlier version get them on once; after that the person's choice stays.
  function upgrade(saved) {
    if(saved.geDefault) return saved;
    return {...saved,ge:true,geDefault:true};
  }
  function install(texts) {
    if(typeof texts.Georgian==='string' && texts.Georgian.slice(0,600).includes('! Title: Fari Guard Georgian filters')) georgian=texts.Georgian;
    for(const [name,body] of Object.entries(texts))
      if(Object.hasOwn(bundled,name) && typeof body==='string' && new RegExp('^! Title: '+name+'\\s*$','m').test(body.slice(0,4000))) packaged[name]=body;
  }
  // The text in use for a list, or undefined when it is off.
  function current(saved,name) {
    const stored=saved.lists[name], pack=Object.hasOwn(bundled,name) && !saved.off?.[name] ? packaged[name] : undefined;
    if(stored && pack) return version(pack)>(version(stored) || stamp(saved.dates?.[name])) ? pack : stored;
    return stored || pack;
  }
  const active=saved=>Object.keys(catalog).filter(name=>current(saved,name));
  async function readText(url,limit) {
    const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
    if(!r.ok || !r.body || Number(r.headers.get('content-length'))>limit) throw Error('List download failed');
    const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
    let total=0,body='';
    try {
      for(;;) {
        const {done,value}=await reader.read();
        if(done) break;
        total+=value.byteLength;
        if(total>limit) throw Error('List exceeds '+(limit/1000000)+' MB');
        body+=decoder.decode(value,{stream:true});
      }
      body+=decoder.decode();
    } finally {await reader.cancel().catch(()=>{});}
    return {body,total};
  }
  // Known malware hosts from abuse.ch URLhaus, published by malware-filter.
  // One host per line: domain names and IPv4 addresses.
  const malwareUrl='https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt';
  const ipv4=/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
  const domainOf=typeof Engine!=='undefined'?Engine.domain:require('./engine.js').domain;
  function readMalware(text) {
    const head=String(text).slice(0,2000);
    const updated=/^# Updated:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\s*$/m.exec(head)?.[1];
    if(!/^# Title: .*Malicious/m.test(head) || !/urlhaus/i.test(head) || !updated) throw Error('Unrecognized malware list');
    const set=new Set();let other=0;
    for(const raw of text.split(/\r?\n/)) {
      const line=raw.trim().toLowerCase();
      if(!line || line.startsWith('#')) continue;
      if(ipv4.test(line) || domainOf(line)) set.add(line); else other++;
    }
    if(set.size<100 || other>set.size*0.05) throw Error('Malware list looks incomplete');
    return {set,updated};
  }
  const downloadMalware=async()=>(await readText(malwareUrl,2000000)).body;
  async function readBase() {
    return (await readText(source,6000000)).body;
  }
  async function download(name) {
    if(!Object.hasOwn(catalog,name)) throw Error('Unknown list');
    const {body,total}=await readText(catalog[name].url,8000000);
    const header=body.slice(0,2000);
    // The first lines must name the expected list exactly.
    const titled=new RegExp('^! Title: '+escape(catalog[name].title)+'\\s*$','m').test(header);
    const expected=name==='Cookies' ? /^! Title: EasyList Cookie List\s*$/im.test(header) && /^! Homepage: https:\/\/easylist\.to\/?\s*$/m.test(header) :
      titled;
    if(!expected || total<15000 || /<html\b/i.test(header)) throw Error('Unexpected list format for '+name);
    return body;
  }
  function sources(saved) {
    const input={};
    if(saved.custom) input.Personal=saved.custom;
    if(saved.ge) input.Georgian=georgian;
    for(const n of active(saved)) input[n]=current(saved,n);
    return input;
  }
  function build(saved) {
    return Filters.compile(sources(saved));
  }
  // An older build may have stored syntax that is no longer accepted.
  // Keep the source text for repair, and isolate errors only during startup.
  function restore(saved) {
    const input=sources(saved);
    try {return Filters.compile(input);}
    catch {
      const active={},failures={};
      let index=Filters.compile({});
      for(const [name,body] of Object.entries(input)) {
        try {
          const candidate=Filters.compile({...active,[name]:body});
          active[name]=body;
          index=candidate;
        } catch(error) {failures[name]=error.message;}
      }
      index.failures=failures;
      return index;
    }
  }
  function report(saved,index) {
    const builtIn={};
    for(const name of Object.keys(bundled)) {
      if(!packaged[name]) continue;
      const text=current(saved,name);
      builtIn[name]={version:String(version(packaged[name])),inUse:!!text && text===packaged[name]};
    }
    return {custom:saved.custom,ge:saved.ge,enabled:active(saved),builtIn,
      available:Object.keys(catalog),stats:index.stats,dates:saved.dates,failures:index.failures||{},
      catalog:Object.entries(catalog).map(([name,c])=>({name,group:c.group,label:c.label,home:c.home}))};
  }
  async function edit(saved,m,before) {
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates},off:{...saved.off}};
    if(m.action==='rules') {
      if(typeof m.custom!=='string' || m.custom.length>200000) throw Error('Personal filters exceed 200,000 characters');
      next.custom=m.custom;next.ge=m.ge===true;
    } else if(m.action==='georgian') {
      next.ge=m.ge===true;
    } else {
      if(!Object.hasOwn(catalog,m.name)) throw Error('Unknown list');
      if(m.action==='drop') {
        delete next.lists[m.name];delete next.dates[m.name];
        if(Object.hasOwn(bundled,m.name)) next.off[m.name]=true;
      } else if(m.action==='enable') {
        // Turns a built-in list back on from the packaged copy, offline.
        if(!Object.hasOwn(bundled,m.name) || !packaged[m.name]) throw Error('No built-in copy of '+m.name);
        delete next.off[m.name];
      } else {
        const body=await download(m.name), previous=current(saved,m.name);
        // Identical to the copy in use: nothing to save or rebuild.
        if(body===previous && !before?.failures?.[m.name]) return {index:before,next:saved,unchanged:true};
        if(previous && body.length<previous.length*0.6) throw Error('List shrank unexpectedly. Previous version retained.');
        if(older(body,previous) || older(body,packaged[m.name])) throw Error('The copy in use is newer. Kept it.');
        next.lists[m.name]=body;next.dates[m.name]=Date.now();delete next.off[m.name];
      }
    }
    // A repair must pass normal validation. Never drop the stored text of
    // an unrelated disabled list when updating another subscription.
    const failures={...before?.failures};
    if(m.action==='rules') {
      delete failures.Personal;
      delete failures.Georgian;
    } else if(m.action==='georgian') delete failures.Georgian;
    else delete failures[m.name];
    const input=sources(next);
    for(const name of Object.keys(failures)) delete input[name];
    const index=Filters.compile(input);
    index.failures=failures;
    if(m.action==='fetchList') {
      const s=index.stats[m.name];
      if(!s || s.network+s.cosmetic+s.duplicates<100) throw Error('Too few usable rules');
    }
    return {index,next};
  }
  // Daily checks and Update all: download every list that is on, then
  // compile once. A list that fails keeps its previous text, and one bad
  // list never stops the others from updating.
  async function refresh(saved,previous,get=download,stop=()=>false) {
    const errors={}, downloads=new Map();
    for(const name of active(saved)) {
      // A scheduled check stops before the next request once daily checks
      // are turned off. Update all has no such stop.
      if(stop()) break;
      try {
        const body=await get(name), before=current(saved,name);
        if(before && body.length<before.length*0.6) throw Error('List shrank unexpectedly');
        if(older(body,before) || older(body,packaged[name])) continue;
        if(body===before) continue;
        downloads.set(name,body);
      } catch(error) {errors[name]=error.message;}
    }
    // Nothing new: keep the filters in use and skip compiling.
    if(!downloads.size) return {index:previous,next:saved,errors,updated:[]};
    const failures={...previous?.failures};
    for(const name of downloads.keys()) delete failures[name];
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates}};
    const apply=name=>{next.lists[name]=downloads.get(name);next.dates[name]=Date.now();};
    const restoreList=name=>{
      if(Object.hasOwn(saved.lists,name)) {next.lists[name]=saved.lists[name];next.dates[name]=saved.dates[name];}
      else {delete next.lists[name];delete next.dates[name];}
    };
    const build=()=>{const input=sources(next);for(const name of Object.keys(failures)) delete input[name];return Filters.compile(input);};
    let fresh=[...downloads.keys()], index;
    for(const name of fresh) apply(name);
    try {index=build();}
    catch {
      // Something new broke compiling. Add the new copies one at a time and
      // put back only the ones that fail.
      for(const name of fresh) restoreList(name);
      const accepted=[];
      for(const name of fresh) {
        apply(name);
        try {build();accepted.push(name);}
        catch(error) {errors[name]=error.message;restoreList(name);}
      }
      fresh=accepted;index=build();
    }
    // A download that compiles to almost nothing is put back.
    const weak=fresh.filter(name=>{const s=index.stats[name];return !s || s.network+s.cosmetic+s.duplicates<100;});
    for(const name of weak) {errors[name]='Too few usable rules';restoreList(name);}
    if(weak.length) index=build();
    index.failures=failures;
    const updated=fresh.filter(n=>!weak.includes(n));
    return {index,next,errors,updated};
  }
  return {build,restore,report,edit,refresh,readBase,install,active,readMalware,downloadMalware,upgrade};
})();
if(typeof module!=='undefined') module.exports=Feeds;
