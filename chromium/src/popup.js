/* Fari Guard • GPL-3.0 */
'use strict';
const $=id=>document.getElementById(id);
const api=browser, t=Lang.t;
// The texts in these tables are translated where they are shown.
const help={
  balanced:'Block known ads, trackers and selected ad placements.',
  streaming:'Balanced plus third-party beacons, pings and plug-ins. Keeps ordinary video embeds available.',
  strict:'Also block third-party scripts, frames and tracking content. Some sites may break.',
  maximum:'Block third-party requests by default. Expect broken embeds, logins and payments.',
  custom:'Select additional third-party resource types to block.',
  off:'Disable filtering and element hiding for the selected scope.'
};
const types={script:'Scripts',sub_frame:'Frames',image:'Images',media:'Media',font:'Fonts',
  xmlhttprequest:'API calls',websocket:'WebSockets',beacon:'Beacons',ping:'Pings',object:'Plug-ins'};
// Blocked rows can also show page visits, popups and redirects.
const labels={...types,main_frame:'Page visits',popup:'Popups',stylesheet:'Stylesheets',csp_report:'Error reports',webtransport:'WebTransport',webbundle:'Bundles',other:'Other requests'};
// The hide tool runs in the page, which has no access to translations.
const picker=['Tap what you want to hide','Click to hide on this site','Esc to cancel','Hide','Larger','Cancel','Hide this? Tap again to choose another',
  // What it says when an item couldn't be hidden.
  'This item can’t be hidden','100 hidden items reached','Tab changed','Open a regular website and try again',
  'Changes can’t be saved from a private window. Open this site in a normal window to change its settings',
  'Fari Guard can’t read its saved settings right now, so nothing was changed. Protection stays on',
  'The browser couldn’t save this: {why}','Something went wrong: {why}'];
const typed=key=>{const [host,type]=key.split('|');return host+' · '+t(labels[type]||type);};
let id,site,saved={}, about;
// Site profiles are a radio group of buttons.
const modes=[...document.querySelectorAll('#modes [data-mode]')];
let mode='balanced';
function setMode(value,focus=false) {
  mode=value;
  for(const b of modes) {
    const on=b.dataset.mode===value;
    b.setAttribute('aria-checked',String(on));b.tabIndex=on?0:-1;
    if(on && focus) b.focus();
  }
  describe();
}
// Scope state for the shared-profile checkbox.
// whole: this is the domain itself. The browser applies its profile to every
// subdomain, so there is nothing to choose.
const scope={eligible:false,whole:false,exact:false,shared:false,touched:false,family:''};
// Report a problem is in report.js, which loads when it is used.
$('report').onclick=()=>{
  $('report').disabled=true;
  const script=document.createElement('script');
  script.src='report.js';script.onerror=()=>{script.remove();$('report').disabled=false;};
  script.onload=()=>Report.show($('reportBox'),about).then(()=>{$('report').hidden=true;},e=>{script.remove();message(Lang.said(e.message));});
  document.body.append(script);
};
function message(t) { $('status').textContent=t; $('status').hidden=!t; }
function button(parent,label,fn) {
  const b=document.createElement('button');b.textContent=label;b.onclick=fn;parent.append(b);return b;
}
function text(parent,label,tag='p') {
  const b=document.createElement(tag);b.textContent=label;parent.append(b);return b;
}
async function send(action,extra={}) {
  const x=await api.runtime.sendMessage({action,id,site,...extra});
  if(x?.error) throw Error(x.error);
  return x;
}
// One change at a time: a double click asks once. The popup closes after it.
let changing=false;
async function change(action,extra) {
  if(changing) return;
  changing=true;
  try {await send(action,extra);await api.tabs.reload(id);window.close();}
  catch(e){changing=false;message(Lang.said(e.message));}
}
// Fix this site is drawn when it is opened. causes.js loads after this file,
// because nothing before that needs it.
let fix;
const parsed=new Promise(done=>document.addEventListener('DOMContentLoaded',done,{once:true}));
function view(repair) {
  if(repair) {parsed.then(fix).catch(e=>message(Lang.said(e.message)));fix=undefined;}
  $('protect').setAttribute('aria-selected',String(!repair));$('repair').setAttribute('aria-selected',String(repair));
  $('protection').hidden=repair;$('troubleshoot').hidden=!repair;
}
function describe() {
  // A new shared choice tightens protection across a domain by default.
  // Turning protection off starts with the current hostname only, also when
  // the site follows a profile shared with its domain.
  if(scope.eligible && !scope.whole && !scope.touched && !scope.exact) $('family').checked=mode!=='off';
  let note=t(help[mode]);
  if(mode==='off' && scope.eligible && $('family').checked) note=Lang.join(note,t('This turns off protection on every {domain} subdomain.',{domain:scope.family}));
  else if(scope.whole) note=Lang.join(note,t('Applies to {domain} and its subdomains.',{domain:scope.family}));
  $('description').textContent=note;$('custom').hidden=mode!=='custom';$('clean').disabled=mode==='off';
  pending();
}
// The apply button stands out once something differs from what is saved.
function pending() {
  if(!saved.mode) return;
  const changed=mode!==saved.mode || $('clean').checked!==saved.clean || $('family').checked!==saved.family ||
    (mode==='custom' && Object.keys(types).some(t=>$(t)?.checked!==saved.types.includes(t)));
  $('apply').classList.toggle('ready',changed);
}
$('settings').onclick=()=>api.runtime.openOptionsPage();
for(const b of modes) b.onclick=()=>setMode(b.dataset.mode);
$('modes').onkeydown=e=>{
  const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
  if(!step || $('modes').querySelector('[aria-checked=true]')?.disabled) return;
  e.preventDefault();
  const i=modes.findIndex(b=>b.dataset.mode===mode);
  setMode(modes[(i+step+modes.length)%modes.length].dataset.mode,true);
};
$('clean').onchange=pending;$('custom').onchange=pending;
$('family').onchange=()=>{scope.touched=true;describe();};
$('protect').onclick=()=>view(false);$('repair').onclick=()=>view(true);
$('apply').onclick=()=>change('profile',{family:$('family').checked,mode,clean:$('clean').checked,
  types:Object.keys(types).filter(t=>$(t).checked)});
