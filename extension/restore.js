/* Fari Guard • GPL-3.0 • Export settings and Load settings file, for Settings.
 * It loads after settings.js, when one of them is used, and works with its
 * parts of the page. Everything from a file is only ever written as text. */
'use strict';
async function exportFile() {
  // What is saved now, not what this page shows.
  const ask=async action=>{
    const r=await browser.runtime.sendMessage({action});
    if(r.error) throw Error(r.error);
    if(r.recovery) throw Error('Fari Guard can’t read its saved settings right now, so nothing was changed. Protection stays on');
    return r;
  };
  const {config}=await ask('info'), {custom,enabled,links}=await ask('filters'), {language='en'}=await browser.storage.local.get('language');
  const data={format:2,version:browser.runtime.getManifest().version,language,...Object.fromEntries(flags.map(k=>[k,config[k]])),
    block:joined(config.block),allow:joined(config.allow),sites:config.sites,families:config.families,hidden:config.hidden,
    filters:custom,lists:enabled.filter(name=>!links.some(l=>l.name===name)),links:links.map(l=>({url:l.url,title:l.label}))};
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.download='FariGuard-settings.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  if(!file && (editors.some(edited) || last && $('customRules').value!==custom)) note(t('Text you haven’t saved yet isn’t in the file.'));
}
const title=k=>$(k).closest('.setting').querySelector('b').textContent;
const some=names=>names.slice(0,5).join(', ')+(names.length>5?'…':'');
const cut=(text,length)=>text.length>length?text.slice(0,length)+'…':text;
const numbered=(text,names)=>[t(text,{n:Lang.number(names.length),names:some(names)}),true,names.length>5?names:[]];
// One part of the settings, now and in the file, as lines of text.
const difference=(now,next)=>{
  const before=new Set(now), after=new Set(next);
  return {added:[...after].filter(x=>!before.has(x)),removed:[...before].filter(x=>!after.has(x))};
};
// Request types by the names the popup has for them. A file can come from the
// other build, so these are the types of both.
const typeNames={script:'Scripts',sub_frame:'Frames',image:'Images',media:'Media',font:'Fonts',
  xmlhttprequest:'API calls',websocket:'WebSockets',beacon:'Beacons',ping:'Pings',object:'Plug-ins',main_frame:'Page visits',popup:'Popups',redirect:'Redirects',
  stylesheet:'Stylesheets',csp_report:'Error reports',webtransport:'WebTransport',webbundle:'Bundles',other:'Other requests'};
