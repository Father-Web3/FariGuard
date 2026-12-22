/* Fari Guard for Chromium • GPL-3.0 • Deterministic package build.
 * Node 18 or later, no dependencies. Run from anywhere:
 *
 *   node chromium/build.js
 *
 * Writes chromium/dist/unpacked/ (load it from chrome://extensions with
 * Developer mode on), chromium/dist/FariGuard-chromium.zip for the Chrome
 * Web Store and Edge Add-ons, and chromium/dist/SHA256SUMS.
 */
'use strict';
const fs=require('fs'), path=require('path'), zlib=require('zlib'), crypto=require('crypto');
const root=__dirname, src=path.join(root,'src'), dist=path.join(root,'dist'), out=path.join(dist,'unpacked');
const need=name=>require(path.join(src,name));

global.StandIns=need('stand-ins.js');
global.FilterSyntax=need('syntax.js');
global.FariLayout=need('layout.js');
const Engine=need('engine.js'), Filters=need('rules.js'), Dnr=need('dnr.js');
const text=name=>fs.readFileSync(path.join(src,name),'utf8');
FilterSyntax.installSuffixes(text('public_suffix_list.dat'));

const manifest=JSON.parse(text('manifest.json'));
if(manifest.manifest_version!==3) throw Error('Chromium needs Manifest V3');

// ---------- Rule sets ----------
const resources=Dnr.resourceFiles(Filters.substitutes);
// Each packaged list compiles on its own, because each has its own switch:
// a rule both lists share must stay in both, or turning one off would drop it.
const easyList=Dnr.compileLists(Filters,{EasyList:text('easylist.txt')},resources);
const easyPrivacy=Dnr.compileLists(Filters,{EasyPrivacy:text('easyprivacy.txt')},resources);
const main={lists:{...easyList.lists,...easyPrivacy.lists},index:{stats:{...easyList.index.stats,...easyPrivacy.index.stats}}};
const georgian=Dnr.compileLists(Filters,{Georgian:text('georgian.txt')},resources);
if(georgian.lists.Georgian.documents.length) throw Error('Georgian page rules need their own rule set');
const light=Engine.list(text('light.txt'));
// The worker reads the packaged copy with a plain split. It must give the
// same domains as the full check.
const trusted=Dnr.trustedDomains(text('light.txt'));
if(trusted.version!==light.version || trusted.set.size!==light.set.size || [...light.set].some(d=>!trusted.set.has(d)))
  throw Error('light.txt needs the full check: Dnr.trustedDomains differs from Engine.list');
// The same check as a downloaded copy gets in the extension.
global.Engine=Engine;global.Filters=Filters;
const Feeds=need('feeds.js'), hostList=Feeds.readMalware(text('malware.txt')), malware=[...hostList.set];

// Local stand-ins replace blocked tag scripts that pages call into.
const standIns=StandIns.keys().map(key=>{
  const [host,...rest]=key.split('/'), pathname='/'+rest.join('/');
  const file='/stand-ins/'+key.replace(/[^a-z0-9.]+/gi,'-')+'.js';
  const escape=s=>s.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
  return {file,source:StandIns.source(key),rule:{priority:Dnr.P.standIn,
    action:{type:'redirect',redirect:{extensionPath:file}},
    condition:{regexFilter:'^https://'+escape(host)+escape(pathname)+'([?#]|$)',resourceTypes:['script'],requestMethods:['get']}}};
});

const sets={
  core:[Dnr.domainRule(Engine.builtin),Dnr.adPaths,...standIns.map(s=>s.rule)],
  easylist:main.lists.EasyList.rules,
  'easylist-documents':main.lists.EasyList.documents,
  easyprivacy:main.lists.EasyPrivacy.rules,
  'easyprivacy-documents':main.lists.EasyPrivacy.documents,
  georgian:georgian.lists.Georgian.rules,
  hagezi:[Dnr.domainRule(light.set)],
  malware:[Dnr.domainRule(malware,Dnr.P.malware)]
};
const declared=manifest.declarative_net_request.rule_resources;
if(JSON.stringify(declared.map(r=>r.id))!==JSON.stringify(Object.keys(sets))) throw Error('manifest.json rule sets differ from build.js');
for(const r of declared) if(r.path!=='rules/'+r.id+'.json') throw Error('Unexpected path for '+r.id);
const enabledCount=declared.filter(r=>r.enabled).reduce((n,r)=>n+sets[r.id].length,0);
// Chrome guarantees 30,000 static rules; the rest comes from a shared pool.
if(enabledCount>30000) throw Error('Enabled rule sets hold '+enabledCount+' rules, over the 30,000 Chrome guarantees');
const regexCount=Object.values(sets).flat().filter(r=>r.condition.regexFilter).length;
if(regexCount>1000) throw Error('Too many regular expression rules: '+regexCount);