$('unhide').onclick=()=>change('unhide');
$('pick').onclick=async()=>{
  const words=Lang.code==='en'?undefined:Object.fromEntries(picker.map(text=>[text,t(text)]));
  try {await api.tabs.sendMessage(id,{action:'pick',words},{frameId:0});window.close();}
  catch {message(t('Reload the page first. The browser keeps extensions off some pages, like its web store.'));}
};
opening.android.then(yes=>{if(yes) document.body.classList.add('mobile');});
// What blocked a row: each list or setting, with the filter or domain in it.
// The browser doesn't say which one it used, so most are a best match.
function causes(parent,row) {
  for(const {kind,list,filter,best} of row.by) {
    const line=text(parent,'','small');line.className='cause';
    line.append(kind==='standin'?t('Replaced by a local stand-in'):kind==='substitute'?t('Replaced by an empty copy'):best?t('Best match'):Lang.name(list));
    if(list && (best || kind==='substitute')) line.append(' · '+Lang.name(list));
    if(filter) text(line,filter,'code');
  }
  if(!row.by.length) text(parent,row.missing?t('A filter that looks at the whole address. Refresh the page to see which one: Fari Guard doesn’t keep addresses.'):
    row.named?t('No filter here matches. Another extension may have blocked it.'):t(row.reason),'small');
}
// Fix this site: everything blocked here, the most likely cause first.
function showRows(data,rows) {
  const place=$('rows'), busy=!!data.test && !data.test.ended;
  place.replaceChildren();
  if(!rows.length) {text(place,t('No blocked requests recorded on this page.'));return;}
  // A request that no filter here matches wasn't blocked by Fari Guard, as far
  // as it can tell, so allowing it here wouldn't help.
  const ranked=Causes.rank(rows.map(r=>r.named && !r.by.length?{...r,by:[{kind:'other',list:'',filter:''}],none:true}:r),data);
  about.rows=ranked.map(r=>r.row);
  if(!ranked[0].likely) text(place,t('Nothing here stands out. Pages rarely need what’s below. If this one is broken, try them from the top, or set the profile to Off to see if Fari Guard is the cause.')).className='note';
  for(const [i,{row,likely,why,tried}] of ranked.entries()) {
    if(i===1 && ranked[0].likely) text(place,t('Also blocked'),'h3');
    const item=text(place,'','div');item.className=likely?'row likely':'row';
    const detail=text(item,'','div');
    if(likely) text(detail,t('Most likely cause'),'em');
    text(detail,row.host,'b');
    text(detail,t(labels[row.type]||row.type)+' × '+row.count+(tried?' · '+t('Tried already'):''),'small');
    causes(detail,row.none?{...row,by:[]}:row);
    if(why) text(detail,why,'span');
    if(!row.none) text(detail,Causes.effect(row,site),'small').className='effect';
    const b=button(item,t('Try'),()=>change('test',{key:row.key,seconds:Number($('duration').value)}));
    b.disabled=busy;b.setAttribute('aria-label',t('Try {host}, {type}',{host:row.host,type:t(labels[row.type]||row.type)}));
    if(likely) b.className='primary';
  }
  if(rows.some(r=>r.by.some(b=>b.best))) text(place,t('The browser doesn’t say which filter blocked a request. Best match is the filter in use that fits it. If several fit, the browser may have used another.')).className='hint';
}
// Everything in Fix this site: what was blocked, and the saved exceptions.
function drawFix(data,locked,explained) {
  if(explained) {
    text($('rows'),t('Looking up what blocked each one…')).className='hint';
    explained.then(rows=>showRows(data,rows));
  } else showRows(data,data.rows);
  if(data.rules.length || data.inherited?.length) text($('saved'),t('Saved exceptions'),'h3');
  for(const k of data.rules) {
    const item=text($('saved'),'','div');item.className='row';
    const blocked=data.blocks.includes(k);
    text(item,(blocked?t('Blocked')+' · ':'')+typed(k),'b');
    if(!blocked) button(item,t('Block'),()=>change('block',{key:k})).disabled=locked;
    button(item,t('Remove'),()=>change('remove',{key:k})).disabled=locked;
  }
  // Saved on a name above this one. They apply here too, and are changed there.
  for(const {key,value,name} of data.inherited||[]) {
    const detail=text(text($('saved'),'','div'),'','div');detail.parentElement.className='row';
    text(detail,(value==='block'?t('Blocked')+' · ':'')+typed(key),'b');text(detail,t('Set on {site}',{site:name}),'small');
  }
}
async function load() {
  const {tab,data}=await opening.page;
  if(!tab) throw Error('Fari Guard isn’t available on this page. Open a regular website and try again.');
  if(data?.error) throw Error(data.error);
  const {origin,pathname}=new URL(tab.url);
  id=tab.id;site=data.site;
  about={site,family:data.family,mode:data.mode,rows:data.rows,address:origin+pathname};
  await Lang.ready;
  if(data.test) await parsed;
  message('');$('sitePanel').hidden=false;$('domain').textContent=site;
  for(const k of ['blocked','popups','cleaned']) $(k).textContent=Lang.number(data[k]);
  $('list').textContent=data.count?t('{n} blocked domains, filtered on this device',{n:Lang.number(data.count)}):t('Domain list unavailable');
  Object.assign(scope,{family:data.family||'',exact:!!data.exact,shared:!!data.shared,
    eligible:!!data.family && data.family.includes('.') && !/[:]|^\d+(?:\.\d+)*$/.test(data.family)});
  scope.whole=scope.eligible && scope.family===site;
  $('family').checked=scope.whole || scope.eligible && !scope.exact && scope.shared;
  $('scopeText').textContent=t('Apply to {domain} and subdomains',{domain:data.family});
  $('scope').hidden=!scope.eligible || scope.whole;
  $('clean').checked=data.clean;$('unhide').disabled=!data.hidden;
  const off=data.mode==='off';
  const parent=data.from && data.from!==site?data.from:'';
  $('state').textContent=!off?t('Protected'):parent?t('Off'):t('Off on this site');
  // Where it was set wouldn't fit beside the site's name. The line below the
  // profiles says it too.
  if(off && parent) {
    const whole=$('state').title=t('Off, set on {site}',{site:parent});
    $('state').setAttribute('role','img');$('state').setAttribute('aria-label',whole);
  }
  $('inherited').hidden=!parent;$('inherited').textContent=parent?t('This profile is set on {site} and covers this site too.',{site:parent}):'';
  $('state').classList.toggle('off',off);
  $('pick').disabled=data.mode==='off';
  if(data.hidden) $('unhide').textContent=t('Undo hide ({n})',{n:data.hidden});
  // Private windows: show the profile, but changes can't be saved there.
  $('privateNote').hidden=!data.private;
  // Nothing can be saved for an address the browser can't name in a rule, or
  // while the saved settings can't be read.
  const locked=!!(data.private || data.fixed || data.recovery);
  if(data.recovery) message(t('Fari Guard can’t read its saved settings right now, so nothing can be changed. Protection stays on.'));
  else if(data.fixed) message(t('The browser can’t keep separate settings for this address.'));
  for(const [key,label] of Object.entries(types)) {
    const line=text($('custom'),'','label'),input=document.createElement('input');
    input.type='checkbox';input.id=key;input.checked=data.types.includes(key);
    line.append(input,document.createTextNode(' '+t(label)));
  }
  setMode(data.mode);
  // Private window: everything on the Protection tab is read-only, the
  // per-type checkboxes created above included.
  if(locked) for(const control of $('protection').querySelectorAll('select,input,button')) control.disabled=true;
  saved={mode:data.mode,clean:data.clean,family:$('family').checked,types:data.types};pending();
  // Finding the filters takes a moment, so the popup doesn't wait for it. It
  // starts now, to be done when someone opens Fix this site.
  const explained=data.rows.some(r=>!r.named)?send('explain').then(r=>r.rows,()=>data.rows):null;
  fix=()=>drawFix(data,locked,explained);
  if(data.test) {
    view(true);const trial=$('trial');
    const what=typed(data.test.key);
    if(data.test.ended) {
      // An ended trial no longer applies, but it can still be kept.
      text(trial,t('The trial has ended. Did it fix the site?'),'b');
      text(trial,what+' · '+t('ended {time}',{time:Lang.time(data.test.until)}));
      button(trial,t('Keep on site'),()=>change('keep')).disabled=locked;button(trial,t('Dismiss'),()=>change('undo'));
    } else {
      text(trial,t('Did this fix the site?'),'b');
      text(trial,what+' · '+(data.test.until?t('until {time}',{time:Lang.time(data.test.until)}):t('this tab')));
      button(trial,t('Keep on site'),()=>change('keep')).disabled=locked;button(trial,t('Undo'),()=>change('undo'));
    }
  }
}
load().catch(async e=>{await Lang.ready;message(Lang.said(e.message));});
