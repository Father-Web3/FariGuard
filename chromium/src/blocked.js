/* Fari Guard • GPL-3.0 */
'use strict';
// Shown instead of a page on the known malware list. The address arrives in
// the fragment and is only ever written as text.
const $=id=>document.getElementById(id);
let target;
// Chrome's redirect rule puts the address after # as it was. It is never
// decoded first, so an address with % in it stays exact.
try {
  const url=new URL(location.hash.slice(1));
  if(/^https?:$/.test(url.protocol)) target=url;
} catch {}
const say=text=>{$('status').hidden=false;$('status').textContent=text;};
// Only as the page in a tab. Inside another site's frame, the buttons could
// be clicked for the visitor, so they are removed.
const framed=window.top!==window;
if(framed) {target=undefined;document.body.replaceChildren();}
else if(target) {
  $('host').textContent=target.hostname;
  $('address').textContent=target.href.length>300?target.href.slice(0,300)+'…':target.href;
  document.title='Fari Guard stopped '+target.hostname;
} else {
  $('host').textContent='This address';$('continue').hidden=true;
}
if(!framed) browser.runtime.sendMessage({action:'info'}).then(r=>{
  const m=r?.malware;
  if(m?.updated) $('source').textContent='The list comes from URLhaus by abuse.ch, published by malware-filter. '+
    m.count.toLocaleString()+' hosts, updated '+new Date(m.updated).toLocaleDateString()+'.';
}).catch(()=>{});
if(!framed) {
  $('back').onclick=()=>{
    if(history.length>1) history.back();
    else say('There is no previous page in this tab. You can close it.');
  };
  $('continue').onclick=async()=>{
    try {
      const r=await browser.runtime.sendMessage({action:'pass',url:target.href});
      if(r?.error) throw Error(r.error);
      location.replace(target.href);
    } catch(e) {say(e.message);}
  };
}