// ---------- Files ----------
const files=new Map();
const put=(name,data)=>files.set(name,Buffer.isBuffer(data)?data:Buffer.from(data));
const copy=['manifest.json','background.js','compat.js','dnr.js','stand-ins.js','engine.js','syntax.js','layout.js','rules.js',
  'feeds.js','cosmetics.js','content.js','popup.html','popup.js','settings.html','settings.js','blocked.html','blocked.js',
  'style.css','shield.svg','toolbar.svg','light.txt','easylist.txt','easyprivacy.txt','malware.txt','georgian.txt',
  'public_suffix_list.dat','LICENSE','NOTICE.md','icons/16.png','icons/32.png','icons/48.png','icons/128.png'];
for(const name of copy) put(name,fs.readFileSync(path.join(src,name)));
for(const [id,list] of Object.entries(sets)) put('rules/'+id+'.json',JSON.stringify(Dnr.number(list)));
for(const {path:p,bytes} of resources.values()) put(p.slice(1),Buffer.from(bytes));
for(const s of standIns) put(s.file.slice(1),s.source);
const stats={};
for(const [name,s] of Object.entries({...main.index.stats,...georgian.index.stats})) {
  const id=name.toLowerCase();
  stats[name]={...s,chromeBuiltIn:sets[id].length};
}
put('rules/stats.json',JSON.stringify(stats));
// What a waking worker needs of the packaged lists, prepared in advance: the
// index of their element hiding and pop-up rules, a description of each list,
// and the public suffixes one per line. The worker compiles the same texts
// with the same code when it has to, and gets the same index.
Feeds.install({EasyList:text('easylist.txt'),EasyPrivacy:text('easyprivacy.txt'),Georgian:text('georgian.txt')});
const defaults={lists:{},custom:'',ge:true,dates:{},off:{},links:{}};
const facts=Feeds.facts(defaults,body=>Dnr.describe(body,FilterSyntax,Filters));
if(facts.used.length!==3 || facts.used.some(([,f])=>!f.packaged)) throw Error('Unexpected default lists');
const {Personal,...sources}=Feeds.sources(defaults);
const index=Filters.prepare(Dnr.slimSources(sources,''));
if(Filters.load(index).styles('news.example').generic.length<1000) throw Error('The prepared index looks incomplete');
put('prepared/index.json',index);
put('prepared/lists.json',JSON.stringify({key:Dnr.indexKey(facts.used,''),facts,
  domains:{version:light.version,count:light.set.size},hosts:{updated:hostList.updated,count:malware.length}}));
put('prepared/suffixes.txt',FilterSyntax.prepared());
// Every file the manifest names must be in the package.
const named=[...Object.values(manifest.icons),...Object.values(manifest.action.default_icon),manifest.action.default_popup,
  manifest.options_ui.page,manifest.background.service_worker,...manifest.content_scripts.flatMap(c=>c.js),...declared.map(r=>r.path)];
for(const name of named) if(!files.has(name)) throw Error('Missing '+name);

// ---------- Package ----------
fs.rmSync(out,{recursive:true,force:true});
for(const [name,data] of files) {
  fs.mkdirSync(path.dirname(path.join(out,name)),{recursive:true});
  fs.writeFileSync(path.join(out,name),data);
}
// A plain ZIP with fixed dates and sorted names, so the same source always
// gives the same bytes.
const table=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++) c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=buf=>{let c=0xffffffff;for(const b of buf) c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
function zip(entries) {
  const local=[], central=[];let offset=0;
  for(const [name,data] of entries) {
    const packed=zlib.deflateRawSync(data,{level:9}), nameBytes=Buffer.from(name), crc=crc32(data);
    const head=Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(0x0800,6);head.writeUInt16LE(8,8);
    head.writeUInt16LE(0,10);head.writeUInt16LE(0x21,12);head.writeUInt32LE(crc,14);
    head.writeUInt32LE(packed.length,18);head.writeUInt32LE(data.length,22);head.writeUInt16LE(nameBytes.length,26);head.writeUInt16LE(0,28);
    local.push(head,nameBytes,packed);
    const dir=Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x0800,8);dir.writeUInt16LE(8,10);
    dir.writeUInt16LE(0,12);dir.writeUInt16LE(0x21,14);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(packed.length,20);
    dir.writeUInt32LE(data.length,24);dir.writeUInt16LE(nameBytes.length,28);dir.writeUInt32LE(0,30);dir.writeUInt32LE(0,34);
    dir.writeUInt32LE(0,38);dir.writeUInt32LE(offset,42);
    central.push(dir,nameBytes);
    offset+=30+nameBytes.length+packed.length;
  }
  const dir=Buffer.concat(central), end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,dir,end]);
}
const archive=zip([...files].sort(([a],[b])=>a<b?-1:a>b?1:0));
fs.writeFileSync(path.join(dist,'FariGuard-chromium.zip'),archive);
const digest=crypto.createHash('sha256').update(archive).digest('hex');
fs.writeFileSync(path.join(dist,'SHA256SUMS'),digest+'  FariGuard-chromium.zip\n');
const total=declared.filter(r=>r.enabled).map(r=>r.id+' '+sets[r.id].length).join(', ');
console.log('FariGuard-chromium.zip',manifest.version,digest);
console.log('Rules on by default:',enabledCount,'('+total+')');
