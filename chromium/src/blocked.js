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
const t=Lang.t, say=text=>{$('status').hidden=false;$('status').textContent=text;};
// Only as the page in a tab. Inside another site's frame, the buttons could
// be clicked for the visitor, so they are removed.
const framed=window.top!==window;
if(framed) {target=undefined;document.body.replaceChildren();}
else if(target) {
  $('host').textContent=target.hostname;
  $('address').textContent=target.href.length>300?target.href.slice(0,300)+'…':target.href;
} else $('continue').hidden=true;
if(!framed) Lang.ready.then(async()=>{
  if(target) document.title=t('Fari Guard stopped {site}',{site:target.hostname});
  else $('host').textContent=t('This address');
  const r=await browser.runtime.sendMessage({action:'info'}), m=r?.malware;
  // A scam site named by Fari List, or a subdomain of one.
  if(target && r?.scams?.some(h=>target.hostname===h || target.hostname.endsWith('.'+h))) {
    $('title').textContent=t('This site is known for scams');
    $('what').textContent=t('is on Fari List as a scam site. It may pretend to be a bank, a shop or another service to get your money or passwords.');
    $('source').textContent=t('The list is at github.com/Father-Web3/fari-list. If this site is there by mistake, report it there.');
  } else if(m?.updated) $('source').textContent=t('The list comes from URLhaus by abuse.ch, published by malware-filter. {n} hosts, updated {date}.',
    {n:Lang.number(m.count),date:Lang.date(m.updated)});
}).catch(()=>{});
if(!framed) {
  $('back').onclick=()=>{
    if(history.length>1) history.back();
    else say(t('There is no previous page in this tab. You can close it.'));
  };
  $('continue').onclick=async()=>{
    try {
      const r=await browser.runtime.sendMessage({action:'pass',url:target.href});
      if(r?.error) throw Error(r.error);
      location.replace(target.href);
    } catch(e) {say(Lang.said(e.message));}
  };
}
