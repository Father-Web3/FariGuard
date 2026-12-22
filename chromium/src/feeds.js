/* Fari Guard • GPL-3.0. Additional filters come only from these fixed sources,
 * or from a list link the person adds in Settings. */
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
    Georgian:list('regions','Georgian · Fari List','Fari List','https://raw.githubusercontent.com/Father-Web3/fari-list/main/fari-list.txt','https://github.com/Father-Web3/fari-list'),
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
  // How list text becomes filters. The Chromium build swaps this to also
  // collect network rules for declarativeNetRequest, or to compile only the
  // element-hiding part when its service worker wakes.
  let compiler=input=>Filters.compile(input);
  const useCompiler=fn=>{compiler=fn || (input=>Filters.compile(input));};
  // EasyList, EasyPrivacy and Fari List (Georgian websites, by Fari Guard's
  // author) ship inside the package and are on by default.
  // The packaged copy is used until the user downloads a newer one, and
  // nothing is fetched unless the user asks or turns on daily checks.
  const bundled={EasyList:'easylist.txt',EasyPrivacy:'easyprivacy.txt',Georgian:'georgian.txt'};
  const packaged={};
  // EasyList versions read as YYYYMMDDHHMM in UTC. Fari List's read as
  // YYYY.MM.DD.N, the Nth of that day. A download without one counts from the
  // moment it was saved.
  const version=body=>{
    const [,stamped,y,m,d,n='']=/^! Version: (?:(\d{12})|(\d{4})\.(\d\d)\.(\d\d)(?:\.(\d{1,4}))?)\s*$/m.exec(body.slice(0,4000))||[];
    return Number(stamped || (y?y+m+d+n.padStart(4,'0'):0));
  };
  // The header a list must carry. Fari List's title holds more than its name.
  const titled=(name,head)=>name==='Georgian' ?
    /^! Title: .*\bFari List\b/m.test(head) && /^! Homepage: https:\/\/github\.com\/Father-Web3\/fari-list\/?\s*$/m.test(head) :
    new RegExp('^! Title: '+escape(catalog[name].title)+'\\s*$','m').test(head);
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
  // Until 0.6.0 the Georgian filters had a switch of their own (ge). It is a
  // built-in list like EasyList now. Someone who turned it off keeps it off.
  // Settings from before 0.3.7, where it was off by default, get it on once.
  function upgrade(saved) {
    if(!('ge' in saved) && !('geDefault' in saved)) return saved;
    const {ge,geDefault,...rest}=saved;
    return ge===false && geDefault?{...rest,off:{...rest.off,Georgian:true}}:rest;
  }
  function install(texts) {
    for(const [name,body] of Object.entries(texts))
      if(Object.hasOwn(bundled,name) && typeof body==='string' && titled(name,body.slice(0,4000))) packaged[name]=body;
  }
  // The text in use for a list, or undefined when it is off.
  function current(saved,name) {
    const stored=saved.lists[name], pack=Object.hasOwn(bundled,name) && !saved.off?.[name] ? packaged[name] : undefined;
    if(stored && pack) return version(pack)>(version(stored) || stamp(saved.dates?.[name])) ? pack : stored;
    return stored || pack;
  }
  // Lists added by link are named Link1, Link2 and so on. Their address and
  // title live in saved.links, their text in saved.lists like any download.
  const MAX_LINKS=10;
  const linked=(saved,name)=>/^Link\d{1,4}$/.test(name) && Object.hasOwn(saved.links||{},name);
  const known=(saved,name)=>Object.hasOwn(catalog,name) || linked(saved,name);
  const active=saved=>[...Object.keys(catalog),...Object.keys(saved.links||{}).filter(n=>linked(saved,n))]
    .filter(name=>current(saved,name));
  // How Fix this site names a list, and what kind of list it is: the person's
  // own filters, one added by link, one that removes parts of pages (cookie
  // notices, social buttons, annoyances), one against trackers, or one
  // against ads.
  const groups={ads:'ads',privacy:'privacy',cookies:'annoyance',social:'annoyance',annoyances:'annoyance',regions:'ads'};
  const described=new Map([['Personal',{label:'My filters',kind:'mine'}],
    ...Object.entries(catalog).map(([name,{label,group}])=>[name,{label,kind:groups[group]}]),['Georgian',{label:'Fari List',kind:'ads'}]]);
  const about=(saved,name)=>described.get(name)||{label:saved.links?.[name]?.title||'A list added by link',kind:'linked'};
  // List links may redirect only once Chrome upgrades Fari Guard's own requests
  // to HTTPS, so no step of a redirect can go out in the clear.
  let redirects=false;
  const followRedirects=on=>{redirects=!!on;};
  async function readText(url,limit,follow=false) {
    const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',
      redirect:follow && redirects?'follow':'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
    if(follow && r.url && !/^https:\/\//i.test(r.url)) throw Error('The link redirected away from HTTPS');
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
  // A link the person adds. HTTPS only, no sign-in details in the address.
  function linkAddress(text) {
    let url;
    try {url=new URL(String(text).trim());} catch {throw Error('Enter the full link, starting with https://');}
    if(url.protocol!=='https:') throw Error('Only HTTPS links can be added');
    if(url.username || url.password) throw Error('Remove the user name and password from the link');
    if(url.href.length>2000) throw Error('The link is too long');
    url.hash='';
    return url.href;
  }
  // A line that is only a host name, as in hosts files and domain lists,
  // becomes a ||domain^ rule, whatever comments the list carries. In
  // Adblock syntax a bare name would match any address that contains it, so
  // only a list that declares that syntax with an [Adblock…] line keeps such
  // lines as they are. Anything else must look like an Adblock-style list: a
  // page of loose words would otherwise turn into rules of its own. A # after
  // the name starts a comment, but name##selector and its variants are filters
  // for that site, not a host to block.
  const hostLine=/^(?:(?:0\.0\.0\.0|127\.0\.0\.1|::1?)\s+)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)\.?(?:\s+#.*|#(?!@?[#$?%^]).*)?$/i;
  const ignoredHosts=new Set(['localhost','localhost.localdomain','local','broadcasthost','ip6-localhost','ip6-loopback','0.0.0.0']);
  // The machine's own names at the top of most hosts files.
  const localLine=/^(?:0\.0\.0\.0|127\.0\.\d+\.\d+|255\.255\.255\.255|::1?|fe80::1%lo0|ff0\d::\d+)\s+(\S+)/i;
  const local=line=>{const host=localLine.exec(line)?.[1].toLowerCase();return !!host && (ignoredHosts.has(host) || !host.includes('.'));};
  function readLink(body,url) {
    const head=body.slice(0,4000);
    if(/<(?:html|!doctype|head|body)\b/i.test(head)) throw Error('This link opens a web page, not a list. Use the link to the raw text file');
    const lines=body.split(/\r?\n/);
    const content=lines.map(l=>l.trim()).filter(l=>l && !/^[!#]/.test(l) && !/^\[adblock/i.test(l) && !local(l));
    const title=(/^[!#]\s*Title:\s*(.+)$/im.exec(head)?.[1]||'').replace(/[\x00-\x1f]/g,'').trim().slice(0,80) ||
      (()=>{const u=new URL(url);return (u.hostname+u.pathname).replace(/\/+$/,'').slice(-80);})();
    if(/^\[adblock/i.test(head.trimStart())) return {title,body};
    const hosts=content.filter(l=>hostLine.test(l)).length;
    const plain=content.length>0 && hosts>=content.length*0.9;
    if(!plain && !/^!\s*(?:Title|Homepage|Expires|Version):/im.test(head))
      throw Error('This link doesn’t look like a filter list. Fari Guard reads Adblock-style lists, hosts files and domain lists');
    if(!hosts) return {title,body};
    const out=/^!\s*Title:/im.test(head)?[]:['! Title: '+title];
    for(const line of lines) {
      const s=line.trim(), host=/^[!#]/.test(s)?undefined:hostLine.exec(s)?.[1].toLowerCase();
      if(host) {if(!ignoredHosts.has(host)) out.push('||'+host+'^');}
      // In a plain list, other lines count only when they are clearly filters.
      else if(!local(s) && (!plain || /^(?:!|\|\||@@)|#@?#/.test(s))) out.push(s);
    }
    return {title,body:out.join('\n')+'\n'};
  }
  async function download(name,saved) {
    if(saved && linked(saved,name)) return readLink((await readText(saved.links[name].url,8000000,true)).body,saved.links[name].url).body;
    if(!Object.hasOwn(catalog,name)) throw Error('Unknown list');
    const {body,total}=await readText(catalog[name].url,8000000);
    const header=body.slice(0,2000);
    // The first lines must name the expected list exactly.
    const expected=name==='Cookies' ? /^! Title: EasyList Cookie List\s*$/im.test(header) && /^! Homepage: https:\/\/easylist\.to\/?\s*$/m.test(header) :
      titled(name,header);
    if(!expected || total<(name==='Georgian'?2000:15000) || /<html\b/i.test(header)) throw Error('Unexpected list format for '+name);
    return body;
  }
  function sources(saved) {
    const input={};
    if(saved.custom) input.Personal=saved.custom;
    // Fari List comes right after My filters.
    const names=active(saved);
    for(const n of [...names.filter(n=>n==='Georgian'),...names.filter(n=>n!=='Georgian')]) input[n]=current(saved,n);
    return input;
  }
  function build(saved) {
    return compiler(sources(saved));
  }
  // An older build may have stored syntax that is no longer accepted.
  // Keep the source text for repair, and isolate errors only during startup.
  function restore(saved) {
    const input=sources(saved);
    try {return compiler(input);}
    catch {
      const active={},failures={};
      let index=compiler({});
      for(const [name,body] of Object.entries(input)) {
        try {
          const candidate=compiler({...active,[name]:body});
          active[name]=body;
          index=candidate;
        } catch(error) {failures[name]=error.message;}
      }
      index.failures=failures;
      return index;
    }
  }
  // What the worker needs to know about the lists in use, so that waking up
  // doesn't mean reading their text: which are on, a fingerprint of each,
  // whether it is the packaged copy, and its $badfilter lines. My filters is
  // left out, because its text is always at hand. describe(body) returns the
  // fingerprint and the $badfilter lines.
  function facts(saved,describe) {
    const builtIn={};
    for(const name of Object.keys(bundled)) {
      if(!packaged[name]) continue;
      const text=current(saved,name);
      builtIn[name]={version:String(version(packaged[name])),inUse:!!text && text===packaged[name]};
    }
    const {Personal,...input}=sources(saved);
    return {enabled:active(saved),builtIn,scams:scams(saved),used:Object.entries(input).map(([name,body])=>
      [name,{...describe(body),packaged:body===packaged[name]}])};
  }
  function report(saved,index,{enabled,builtIn}) {
    return {custom:saved.custom,enabled,builtIn,
      available:Object.keys(catalog),stats:index.stats,dates:saved.dates,failures:index.failures||{},
      links:Object.entries(saved.links||{}).map(([name,l])=>({name,label:l.title,url:l.url})),
      catalog:Object.entries(catalog).map(([name,c])=>({name,group:c.group,label:c.label,home:c.home}))};
  }
  function checkPersonal(custom) {
    if(typeof custom!=='string' || custom.length>200000) throw Error('Personal filters exceed 200,000 characters');
  }
  // Scam sites named by Fari List, as in ||fake-bank.example^$document. They get
  // the warning page while the list is on. Only this list may name them: other
  // lists use $document for ordinary ad servers.
  const scams=saved=>[...new Set([...(current(saved,'Georgian')||'').matchAll(/^\|\|([a-z\d-]+(?:\.[a-z\d-]+)+)\^\$document\s*$/gm)].map(m=>m[1]))].slice(0,5000);
  // The usable rules a download must hold. Fari List is short, and a list added
  // by link may be shorter still.
  const fewest=(saved,name)=>linked(saved,name)?1:name==='Georgian'?20:100;
  async function edit(saved,m,before) {
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates},off:{...saved.off},links:{...saved.links}};
    if(m.action==='addLink') {
      const url=linkAddress(m.url), links=Object.values(saved.links||{});
      if(links.some(l=>l.url===url)) throw Error('That list is already added');
      if(Object.values(catalog).some(c=>c.url===url)) throw Error('That list is in the catalog. Turn it on there');
      if(links.length>=MAX_LINKS) throw Error('Up to '+MAX_LINKS+' lists can be added by link. Remove one first');
      const {title,body}=readLink((await readText(url,8000000,true)).body,url);
      let n=1;
      while(Object.hasOwn(next.links,'Link'+n)) n++;
      m={...m,name:'Link'+n};
      next.links[m.name]={url,title};next.lists[m.name]=body;next.dates[m.name]=Date.now();
    } else if(m.action==='removeLink') {
      if(!linked(saved,m.name)) throw Error('Unknown list');
      delete next.links[m.name];delete next.lists[m.name];delete next.dates[m.name];
    } else if(m.action==='rules') {
      checkPersonal(m.custom);
      next.custom=m.custom;
    } else {
      if(!known(saved,m.name) || (linked(saved,m.name) && m.action!=='fetchList')) throw Error('Unknown list');
      if(m.action==='drop') {
        delete next.lists[m.name];delete next.dates[m.name];
        if(Object.hasOwn(bundled,m.name)) next.off[m.name]=true;
      } else if(m.action==='enable') {
        // Turns a built-in list back on from the packaged copy, offline.
        if(!Object.hasOwn(bundled,m.name) || !packaged[m.name]) throw Error('No built-in copy of '+m.name);
        delete next.off[m.name];
      } else {
        const body=await download(m.name,saved), previous=current(saved,m.name);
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
    if(m.action==='rules') delete failures.Personal;
    else delete failures[m.name];
    const input=sources(next);
    for(const name of Object.keys(failures)) delete input[name];
    const index=compiler(input);
    index.failures=failures;
    if(m.action==='fetchList' || m.action==='addLink') {
      const s=index.stats[m.name], least=fewest(next,m.name);
      if(!s || s.network+s.cosmetic+s.duplicates<least) throw Error(least>1?'Too few usable rules':'Fari Guard found no rules it can use in this list');
    }
    return m.action==='addLink'?{index,next,name:m.name}:{index,next};
  }
  // Daily checks and Update all: download every list that is on, then
  // compile once. A list that fails keeps its previous text, and one bad
  // list never stops the others from updating.
  async function refresh(saved,previous,get=name=>download(name,saved),stop=()=>false) {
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
    const build=()=>{const input=sources(next);for(const name of Object.keys(failures)) delete input[name];return compiler(input);};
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
    const weak=fresh.filter(name=>{const s=index.stats[name];return !s || s.network+s.cosmetic+s.duplicates<fewest(next,name);});
    for(const name of weak) {errors[name]='Too few usable rules';restoreList(name);}
    if(weak.length) index=build();
    index.failures=failures;
    const updated=fresh.filter(n=>!weak.includes(n));
    return {index,next,errors,updated};
  }
  return {build,restore,facts,about,checkPersonal,report,edit,refresh,readBase,install,active,readMalware,downloadMalware,upgrade,
    sources,current,useCompiler,followRedirects,readLink,linkAddress,bundled:Object.freeze({...bundled}),MAX_LINKS};
})();
if(typeof module!=='undefined') module.exports=Feeds;
