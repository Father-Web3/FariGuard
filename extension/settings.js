/* Fari Guard • GPL-3.0 */
'use strict';
const $=id=>document.getElementById(id);
const flags=['auto','clean','cosmetic','popups','fonts','badge','cname','redirects','documents','malware'];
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
}
window.addEventListener('hashchange',show);show();
$('appVersion').textContent='Version '+browser.runtime.getManifest().version;

// ---------- Switches and domain lists ----------
// Switches save as soon as they change. The domain lists save with Save settings.
const joined=v=>Array.isArray(v)?v.join('\n'):v;
function values(){
  return {...Object.fromEntries(flags.map(k=>[k,$(k).checked])),block:$('block').value,allow:$('allow').value};
}
function fill(data){
  for(const k of flags) $(k).checked=data[k];
  for(const k of ['allow','block']) $(k).value=joined(data[k]);
}
async function run(action,extras={}) {
  try {
    if(action==='update') note('Checking the domain list…');
    const r=await browser.runtime.sendMessage({action,...extras});
    if(r.error) throw Error(r.error);
    $('count').textContent=r.count.toLocaleString()+' domains';
    $('listVersion').textContent=r.version==='Unavailable'?'Domain list unavailable':'Version '+r.version;
    if(r.malware?.updated) $('malwareInfo').textContent=r.malware.count.toLocaleString()+' malware hosts, '+
      (r.malware.source==='downloaded'?'downloaded':'built in')+', updated '+new Date(r.malware.updated).toLocaleDateString();
    if(['info','settings'].includes(action)) {
      fill(r.config);
      for(const k of flags) $(k).disabled=false;
    }
    // A switch never touches the domain list editors, so unsaved edits stay.
    if(action==='flag') for(const k of flags) $(k).checked=r.config[k];
    sites(r.config);
    if(action!=='info') note(({update:'Domain list checked.',rollback:'Built-in domain list restored.',forget:'Site reset.',flag:'Saved.'})[action]||'Settings saved.');
  }catch(e){
    note(e.message);
    // After a failed switch, show what is really saved.
    if(action==='flag') run('info');
  }
}
const profiles={balanced:'Balanced profile',streaming:'Streaming profile',strict:'Strict profile',maximum:'Maximum profile',custom:'Custom profile',off:'Protection off'};
function sites(config) {
  $('sites').replaceChildren();
  const names=[...new Set([...Object.keys(config.sites),...Object.keys(config.hidden)])].sort();
  const families=Object.keys(config.families||{}).sort();
  if(!names.length && !families.length) {el('p','No saved sites yet. Choose a profile or hide an element from the toolbar button, and the site appears here.',$('sites')).className='none';return;}
  for(const [name,family] of [...names.map(n=>[n,false]),...families.map(n=>[n,true])]) {
    const row=el('div','',$('sites'));row.className='row';
    const label=el('div','',row);el('b',family?name+' and subdomains':name,label);
    const mode=family?config.families[name].mode:config.sites[name]?.mode;
    el('small',profiles[mode]||mode||'Hidden elements and exceptions',label);
    el('button','Reset',row).onclick=()=>{if(confirm('Reset settings for '+name+'?')) run('forget',{site:name,family});};
  }
}
// Each switch saves only itself, and only once Settings has loaded.
for(const k of flags) {
  $(k).disabled=true;
  $(k).onchange=()=>run('flag',{key:k,value:$(k).checked});
}
$('save').onclick=()=>run('settings',values());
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
    data.cname ??= false;
    data.redirects ??= false;
    // Files exported before malware protection existed keep the current choice.
    data.malware ??= $('malware').checked;
    data.documents=$('documents').checked;
    if(!flags.every(k=>typeof data[k]==='boolean') || !['allow','block'].every(k=>typeof data[k]==='string')) throw Error();
    // A settings file cannot turn on DNS or network updates without a local choice.
    data.cname=$('cname').checked;data.auto=$('auto').checked;
    fill(data);note('Review the imported settings and click Save settings to apply them.');
  }catch{note('Invalid settings file.');}
  $('file').value='';
};

