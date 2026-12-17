/* Fari Guard • GPL-3.0 • Firefox-only, disabled by default. */
'use strict';
const Aliases=(()=>{
  const cache=new Map();
  function eligible(d,site,h) {
    if(d.incognito || d.tabId<0 || d.thirdParty!==false || !site || !h ||
       site===h || d.type==='main_frame' || !/^https?:\/\//.test(d.url) ||
       d.proxyInfo || !Engine.domain(h) || /(?:\.\d+|\.local|\.localhost|\.internal|\.onion|\.home\.arpa)$/.test(h)) return false;
    return true;
  }
  async function resolve(host) {
    const hit=cache.get(host);
    if(hit && hit.expiry>Date.now()) return hit.task;
    if(cache.size>=512) cache.delete(cache.keys().next().value);
    let timeout;
    const task=Promise.race([
      Promise.resolve().then(()=>browser.dns.resolve(host,['canonical_name'])),
      new Promise(done=>{timeout=setTimeout(done,180);})
    ]).then(r=>Engine.domain(r?.canonicalName||'')).catch(()=>'').finally(()=>clearTimeout(timeout));
    const entry={task,expiry:Date.now()+300000};
    cache.set(host,entry);
    const result=await task;
    if(!result) entry.expiry=Date.now()+30000;
    return result;
  }
  return {eligible,resolve,clear:()=>cache.clear()};
})();
if(typeof module!=='undefined') module.exports=Aliases;
