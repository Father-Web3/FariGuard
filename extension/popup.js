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
const labels={...types,main_frame:'Page visits',popup:'Popups',redirect:'Redirects'};
let id,site;
// Scope state for the shared-profile checkbox.
const scope={eligible:false,exact:false,shared:false,touched:false,family:''};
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
  const mode=$('mode').value;
  // A new shared choice tightens protection across a domain by default.
  // Turning protection off starts with the current hostname only.
  if(scope.eligible && !scope.touched && !scope.exact && !scope.shared) $('family').checked=mode!=='off';
  let note=help[mode];
  if(mode==='off' && scope.eligible && $('family').checked) note+=' This turns off protection on every '+scope.family+' subdomain.';
  $('description').textContent=note;$('custom').hidden=mode!=='custom';$('clean').disabled=mode==='off';
}
$('settings').onclick=()=>api.runtime.openOptionsPage();
$('mode').onchange=describe;
$('family').onchange=()=>{scope.touched=true;describe();};
$('protect').onclick=()=>view(false);$('repair').onclick=()=>view(true);
$('apply').onclick=()=>change('profile',{family:$('family').checked,mode:$('mode').value,clean:$('clean').checked,
  types:Object.keys(types).filter(t=>$(t).checked)});
$('unhide').onclick=()=>change('unhide');
$('pick').onclick=async()=>{
  try {await api.tabs.sendMessage(id,{action:'pick'},{frameId:0});window.close();}
  catch {message('Reload the page first. Firefox restricts extensions on some sites.');}
};
async function load() {
  const [tab]=await api.tabs.query({active:true,currentWindow:true});id=tab.id;
  const data=await send('read');site=data.site;
  message('');$('sitePanel').hidden=false;$('domain').textContent=site;
  for(const k of ['blocked','popups','cleaned']) $(k).textContent=data[k].toLocaleString();
  $('list').textContent=data.count?data.count.toLocaleString()+' domains  ·  Local filtering':'Domain list unavailable';
  Object.assign(scope,{family:data.family||'',exact:!!data.exact,shared:!!data.shared,
    eligible:!!data.family && data.family.includes('.') && !/[:]|^\d+(?:\.\d+)*$/.test(data.family)});
  $('family').checked=scope.eligible && !scope.exact && scope.shared;
  $('scopeText').textContent='Apply to '+data.family+' and subdomains';
  $('scope').hidden=!scope.eligible;
  $('mode').value=data.mode;$('clean').checked=data.clean;$('unhide').disabled=!data.hidden;
  $('pick').disabled=data.mode==='off';
  if(data.hidden) $('unhide').textContent='Undo hide ('+data.hidden+')';
  // Private windows: show the profile, but changes can't be saved there.
  $('privateNote').hidden=!data.private;
  if(data.private) for(const control of $('protection').querySelectorAll('select,input,button')) control.disabled=true;
  for(const [key,label] of Object.entries(types)) {
    const line=text($('custom'),'','label'),input=document.createElement('input');
    input.type='checkbox';input.id=key;input.checked=data.types.includes(key);
    line.append(input,document.createTextNode(' '+label));
  }
  describe();
  if(data.test) {
    view(true);const t=$('trial');
    text(t,'Did this fix the site?','b');
    text(t,data.test.key.replaceAll('|',' · ')+' · '+(data.test.until?'until '+new Date(data.test.until).toLocaleTimeString():'this tab'));
    button(t,'Keep on site',()=>change('keep')).disabled=!!data.private;button(t,'Undo',()=>change('undo'));
  }
  if(!data.rows.length) text($('rows'),'No blocked requests recorded on this page.');
  const priority=['media','sub_frame','xmlhttprequest','script'];
  const score=r=>priority.includes(r.type)?priority.indexOf(r.type):9;
  for(const row of data.rows.sort((a,b)=>score(a)-score(b)||b.count-a.count)) {
    const item=text($('rows'),'','div');item.className='row';
    const detail=text(item,'','div');text(detail,row.host,'b');
    text(detail,(labels[row.type]||row.type)+' × '+row.count+' · '+row.reason,'small');
    const b=button(item,'Try',()=>change('test',{key:row.key,seconds:Number($('duration').value)}));
    b.disabled=!!data.test;
  }
  if(data.rules.length) text($('saved'),'Saved exceptions','h3');
  for(const k of data.rules) {
    const item=text($('saved'),'','div');item.className='row';
    const blocked=data.blocks.includes(k);
    text(item,(blocked?'Blocked · ':'')+k.replaceAll('|',' · '),'b');
    if(!blocked) button(item,'Block',()=>change('block',{key:k})).disabled=!!data.private;
    button(item,'Remove',()=>change('remove',{key:k})).disabled=!!data.private;
  }
}
load().catch(e=>message(e.message));
