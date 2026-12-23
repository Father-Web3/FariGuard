/* Fari Guard • GPL-3.0 • Starts the functions of page-fixes.js in Firefox.
 *
 * They have to run before the page's own scripts, and also where the page's
 * Content-Security-Policy allows no inline script. So they are registered as
 * content scripts for just this site, while its request is held back, and
 * Firefox then runs them first. Sites without scriptlets wait for nothing.
 */
'use strict';
const Fixes=api=>{
  const MOST=30, sites=new Map(), loads=new Map();
  let clearing=null;
  // Values are data: JSON in plain ASCII, and only what scriptlets.js let through.
  const data=x=>JSON.stringify(x).replace(/[^\x20-\x7e]|</g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  function register(host,scripts) {
    const one=(fn,jobs,world)=>jobs.length?[api.contentScripts.register({matches:['*://'+host+'/*'],runAt:'document_start',allFrames:false,
      ...(world?{world}:{}),js:[{code:'('+fn+')('+data(host)+','+data(jobs)+');0'}]})]:[];
    return Promise.allSettled([...one(PageFixes.site,scripts.site),...one(PageFixes.page,scripts.page,'MAIN')])
      .then(list=>list.map(r=>r.value).filter(Boolean));
  }
  const drop=async job=>{for(const r of await job) await r.unregister().catch(()=>{});};
  // Never holds a page back for long, whatever Firefox is busy with.
  const soon=job=>Promise.race([job,new Promise(done=>setTimeout(done,1000))]);
  // Whether a page of this site is on its way, from its request until it has been
  // read. What is registered for it stays that long, whatever changes meanwhile.
  const coming=host=>{for(const l of loads.values()) if(l.host===host && !l.over) return true;return false;};
  // old: registered before the last change.
  const release=host=>{
    const site=sites.get(host);
    if(site?.old && !coming(host)) {sites.delete(host);drop(site.job);}
  };
  const end=load=>{load.over=true;release(load.host);};
  return {
    // Before a page of this site loads. scripts: what Filters.scripts() gave.
    // Returns a promise when the page has to wait for something.
    before(id,host,method,scripts,request) {
      const last=loads.get(id);
      loads.set(id,{host,method,request,done:last?.done||new Set()});
      if(last) release(last.host);
      const needed=scripts && (scripts.site.length || scripts.page.length) && !host.includes(':');
      let site=sites.get(host), was;
      if(site?.old) {
        if(needed && JSON.stringify(site.scripts)===JSON.stringify(scripts)) site.old=false;
        else {was=site.job;site=undefined;sites.delete(host);}
      }
      if(!needed) return was?soon(drop(was)):clearing && soon(clearing);
      if(!site) {
        for(const [other,{job}] of sites) {
          if(sites.size<MOST) break;
          if(!coming(other)) {sites.delete(other);drop(job);}
        }
        // The new one first, so another page of this site never finds nothing.
        const job=(clearing||Promise.resolve()).then(()=>register(host,scripts)).then(async list=>{if(was) await drop(was);return list;})
          .catch(e=>{console.warn('Page fixes not started',e.message);return [];});
        sites.set(host,site={job,scripts});
      }
      return soon(site.job);
    },
    // The page is there. Its scripts may still be to come.
    shown(id,host) {const load=loads.get(id);if(load?.host===host) load.shown=true;},
    // It has been read, or its request failed.
    read(id) {const load=loads.get(id);if(load?.shown && !load.over) end(load);},
    failed(id,request) {const load=loads.get(id);if(load && load.request===request) end(load);},
    // After any change to settings or lists.
    clear() {
      const jobs=[];
      for(const [host,site] of sites) if(coming(host)) site.old=true; else {sites.delete(host);jobs.push(site.job);}
      if(!jobs.length) return;
      const mine=clearing=Promise.allSettled([clearing,...jobs.map(drop)]).then(()=>{if(clearing===mine) clearing=null;});
    },
    // A cookie was set that the site reads on its server. Loads the page again,
    // once for each site and tab, and never one that a form was sent to.
    again(id,host,scripts) {
      const load=loads.get(id);
      if(load?.host!==host || load.method!=='GET' || load.done.has(host) || !scripts?.site.some(([kind,,,how])=>kind==='cookie' && how.reload)) return;
      load.done.add(host);api.tabs.reload(id).catch(()=>{});
    },
    gone(id) {const load=loads.get(id);loads.delete(id);if(load) release(load.host);}
  };
};
if(typeof module!=='undefined') module.exports=Fixes;
