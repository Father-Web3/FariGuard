// The cases both builds must decide the same way, against the rules this build
// makes. chrome.py asks Chrome about the same file, and tests/shared.test.js
// runs it through the Firefox build. See the notes at its top.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=path.join(__dirname,'..','src');
global.FilterSyntax=require(path.join(src,'syntax.js'));
global.FariLayout=require(path.join(src,'layout.js'));
const Filters=require(path.join(src,'rules.js')), Engine=require(path.join(src,'engine.js')), Dnr=require(path.join(src,'dnr.js'));
const StandIns=require(path.join(src,'stand-ins.js')), Causes=require(path.join(src,'causes.js')), {winner,outcome}=require('./model.js');
const {differences,groups,causes}=require('../../tests/shared/decisions.json');
const BUILD='chromium', PAGE='https://news.test/';
FilterSyntax.installSuffixes(fs.readFileSync(path.join(src,'public_suffix_list.dat'),'utf8'));

const named={'{malware}':'malware-site.test','{easylist}':'bundled-ad.test'};
const fill=text=>text.replace(/\{\w+\}/g,name=>named[name]);
const files=Dnr.resourceFiles(Filters.substitutes), builtIn={EasyList:'||bundled-ad.test^',EasyPrivacy:'||googletagmanager.com^'};

// The rules Chrome holds with these filters and settings: the packaged sets,
// with short lists in place of the real ones, and the dynamic rules.
function rulesFor({filters=[],settings={},off=[]}) {
  const config={...structuredClone(Engine.defaults),...settings}, personal=filters.map(fill).join('\n');
  const compiled=(name,body)=>{const list=Dnr.compileLists(Filters,{[name]:body},files).lists[name];return config.documents?[...list.rules,...list.documents]:list.rules;};
  return [Dnr.domainRule(Engine.builtin),Dnr.adPaths,...StandIns.keys().map(key=>Dnr.standIn(key).rule),
    ...Object.entries(builtIn).filter(([name])=>!off.includes(name)).flatMap(([name,body])=>compiled(name,body)),
    ...(config.malware?[Dnr.domainRule(['malware-site.test'],Dnr.P.malware)]:[]),
    ...Dnr.settings(config,{warningUrl:'chrome-extension://id/blocked.html',malware:config.malware?['malware-site.test']:[]}),...compiled('Personal',personal)];
}

for(const group of groups) test('shared decisions: '+group.name,()=>{
  const rules=rulesFor(group);
  for(const {url:address,type,page=PAGE,frame,method,expect} of group.requests) {
    const url=fill(address), top=new URL(page).hostname;
    assert.equal(outcome(winner(rules,{url,type,method,page:top,site:frame?new URL(frame).hostname:top}),url),expect[BUILD]??expect,
      type+' '+url+' on '+page+(frame?' in '+frame:''));
  }
});

test('every listed difference is real, and every difference is listed',()=>{
  const seen=new Set();
  for(const {name,requests} of groups) for(const {url,expect,difference} of requests) {
    const label=name+': '+url;
    assert.equal(typeof expect==='object',!!difference,label);
    if(!difference) continue;
    assert.ok(Object.hasOwn(differences,difference),label);assert.notEqual(expect.firefox,expect.chromium,label);
    assert.deepEqual(Object.keys(expect).sort(),['chromium','firefox'],label);
    seen.add(difference);
  }
  assert.deepEqual([...seen].sort(),Object.keys(differences).sort());
});

for(const {name,site,family,tried=[],rows,first,last} of causes) test('shared causes: '+name,()=>{
  const list=rows.map(([host,type,count,kind,filter])=>({key:host+'|'+type,host,type,count,by:[{kind,list:'A list',filter}]}));
  // The order they came in doesn't matter.
  for(const order of [list,[...list].reverse()]) {
    const ranked=Causes.rank(order,{site,family,tried});
    assert.equal(ranked.length,list.length);
    assert.equal(ranked[0].likely?ranked[0].row.key:null,first);
    assert.equal(!!ranked[0].why,!!first);
    assert.ok(ranked.slice(1).every(r=>!r.likely));
    if(last) assert.equal(ranked.at(-1).row.key,last);
  }
});
