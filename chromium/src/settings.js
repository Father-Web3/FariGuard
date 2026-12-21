/* Fari Guard • GPL-3.0 */
'use strict';
const $=id=>document.getElementById(id);
// DNS alias checks and redirect checks are Firefox features, so they're absent here.
const flags=['auto','clean','cosmetic','popups','fonts','badge','documents','malware'];
let toast;
const note=t=>{
  $('status').hidden=false;$('status').textContent=t;
  clearTimeout(toast);toast=setTimeout(()=>{$('status').hidden=true;},6000);
};

// ---------- Sections ----------
const panes=[...document.querySelectorAll('.pane')];
const links=[...document.querySelectorAll('.sidebar nav a')];
function show() {
  const wanted=location.hash.slice(1);
  const name=panes.some(p=>p.dataset.pane===wanted)?wanted:'protection';
  for(const p of panes) p.hidden=p.dataset.pane!==name;
  for(const a of links) {
    if(a.hash==='#'+name) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  }
  window.scrollTo(0,0);
  // On a phone the sections are a scrolling row: keep the current one in view.
  const nav=document.querySelector('.sidebar nav'), current=links.find(a=>a.hash==='#'+name);
  if(current && nav.scrollWidth>nav.clientWidth) nav.scrollLeft=current.offsetLeft-(nav.clientWidth-current.offsetWidth)/2;
}
window.addEventListener('hashchange',show);show();
$('appVersion').textContent='Version '+browser.runtime.getManifest().version;

