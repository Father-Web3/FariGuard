/* Fari Guard • GPL-3.0 */
'use strict';
const $=id=>document.getElementById(id);
const api=browser;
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
let id,site,saved={};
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
async function change(action,extra) {
  try {await send(action,extra);await api.tabs.reload(id);window.close();}
  catch(e){message(e.message);}
}
function view(repair) {
  $('protect').setAttribute('aria-pressed',String(!repair));$('repair').setAttribute('aria-pressed',String(repair));
  $('protection').hidden=repair;$('troubleshoot').hidden=!repair;
}
function describe() {
  // A new shared choice tightens protection across a domain by default.
  // Turning protection off starts with the current hostname only, also when
  // the site follows a profile shared with its domain.
  if(scope.eligible && !scope.whole && !scope.touched && !scope.exact) $('family').checked=mode!=='off';
  let note=help[mode];
  if(mode==='off' && scope.eligible && $('family').checked) note+=' This turns off protection on every '+scope.family+' subdomain.';
  else if(scope.whole) note+=' Applies to '+scope.family+' and its subdomains.';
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
  try {await api.tabs.sendMessage(id,{action:'pick'},{frameId:0});window.close();}
  catch {message('Reload the page first. The browser keeps extensions off some pages, like its web store.');}
};
// The popup acts on the page in its own window. On Firefox for Android it is
// a full screen sheet, and the active tab can be the popup itself: only there,
// use the web page the person was on, private or not like the popup.
const web=t=>/^https?:/.test(t?.url||'');
const android=Promise.resolve(api.runtime.getPlatformInfo?.()).then(info=>info?.os==='android').catch(()=>false);
async function pageTab() {
  const [tab]=await api.tabs.query({active:true,currentWindow:true});
  if(web(tab) || !await android) return tab;
  const others=(await api.tabs.query({active:true})).filter(web);
  return others.find(t=>!!t.incognito===!!tab?.incognito)||others[0]||tab;
}
android.then(yes=>{if(yes) document.body.classList.add('mobile');});
// What blocked a row: each list or setting, with the filter or domain in it.
// The browser doesn't say which one it used, so most are a best match.
function causes(parent,row) {
  for(const {kind,list,filter,best} of row.by) {
    const line=text(parent,'','small');line.className='cause';
    line.append((kind==='standin'?'Replaced by a local stand-in':kind==='substitute'?'Replaced by an empty copy':'')||(best?'Best match':list));
    if(list && (best || kind==='substitute')) line.append(' · '+list);
    if(filter) text(line,filter,'code');
  }
  if(!row.by.length) text(parent,row.missing?'A filter that looks at the whole address. Refresh the page to see which one: Fari Guard doesn’t keep addresses.':
    row.named?'No filter here matches. Another extension may have blocked it.':row.reason,'small');
}
// Fix this site: everything blocked here, the most likely cause first.
function showRows(data,rows) {
  const place=$('rows'), busy=!!data.test && !data.test.ended;
  place.replaceChildren();
  if(!rows.length) {text(place,'No blocked requests recorded on this page.');return;}
  // A request that no filter here matches wasn't blocked by Fari Guard, as far
  // as it can tell, so allowing it here wouldn't help.
  const ranked=Causes.rank(rows.map(r=>r.named && !r.by.length?{...r,by:[{kind:'other',list:'',filter:''}],none:true}:r),data);
  if(!ranked[0].likely) text(place,'Nothing here stands out. Pages rarely need what’s below. If this one is broken, try them from the top, or set the profile to Off to see if Fari Guard is the cause.').className='note';
  for(const [i,{row,likely,why,tried}] of ranked.entries()) {
    if(i===1 && ranked[0].likely) text(place,'Also blocked','h3');
    const item=text(place,'','div');item.className=likely?'row likely':'row';
    const detail=text(item,'','div');
    if(likely) text(detail,'Most likely cause','em');
    text(detail,row.host,'b');
    text(detail,(labels[row.type]||row.type)+' × '+row.count+(tried?' · Tried already':''),'small');
    causes(detail,row.none?{...row,by:[]}:row);
    if(why) text(detail,why,'span');
    if(!row.none) text(detail,Causes.effect(row,site),'small').className='effect';
    const b=button(item,'Try',()=>change('test',{key:row.key,seconds:Number($('duration').value)}));
    b.disabled=busy;b.setAttribute('aria-label','Try '+row.host+', '+(labels[row.type]||row.type));
    if(likely) b.className='primary';
  }
  if(rows.some(r=>r.by.some(b=>b.best))) text(place,'The browser doesn’t say which filter blocked a request. Best match is the filter in use that fits it. If several fit, the browser may have used another.').className='hint';
}
async function load() {
  const tab=await pageTab();
  if(!web(tab)) throw Error('Fari Guard isn’t available on this page. Open a regular website and try again.');
  id=tab.id;
  const data=await send('read');site=data.site;
  message('');$('sitePanel').hidden=false;$('domain').textContent=site;
  for(const k of ['blocked','popups','cleaned']) $(k).textContent=data[k].toLocaleString();
  $('list').textContent=data.count?data.count.toLocaleString()+' blocked domains, filtered on this device':'Domain list unavailable';
  Object.assign(scope,{family:data.family||'',exact:!!data.exact,shared:!!data.shared,
    eligible:!!data.family && data.family.includes('.') && !/[:]|^\d+(?:\.\d+)*$/.test(data.family)});
  scope.whole=scope.eligible && scope.family===site;
  $('family').checked=scope.whole || scope.eligible && !scope.exact && scope.shared;
  $('scopeText').textContent='Apply to '+data.family+' and subdomains';
  $('scope').hidden=!scope.eligible || scope.whole;
  $('clean').checked=data.clean;$('unhide').disabled=!data.hidden;
  const off=data.mode==='off';
  const parent=data.from && data.from!==site?data.from:'';
  $('state').textContent=!off?'Protected':parent?'Off, set on '+parent:'Off on this site';
  $('inherited').hidden=!parent;$('inherited').textContent=parent?'This profile is set on '+parent+' and covers this site too.':'';
  $('state').classList.toggle('off',off);
  $('pick').disabled=data.mode==='off';
  if(data.hidden) $('unhide').textContent='Undo hide ('+data.hidden+')';
  // Private windows: show the profile, but changes can't be saved there.
  $('privateNote').hidden=!data.private;
  // Nothing can be saved for an address the browser can't name in a rule, or
  // while the saved settings can't be read.
  const locked=!!(data.private || data.fixed || data.recovery);
  if(data.recovery) message('Fari Guard can’t read its saved settings right now, so nothing can be changed. Protection stays on.');
  else if(data.fixed) message('The browser can’t keep separate settings for this address.');
  for(const [key,label] of Object.entries(types)) {
    const line=text($('custom'),'','label'),input=document.createElement('input');
    input.type='checkbox';input.id=key;input.checked=data.types.includes(key);
    line.append(input,document.createTextNode(' '+label));
  }
  setMode(data.mode);
  // Private window: everything on the Protection tab is read-only, the
  // per-type checkboxes created above included.
  if(locked) for(const control of $('protection').querySelectorAll('select,input,button')) control.disabled=true;
  saved={mode:data.mode,clean:data.clean,family:$('family').checked,types:data.types};pending();
  if(data.test) {
    view(true);const t=$('trial');
    const what=data.test.key.replaceAll('|',' · ');
    if(data.test.ended) {
      // An ended trial no longer applies, but it can still be kept.
      text(t,'The trial has ended. Did it fix the site?','b');
      text(t,what+' · ended '+new Date(data.test.until).toLocaleTimeString());
      button(t,'Keep on site',()=>change('keep')).disabled=locked;button(t,'Dismiss',()=>change('undo'));
    } else {
      text(t,'Did this fix the site?','b');
      text(t,what+' · '+(data.test.until?'until '+new Date(data.test.until).toLocaleTimeString():'this tab'));
      button(t,'Keep on site',()=>change('keep')).disabled=locked;button(t,'Undo',()=>change('undo'));
    }
  }
  // Finding the filters takes a moment, so the rest of the popup doesn't wait.
  if(data.rows.some(r=>!r.named)) {
    text($('rows'),'Looking up what blocked each one…').className='hint';
    send('explain').then(r=>showRows(data,r.rows),()=>showRows(data,data.rows));
  } else showRows(data,data.rows);
  if(data.rules.length || data.inherited?.length) text($('saved'),'Saved exceptions','h3');
  for(const k of data.rules) {
    const item=text($('saved'),'','div');item.className='row';
    const blocked=data.blocks.includes(k);
    text(item,(blocked?'Blocked · ':'')+k.replaceAll('|',' · '),'b');
    if(!blocked) button(item,'Block',()=>change('block',{key:k})).disabled=locked;
    button(item,'Remove',()=>change('remove',{key:k})).disabled=locked;
  }
  // Saved on a name above this one. They apply here too, and are changed there.
  for(const {key,value,name} of data.inherited||[]) {
    const detail=text(text($('saved'),'','div'),'','div');detail.parentElement.className='row';
    text(detail,(value==='block'?'Blocked · ':'')+key.replaceAll('|',' · '),'b');text(detail,'Set on '+name,'small');
  }
}
load().catch(e=>message(e.message));
