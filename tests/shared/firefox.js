/* Runs the shared cases inside Firefox, with the engine and parser it loaded.
 * tests/firefox.py adds this to a disposable copy of the extension, after the
 * background scripts. Resolves to what differed, or an empty list. */
'use strict';
async function sharedCases({groups}) {
  for(let i=0;i<200 && !FilterSyntax.ready;i++) await new Promise(done=>setTimeout(done,50));
  const named={'{malware}':'malware-site.test','{easylist}':'bundled-ad.test'}, fill=text=>text.replace(/\{\w+\}/g,name=>named[name]);
  const lists={EasyList:'||bundled-ad.test^',EasyPrivacy:'||googletagmanager.com^'}, wrong=[];
  let count=0;
  const party=host=>FilterSyntax.entity(host)?FilterSyntax.registrable(host):host.split('.').slice(-2).join('.');
  for(const {name,filters=[],settings={},off=[],requests} of groups) {
    const config={...structuredClone(Engine.defaults),...settings};
    const profile=site=>config.sites[site]?.mode?config.sites[site]:config.families[FilterSyntax.registrable(site)];
    const personal=filters.map(fill).join('\n');
    const index=Filters.compile({Personal:personal,...Object.fromEntries(Object.entries(lists).filter(([list])=>!off.includes(list)))});
    const decide=Engine.compile(config,new Set(),index,profile,new Set(['malware-site.test']),[],Engine.exceptions(personal));
    for(const {url:address,type,page='https://news.test/',frame,method='GET',classified,expect} of requests) {
      const url=fill(address), host=Engine.host(url), site=type==='main_frame'?host:Engine.host(page);
      const thirdParty=type!=='main_frame' && [page,frame].some(u=>u && party(Engine.host(u))!==party(host));
      const r=decide({url,type,method,thirdParty,urlClassification:{thirdParty:classified||[]}},site,profile(site)?.mode||config.mode,host);
      const got=r?.warn?'warn':r?.cancel?'block':!r?'allow':type==='main_frame'?'clean':'replace', want=expect.firefox??expect;
      count++;
      if(got!==want) wrong.push(name+': '+type+' '+url+' gave '+got+', not '+want);
    }
  }
  return {count,wrong};
}
