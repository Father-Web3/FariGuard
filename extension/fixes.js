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
  const drop=async job=>{for(const r of await job) await r.unregister();};
  // Never holds a page back for long, whatever Firefox is busy with.
  const soon=job=>Promise.race([job,new Promise(done=>setTimeout(done,1000))]);
  return {
    // Before a page of this site loads. scripts: what Filters.scripts() gave.
    // Returns a promise when the page has to wait for something.
    before(id,host,method,scripts) {
      const last=loads.get(id);
      loads.set(id,{host,method,done:last?.done||new Set()});
      const needed=scripts && (scripts.site.length || scripts.page.length) && !host.includes(':');
      if(!needed) return clearing && soon(clearing);
      if(!sites.has(host)) {
        if(sites.size>=MOST) {
          const [oldest,job]=sites.entries().next().value;
          sites.delete(oldest);drop(job).catch(()=>{});
        }
        const job=(clearing||Promise.resolve()).then(()=>register(host,scripts)).catch(e=>{console.warn('Page fixes not started',e.message);return [];});
        sites.set(host,job);
      }
      return soon(sites.get(host));
    },
    // After any change to settings or lists.
    clear() {
      if(!sites.size) return;
      const jobs=[...sites.values()];sites.clear();
      const mine=clearing=Promise.allSettled([clearing,...jobs.map(drop)]).then(()=>{if(clearing===mine) clearing=null;});
    },
    // A cookie was set that the site reads on its server. Loads the page again,
    // once for each site and tab, and never one that a form was sent to.
    again(id,host,scripts) {
      const load=loads.get(id);
      if(load?.host!==host || load.method!=='GET' || load.done.has(host) || !scripts?.site.some(([kind,,,how])=>kind==='cookie' && how.reload)) return;
      load.done.add(host);api.tabs.reload(id).catch(()=>{});
    },
    gone:id=>loads.delete(id)
  };
};
if(typeof module!=='undefined') module.exports=Fixes;
