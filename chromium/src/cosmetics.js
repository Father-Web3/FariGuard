/* Fari Guard • local user-origin stylesheet generation */
'use strict';
const Cosmetics=(()=>{
  const adSelectors=[
    'ins.adsbygoogle','[data-ad-slot]','[data-ad-client]','[data-google-query-id]',
    '[id^="div-gpt-ad"]','[id^="google_ads_iframe"]','iframe[src*="doubleclick.net/"]',
    '.ad-banner','.advertisement','.advertisement-container','.ad-container','.ad-wrapper',
    '.ad-unit','.ad-slot','.ad-leaderboard','.ad-placeholder','aside[aria-label="Advertisement"]',
    'ytd-ad-slot-renderer','ytd-display-ad-renderer','ytd-promoted-sparkles-web-renderer'
  ];
  // Common effects use this table. Other declarations pass through the
  // same restricted layout parser here and in the background.
  const styles=new Map([
    ['invisible','visibility:hidden'],['clearBackground','background:none'],
    ['clearImage','background-image:none'],['resetMargin','margin-top:0'],
    ['resetPadding','padding-top:0'],['clearBottom','margin-bottom:0'],
    ['clearPaddingBottom','padding-bottom:0'],['clearPadding','padding:0'],
    ['autoMargin','margin-top:auto'],['zeroHeight','height:0'],
    ['autoHeight','height:auto'],['pixelHeight','height:1px'],
    ['clearMinHeight','min-height:0'],['autoMinHeight','min-height:auto'],
    ['transparent','background:transparent']
  ]);
  // One class or ID, as most are, is always valid. So these share rules, which
  // takes the browser less time and memory. One selector that it doesn't know
  // would take the others in its rule along, so the rest get a rule each.
  const plain=/^[.#][a-z_][\w-]*$/i, HIDE='{display:none!important}';
  function sheet(selectors) {
    const lines=[];let row=[];
    for(const s of selectors) {
      if(!plain.test(s)) lines.push(s+HIDE);
      else if(row.push(s)===500) {lines.push(row.join()+HIDE);row=[];}
    }
    if(row.length) lines.push(row.join()+HIDE);
    return lines.join('\n');
  }
  // Rules without a site condition become one stylesheet with the same text
  // on every site, built once per compiled filter set. Firefox caches
  // inserted CSS by its text, so pages sharing a process reuse the parse.
  const none=Object.freeze([]), shared=new WeakMap();
  function common(extra) {
    const list=extra.generic||none;
    let entry=shared.get(list);
    if(!entry) {
      const all=new Set([...adSelectors,...list]);
      entry={all,css:sheet([...all])};
      shared.set(list,entry);
    }
    // A site exception for one of these selectors needs its own copy.
    return {entry,shown:new Set((extra.show||[]).filter(s=>entry.all.has(s)))};
  }
  function generic(extra) {
    if(extra.skipGeneric) return '';
    const {entry,shown}=common(extra);
    return shown.size ? sheet([...entry.all].filter(s=>!shown.has(s))) : entry.css;
  }
  // The same for a frame, where a full copy costs too much. pick: a
  // stylesheet for the classes and IDs that are in the frame, those that hide and
  // those that a longer selector starts with. rest: the few other selectors.
  const start=/^[a-z]*([.#][a-z_][\w-]*)(?![\w\\-]|[^\x00-\x7f])/i;
  function light(extra) {
    if(extra.skipGeneric) return null;
    const {entry,shown}=common(extra);
    if(!entry.rest) {
      entry.rest=[];entry.longer=new Map();
      for(const s of entry.all) if(!plain.test(s)) {
        const name=!s.includes(',') && start.exec(s)?.[1];
        if(!name) entry.rest.push(s);
        else if(entry.longer.has(name)) entry.longer.get(name).push(s);
        else entry.longer.set(name,[s]);
      }
    }
    return {rest:sheet(entry.rest.filter(s=>!shown.has(s))),
      pick:names=>sheet(names.flatMap(s=>[...plain.test(s) && entry.all.has(s)?[s]:[],...entry.longer.get(s)||[]]).filter(s=>!shown.has(s)))};
  }
  // Runs in a frame: the classes and IDs in it, once it has been read. Reads the
  // first 10,000 elements that have any, and up to 5,000 names. Nothing in the
  // frame decides how long that takes, or stops it.
  function names() {
    const read=()=>{
      const found=new Set(), get=Element.prototype.getAttribute, old=document.compatMode==='BackCompat';let left=10000;
      const add=name=>{
        if(name.length<2 || name.length>100) return;
        found.add(name);
        // Without a doctype, capitals don't count in classes and IDs.
        if(old) found.add(name.toLowerCase());
      };
      for(const e of document.querySelectorAll('[class],[id]')) {
        if(!left-- || found.size>5000) break;
        const id=get.call(e,'id'), classes=get.call(e,'class');
        if(id) add('#'+id);
        if(classes) for(const c of classes.slice(0,2000).split(/[ \t\n\f\r]+/)) add('.'+c);
      }
      return [...found];
    };
    return document.readyState!=='loading'?read():
      new Promise(done=>document.addEventListener('DOMContentLoaded',()=>done(read()),{once:true}));
  }
  // Two stylesheets: the shared generic one and a small one for this site.
  function build(p) {
    const lines=[];
    const applyStyles=(selectors,declaration='display:none!important')=>{
      for(const s of selectors) lines.push(s+'{'+declaration+'}');
    };
    applyStyles([...(p.ads?p.extra.hide:[]),...p.hidden]);
    if(p.ads) {
      for(const group of p.extra.adjustments||[]) {
        if(group.effect.startsWith('css:')) {
          const css=FariLayout.parse(group.effect.slice(4));
          if(css) applyStyles(group.selectors,css);
          continue;
        }
        const declaration=styles.get(group.effect);
        if(declaration) applyStyles(group.selectors,declaration+'!important');
      }
    }
    if(p.marker) applyStyles(['['+p.marker+']']);
    return {generic:p.ads?generic(p.extra):'',specific:lines.join('\n')};
  }
  return {build,light,names};
})();
if(typeof module!=='undefined') module.exports=Cosmetics;