// ---------- Switches and domain lists ----------
// Switches save as soon as they change. The domain lists save with Save
// settings. Each save sends only what was changed here, never the rest of the
// page, so an older Settings tab can't undo a choice made in a newer one.
const editors=['block','allow'];
const joined=v=>Array.isArray(v)?v.join('\n'):v;
function values(){
  return {...Object.fromEntries(flags.map(k=>[k,$(k).checked])),block:$('block').value,allow:$('allow').value};
}
// Nothing that writes settings works until they have loaded.
const writers=()=>[...flags.map(k=>$(k)),$('save'),$('import')];
let loaded=false, saved={};
// An import is a preview until Save settings or Discard. Holds the switches
// to save with it: those the file names, and any changed during the preview.
let preview=null;
// Saves under way for each switch. Until the last one is answered, no reply
// changes that switch, so a slow reply never flips it back.
const waiting={};
// The saved lists each editor's text started from, and that text.
const base={block:[],allow:[]}, shown={};
const edited=k=>shown[k]!==undefined && $(k).value!==shown[k];
function fillDomains(config,keepEdits) {
  for(const k of editors) {
    if(keepEdits && edited(k)) continue;
    base[k]=[...config[k]];$(k).value=joined(config[k]);shown[k]=$(k).value;
  }
}
// The banner says that settings couldn't be loaded or read.
let trouble=false;
function banner(text,actions=[]) {
  $('banner').hidden=!text;$('bannerText').textContent=text||'';
  $('bannerActions').replaceChildren(...actions.map(([label,fn,primary])=>{
    const b=document.createElement('button');b.textContent=label;b.onclick=fn;if(primary) b.className='primary';return b;
  }));
}
// Shows the settings in a reply. Unsaved edits in the domain lists stay,
// except when they were just saved or discarded.
function apply(r,action) {
  saved={...r.config};
  $('count').textContent=r.count.toLocaleString()+' domains';
  $('listVersion').textContent=r.version==='Unavailable'?'Domain list unavailable':'Version '+r.version;
  if(r.malware?.updated) $('malwareInfo').textContent=r.malware.count.toLocaleString()+' malware hosts, '+
    (r.malware.source==='downloaded'?'downloaded':'built in')+', updated '+new Date(r.malware.updated).toLocaleDateString();
  showBudget(r.rules);
  sites(r.config);
  const fresh=['info','import'].includes(action);
  if(fresh) preview=null;
  if(!preview) {
    for(const k of flags) if(!waiting[k]) $(k).checked=r.config[k];
    fillDomains(r.config,!fresh && action!=='domains');
  }
  loaded=!r.recovery;
  for(const c of writers()) c.disabled=!loaded;
  if(r.recovery) banner('Fari Guard can’t read its saved settings right now. The built-in lists still protect you. Nothing can be changed until the settings can be read again, so none of them are lost.',
    [['Try again',()=>run('info'),true]]);
  else if(fresh || trouble) banner('');
  trouble=!!r.recovery;
}
async function run(action,extras={}) {
  const key=action==='flag'?extras.key:null;
  if(key) waiting[key]=(waiting[key]||0)+1;
  if(action==='update') note('Checking the domain list…');
  let r;
  try {
    r=await browser.runtime.sendMessage({action,...extras});
    if(r.error) throw Error(r.error);
  }catch(e){
    note(e.message);
    // A failed switch goes back to its saved value, unless changed again.
    if(key && !--waiting[key] && key in saved) $(key).checked=saved[key];
    if(action==='info' && !loaded) {
      trouble=true;
      banner('Settings couldn’t load, so nothing can be changed yet. '+e.message,[['Try again',()=>run('info'),true]]);
    }
    return;
  }
  if(key) waiting[key]--;
  apply(r,action);
  if(action!=='info') note(({update:'Domain list checked.',rollback:'Built-in domain list restored.',forget:'Site reset.',flag:'Saved.'})[action]||'Settings saved.');
}
// Another Settings tab, or the toolbar button, changed something: show it.
async function follow(changed) {
  try {
    const r=await browser.runtime.sendMessage({action:changed==='filters'?'filters':'info'});
    if(r?.error) return;
    if(changed==='filters') {if(last && !acting) {showRules(r);render(r);}}
    else apply(r,'follow');
  } catch {}
}
browser.runtime.onMessage.addListener(m=>{if(['config','filters'].includes(m?.changed)) follow(m.changed);});
const profiles={balanced:'Balanced profile',streaming:'Streaming profile',strict:'Strict profile',maximum:'Maximum profile',custom:'Custom profile',off:'Protection off'};
function sites(config) {
  $('sites').replaceChildren();
  const names=[...new Set([...Object.keys(config.sites),...Object.keys(config.hidden)])].sort();
  const families=Object.keys(config.families||{}).sort();
  if(!names.length && !families.length) {el('p','No saved sites yet. Choose a profile or hide an element from the toolbar button, and the site appears here.',$('sites')).className='none';return;}
  for(const [name,family] of [...names.map(n=>[n,false]),...families.map(n=>[n,true])]) {
    const row=el('div','',$('sites'));row.className='row';
    // The browser applies a saved site to its subdomains too, until one of
    // them has its own profile.
    const alone=/^\[|^\d+(?:\.\d+){3}$|^localhost$/.test(name);
    const label=el('div','',row);el('b',alone?name:name+' and subdomains',label);
    const mode=family?config.families[name].mode:config.sites[name]?.mode;
    const unused=family && !!config.sites[name]?.mode;
    el('small',unused?'Not in use: the other profile saved on '+name+' applies':profiles[mode]||mode||'Hidden elements and exceptions',label);
    el('button','Reset',row).onclick=()=>{if(confirm('Reset settings for '+name+'?')) run('forget',{site:name,family});};
  }
}
// Each switch saves only itself, and only once Settings has loaded.
for(const c of writers()) c.disabled=true;
for(const k of flags) {
  $(k).onchange=()=>{
    if(preview) {preview.add(k);return;}
    if(loaded) run('flag',{key:k,value:$(k).checked});
  };
}
$('save').onclick=()=>{
  if(!loaded) return;
  const lists={block:$('block').value,allow:$('allow').value};
  if(preview) run('import',{...lists,flags:Object.fromEntries([...preview].map(k=>[k,$(k).checked]))});
  else run('domains',{...lists,was:base});
};
for(const k of ['update','rollback']) $(k).onclick=()=>run(k);
$('export').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(values(),null,2)],{type:'application/json'}));
  a.download='FariGuard-settings.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  try{
    const f=$('file').files[0];
    if(!f || f.size>500000) throw Error();
    const data=JSON.parse(await f.text());
    // A settings file can't turn on page blocking or network updates
    // without a local choice. Switches it doesn't name keep their value.
    const named=flags.filter(k=>k in data && !['auto','documents'].includes(k));
    if(!named.every(k=>typeof data[k]==='boolean') || !editors.every(k=>typeof data[k]==='string')) throw Error();
    preview=new Set(named);
    for(const k of named) $(k).checked=data[k];
    for(const k of editors) $(k).value=data[k];
    banner('These imported settings are shown but not saved. Switches won’t save one by one until you decide.',
      [['Save settings',()=>$('save').click(),true],['Discard',()=>run('info')]]);
  }catch{note('Invalid settings file.');}
  $('file').value='';
};

