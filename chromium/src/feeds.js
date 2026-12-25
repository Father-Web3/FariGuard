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
  // A date more than a day ahead of the clock is a mistake and counts as none:
  // such a copy may be used, but it never holds back a later one. Only when the
  // clock is behind even the earliest date in this package is the clock wrong,
  // and dates count as they are. The earliest, so that one packaged list with
  // such a mistake can't make the clock look wrong.
  const DAY=86400000;
  let shipped=[];
  function sound(date,known=shipped) {
    const now=Date.now(), first=Math.min(...known.filter(d=>d>0));
    return date<=stamp(now+DAY) || Number.isFinite(first) && stamp(now)<first ? date : 0;
  }
  function older(body,before) {
    if(!before) return false;
    const a=sound(issued(body)), b=sound(issued(before));
    return a>0 && b>0 && a<b;
  }
  // A copy that is older or much shorter than the one in use is refused at
  // first: a mirror may be behind, or a download half empty. When the publisher
  // still serves such a copy about a day later, that is the list now. refused:
  // since when, for each list. The caller keeps it.
  const PATIENCE=20*3600000;
  function insists(refused,name) {
    const now=Date.now(), since=refused[name];
    if(!(since<=now)) refused[name]=now;
    return now-refused[name]>=PATIENCE;
  }
  // What is odd about a download, if anything. A built-in list that was once
  // far too long is measured by its packaged copy. A packaged copy newer than
  // the one in use was given up on purpose, and doesn't count.
  function doubt(body,name,previous) {
    const pack=packaged[name];
    if(previous && body.length<Math.min(previous.length,pack?.length??Infinity)*0.6) return 'short';
    return older(body,previous) || !older(previous||'',pack) && older(body,pack)?'older':'';
  }
  // The same for the domain list and the malware list, whose versions read
  // 2026.1222.0743.41 and 2026-12-22T07:43:41Z. known: the packaged versions
  // of both.
  const moment=v=>Number(String(v||'').replace(/\D/g,'').slice(0,14).padEnd(14,'0'));
  const minutes=v=>Math.floor(moment(v)/100);
  const soundVersion=(v,known)=>sound(minutes(v),known.map(minutes))?moment(v):0;
  function takes(name,next,inUse,known,refused) {
    const a=soundVersion(next,known), b=soundVersion(inUse,known);
    if(a && b && a<b && !insists(refused,name)) return false;
    delete refused[name];
    return true;
  }
  // The moment in a version of either kind, in milliseconds. 0 without one.
  const published=v=>{
    const s=String(v||'').replace(/\D/g,'').slice(0,12).padEnd(12,'0');
    return +s?Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8),+s.slice(8,10),+s.slice(10)):0;
  };
  // Whether a saved copy stays in use next to the packaged one. over: what
  // surpassed() gave for the package it was saved over, which so never comes back.
  const surpassed=soundVersion;
  function keeps(stored,pack,over,known) {
    const p=soundVersion(pack,known);
    return over!==undefined && p<=over || soundVersion(stored,known)>p;
  }
  // Until 0.6.0 the Georgian filters had a switch of their own (ge). It is a
  // built-in list like EasyList now. Someone who turned it off keeps it off.
  // Settings from before 0.3.7, where it was off by default, get it on once.
  function upgrade(saved) {
    if(!('ge' in saved) && !('geDefault' in saved)) return saved;
    const {ge,geDefault,...rest}=saved;
    return ge===false && geDefault?{...rest,off:{...rest.off,Georgian:true}}:rest;
  }
  // Saved lists as they were read. A part that is damaged is left out, and
  // everything else stays in use. A list added by link that lost its entry keeps
  // protecting, under the title in its text. custom: My filters as the record of
  // the lists in use has it, for when the saved text is the damaged part.
  const plain=x=>!!x && typeof x==='object' && !Array.isArray(x);
  const only=(map,fits)=>Object.fromEntries(Object.entries(plain(map)?map:{}).filter(([,x])=>fits(x)));
  const numbers=map=>only(map,Number.isFinite);
  function tidy(saved,custom) {
    const text=x=>typeof x==='string' && !!x;
    if(!plain(saved)) return text(custom)?tidy({},custom):undefined;
    const lists=only(saved.lists,text), before=plain(saved.links)?saved.links:{}, links={};
    for(const name of new Set([...Object.keys(before),...Object.keys(lists)])) {
      const l=before[name], url=text(l?.url)?l.url:'';
      if(/^Link\d{1,4}$/.test(name) && (url || lists[name])) links[name]={url,title:text(l?.title)?l.title:
        /^[!#]\s*Title:\s*(.+)$/im.exec((lists[name]||'').slice(0,4000))?.[1].trim().slice(0,80) || url.replace('https://','').slice(-80) || name};
    }
    return {...saved,lists,links,custom:typeof saved.custom==='string'?saved.custom:text(custom)?custom:'',
      dates:numbers(saved.dates),off:only(saved.off,x=>x===true),...('over' in saved?{over:numbers(saved.over)}:{})};
  }
  function install(texts) {
    for(const [name,body] of Object.entries(texts))
      if(Object.hasOwn(bundled,name) && typeof body==='string' && titled(name,body.slice(0,4000))) packaged[name]=body;
    shipped=Object.values(packaged).map(version);
  }
  // The text in use for a list, or undefined when it is off.
  function current(saved,name) {
    const stored=saved.lists[name], pack=Object.hasOwn(bundled,name) && !saved.off?.[name] ? packaged[name] : undefined;
    if(!stored || !pack) return stored || pack;
    // saved.over: the packaged version a download was saved over. Only a newer
    // package can replace that download.
    const p=sound(version(pack)), over=saved.over?.[name], v=version(stored);
    if(over!==undefined && p<=over) return stored;
    return p>(sound(v) || (v && over!==undefined?0:stamp(saved.dates?.[name]))) ? pack : stored;
  }
  // Lists added by link are named Link1, Link2 and so on. Their address and
  // title live in saved.links, their text in saved.lists like any download.
  const MAX_LINKS=10;
  const linked=(saved,name)=>/^Link\d{1,4}$/.test(name) && Object.hasOwn(saved.links||{},name);
  const inCatalog=url=>Object.values(catalog).some(c=>c.url===url);
  const known=(saved,name)=>Object.hasOwn(catalog,name) || linked(saved,name);
  // The copy in use, to keep when another takes its place. date: when it was
  // downloaded, or made for this package. version: its own, if it names one.
  const copyOf=(saved,name)=>{
    const text=current(saved,name), v=version(text||'');
    return {text,date:text===packaged[name]?published(String(v).slice(0,name==='Georgian'?8:12)):saved.dates?.[name]||0,...(v?{version:String(v)}:{})};
  };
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
  // An error marked download is worth another try soon.
  const readText=(...args)=>readBody(...args).catch(e=>{e.download=true;throw e;});
  // The browser's own words for a failed download are technical and in English.
  const failed=(e,text)=>{throw Error(e.name==='TimeoutError'?'The list’s site took too long to answer. Try again later':text);};
  async function readBody(url,limit,follow=false) {
    const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',
      redirect:follow && redirects?'follow':'error',cache:'no-store',signal:AbortSignal.timeout(30000)}).catch(e=>failed(e,'Couldn’t reach the list’s site. Check your connection and try again'));
    if(follow && r.url && !/^https:\/\//i.test(r.url)) throw Error('The link redirected away from HTTPS');
    if(follow && r.url && localAddress(r.url) && !localAddress(url)) throw Error('The link redirected to a private or local address');
    if(!r.ok || !r.body || Number(r.headers.get('content-length'))>limit) throw Error('List download failed');
    const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
    const unreadable=e=>failed(e,'The download was damaged, or it isn’t text');
    const text=(...part)=>{try {return decoder.decode(...part);} catch(e) {return unreadable(e);}};
    let total=0,body='';
    try {
      for(;;) {
        const {done,value}=await reader.read().catch(unreadable);
        if(done) break;
        total+=value.byteLength;
        if(total>limit) throw Error('List exceeds '+(limit/1000000)+' MB');
        body+=text(value,{stream:true});
      }
      body+=text();
    } finally {await reader.cancel().catch(()=>{});}
    return {body,total};
  }
  // Known malware hosts from abuse.ch URLhaus, published by malware-filter.
  // One host per line: domain names and IPv4 addresses.
  const malwareUrl='https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt';
  const ipv4=/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
  const domainOf=typeof Engine!=='undefined'?Engine.domain:require('./engine.js').domain;
  // Sites with so many visitors that a line for the whole of one is a mistake.
  // Neither Fari List nor the malware list can put the warning page on them, or
  // on a public suffix such as com.ge. A line for one address below them, such
  // as fake.sites.google.com, still counts. The same in both builds.
  // The last two rows are where people sign in to them, when that is an address
  // of its own.
  const wellKnown=['google.com','google.ge','youtube.com','facebook.com','instagram.com','whatsapp.com','x.com','tiktok.com','linkedin.com',
    'microsoft.com','live.com','apple.com','icloud.com','amazon.com','paypal.com','yahoo.com','wikipedia.org','github.com','mozilla.org','telegram.org',
    'gov.ge','gpost.ge','bankofgeorgia.ge','tbcbank.ge','libertybank.ge',
    'accounts.google.com','accounts.youtube.com','login.live.com','login.microsoftonline.com','account.apple.com','appleid.apple.com','idmsa.apple.com',
    'login.yahoo.com','web.whatsapp.com','web.telegram.org','ibank.bog.ge','account.bog.ge','tbconline.ge'];
  const suffixed=h=>typeof FilterSyntax!=='undefined' && (FilterSyntax.known(h) ||
    FilterSyntax.known('*.'+h.slice(h.indexOf('.')+1)) && !FilterSyntax.known('!'+h));
  // www. and m. are the same site.
  const tooBroad=h=>suffixed(h) || wellKnown.some(k=>k===h.replace(/^(?:www|m)\./,'') || k.endsWith('.'+h));
  function readMalware(text) {
    const head=String(text).slice(0,2000);
    const updated=/^# Updated:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\s*$/m.exec(head)?.[1];
    if(!/^# Title: .*Malicious/m.test(head) || !/urlhaus/i.test(head) || !updated) throw Error('Unrecognized malware list');
    const set=new Set();let other=0;
    for(const raw of text.split(/\r?\n/)) {
      const line=raw.trim().toLowerCase();
      if(!line || line.startsWith('#')) continue;
      if(ipv4.test(line)) set.add(line);
      else if(!domainOf(line)) other++;
      else if(!tooBroad(line)) set.add(line);
    }
    if(set.size<100 || other>set.size*0.05) throw Error('Malware list looks incomplete');
    return {set,updated};
  }
  const downloadMalware=async()=>(await readText(malwareUrl,2000000,true)).body;
  async function readBase() {
    return (await readText(source,6000000,true)).body;
  }
  // This computer, a private network, or a name that only exists in one.
  function localHost(host) {
    host=String(host||'').replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase();
    if(host.includes(':')) {
      if(/^::1?$/.test(host) || /^f(?:[cd][0-9a-f]{2}|[ef][89a-f][0-9a-f]):/.test(host) && !host.startsWith('ff')) return true;
      // An IPv4 address inside an IPv6 one. URL writes it as two hex groups.
      const inner=/^(?:::(?:ffff:(?:0:)?)?|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
      if(!inner) return false;
      const [high,low]=inner.slice(1).map(x=>parseInt(x,16));
      host=[high>>8,high&255,low>>8,low&255].join('.');
    }
    if(!/^\d+(?:\.\d+){3}$/.test(host)) return !host.includes('.') || /\.(?:localhost|local|internal|home\.arpa)$/.test(host);
    const [a,b]=host.split('.').map(Number);
    return a===0 || a===10 || a===127 || a===169 && b===254 || a===192 && b===168 || a===172 && b>=16 && b<=31 || a===100 && b>=64 && b<=127;
  }
  const localAddress=href=>{try {return localHost(new URL(href).hostname);} catch {return true;}};
  // A link the person adds. HTTPS only, no sign-in details in the address. It
  // may be on their own network, but no other site can redirect into it.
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
    if(saved && linked(saved,name)) linkAddress(saved.links[name].url);
    if(saved && linked(saved,name)) return readLink((await readText(saved.links[name].url,8000000,true)).body,saved.links[name].url).body;
    if(!Object.hasOwn(catalog,name)) throw Error('That list is no longer in Fari Guard');
    const {body,total}=await readText(catalog[name].url,8000000,true);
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
  // lists use $document for ordinary ad servers. Never a site of the Georgian
  // government, and at most 1,000.
  const scams=saved=>[...new Set([...(current(saved,'Georgian')||'').matchAll(/^\|\|([a-z\d-]+(?:\.[a-z\d-]+)+)\^\$document\s*$/gm)].map(m=>m[1]))]
    .filter(h=>!tooBroad(h) && !h.endsWith('.gov.ge')).slice(0,1000);
  // The usable rules a download must hold. Fari List is short, and a list added
  // by link may be shorter still.
  const fewest=(saved,name)=>linked(saved,name)?1:name==='Georgian'?20:100;
  function enough(s,saved,name) {
    const least=fewest(saved,name);
    if(!s || s.network+s.cosmetic+s.duplicates<least) throw Error(least>1?'Too few usable rules':'Fari Guard found no rules it can use in this list');
  }
  function freeLink({links}) {
    let n=1;
    while(Object.hasOwn(links,'Link'+n)) n++;
    return 'Link'+n;
  }
  // Puts a download in place of the copy in use.
  function put(next,name,body) {
    next.lists[name]=body;next.dates[name]=Date.now();
    if(packaged[name]) next.over={...next.over,[name]:sound(version(packaged[name]))};
  }
  // left: the copies the person went back from. They aren't taken again.
  // replaced: the copies that were in use before, by name.
  async function edit(saved,m,before,refused={},left={}) {
    let replaced={};
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates},off:{...saved.off},links:{...saved.links}};
    if(m.action==='addLink') {
      const url=linkAddress(m.url), links=Object.values(saved.links||{});
      if(links.some(l=>l.url===url)) throw Error('That list is already added');
      if(inCatalog(url)) throw Error('That list is in the catalog. Turn it on there');
      if(links.length>=MAX_LINKS) throw Error('Up to '+MAX_LINKS+' lists can be added by link. Remove one first');
      const {title,body}=readLink((await readText(url,8000000,true)).body,url);
      m={...m,name:freeLink(next)};
      next.links[m.name]={url,title};next.lists[m.name]=body;next.dates[m.name]=Date.now();
    } else if(m.action==='removeLink') {
      if(!linked(saved,m.name)) throw Error('That list is no longer in Fari Guard');
      delete next.links[m.name];delete next.lists[m.name];delete next.dates[m.name];delete refused[m.name];
    } else if(m.action==='rules') {
      checkPersonal(m.custom);
      next.custom=m.custom;
    } else {
      if(!known(saved,m.name) || linked(saved,m.name) && !['fetchList','goBack'].includes(m.action)) throw Error('That list is no longer in Fari Guard');
      if(m.action==='drop') {
        delete next.lists[m.name];delete next.dates[m.name];delete refused[m.name];
        if(next.over) {next.over={...next.over};delete next.over[m.name];}
        if(Object.hasOwn(bundled,m.name)) next.off[m.name]=true;
      } else if(m.action==='enable') {
        // Turns a built-in list back on from the packaged copy, offline.
        if(!Object.hasOwn(bundled,m.name) || !packaged[m.name]) throw Error('No built-in copy of '+m.name);
        delete next.off[m.name];
      } else if(m.action==='goBack') {
        replaced={[m.name]:copyOf(saved,m.name)};
        if(!replaced[m.name].text || !m.copy?.text) throw Error('There is no earlier copy of this list');
        put(next,m.name,m.copy.text);next.dates[m.name]=m.copy.date;
        // The packaged copy needs no second one in storage.
        if(m.copy.text===packaged[m.name]) for(const map of [next.lists,next.dates,next.over]) delete map[m.name];
      } else {
        const body=await download(m.name,saved), previous=current(saved,m.name);
        if(body===left[m.name]) throw Error('The publisher still has the copy you went back from');
        // Identical to the copy in use: nothing to save or rebuild.
        const odd=body===previous?'':doubt(body,m.name,previous);
        if(odd && !insists(refused,m.name)) {
          if(odd==='short') throw Error('List shrank unexpectedly. Previous version retained.');
          throw Error('The copy in use is newer. Kept it.');
        }
        delete refused[m.name];
        if(body===previous && !before?.failures?.[m.name]) return {index:before,next:saved,unchanged:true};
        if(previous && previous!==body && !before?.failures?.[m.name]) replaced={[m.name]:copyOf(saved,m.name)};
        put(next,m.name,body);delete next.off[m.name];
      }
    }
    // A repair must pass normal validation. Never drop the stored text of
    // an unrelated disabled list when updating another subscription.
    const failures={...before?.failures};
    if(m.action==='rules') delete failures.Personal;
    else delete failures[m.name];
    const input=sources(next);
    for(const name of Object.keys(failures)) delete input[name];
    const index=Filters.compile(input);
    index.failures=failures;
    if(m.action==='fetchList' || m.action==='addLink') {
      enough(index.stats[m.name],next,m.name);
    }
    return {index,next,replaced,...(m.action==='addLink'?{name:m.name}:{})};
  }
  // A settings file: My filters, which lists are on and the ones added by link.
  // file is what Backup.read() gave. What isn't here yet is downloaded first, a
  // few at a time. A list that can't be downloaded or used stays off, or keeps
  // its link, and is named in errors. gone: the lists that are off now.
  async function adopt(saved,file,before,refused={}) {
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates},off:{...saved.off},links:{...saved.links},...(saved.over?{over:{...saved.over}}:{})};
    const failures={...before?.failures}, errors={}, gone=[], missing=[], bodies=new Map();
    const forget=name=>{
      for(const map of [next.lists,next.dates,next.over||{},refused,failures]) delete map[name];
      gone.push(name);
    };
    if(file.custom!==undefined) {next.custom=file.custom;delete failures.Personal;}
    if(file.lists) for(const name of Object.keys(catalog)) {
      if(!file.lists.includes(name)) {
        if(!current(next,name)) continue;
        forget(name);
        if(Object.hasOwn(bundled,name)) next.off[name]=true;
      } else if(!current(next,name)) {
        delete next.off[name];
        if(!packaged[name]) missing.push(name);
      }
    }
    if(file.links) {
      const wanted=new Set(file.links.map(l=>l.url));
      for(const [name,l] of Object.entries(next.links)) if(!wanted.has(l.url)) {delete next.links[name];forget(name);}
      const had=new Map(Object.entries(next.links).map(([name,l])=>[l.url,name]));
      for(const {url,title} of file.links) {
        const name=had.get(url)||freeLink(next);
        if(!had.has(url)) next.links[name]={url,title};
        if(!next.lists[name]) missing.push(name);
      }
    }
    const left=[...missing];
    const work=async()=>{
      for(let name;name=left.shift();) try {
        const body=await download(name,next);
        enough(Filters.compile({[name]:body}).stats[name],next,name);
        bodies.set(name,body);
      } catch(e) {errors[name]=e.message;}
    };
    await Promise.all([1,2,3,4].map(work));
    // In the order of the file, not in the order they came in.
    for(const name of missing) if(bodies.has(name)) put(next,name,bodies.get(name));
    const input=sources(next);
    for(const name of Object.keys(failures)) delete input[name];
    const index=Filters.compile(input);
    index.failures=failures;
    return {index,next,errors,gone};
  }
  // Daily checks and Update all: download every list that is on, then
  // compile once. A list that fails keeps its previous text, and one bad
  // list never stops the others from updating.
  // only: just these. failed: the lists that couldn't be downloaded.
  async function refresh(saved,previous,get=name=>download(name,saved),stop=()=>false,{refused={},only,left={}}={}) {
    const errors={}, failed=[], downloads=new Map();
    for(const name of active(saved)) {
      if(only && !only.includes(name)) continue;
      // A scheduled check stops before the next request once daily checks
      // are turned off. Update all has no such stop.
      if(stop()) break;
      try {
        const body=await get(name), before=current(saved,name);
        if(body===left[name]) continue;
        const odd=body===before?'':doubt(body,name,before);
        if(odd && !insists(refused,name)) {
          if(odd==='short') throw Error('List shrank unexpectedly');
          continue;
        }
        delete refused[name];
        if(body!==before) downloads.set(name,body);
      } catch(error) {errors[name]=error.message;if(error.download) failed.push(name);}
    }
    // Nothing new: keep the filters in use and skip compiling.
    if(!downloads.size) return {index:previous,next:saved,errors,failed,updated:[]};
    const failures={...previous?.failures};
    for(const name of downloads.keys()) delete failures[name];
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates}};
    const apply=name=>put(next,name,downloads.get(name));
    const restoreList=name=>{
      if(next.over) {next.over={...next.over,[name]:saved.over?.[name]};if(next.over[name]===undefined) delete next.over[name];}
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
    const weak=fresh.filter(name=>{const s=index.stats[name];return !s || s.network+s.cosmetic+s.duplicates<fewest(next,name);});
    for(const name of weak) {errors[name]='Too few usable rules';restoreList(name);}
    if(weak.length) index=build();
    index.failures=failures;
    const updated=fresh.filter(n=>!weak.includes(n));
    return {index,next,errors,failed,updated,replaced:Object.fromEntries(updated.filter(n=>!previous?.failures?.[n]).map(n=>[n,copyOf(saved,n)]))};
  }
  // One earlier copy of each list, the one its last update replaced. The texts
  // are big and seldom needed, so each has a key of its own in storage. checks
  // holds which there are (earlier). undo: the person went back, and this is the
  // copy they left.
  const copyKey=name=>'earlier:'+name;
  const copies=map=>Object.fromEntries(Object.entries(plain(map)?map:{}).filter(([,x])=>Number.isFinite(x?.date))
    .map(([name,{date,undo,version}])=>[name,{date,...(undo===true?{undo}:{}),...(typeof version==='string'?{version}:{})}]));
  // The copy someone left is the newer one (undo) until a newer Fari Guard brings
  // one that is newer still. Then it is an earlier copy like any other. inUse: the
  // versions of the built-in copies in use.
  function overtaken(earlier,inUse) {
    for(const [name,copy] of Object.entries(earlier)) if(copy.undo && copy.version && moment(inUse[name])>moment(copy.version)) delete copy.undo;
  }
  const inUse=({builtIn}={},domains)=>({...domains,...Object.fromEntries(Object.entries(builtIn||{}).filter(([,x])=>x.inUse).map(([name,x])=>[name,x.version]))});
  // What is kept about the lists (checks), without this one.
  const without=(checks,name)=>Object.fromEntries(Object.entries(checks).map(([k,{[name]:gone,...rest}])=>[k,rest]));
  // Saves a change with the copies it replaced: write(extra) saves both in one
  // call. If that fails, there may be no room for the copies, and the change is
  // saved without them. Firefox often calls a full storage an unexpected error.
  // gone: lists that are off now, whose copies go too.
  async function keep(db,checks,write,replaced={},{gone=[],undo}={}) {
    gone=gone.filter(n=>checks.earlier[n]);
    const names=Object.keys(replaced).filter(n=>typeof replaced[n].text==='string'), before={...checks.earlier}, texts={};
    if(!names.length && !gone.length) return write({});
    const back=()=>{for(const n of [...names,...gone]) {delete checks.earlier[n];if(before[n]) checks.earlier[n]=before[n];}};
    for(const n of gone) delete checks.earlier[n];
    for(const n of names) {
      const {text,...about}=replaced[n];
      texts[copyKey(n)]=text;checks.earlier[n]={...about,...(undo?{undo}:{})};
    }
    const old=[...names,...gone].filter(n=>before[n]).map(copyKey);
    try {await write({...texts,checks});if(gone.length) await db.remove(gone.map(copyKey)).catch(()=>{});return;}
    catch(e) {
      // Going back without a way forward again would lose the newer copy.
      if(undo!==undefined || !names.length) {back();throw e;}
      for(const n of names) delete checks.earlier[n];
      console.warn('Earlier copies of lists not saved',e.message);
    }
    try {await write({checks});}
    catch {
      // The copies from before make room for the lists themselves.
      if(old.length) await db.remove(old).catch(()=>{});
      try {await write({checks});} catch(e) {if(!old.length) back();throw e;}
    }
    await db.remove([...names,...gone].map(copyKey)).catch(()=>{});
  }
  return {copyKey,copies,overtaken,inUse,without,keep,published,names:Object.keys(catalog),inCatalog,adopt,build,restore,facts,about,checkPersonal,report,edit,refresh,readBase,install,active,readMalware,downloadMalware,upgrade,tidy,numbers,takes,keeps,surpassed,wellKnown,
    sources,current,followRedirects,readLink,linkAddress,bundled:Object.freeze({...bundled}),MAX_LINKS};
})();
if(typeof module!=='undefined') module.exports=Feeds;
