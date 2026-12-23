/* Fari Guard • GPL-3.0 */
'use strict';
const $=id=>document.getElementById(id), t=Lang.t;
// The texts in the tables below are translated where they are shown.
// DNS alias checks and redirect checks are Firefox features, so they're absent here.
const flags=['auto','clean','cosmetic','popups','fonts','badge','documents','malware'];
let toast;
const note=text=>{
  $('status').hidden=false;$('status').textContent=text;
  clearTimeout(toast);toast=setTimeout(()=>{$('status').hidden=true;},6000);
};

// ---------- Sections ----------
const panes=[...document.querySelectorAll('.pane')];
const links=[...document.querySelectorAll('.sidebar nav a')];
// What takes time or comes late in a section is drawn when that section is
// open: the filter lists, the rules in use, the saved sites, private windows. Until
// then the newest drawing waits here.
const undrawn={};
let section;
function draw(name,work) {
  undrawn[name]=work;
  if(section===name) drawSection();
}
function drawSection() {
  const work=undrawn[section];
  delete undrawn[section];work?.();
}
function show() {
  const wanted=location.hash.slice(1), started=!section;
  const name=section=panes.some(p=>p.dataset.pane===wanted)?wanted:'protection';
  for(const p of panes) p.hidden=p.dataset.pane!==name;
  for(const a of links) {
    if(a.hash==='#'+name) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  }
  if(undrawn[name]) {drawSection();if(acting) busy(true);}
  // A new page is at the top, unless the address names something in it. Asking
  // for more here would lay the page out twice: now, and once it is filled in.
  if(!started || document.getElementById(wanted)) window.scrollTo(0,0);
  if(started) requestAnimationFrame(reveal); else reveal();
}
function reveal() {
  // On a phone the sections are a scrolling row: keep the current one in view.
  const nav=document.querySelector('.sidebar nav'), current=links.find(a=>a.hash==='#'+section);
  if(current && nav.scrollWidth>nav.clientWidth) nav.scrollLeft=current.offsetLeft-(nav.clientWidth-current.offsetWidth)/2;
}
window.addEventListener('hashchange',show);show();