// ---------- Filter lists ----------
function el(tag,label,parent) {
  const elem=document.createElement(tag);
  elem.textContent=label;parent.append(elem);return elem;
}
const groups={ads:'Ads',privacy:'Privacy',cookies:'Cookie notices',social:'Social widgets',annoyances:'Annoyances',regions:'Regions and languages'};
const open=new Set(['ads','privacy']);
let last=null,labels={Personal:'My filters',Georgian:'Georgian filters'};
// Built-in list versions are YYYYMMDDHHMM in UTC.
const versionDate=v=>/^\d{12}$/.test(v)?new Date(Date.UTC(+v.slice(0,4),+v.slice(4,6)-1,+v.slice(6,8))).toLocaleDateString(undefined,{timeZone:'UTC'}):'';
const rules=s=>s?(s.network+s.cosmetic).toLocaleString()+' rules':'';
function row(parent,{key,label,on,meta,bad,builtIn,home,update,toggle}) {
  const line=el('div','',parent);line.className='list';line.dataset.list=key;
  line.dataset.search=(label+' '+key).toLowerCase();
  const input=document.createElement('input');
  input.type='checkbox';input.className='switch';input.checked=on;input.setAttribute('aria-label',label);
  input.onchange=()=>toggle(input.checked);
  line.append(input);
  const name=el('div','',line);name.className='name';
  const title=el('b',label,name);
  if(builtIn) el('span','Built in',title).className='tag';
  const small=el('small',meta,name);if(bad) small.className='bad';
  const tools=el('div','',line);tools.className='tools';
  if(home) {const a=el('a','Source',tools);a.href=home;a.target='_blank';a.rel='noreferrer';}
  if(update) el('button','Update',tools).onclick=update;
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
    details.open=open.has(group) || on>0;
    details.ontoggle=()=>details.open?open.add(group):open.delete(group);
    const summary=el('summary',title,details);
    const count=el('span',on+' of '+total+' on',summary);count.className='count'+(on?' some':'');
    if(group==='regions') row(details,{key:'Georgian',label:'Georgian · Fari Guard',on:!!r.ge,builtIn:true,
      meta:r.ge?'.ge websites and Georgian movie sites, '+rules(r.stats.Georgian):'Off',
      home:'https://github.com/Father-Web3/FariGuard/blob/main/extension/georgian.txt',
      toggle:on=>listAction('georgian',{ge:on})});
    for(const c of items) {
      const n=c.name,active=r.enabled.includes(n),built=r.builtIn?.[n],failure=r.failures[n];
      const when=built?.inUse?'Built-in copy from '+versionDate(built.version):r.dates[n]?'Updated '+new Date(r.dates[n]).toLocaleDateString():'';
      row(details,{key:n,label:c.label,on:active,builtIn:!!built,home:c.home,bad:!!failure,
        meta:failure?'Not in use: '+failure+'. Update it or turn it off.':!active?'Off':[when,rules(r.stats[n])].filter(Boolean).join(', '),
        update:active?()=>listAction('fetchList',{name:n}):null,
        toggle:on=>listAction(on?(built?'enable':'fetchList'):'drop',{name:n})});
    }
  }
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
    if(q && shown) g.open=true;
  }
  if(q && !$('sources').querySelector('.group:not([hidden])')) {
    if(!$('noMatch')) {const p=el('p','No list matches “'+$('listSearch').value.trim()+'”.',$('sources'));p.id='noMatch';p.className='empty';}
  } else $('noMatch')?.remove();
}
$('listSearch').oninput=search;
const busy=on=>{for(const c of document.querySelectorAll('[data-pane=lists] button,[data-pane=lists] .switch,[data-pane=filters] button')) c.disabled=on;};
async function listAction(action,extra={}) {
  busy(true);
  const name=labels[extra.name]||extra.name;
  try {
    if(action==='fetchList') note('Downloading '+name+'…');
    if(action==='refreshLists') note('Updating every list that is on…');
    const r=await browser.runtime.sendMessage({action,...extra});
    if(r.error) throw Error(r.error);
    if(action==='filters') $('customRules').value=r.custom;
    render(r);
    if(action==='refreshLists') {
      const failed=Object.keys(r.errors||{}).map(n=>labels[n]||n);
      note((r.updated.length?'Updated '+r.updated.length+(r.updated.length===1?' list.':' lists.'):'Every list is up to date.')+
        (failed.length?' Could not update '+failed.join(', ')+'.':''));
    } else if(action!=='filters') note(({drop:name+' turned off.',enable:name+' turned on.',fetchList:name+' is up to date.',
      georgian:extra.ge?'Georgian filters turned on.':'Georgian filters turned off.'})[action]||'Filters updated. Reload open pages to refresh hidden elements.');
  } catch(e) {
    note(e.message+' Existing filters are unchanged.');
    if(last) render(last);
  }
  finally {busy(false);}
}
$('updateAll').onclick=()=>listAction('refreshLists');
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
$('saveRules').onclick=()=>{if(last) listAction('rules',{custom:$('customRules').value,ge:!!last.ge});};
run('info');
// Firefox lets each person decide whether an extension runs in private windows.
browser.extension.isAllowedIncognitoAccess().then(allowed=>{
  $('privateAccess').textContent=allowed
    ? 'Private windows are protected. Nothing from them is saved.'
    : 'Private windows are not protected yet. Firefox leaves this to you: open about:addons, choose Fari Guard and set Run in Private Windows to Allow.';
}).catch(()=>{});
listAction('filters');
