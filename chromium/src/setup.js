/* Fari Guard • GPL-3.0 • The page that opens once, after a new install. What is
 * chosen here is saved by the background script when Done is pressed, all of it
 * together, so closing the page before that changes nothing. Every text is in
 * setup.html, and Lang translates it there. */
'use strict';
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const language=$('#language'), europe=$('#europe'), boxes=all('.choose input[value]'), lists=box=>box.value.split(' ');
let state='form';
// on: the lists that are on, as far as this page knows. again: what the last
// try couldn't download.
let on=new Set(), again;
function words() {
  document.title=`Fari Guard · ${Lang.t('You’re protected')}`;
  language.value=Lang.code;
  // A select is as wide as its longest language. This one follows the chosen one.
  $('#ruler').textContent=Lang.names[Lang.code];
  language.style.width=Math.ceil($('#ruler').getBoundingClientRect().width)+80+'px';
}
function show(next,why) {
  state=document.body.dataset.state=next;
  $('#setup').hidden=next==='done';$('#ready').hidden=next!=='done';
  const go=$('.go'), busy=next==='loading';
  // While it downloads, the choices stay as they are.
  if(busy && $('.choose').contains(document.activeElement)) go.focus();
  for(const e of [language,europe,...boxes]) e.disabled=busy;
  go.setAttribute('aria-busy',busy);
  $('#say').textContent=busy?$('.go [data-for=loading]').textContent:'';
  for(const p of all('#problem p')) p.hidden=p.dataset.why!==why;
  $('#problem').hidden=next!=='error';$('.note').hidden=next==='error';
  if(next==='done') $('#ready h2').focus({preventScroll:true});
}
function mark(box,lost) {
  box.closest('label').classList.toggle('bad',lost);
  if(lost) box.setAttribute('aria-describedby','missing'); else box.removeAttribute('aria-describedby');
}
// European stands for these countries together. Each can still be taken out.
const members=boxes.filter(box=>'europe' in box.dataset);
const follow=()=>{europe.checked=members.every(box=>box.checked);};
$('.choose').addEventListener('change',({target})=>{
  if(target===europe) for(const box of members) box.checked=europe.checked;
  follow();
  for(const box of target===europe?members:[target]) if(box!==language) mark(box,false);
});
// Enter chooses, as Space does. By itself it would press Done.
$('.choose').addEventListener('keydown',event=>{
  if(event.key==='Enter' && event.target.type==='checkbox') {event.preventDefault();event.target.click();}
});
let turning=Promise.resolve();
language.onchange=()=>{turning=Lang.show(language.value).catch(()=>true).then(newest=>{if(newest) words();});};
$('#setup').onsubmit=async event=>{
  event.preventDefault();
  if(state==='loading') return;
  show('loading');
  await turning;
  const chosen=boxes.filter(box=>box.checked).flatMap(lists), drop=boxes.filter(box=>!box.checked).flatMap(lists).filter(name=>on.has(name));
  const {failed,full,error}=await browser.runtime.sendMessage({action:'setup',lists:chosen,drop,language:Lang.code,...(again?{again}:{})})
    .catch(()=>{}) || {error:'Reload this page and try again'};
  if(!failed) {
    $('[data-why=other]').textContent=full?'':Lang.said(error);
    return show('error',full?'full':'other');
  }
  on=new Set(chosen.filter(name=>on.has(name) || !failed.includes(name)));again=failed;
  Lang.tell();
  for(const box of boxes) mark(box,box.checked && lists(box).some(name=>failed.includes(name)));
  show(failed.length?'error':'done','offline');
};
// The browser's own language, if Fari Guard has it. Chrome has no Georgian of
// its own, so the language asked of websites counts too.
function own() {
  for(const tag of [browser.i18n.getUILanguage(),navigator.language]) {
    const first=(tag||'').split('-')[0].toLowerCase();
    const code=first==='zh'?(/-(?:hant|tw|hk|mo)\b/i.test(tag)?'zh-TW':'zh-CN'):first==='pt'?'pt-BR':first;
    if(code!=='en' && Object.hasOwn(Lang.names,code)) return code;
  }
  return 'en';
}
(async()=>{
  for(const [code,name] of Object.entries(Lang.names)) {
    const option=new Option(name,code);option.lang=code;language.append(option);
  }
  const {setup,language:saved}=await browser.storage.local.get(['setup','language']);
  // Only a new install has this page. Everyone else has Settings.
  if(setup===undefined) return location.replace('settings.html');
  await Lang.ready;
  if(saved===undefined) await Lang.show(own()).catch(e=>console.warn('language not loaded',e.message));
  Lang.follow(words);
  document.body.hidden=false;words();
  if(setup==='done') return show('done');
  // The tab can come back after a try that failed in part, or after a visit to
  // Settings. What is on already is shown as chosen.
  const {enabled=[]}=await browser.runtime.sendMessage({action:'filters'}) || {};
  on=new Set(enabled);
  for(const box of boxes) if(lists(box).some(name=>on.has(name))) box.checked=true;
  follow();
})().catch(e=>{document.body.hidden=false;console.warn('setup page not ready',e.message);});