// ---------- Switches and domain lists ----------
// Switches save as soon as they change. The domain lists save with Save
// settings. Each save sends only what was changed here, never the rest of the
// page, so an older Settings tab can't undo a choice made in a newer one.
const editors=['block','allow'];
const joined=v=>Array.isArray(v)?v.join('\n'):v;
// Nothing that writes settings works until they have loaded.
const writers=()=>[...flags.map(k=>$(k)),$('save'),$('import'),$('export')];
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
// The button that puts back the copy a list had before its last update, or the
// newer one after that. The time is there when both are from one day.
function backLabel({date,undo},now) {
  const same=now && date%86400000 && new Date(now).toDateString()===new Date(date).toDateString();
  return t(undo?'Use the newer copy again ({date})':'Go back to the last copy ({date})',{date:Lang.date(date,same?{dateStyle:'medium',timeStyle:'short'}:undefined)});
}
function backButtons(earlier={}) {
  for(const name of ['HaGeZi','malware']) {
    const b=$(name==='HaGeZi'?'backHaGeZi':'backMalware');
    b.hidden=!earlier[name];
    if(earlier[name]) {b.textContent=backLabel(earlier[name]);b.onclick=()=>run('goBack',{name});}
  }
}
// Only an unpacked copy can have its files replaced behind the browser's back.
// Then the worker still runs the scripts from before. Restarting is up to the
// person: some browsers turn off an unpacked copy that restarts while developer
// mode is off.
let replaced=false;
async function restart() {
  const r=await browser.runtime.sendMessage({action:'idle'}).catch(()=>{});
  // A worker from before this version doesn't know the question.
  if(r?.error==='Another filter update is running') return note(Lang.said(r.error));
  chrome.runtime.reload();
}
async function compare(code) {
  const {version}=chrome.runtime.getManifest();
  replaced=code!==version && (await chrome.management?.getSelf().catch(()=>null))?.installType==='development';
  if(replaced && !trouble && !file && !conflict) settle();
}
// The page has one banner. A question that is open goes before the notice about
// replaced files, which comes back once it is answered.
let conflict=false;
function settle() {
  if(file) review();
  else if(replaced) banner(t('The files of Fari Guard were replaced, but the browser still runs part of the old version. Restart Fari Guard to finish. This page will close.'),[[t('Restart Fari Guard'),restart,true]]);
  else banner('');
}
function banner(text,actions=[],lines=[]) {
  $('banner').hidden=!text;$('bannerText').textContent=text||'';
  $('bannerList').hidden=!lines.length;
  $('bannerList').replaceChildren(...lines.map(([line,first,more])=>{
    const item=document.createElement('li');if(first) item.className='first';
    if(more?.length) {
      const box=el('details','',item);el('summary',line,box);el('pre',more.join('\n'),box);
    } else item.textContent=line;
    return item;
  }));
  $('bannerActions').replaceChildren(...actions.map(([label,fn,primary])=>{
    const b=document.createElement('button');b.textContent=label;b.onclick=fn;if(primary) b.className='primary';return b;
  }));
}
// Shows the settings in a reply. Unsaved edits in the domain lists stay,
// except when they were just saved or discarded.
function apply(r,action) {
  answered=r;
  saved={...r.config};
  $('count').textContent=Lang.count(r.count,'{n} domain','{n} domains');
  $('listVersion').textContent=r.version==='Unavailable'?t('Domain list unavailable'):t('Version {version}',{version:r.version});
  if(r.malware?.updated) $('malwareInfo').textContent=t(r.malware.source==='downloaded'?'{n} malware hosts, downloaded, updated {date}':'{n} malware hosts, built in, updated {date}',
    {n:Lang.number(r.malware.count),date:Lang.date(r.malware.updated)});
  showBudget(r.rules);
  draw('sites',()=>sites(r.config));
  if(r.earlier) backButtons(r.earlier);
  const fresh=['info','import'].includes(action);
  if(fresh) preview=file=null;
  if(!preview) {
    for(const k of flags) if(!waiting[k]) $(k).checked=r.config[k];
    fillDomains(r.config,!fresh && action!=='domains');
  }
  loaded=!r.recovery;
  for(const c of writers()) c.disabled=!loaded;
  if(r.recovery) banner(t('Fari Guard can’t read its saved settings right now. The built-in lists still protect you. Nothing can be changed until the settings can be read again, so none of them are lost.'),
    [[t('Try again'),()=>run('info'),true]]);
  else if(fresh || trouble) {conflict=false;settle();}
  else if(file && !conflict) review();
  trouble=!!r.recovery;
  compare(r.code);
}
// The first answer to info and filters is already on its way (opening.js).
function ask(action,extras) {
  const answer=opening.answers[action];
  delete opening.answers[action];
  return answer||browser.runtime.sendMessage({action,...extras});
}
async function run(action,extras={}) {
  const key=action==='flag'?extras.key:null;
  if(key) waiting[key]=(waiting[key]||0)+1;
  if(action==='update') note(t('Checking the domain list…'));
  if(action==='goBack') $('backHaGeZi').disabled=$('backMalware').disabled=true;
  let r;
  try {
    r=await ask(action,extras);
    await Lang.ready;
    if(r.error) throw Error(r.error);
  }catch(e){
    await Lang.ready;
    note(Lang.said(e.message));
    if(action==='goBack') $('backHaGeZi').disabled=$('backMalware').disabled=false;
    // A failed switch goes back to its saved value, unless changed again.
    if(key && !--waiting[key] && key in saved) $(key).checked=saved[key];
    if(action==='info' && !loaded) {
      trouble=true;
      banner(Lang.join(t('Settings couldn’t load, so nothing can be changed yet.'),Lang.said(e.message)),[[t('Try again'),()=>run('info'),true]]);
    }
    return;
  }
  if(key) waiting[key]--;
  $('backHaGeZi').disabled=$('backMalware').disabled=false;
  apply(r,action);
  if(action==='update' && r.unchanged) note(Lang.join(t('Domain list checked.'),t('The malware list wasn’t updated: {why}.',{why:Lang.why(r.unchanged)})));
  else if(action!=='info') note(t({update:'Domain list checked.',rollback:'Built-in domain list restored.',forget:'Site reset.',show:'The item is back. Reload the page to see it.',goBack:'The other copy is in use now.',flag:'Saved.'}[action]||'Settings saved.'));
  return r;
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
opening.listening();
const profiles={balanced:'Balanced profile',streaming:'Streaming profile',strict:'Strict profile',maximum:'Maximum profile',custom:'Custom profile',off:'Protection off'};
// The items hidden by hand on a site, the newest first. They are drawn when
// someone opens them.
const unfolded=new Set();
const readable=selector=>selector.replace(/^body > /,'').replace(/:nth-of-type\((\d+)\)/g,' $1').replaceAll(' > ',' › ');
function hiddenItems(site,list,parent) {
  const box=el('details','',parent);
  el('summary',Lang.count(list.length,'{n} hidden item','{n} hidden items'),box);
  const draw=()=>{for(const selector of [...list].reverse()) {
    const line=el('div','',box);el('code',readable(selector),line).title=selector;
    el('button',t('Show again'),line).onclick=()=>run('show',{site,selector});
  }};
  if(box.open=unfolded.has(site)) draw();
  box.ontoggle=()=>{
    if(box.open===unfolded.has(site)) return;
    if(box.open) {unfolded.add(site);draw();}
    else {unfolded.delete(site);box.replaceChildren(box.firstChild);}
  };
}
// Drawing a list again, and buttons that are off for a moment, take the
// keyboard's place away. It goes back to the same place in the list.
let keyAt;
const keyStops=box=>[...box.querySelectorAll('button,input,a[href],summary')];
document.addEventListener('focusin',e=>{
  const box=e.target.closest('#sources,#sites');
  keyAt=box && {box,at:keyStops(box).indexOf(e.target)};
});
document.addEventListener('pointerdown',()=>{keyAt=undefined;});
function refocus() {
  if(!keyAt || document.activeElement!==document.body) return;
  const all=keyStops(keyAt.box);
  (all[keyAt.at]||all.at(-1))?.focus({preventScroll:true});
}
function sites(config) {
  $('sites').replaceChildren();
  const names=[...new Set([...Object.keys(config.sites),...Object.keys(config.hidden)])].sort();
  const families=Object.keys(config.families||{}).sort();
  if(!names.length && !families.length) {el('p',t('No saved sites yet. Choose a profile or hide an element from the toolbar button, and the site appears here.'),$('sites')).className='none';return;}
  for(const [name,family] of [...names.map(n=>[n,false]),...families.map(n=>[n,true])]) {
    const row=el('div','',$('sites'));row.className='row';
    // The browser applies a saved site to its subdomains too, until one of
    // them has its own profile.
    const alone=/^\[|^\d+(?:\.\d+){3}$|^localhost$/.test(name);
    const label=el('div','',row);el('b',alone?name:t('{domain} and subdomains',{domain:name}),label);
    const mode=family?config.families[name].mode:config.sites[name]?.mode;
    const unused=family && !!config.sites[name]?.mode;
    el('small',unused?t('Not in use: the other profile saved on {site} applies',{site:name}):t(profiles[mode]||mode||'Hidden elements and exceptions'),label);
    el('button',t('Reset'),row).onclick=()=>{if(confirm(t('Reset settings for {site}?',{site:name}))) run('forget',{site:name,family});};
    if(!family && config.hidden[name]?.length) hiddenItems(name,config.hidden[name],row);
  }
  refocus();
}
// Each switch saves only itself, and only once Settings has loaded.
for(const c of writers()) c.disabled=true;
for(const k of flags) {
  $(k).onchange=()=>{
    if(preview) {preview.add(k);review();return;}
    if(loaded) run('flag',{key:k,value:$(k).checked});
  };
}
$('save').onclick=()=>{
  if(!loaded) return;
  const lists={block:$('block').value,allow:$('allow').value};
  if(preview) saveFile(lists);
  else run('domains',{...lists,was:base});
};
for(const k of ['update','rollback']) $(k).onclick=async()=>{
  $('update').disabled=$('rollback').disabled=true;
  try {await run(k);} finally {$('update').disabled=$('rollback').disabled=false;}
};
// Parts of this page that are seldom used are in files of their own, which load
// once when they are needed: export and Load settings file, and the report.
// file: what the review of a settings file needs to know about it.
let file=null;
const parts={};
const part=name=>parts[name]??=new Promise((done,fail)=>{
  const script=document.createElement('script');
  script.src=name;script.onload=done;script.onerror=()=>{delete parts[name];script.remove();fail(Error('Reload this page and try again'));};
  document.body.append(script);
});
const using=(name,work)=>part(name).then(work).catch(e=>note(Lang.said(e.message)));
$('export').onclick=()=>using('restore.js',()=>exportFile());
$('import').onclick=()=>$('file').click();
$('file').onchange=()=>using('restore.js',()=>openFile());
let reportWords;
$('problem').onclick=()=>using('report.js',async()=>{reportWords=await Report.show($('reportBox'));});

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
let last=null,acting=false,shownRules,labels={Personal:'My filters'};
const called=key=>Lang.name(labels[key]||key);
// Built-in list versions are YYYYMMDDHHMM in UTC.
const versionDate=v=>/^\d{12}$/.test(v)?Lang.date(Date.UTC(+v.slice(0,4),+v.slice(4,6)-1,+v.slice(6,8)),{timeZone:'UTC'}):'';
const rules=s=>s?Lang.count(s.network+s.cosmetic,'{n} rule','{n} rules'):'';
const updated=ms=>ms?t('Updated {date}',{date:Lang.date(ms)}):'';
function row(parent,{key,label,on,meta,bad,builtIn,home,update,toggle,remove,back}) {
  const line=el('div','',parent);line.className='list';line.dataset.list=key;
  line.dataset.search=(label+' '+key+' '+(labels[key]||'')).toLowerCase();
  if(toggle) {
    const input=document.createElement('input');
    input.type='checkbox';input.className='switch';input.checked=on;input.setAttribute('aria-label',label);
    input.onchange=()=>toggle(input.checked);
    line.append(input);
  }
  const name=el('div','',line);name.className='name';
  const title=el('b',label,name);
  if(builtIn) el('span',t('Built in'),title).className='tag';
  const small=el('small',meta,name);if(bad) small.className='bad';
  if(back) {const b=el('button',back,name);b.className='back';b.onclick=()=>listAction('goBack',{name:key});}
  const tools=el('div','',line);tools.className='tools';
  if(home) {const a=el('a',t('Source'),tools);a.href=home;a.target='_blank';a.rel='noreferrer';}
  if(update) el('button',t('Update'),tools).onclick=update;
  if(remove) el('button',t('Remove'),tools).onclick=remove;
}
// How many Chrome rules a list uses, when it runs as its own rules.
const chromeRules=s=>s?.chrome?Lang.count(s.chrome,'{n} browser rule','{n} browser rules'):'';
function showBudget(budget) {
  $('budget').textContent=budget?.limit?Lang.join(
    t('Rules for downloaded lists, My filters and saved sites: {n} of {max} that the browser allows.',{n:Lang.number(budget.used),max:Lang.number(budget.limit)}),
    budget.fallback?.length?t('Using the built-in copy until there is room: {names}.',{names:budget.fallback.join(', ')}):''):'';
}
function render(r) {
  last=r;
  for(const c of r.catalog) labels[c.name]=c.label;
  for(const l of r.links||[]) labels[l.name]=l.label;
  backButtons(r.earlier);
  draw('lists',()=>drawLists(r));
  draw('filters',()=>report(r));
  showBudget(r.rules);
}
function drawLists(r) {
  const back=n=>r.earlier?.[n] && r.enabled.includes(n)?backLabel(r.earlier[n],r.builtIn?.[n]?.inUse?0:r.dates[n]):'';
  const box=$('sources');box.replaceChildren();
  for(const [group,title] of Object.entries(groups)) {
    const items=r.catalog.filter(c=>c.group===group);
    const on=items.filter(c=>r.enabled.includes(c.name)).length;
    const total=items.length;
    const details=el('details','',box);details.className='group';details.dataset.group=group;details.dataset.title=t(title).toLowerCase();
    if(first && on) open.add(group);
    details.open=open.has(group);
    // Searching opens groups for a moment; that isn't the person's choice.
    details.ontoggle=()=>{if(!$('listSearch').value.trim()) details.open?open.add(group):open.delete(group);};
    const summary=el('summary',t(title),details);
    const count=el('span',t('{on} of {total} on',{on,total}),summary);count.className='count'+(on?' some':'');
    for(const c of items) {
      const n=c.name,active=r.enabled.includes(n),built=r.builtIn?.[n],failure=r.failures[n];
      const issued=built?.inUse?versionDate(built.version):'', why=failed[n] && Lang.why(failed[n]);
      const meta=failure?t('Not in use: {why}. Update it or turn it off.',{why:Lang.why(failure)}):!active?t('Off'):
        !why?[issued?t('Built-in copy from {date}',{date:issued}):updated(r.dates[n]),rules(r.stats[n])].filter(Boolean).join(', '):
        issued?t('Couldn’t update: {why}. Still using the built-in copy from {date}.',{why,date:issued}):
        r.dates[n]?t('Couldn’t update: {why}. Still using the copy from {date}.',{why,date:Lang.date(r.dates[n])}):
        t('Couldn’t update: {why}. Still using the saved copy.',{why});
      row(details,{key:n,label:Lang.name(c.label),on:active,builtIn:!!built,home:c.home,bad:!!failure||!!(active&&failed[n]),meta,back:back(n),
        update:active?()=>listAction('fetchList',{name:n}):null,
        toggle:on=>listAction(on?(built?'enable':'fetchList'):'drop',{name:n})});
    }
  }
  // Lists added by link: no switch, they're removed instead.
  const added=r.links||[];
  if(added.length) {
    const details=el('details','',box);details.className='group';details.dataset.group='links';details.dataset.title=t('Added by link').toLowerCase();
    details.open=true;
    const summary=el('summary',t('Added by link'),details);
    el('span',t('{n} of {max}',{n:added.length,max:r.maxLinks||10}),summary).className='count some';
    for(const l of added) {
      const n=l.name, failure=r.failures[n];
      const meta=failure?t('Not in use: {why}.',{why:Lang.why(failure)}):failed[n]?t('Couldn’t update: {why}. Still using the saved copy.',{why:Lang.why(failed[n])}):
        !r.enabled.includes(n)?t('Not downloaded yet. Press Update.'):[updated(r.dates[n]),rules(r.stats[n]),chromeRules(r.stats[n])].filter(Boolean).join(', ');
      row(details,{key:n,label:l.label,meta,back:back(n),bad:!!failure||!!failed[n],home:l.url,
        update:()=>listAction('fetchList',{name:n}),
        remove:()=>{if(confirm(t('Remove {name}?',{name:l.label}))) listAction('removeLink',{name:n});}});
    }
  }
  $('addLink').disabled=added.length>=(r.maxLinks||10);
  first=false;
  search();refocus();
}
function report(r) {
  $('report').replaceChildren();
  for(const [name,reason] of Object.entries(r.failures)) {
    el('p',t('{name} is not in use. {why}. Its saved text is kept.',{name:called(name),why:Lang.why(reason)}),$('report'));
  }
  for(const [label,s] of Object.entries(r.stats)) {
    const info=el('details','',$('report'));
    const used=s.network+s.cosmetic;
    el('summary',called(label)+' · '+t('{n} active',{n:Lang.number(used)})+' · '+t('{n} skipped',{n:Lang.number(s.skipped)}),info);
    el('p',t('Network: {network}. Hiding: {cosmetic}. Duplicates: {duplicates}. Opposing: {conflicts}. Cancellation lines: {directives}. Disabled: {disabled}. Exceptions win at equal priority.',
      Object.fromEntries(['network','cosmetic','duplicates','conflicts','directives','disabled'].map(k=>[k,Lang.number(s[k])]))),info);
    if(s.documents) el('p',t('Page visit rules, used only while page blocking is on: {n}.',{n:Lang.number(s.documents)}),info);
    const chrome=s.chrome||s.chromeBuiltIn;
    if(chrome) el('p',t(s.chrome?'Blocking rules the browser runs for these: {n}.':'Blocking rules the browser runs for these, packaged with Fari Guard: {n}.',{n:Lang.number(chrome)}),info);
    if(s.inactive) el('p',t('Skipped because they are for another browser: {n}. Skipped because their condition is unknown: {unknown}.',{n:Lang.number(s.inactive-s.unknown),unknown:Lang.number(s.unknown)}),info);
    if(s.examples.length) {
      el('b',t('Examples of skipped rules'),info);
      for(const line of s.examples) el('code',line,info);
    }
  }
}
function search() {
  const q=$('listSearch').value.trim().toLowerCase();
  for(const g of $('sources').querySelectorAll('.group')) {
    let shown=0;
    for(const line of g.querySelectorAll('.list')) {
      line.hidden=!!q && !line.dataset.search.includes(q) && !g.dataset.group.includes(q) && !g.dataset.title.includes(q);
      if(!line.hidden) shown++;
    }
    g.hidden=!shown;
    g.open=q?shown>0:open.has(g.dataset.group);
  }
  if(q && !$('sources').querySelector('.group:not([hidden])')) {
    const p=$('noMatch')||el('p','',$('sources'));p.id='noMatch';p.className='empty';
    p.textContent=t('No list matches “{text}”.',{text:$('listSearch').value.trim()});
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
  conflict=true;
  banner(t('My filters were changed in another Settings tab, so nothing was saved. Your text is still in the editor.'),
    [[t('Replace them with my text'),()=>{conflict=false;settle();shownRules=custom;saveRules();},true],
     [t('Show the saved filters'),()=>{conflict=false;settle();$('customRules').value=shownRules=custom;}]]);
}
async function listAction(action,extra={}) {
  busy(true);acting=true;
  const name=extra.name && called(extra.name);
  try {
    if(action==='fetchList') note(t('Downloading {name}…',{name}));
    if(action==='addLink') note(t('Downloading the list…'));
    if(action==='refreshLists') note(t('Updating every list that is on…'));
    const r=await ask(action,extra);
    await Lang.ready;
    if(r.error) throw Error(r.error);
    if(r.conflict) return rulesConflict(r.custom);
    if(action==='rules') shownRules=r.custom;
    else showRules(r);
    if(action==='refreshLists') {
      for(const n of Object.keys(failed)) delete failed[n];
      Object.assign(failed,r.errors||{});
    }
    if(['fetchList','goBack'].includes(action)) delete failed[extra.name];
    if(action==='addLink') $('linkUrl').value='';
    render(r);
    if(action==='refreshLists') {
      const names=Object.keys(r.errors||{}).map(called), count=r.updated.length;
      // Only say everything is current when every check worked.
      note(Lang.join(count?Lang.count(count,'Updated {n} list.','Updated {n} lists.'):names.length?t('No list was updated.'):t('Every list is up to date.'),
        names.length?t('Couldn’t update {names}. Those keep their current copy.',{names:names.join(', ')}):''));
    } else if(action!=='filters') note(t({drop:'{name} turned off.',enable:'{name} turned on.',fetchList:'{name} is up to date.',goBack:'The other copy is in use now.',
      addLink:'List added. Reload open pages to use it.',removeLink:'{name} removed.'}[action]||'Filters updated. Reload open pages to refresh hidden elements.',{name}));
  } catch(e) {
    note(Lang.join(Lang.said(e.message),t('Existing filters are unchanged.')));
    if(action==='fetchList' && last?.enabled.includes(extra.name)) failed[extra.name]=e.message.replace(/\.$/,'');
    if(last) render(last);
  }
  finally {busy(false);acting=false;refocus();}
}
$('updateAll').onclick=()=>listAction('refreshLists');
$('addLink').onclick=()=>{
  const url=$('linkUrl').value.trim();
  if(!url) return note(t('Paste the link to a filter list first.'));
  listAction('addLink',{url});
};
$('linkUrl').onkeydown=e=>{if(e.key==='Enter') $('addLink').click();};
$('loadRules').onclick=()=>$('rulesFile').click();
$('rulesFile').onchange=async()=>{
  const f=$('rulesFile').files[0];
  if(!f) return;
  $('rulesFile').value='';
  if(f.size>800000) return note(t('File too large.'));
  let text;
  try {text=await f.text();} catch(e) {return note(Lang.said(e.message));}
  if(text.length>200000) return note(t('Limit 200,000 characters.'));
  $('customRules').value=text;note(t('Review your text and select Apply filters to save it.'));
};
// Chrome 145 can keep Windows line ends that were pasted. Setting the text later
// changes them, and it would look like a change made elsewhere.
function saveRules() {if(last) listAction('rules',{custom:$('customRules').value.replace(/\r\n?/g,'\n'),was:shownRules});}
$('saveRules').onclick=saveRules;

// ---------- Language ----------
for(const [code,name] of Object.entries(Lang.names)) {
  const option=el('option',name,$('language'));option.value=code;option.lang=code;
}
let allowedInPrivate, answered;
// Everything the scripts have written, again, in the language in use. The
// texts in the HTML file are Lang's own work.
function words() {
  $('language').value=Lang.code;
  $('appVersion').textContent=t('Version {version}',{version:browser.runtime.getManifest().version});
  if(allowedInPrivate!==undefined) showPrivate();
  if(answered) apply(answered,'follow');
  if(last) render(last);
  reportWords?.();
}
$('language').onchange=async()=>{
  const next=$('language').value;
  try {if(!await Lang.use(next)) return;$('status').hidden=true;}
  catch(e) {note(Lang.said(e.message));}
  words();
};
// Another Settings tab changed it. Not storage.onChanged: the browser would
// send this page a copy of everything that is saved, each time.
Lang.follow(words);
Lang.ready.then(words);
run('info');listAction('filters');
// Chrome and Edge let each person decide whether an extension runs in private windows.
const edge=/\bEdg\//.test(navigator.userAgent);
const privateNote=allowed=>t(allowed
    ? 'Private windows are protected. Nothing from them is saved. There, a known malware site is stopped with the browser’s own error page, because the browser doesn’t show extension pages in private windows.'
    : edge ? 'InPrivate windows are not protected yet. Edge leaves this to you: open edge://extensions, choose Details under Fari Guard and turn on Allow in InPrivate.'
    : 'Incognito windows are not protected yet. The browser leaves this to you: open chrome://extensions, choose Details under Fari Guard and turn on Allow in Incognito.');
const showPrivate=()=>draw('browsing',()=>{$('privateAccess').textContent=privateNote(allowedInPrivate);});
browser.extension.isAllowedIncognitoAccess().then(async allowed=>{
  await Lang.ready;allowedInPrivate=allowed;showPrivate();
}).catch(()=>{});