// ---------- Filter lists ----------
function el(tag,label,parent) {
  const elem=document.createElement(tag);
  elem.textContent=label;parent.append(elem);return elem;
}
const groups={ads:'Ads',privacy:'Privacy',cookies:'Cookie notices',social:'Social widgets',annoyances:'Annoyances',regions:'Regions and languages'};
// Groups open by default the first time; after that they stay as left.
const open=new Set(['ads','privacy','links']);
let first=true;
// The last failed update for each list, shown on its row.
const failed={};
let last=null,acting=false,shownRules,labels={Personal:'My filters',Georgian:'Georgian filters'};
// Built-in list versions are YYYYMMDDHHMM in UTC.
const versionDate=v=>/^\d{12}$/.test(v)?new Date(Date.UTC(+v.slice(0,4),+v.slice(4,6)-1,+v.slice(6,8))).toLocaleDateString(undefined,{timeZone:'UTC'}):'';
const plural=(n,word)=>n.toLocaleString()+' '+word+(n===1?'':'s');
const rules=s=>s?plural(s.network+s.cosmetic,'rule'):'';
function row(parent,{key,label,on,meta,bad,builtIn,home,update,toggle,remove}) {
  const line=el('div','',parent);line.className='list';line.dataset.list=key;
  line.dataset.search=(label+' '+key).toLowerCase();
  if(toggle) {
    const input=document.createElement('input');
    input.type='checkbox';input.className='switch';input.checked=on;input.setAttribute('aria-label',label);
    input.onchange=()=>toggle(input.checked);
    line.append(input);
  }
  const name=el('div','',line);name.className='name';
  const title=el('b',label,name);
  if(builtIn) el('span','Built in',title).className='tag';
  const small=el('small',meta,name);if(bad) small.className='bad';
  const tools=el('div','',line);tools.className='tools';
  if(home) {const a=el('a','Source',tools);a.href=home;a.target='_blank';a.rel='noreferrer';}
  if(update) el('button','Update',tools).onclick=update;
  if(remove) el('button','Remove',tools).onclick=remove;
}
// How many Chrome rules a list uses, when it runs as its own rules.
const chromeRules=s=>s?.chrome?plural(s.chrome,'browser rule'):'';
function showBudget(budget) {
  $('budget').textContent=budget?.limit?'Rules for downloaded lists, My filters and saved sites: '+
    budget.used.toLocaleString()+' of '+budget.limit.toLocaleString()+' that the browser allows.'+
    (budget.fallback?.length?' '+budget.fallback.join(' and ')+' block with the built-in copy until there is room.':''):'';
}
function render(r) {
  last=r;
  for(const c of r.catalog) labels[c.name]=c.label;
  const box=$('sources');box.replaceChildren();
  for(const [group,title] of Object.entries(groups)) {
    const items=r.catalog.filter(c=>c.group===group);
    const on=items.filter(c=>r.enabled.includes(c.name)).length+(group==='regions'&&r.ge?1:0);
    const total=items.length+(group==='regions'?1:0);
    const details=el('details','',box);details.className='group';details.dataset.group=group;
    if(first && on) open.add(group);
    details.open=open.has(group);
    // Searching opens groups for a moment; that isn't the person's choice.
    details.ontoggle=()=>{if(!$('listSearch').value.trim()) details.open?open.add(group):open.delete(group);};
    const summary=el('summary',title,details);
    const count=el('span',on+' of '+total+' on',summary);count.className='count'+(on?' some':'');
    if(group==='regions') row(details,{key:'Georgian',label:'Georgian · Fari Guard',on:!!r.ge,builtIn:true,
      meta:r.ge?'.ge websites and Georgian movie sites, '+rules(r.stats.Georgian):'Off',
      home:'https://github.com/Father-Web3/FariGuard/blob/main/extension/georgian.txt',
      toggle:on=>listAction('georgian',{ge:on})});
    for(const c of items) {
      const n=c.name,active=r.enabled.includes(n),built=r.builtIn?.[n],failure=r.failures[n];
      const when=built?.inUse?'Built-in copy from '+versionDate(built.version):r.dates[n]?'Updated '+new Date(r.dates[n]).toLocaleDateString():'';
      const meta=failure?'Not in use: '+failure+'. Update it or turn it off.':!active?'Off':
        failed[n]?'Couldn’t update: '+failed[n]+'. Still using '+(when?when.toLowerCase():'the saved copy')+'.':
        [when,rules(r.stats[n])].filter(Boolean).join(', ');
      row(details,{key:n,label:c.label,on:active,builtIn:!!built,home:c.home,bad:!!failure||!!(active&&failed[n]),meta,
        update:active?()=>listAction('fetchList',{name:n}):null,
        toggle:on=>listAction(on?(built?'enable':'fetchList'):'drop',{name:n})});
    }
  }
  // Lists added by link: no switch, they're removed instead.
  const added=r.links||[];
  if(added.length) {
    const details=el('details','',box);details.className='group';details.dataset.group='links';
    details.open=true;
    const summary=el('summary','Added by link',details);
    el('span',added.length+' of '+(r.maxLinks||10),summary).className='count some';
    for(const l of added) {
      const n=l.name, failure=r.failures[n];
      const meta=failure?'Not in use: '+failure+'.':failed[n]?'Couldn’t update: '+failed[n]+'. Still using the saved copy.':
        [r.dates[n]?'Updated '+new Date(r.dates[n]).toLocaleDateString():'',rules(r.stats[n]),chromeRules(r.stats[n])].filter(Boolean).join(', ');
      labels[n]=l.label;
      row(details,{key:n,label:l.label,meta,bad:!!failure||!!failed[n],home:l.url,
        update:()=>listAction('fetchList',{name:n}),
        remove:()=>{if(confirm('Remove '+l.label+'?')) listAction('removeLink',{name:n});}});
    }
  }
  showBudget(r.rules);
  $('addLink').disabled=added.length>=(r.maxLinks||10);
  first=false;
  search();
  report(r);
}
function report(r) {
  $('report').replaceChildren();
  for(const [name,reason] of Object.entries(r.failures)) {
    el('p',(labels[name]||name)+' is not in use. '+reason+'. Its saved text is kept.', $('report'));
  }
  for(const [label,s] of Object.entries(r.stats)) {
    const info=el('details','',$('report'));
    const used=s.network+s.cosmetic;
    el('summary',(labels[label]||label)+' · '+used.toLocaleString()+' active · '+s.skipped.toLocaleString()+' skipped',info);
    el('p',s.network+' network, '+s.cosmetic+' cosmetic, '+s.duplicates+' duplicates and '+s.conflicts+' opposing rules, '+s.directives+' cancellation directives and '+s.disabled+' disabled. Exceptions win at equal priority.',info);
    if(s.documents) el('p',s.documents+' document rules apply only when page blocking is on.',info);
    const chrome=s.chrome||s.chromeBuiltIn;
    if(chrome) el('p','The browser runs these as '+chrome.toLocaleString()+' blocking rules'+(s.chrome?'.':', packaged with Fari Guard.'),info);
    if(s.inactive) el('p',(s.inactive-s.unknown)+' skipped lines belong to inactive branches. '+s.unknown+' have unknown conditions.',info);
    if(s.examples.length) {
      el('b','Examples of skipped rules',info);
      for(const line of s.examples) el('code',line,info);
    }
  }
}
function search() {
  const q=$('listSearch').value.trim().toLowerCase();
  for(const g of $('sources').querySelectorAll('.group')) {
    let shown=0;
    for(const line of g.querySelectorAll('.list')) {
      line.hidden=!!q && !line.dataset.search.includes(q) && !g.dataset.group.includes(q);
      if(!line.hidden) shown++;
    }
    g.hidden=!shown;
    g.open=q?shown>0:open.has(g.dataset.group);
  }
  if(q && !$('sources').querySelector('.group:not([hidden])')) {
    const p=$('noMatch')||el('p','',$('sources'));p.id='noMatch';p.className='empty';
    p.textContent='No list matches “'+$('listSearch').value.trim()+'”.';
  } else $('noMatch')?.remove();
}
$('listSearch').oninput=search;
const busy=on=>{for(const c of document.querySelectorAll('[data-pane=lists] button,[data-pane=lists] .switch,[data-pane=filters] button')) c.disabled=on;};
// My filters: the text it started from, so saving can tell when another tab
// changed it. Unsaved edits stay.
function showRules(r) {
  if(shownRules===undefined || $('customRules').value===shownRules) $('customRules').value=r.custom;
  else if($('customRules').value!==r.custom) return;
  shownRules=$('customRules').value;
}
function rulesConflict(custom) {
  $('customRules').scrollIntoView({block:'nearest'});window.scrollTo(0,0);
  banner('My filters were changed in another Settings tab, so nothing was saved. Your text is still in the editor.',
    [['Replace them with my text',()=>{banner('');shownRules=custom;saveRules();},true],
     ['Show the saved filters',()=>{banner('');$('customRules').value=shownRules=custom;}]]);
}
async function listAction(action,extra={}) {
  busy(true);acting=true;
  const name=labels[extra.name]||extra.name;
  try {
    if(action==='fetchList') note('Downloading '+name+'…');
    if(action==='addLink') note('Downloading the list…');
    if(action==='refreshLists') note('Updating every list that is on…');
    const r=await browser.runtime.sendMessage({action,...extra});
    if(r.error) throw Error(r.error);
    if(r.conflict) return rulesConflict(r.custom);
    if(action==='rules') shownRules=r.custom;
    else showRules(r);
    if(action==='refreshLists') {
      for(const n of Object.keys(failed)) delete failed[n];
      Object.assign(failed,r.errors||{});
    }
    if(action==='fetchList') delete failed[extra.name];
    if(action==='addLink') $('linkUrl').value='';
    render(r);
    if(action==='refreshLists') {
      const names=Object.keys(r.errors||{}).map(n=>labels[n]||n), count=r.updated.length;
      // Only say everything is current when every check worked.
      note((count?'Updated '+count+(count===1?' list.':' lists.'):names.length?'No list was updated.':'Every list is up to date.')+
        (names.length?' Couldn’t update '+names.join(', ')+'. Those keep their current copy.':''));
    } else if(action!=='filters') note(({drop:name+' turned off.',enable:name+' turned on.',fetchList:name+' is up to date.',
      addLink:'List added. Reload open pages to use it.',removeLink:name+' removed.',
      georgian:extra.ge?'Georgian filters turned on.':'Georgian filters turned off.'})[action]||'Filters updated. Reload open pages to refresh hidden elements.');
  } catch(e) {
    note(e.message+' Existing filters are unchanged.');
    if(action==='fetchList' && last?.enabled.includes(extra.name)) failed[extra.name]=e.message.replace(/\.$/,'');
    if(last) render(last);
  }
  finally {busy(false);acting=false;}
}
$('updateAll').onclick=()=>listAction('refreshLists');
$('addLink').onclick=()=>{
  const url=$('linkUrl').value.trim();
  if(!url) return note('Paste the link to a filter list first.');
  listAction('addLink',{url});
};
$('linkUrl').onkeydown=e=>{if(e.key==='Enter') $('addLink').click();};
$('loadRules').onclick=()=>$('rulesFile').click();
$('rulesFile').onchange=async()=>{
  const f=$('rulesFile').files[0];
  if(!f) return;
  $('rulesFile').value='';
  if(f.size>800000) return note('File too large.');
  const text=await f.text();
  if(text.length>200000) return note('Limit 200,000 characters.');
  $('customRules').value=text;note('Review your text and select Apply filters to save it.');
};
function saveRules() {if(last) listAction('rules',{custom:$('customRules').value,was:shownRules});}
$('saveRules').onclick=saveRules;
run('info');
// Chrome and Edge let each person decide whether an extension runs in private windows.
const edge=/\bEdg\//.test(navigator.userAgent);
browser.extension.isAllowedIncognitoAccess().then(allowed=>{
  $('privateAccess').textContent=allowed
    ? 'Private windows are protected. Nothing from them is saved. There, a known malware site is stopped with the browser’s own error page, because the browser doesn’t show extension pages in private windows.'
    : edge ? 'InPrivate windows are not protected yet. Edge leaves this to you: open edge://extensions, choose Details under Fari Guard and turn on Allow in InPrivate.'
    : 'Incognito windows are not protected yet. The browser leaves this to you: open chrome://extensions, choose Details under Fari Guard and turn on Allow in Incognito.';
}).catch(()=>{});
listAction('filters');
