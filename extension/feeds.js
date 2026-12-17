/* Fari Guard • GPL-3.0. Only these fixed sources can supply additional filters. */
'use strict';
const Feeds=(()=>{
  const source='https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt';
  const registry='https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters/';
  const catalog={
    EasyList:'https://easylist.to/easylist/easylist.txt',
    EasyPrivacy:'https://easylist.to/easylist/easyprivacy.txt',
    Turkish:registry+'filter_13_Turkish/filter.txt',
    Russian:registry+'filter_1_Russian/filter.txt'
  };
  const georgian=[
    'ge##[aria-label="რეკლამა"]',
    'ge##[data-advertisement-id]',
    'ge##.reklama-banner',
    'ge##.sponsor-label:has-text(რეკლამა)',
    'ge##.ad-label:has-text(ფასიანი რეკლამა)',
    'ge##.reklamis-bloki',
    'ge##.reklama-block',
    'ge##.banner-reklama',
    'ge##.ad-place-holder',
    'ge##[id^="reklama_"]',
    'ge##[class^="reklama-"]',
    '/reklama/banners/*$image,domain=ge',
    '/reklama/ads.js$script,domain=ge',
    '/reklama/popup/*$popup,domain=ge'
  ].join('\n');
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
  async function readBase() {
    return (await readText(source,6000000)).body;
  }
  async function download(name) {
    if(!Object.hasOwn(catalog,name)) throw Error('Unknown list');
    const {body,total}=await readText(catalog[name],8000000);
    const header=body.slice(0,2000);
    const expected=name.startsWith('Easy') ? header.includes('! Title: '+name) :
      /! Homepage: https:\/\/github.com\/AdguardTeam\/AdGuardFilters/i.test(header);
    if(!expected || total<15000 || /<html\b/i.test(header)) throw Error('Unexpected list format for '+name);
    return body;
  }
  function sources(saved) {
    const input={};
    if(saved.custom) input.Personal=saved.custom;
    if(saved.ge) input.Georgian=georgian;
    for(const n of Object.keys(catalog)) if(saved.lists[n]) input[n]=saved.lists[n];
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
    return {custom:saved.custom,ge:saved.ge,enabled:Object.keys(saved.lists),
      available:Object.keys(catalog),stats:index.stats,dates:saved.dates,failures:index.failures||{}};
  }
  async function edit(saved,m,previous) {
    const next={...saved,lists:{...saved.lists},dates:{...saved.dates}};
    if(m.action==='rules') {
      if(typeof m.custom!=='string' || m.custom.length>200000) throw Error('Personal filters exceed 200,000 characters');
      next.custom=m.custom;next.ge=m.ge===true;
    } else {
      if(!Object.hasOwn(catalog,m.name)) throw Error('Unknown list');
      if(m.action==='drop') {
        delete next.lists[m.name];delete next.dates[m.name];
      } else {
        const body=await download(m.name);
        if(saved.lists[m.name] && body.length<saved.lists[m.name].length*0.6) throw Error('List shrank unexpectedly. Previous version retained.');
        next.lists[m.name]=body;next.dates[m.name]=Date.now();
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
  return {build,restore,report,edit,readBase};
})();
if(typeof module!=='undefined') module.exports=Feeds;
