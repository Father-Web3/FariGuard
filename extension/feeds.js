/* Fari Guard • GPL-3.0. Only these fixed sources can supply additional filters. */
'use strict';
const Feeds=(()=>{
  const source='https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt';
  const registry='https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters/';
  const catalog={
    EasyList:'https://easylist.to/easylist/easylist.txt',
    EasyPrivacy:'https://easylist.to/easylist/easyprivacy.txt',
    Turkish:registry+'filter_13_Turkish/filter.txt',
    Russian:registry+'filter_1_Russian/filter.txt',
    // EasyList's cookie-banner list, off until enabled. Hosted by its author.
    Cookies:'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt'
  };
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
  // 0.3.7 turns the Georgian filters on by default. Settings saved by an
  // earlier version get them on once; after that the person's choice stays.
  function upgrade(saved) {
    if(saved.geDefault) return saved;
    return {...saved,ge:true,geDefault:true};
  }
  function install(texts) {
    if(typeof texts.Georgian==='string' && texts.Georgian.slice(0,600).includes('! Title: Fari Guard Georgian filters')) georgian=texts.Georgian;
    for(const [name,body] of Object.entries(texts))
      if(Object.hasOwn(bundled,name) && typeof body==='string' && body.slice(0,4000).includes('! Title: '+name)) packaged[name]=body;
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
    const {body,total}=await readText(catalog[name],8000000);
    const header=body.slice(0,2000);
    const expected=name==='Cookies' ? /^! Title: EasyList Cookie List\s*$/im.test(header) && /^! Homepage: https:\/\/easylist\.to\/?\s*$/m.test(header) :
      name.startsWith('Easy') ? header.includes('! Title: '+name) :
      /! Homepage: https:\/\/github.com\/AdguardTeam\/AdGuardFilters/i.test(header);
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
      available:Object.keys(catalog),stats:index.stats,dates:saved.dates,failures:index.failures||{}};
  }
  async function edit(saved,m,previous) {
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates},off:{...saved.off}};
    if(m.action==='rules') {
      if(typeof m.custom!=='string' || m.custom.length>200000) throw Error('Personal filters exceed 200,000 characters');
      next.custom=m.custom;next.ge=m.ge===true;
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
        if(previous && body.length<previous.length*0.6) throw Error('List shrank unexpectedly. Previous version retained.');
        if(packaged[m.name] && version(body) && version(body)<version(packaged[m.name])) throw Error('The built-in copy is newer. Kept it.');
        next.lists[m.name]=body;next.dates[m.name]=Date.now();delete next.off[m.name];
      }
    }
    // A repair must pass normal validation. Never drop the stored text of
    // an unrelated disabled list when updating another subscription.
    const failures={...previous?.failures};
    if(m.action==='rules') {
      delete failures.Personal;
      delete failures.Georgian;
    } else delete failures[m.name];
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
  return {build,restore,report,edit,readBase,install,active,readMalware,downloadMalware,upgrade};
})();
if(typeof module!=='undefined') module.exports=Feeds;
