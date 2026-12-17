'use strict';
const $=id=>document.getElementById(id);
const flags=['auto','clean','cosmetic','popups','fonts','badge'];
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
    if(['info','settings'].includes(action)) fill(r.config);
    $('sites').replaceChildren();
    const names=[...new Set([...Object.keys(r.config.sites),...Object.keys(r.config.hidden)])].sort();
    if(!names.length) $('sites').textContent='No saved sites yet.';
    for(const name of names) {
      const row=document.createElement('div'),b=document.createElement('button');
      row.className='row';row.textContent=name+' · '+(r.config.sites[name]?.mode||'balanced');
      b.textContent='Reset';b.onclick=()=>{if(confirm('Reset settings for '+name+'?')) run('forget',{site:name});};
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
    if(!flags.every(k=>typeof data[k]==='boolean') || !['allow','block'].every(k=>typeof data[k]==='string')) throw Error();
    fill(data);note('Review the imported settings and click Save settings to apply them.');
  }catch{note('Invalid settings file.');}
  $('file').value='';
};
run('info');