const typeName=type=>t(typeNames[type]||type);
const profileName=mode=>t(profiles[mode]);
// The sites and families of a configuration, their exceptions and hidden items.
const kinds={
  profiles:c=>[...Object.entries(c.sites).filter(([,p])=>p.mode).map(([site,p])=>describe(site,p)),
    ...Object.entries(c.families).map(([name,p])=>describe(t('{domain} and subdomains',{domain:name}),p))],
  exceptions:c=>Object.entries(c.sites).flatMap(([site,p])=>Object.entries(p.rules||{}).map(([key,value])=>{
    const [host,type]=key.split('|');
    return site+' · '+t(value==='allow'?'Allow':'Block')+' · '+host+' · '+typeName(type);
  })),
  hidden:c=>Object.entries(c.hidden).flatMap(([site,list])=>list.map(selector=>site+' · '+readable(selector)))
};
const describe=(name,{mode,types=[],clean})=>[name,profileName(mode),...(mode==='custom'?types.map(typeName):[]),...(clean?[t('Clean tracking parameters from links')]:[])].join(' · ');
const lineList=text=>text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
// What the settings file changes, each switch by its own name. What takes away
// protection, or asks another site for a list, comes first.
let saving=false;
function review() {
  if(saving) return;
  const first=[], rest=[], next=file.file, now=answered.config;
  const compare=(name,{added,removed})=>{
    if(added.length || removed.length) rest.push([t('{list}: {added} added, {removed} removed',{list:t(name),added:Lang.number(added.length),removed:Lang.number(removed.length)}),false,
      [...added.map(x=>'+ '+x),...removed.map(x=>'− '+x)]]);
  };
  for(const k of flags) if(preview.has(k) && $(k).checked!==saved[k])
    (k==='malware' && !$(k).checked?first:rest).push([t($(k).checked?'Turns on: {name}':'Turns off: {name}',{name:title(k)}),k==='malware' && !$(k).checked]);
  const lists=last?.enabled.filter(n=>!last.links.some(l=>l.name===n))||[], links=last?.links.map(l=>l.url)||[];
  if(next.lists) for(const name of lists) if(Object.hasOwn(last.builtIn,name) && !next.lists.includes(name)) first.push([t('Turns off: {name}',{name:called(name)}),true]);
  if(file.warned.length && (saved.malware || $('malware').checked)) first.push(numbered('Opens without a warning ({n}): {names}',file.warned));
  const off=c=>new Set([...Object.entries(c.sites),...Object.entries(c.families)].filter(([,p])=>p.mode==='off').map(([name])=>name));
  const config={...now,...Object.fromEntries(['sites','families','hidden'].filter(k=>next[k]).map(k=>[k,next[k]]))}, wasOff=off(now), nowOff=[...off(config)].filter(x=>!wasOff.has(x));
  if(nowOff.length) first.push(numbered('Protection off ({n}): {names}',nowOff));
  for(const l of next.links||[]) if(!links.includes(l.url)) first.push([t('Adds a list by link: {address}',{address:cut(l.url,200)}),true]);
  const filters=next.custom===undefined?null:difference(lineList(last?.custom||''),lineList(next.custom));
  // $badfilter takes a filter out of the lists, as an exception does.
  const through=filters?.added.filter(l=>/^@@|#@|[$,]badfilter(?:,|$)/.test(l))||[];
  if(through.length) first.push([t('New exceptions in My filters: {n}',{n:Lang.number(through.length)}),true,through]);
  compare('Block',file.block);compare('Allow',file.allow);
  for(const [kind,name] of [['profiles','Saved sites'],['exceptions','Saved exceptions'],['hidden','Hidden items']]) compare(name,difference(kinds[kind](now),kinds[kind](config)));
  if(filters) compare('My filters',filters);
  if(next.lists) compare('Filter lists',difference(lists.map(called),next.lists.map(called)));
  if(next.links) compare('Added by link',difference(links,next.links.map(l=>l.url)));
  if(next.language && next.language!==Lang.code) rest.push([t('Language: {name}',{name:Lang.names[next.language]})]);
  if(!first.length && !rest.length) rest.push([t('This file changes nothing.')]);
  if(file.ignored.length) rest.push([t('Not taken from the file: {names}',{names:some(file.ignored.map(k=>flags.includes(k)?title(k):cut(k,60)))})]);
  if(next.dropped) rest.push([t('Left out, because Fari Guard can’t use it: {n}',{n:Lang.number(next.dropped)})]);
  banner(t('These imported settings are shown but not saved. Switches won’t save one by one until you decide.'),
    [[t('Save settings'),()=>$('save').click(),true],[t('Discard'),()=>run('info')]],[...first,...rest]);
}
const held=['sites','families','hidden','filters','lists','links','language'];
async function openFile() {
  try{
    const f=$('file').files[0];
    if(!f) return;
    if(f.size>5000000) return note(t('File too large.'));
    const data=JSON.parse(await f.text());
    // A settings file can't turn on page blocking, DNS checks or network updates
    // without a local choice. Switches it doesn't name keep their value.
    const named=flags.filter(k=>k in data && !['auto','cname','documents'].includes(k));
    if(!named.every(k=>typeof data[k]==='boolean') || !editors.every(k=>typeof data[k]==='string')) throw Error();
    const taken=Object.fromEntries(['format',...held].filter(k=>data[k]!==undefined).map(k=>[k,data[k]]));
    if(typeof taken.language==='string' && !Object.hasOwn(Lang.names,taken.language)) taken.language='';
    if(!last) await listAction('filters');
    const found=await browser.runtime.sendMessage({action:'review',block:data.block,allow:data.allow,data:taken});
    if(found.error) {note(Lang.said(found.error));return;}
    // Named in the review: what the file has and Settings doesn't take from it.
    const ignored=Object.keys(data).filter(k=>!named.includes(k) && !editors.includes(k) && !held.includes(k) && !['format','version'].includes(k) && data[k]!==saved[k]);
    file={...found,ignored,taken};
    preview=new Set(named);
    for(const k of named) $(k).checked=data[k];
    for(const k of editors) $(k).value=data[k];
    review();window.scrollTo(0,0);
  }catch{note(t('Invalid settings file.'));}
  finally {$('file').value='';}
}
async function saveFile(lists) {
  if(saving) return;
  const {taken,file:next}=file, here=new Set([...last?.enabled||[],...last?.links.map(l=>l.url)||[]]);
  const missing=[...(next.lists||[]).filter(n=>!here.has(n) && !last?.builtIn[n]).map(called),...(next.links||[]).filter(l=>!here.has(l.url)).map(l=>l.title)];
  saving=true;
  if(missing.length) banner(t('Downloading {name}…',{name:some(missing)}));
  const r=await run('import',{...lists,flags:Object.fromEntries([...preview].map(k=>[k,$(k).checked])),data:taken});
  saving=false;
  if(!r) {if(file) review();return;}
  if(next.language && next.language!==Lang.code) {await Lang.use(next.language).catch(e=>note(Lang.said(e.message)));words();}
  if(r.failed.length) banner(t('Saved, but these lists couldn’t be downloaded: {names}. Try them again under Filter lists.',{names:r.failed.map(f=>Lang.name(f.name)+' ('+Lang.why(f.why)+')').join(', ')}),[[t('Dismiss'),settle]]);
}
