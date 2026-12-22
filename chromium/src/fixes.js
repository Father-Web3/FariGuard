/* Fari Guard for Chromium • GPL-3.0 • Starts the functions of page-fixes.js.
 *
 * Chrome hands them to the page as soon as it reports that the page started,
 * a few milliseconds later. That is before any script the page loads from a
 * file, but a script written into the top of the page itself can be first:
 * without another permission, only scripts without any values could be earlier.
 */
'use strict';
const Fixes=api=>{
  const loads=new Map(), ran=new Set();
  return {
    // The page's own request, to know how it was asked for.
    load(id,host,method) {loads.set(id,{host,method,done:loads.get(id)?.done||new Set()});},
    // scripts: what Filters.scripts() gave. docId keeps them out of any page
    // that has taken this one's place meanwhile.
    run(id,docId,host,scripts) {
      if(!scripts || !docId || ran.has(docId)) return;
      ran.add(docId);
      if(ran.size>300) ran.delete(ran.values().next().value);
      const start=(func,jobs,world)=>{
        if(jobs.length) api.scripting.executeScript({target:{tabId:id,documentIds:[docId]},world,injectImmediately:true,func,args:[host,jobs]}).catch(()=>{});
      };
      start(PageFixes.page,scripts.page,'MAIN');
      start(PageFixes.site,scripts.site,'ISOLATED');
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
