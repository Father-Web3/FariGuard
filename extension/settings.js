'use strict';
const $=id=>document.getElementById(id);
const flags=['auto','clean','cosmetic','popups','fonts','badge','cname','redirects','documents','malware'];
const note=t=>{ $('status').hidden=false;$('status').textContent=t; };
function values(){
  return {...Object.fromEntries(flags.map(k=>[k,$(k).checked])),block:$('block').value,allow:$('allow').value};
}
function fill(data){
  for(const k of flags) $(k).checked=data[k];
  for(const k of ['allow','block']) $(k).value=Array.isArray(data[k])?data[k].join('\n'):data[k];
}
async function run(action,extras={}) {
  try {
    if(action==='update') note('Checking list…');
    const r=await browser.runtime.sendMessage({action,...extras});
    if(r.error) throw Error(r.error);
    $('count').textContent=r.count.toLocaleString()+' domains · v'+r.version;
    if(r.malware?.updated) $('malwareInfo').textContent=r.malware.count.toLocaleString()+' hosts, '+r.malware.source+', updated '+new Date(r.malware.updated).toLocaleDateString()+'.';
    if(['info','settings'].includes(action)) fill(r.config);
    $('sites').replaceChildren();
    const names=[...new Set([...Object.keys(r.config.sites),...Object.keys(r.config.hidden)])].sort();
    const families=Object.keys(r.config.families||{}).sort();
    if(!names.length && !families.length) $('sites').textContent='No saved sites yet.';
    for(const [name,family] of [...names.map(n=>[n,false]),...families.map(n=>[n,true])]) {
      const row=document.createElement('div'),b=document.createElement('button');
      row.className='row';row.textContent=name+(family?' and subdomains · '+r.config.families[name].mode:' · '+(r.config.sites[name]?.mode||'site rules'));
      b.textContent='Reset';b.onclick=()=>{if(confirm('Reset settings for '+name+'?')) run('forget',{site:name,family});};
      row.append(b);$('sites').append(row);
    }
    if(action!=='info') note(({update:'List checked.',rollback:'Bundled list restored.',forget:'Site reset.'})[action]||'Settings saved.');
  }catch(e){note(e.message);}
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
const el=(tag,label,parent)=>{
  const elem=document.createElement(tag);
  elem.textContent=label;parent.append(elem);return elem;
};
const names={Turkish:'AdGuard Turkish',Russian:'AdGuard Russian',Cookies:'EasyList Cookie List · cookie banners'};
// Built-in list versions are YYYYMMDDHHMM in UTC.
const versionDate=v=>/^\d{12}$/.test(v)?new Date(Date.UTC(+v.slice(0,4),+v.slice(4,6)-1,+v.slice(6,8))).toLocaleDateString(undefined,{timeZone:'UTC'}):'packaged copy';
async function listAction(action,name) {
  const inputs=$('subscriptions').querySelectorAll('button');
  inputs.forEach(b=>b.disabled=true);
  try {
    if(action==='fetchList') note('Downloading '+(names[name]||name)+'…');
    const r=await browser.runtime.sendMessage({action,name,ge:$('ge').checked,custom:$('customRules').value});
    if(r.error) throw Error(r.error);
    if(action==='filters') {
      $('ge').checked=r.ge;$('customRules').value=r.custom;
      $('advanced').open=!!(r.ge||r.custom);
    }
    $('sources').replaceChildren();$('report').replaceChildren();
    for(const n of r.available) {
      const active=r.enabled.includes(n), builtIn=r.builtIn?.[n];
      const row=el('div','',$('sources'));row.className='row';
      const title=el('div','',row);el('b',names[n]||n,title);
      const state=!active?'Off':builtIn?.inUse?'Built in · '+versionDate(builtIn.version):'Updated '+new Date(r.dates[n]).toLocaleDateString();
      el('small',r.failures[n]?'Inactive · update or remove':state,title);
      const buttons=el('div','',row);
      if(builtIn && !active) {el('button','Turn on',buttons).onclick=()=>listAction('enable',n);continue;}
      el('button',active?'Update':'Enable',buttons).onclick=()=>listAction('fetchList',n);
      if(active) el('button',builtIn?'Turn off':'Remove',buttons).onclick=()=>listAction('drop',n);
    }
    for(const [name,reason] of Object.entries(r.failures)) {
      el('p',name+' is inactive. '+reason+'. The saved text has been retained.', $('report'));
    }
    if(Object.keys(r.stats).length) el('h3','Filter report',$('report'));
    for(const [label,s] of Object.entries(r.stats)) {
      const info=el('details','',$('report'));
      const used=s.network+s.cosmetic;
      el('summary',label+' · '+used.toLocaleString()+' active · '+s.skipped.toLocaleString()+' skipped',info);
      el('p',s.network+' network, '+s.cosmetic+' cosmetic, '+s.duplicates+' duplicates and '+s.conflicts+' opposing rules, '+s.directives+' cancellation directives and '+s.disabled+' disabled. Exceptions win at equal priority.',info);
      if(s.documents) el('p',s.documents+' document rules apply only when page blocking is enabled.',info);
      if(s.inactive) el('p',(s.inactive-s.unknown)+' skipped lines belong to inactive branches. '+s.unknown+' have unknown conditions.',info);
      if(s.examples.length) {
        el('b','Examples of skipped rules',info);
        for(const line of s.examples) el('code',line,info);
      }
    }
    if(action!=='filters') note('Filters updated. Reload open pages to refresh hidden elements.');
  } catch(e) {note(e.message+' Existing filters are unchanged.');}
  finally {inputs.forEach(b=>b.disabled=false);}
}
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
$('saveRules').onclick=()=>listAction('rules');
run('info');
// Firefox lets each person decide whether an extension runs in private windows.
browser.extension.isAllowedIncognitoAccess().then(allowed=>{
  $('privateAccess').textContent=allowed
    ? 'Private windows are protected. Nothing from them is saved.'
    : 'Private windows are not protected yet. Firefox leaves this to you: open about:addons, choose Fari Guard and set Run in Private Windows to Allow.';
}).catch(()=>{});
listAction('filters');
