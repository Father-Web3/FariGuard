'use strict';
// .github/publish-release.sh, with a stand-in for gh that keeps the tags and
// releases in a file. Publishing can't be tried on GitHub without a release.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawnSync}=require('node:child_process');
const script=path.join(__dirname,'..','.github','publish-release.sh');
const fake=`#!/usr/bin/env node
const fs=require('fs'), file=process.env.FAKE, s=JSON.parse(fs.readFileSync(file,'utf8')), [what,verb,...rest]=process.argv.slice(2);
const save=()=>fs.writeFileSync(file,JSON.stringify(s)), fail=text=>{console.error('gh: '+text);process.exit(1);};
if(s.down) fail('Bad gateway (HTTP 502)');
if(what==='api') {
  if(/releases\\?/.test(verb)) {for(const [name,r] of Object.entries(s.releases)) if(r.draft && rest.join(' ').includes('"'+name+'"')) console.log(7);process.exit(0);}
  const [,kind,name]=/(releases\\/tags|git\\/ref\\/tags|commits\\/tags)\\/(.+)$/.exec(verb);
  // As GitHub answers for a tag that isn't there.
  if(kind==='commits/tags' && !s.tags[name]) fail('No commit found for SHA: tags/'+name+' (HTTP 422)');
  if(kind==='releases/tags' ? s.releases[name]&&!s.releases[name].draft : s.tags[name]) console.log(s.tags[name]||'found'); else fail('Not Found (HTTP 404)');
} else {
  const name=rest[0], has=flag=>rest.includes(flag), value=flag=>rest[rest.indexOf(flag)+1];
  s.calls.push([verb,...rest]);
  if(verb==='create') {
    if(!has('--draft')) throw Error('a release must start as a draft');
    s.releases[name]={draft:true,target:value('--target'),files:rest.slice(1,rest.indexOf('--draft'))};
    if(s.race) s.tags[name]=s.race;
  } else {
    const release=s.releases[name];
    if(!release || !has('--draft=false')) throw Error('a public release may be locked');
    release.draft=false;s.tags[name]??=release.target;
  }
  save();
}`;
function publish(state) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'release-')), file=path.join(dir,'state.json');
  fs.writeFileSync(path.join(dir,'gh'),fake,{mode:0o755});
  fs.writeFileSync(file,JSON.stringify({tags:{},releases:{},calls:[],...state}));
  const run=spawnSync('bash',[script,'v1.2.3','Fari Guard 1.2.3','notes.md','true','a.zip','b.zip','SHA256SUMS'],{encoding:'utf8',
    env:{...process.env,PATH:dir+path.delimiter+process.env.PATH,FAKE:file,GITHUB_REPOSITORY:'a/b',GITHUB_SHA:'good',GITHUB_STEP_SUMMARY:path.join(dir,'summary')}});
  const after=JSON.parse(fs.readFileSync(file,'utf8'));
  fs.rmSync(dir,{recursive:true});
  return {code:run.status,text:run.stderr,release:after.releases['v1.2.3'],tag:after.tags['v1.2.3'],calls:after.calls.map(c=>c[0]).join()};
}
test('a release gets all its files as a draft and is public afterwards',()=>{
  const r=publish({});
  assert.equal(r.code,0,r.text);
  assert.deepEqual([r.calls,r.tag,r.release.draft,r.release.files],['create,edit','good',false,['a.zip','b.zip','SHA256SUMS']]);
  assert.equal(publish({tags:{'v1.2.3':'good'}}).code,0,'the tag may be there already, at this commit');
});
test('nothing is published over a release or a tag, or when GitHub gives no answer',()=>{
  for(const [state,text] of [[{releases:{'v1.2.3':{draft:false}},tags:{'v1.2.3':'good'}},/already released/],
    [{tags:{'v1.2.3':'other'}},/already points at other/],[{releases:{'v1.2.3':{draft:true}}},/draft/],[{down:true},/Nothing was published/]]) {
    const r=publish(state);
    assert.equal(r.code,1);assert.match(r.text,text);assert.equal(r.calls,'');
  }
});
test('a tag that somebody makes in the meantime leaves the release a draft',()=>{
  const r=publish({race:'other'});
  assert.equal(r.code,1);assert.match(r.text,/left as a draft/);
  assert.deepEqual([r.calls,r.release.draft],['create',true]);
});
test('both builds are also tested in the oldest browser they support',()=>{
  const root=path.join(__dirname,'..'), read=name=>fs.readFileSync(path.join(root,name),'utf8');
  const firefox=JSON.parse(read('extension/manifest.json')).browser_specific_settings.gecko.strict_min_version;
  const chrome=JSON.parse(read('chromium/src/manifest.json')).minimum_chrome_version;
  // The step that names the version, up to the next step or job.
  const step=(file,key)=>read('.github/workflows/'+file).split(/\n(?= {6}- | {2}\w)/).find(s=>new RegExp('^ +'+key+': ','m').test(s))||'';
  for(const file of ['check.yml','release.yml']) {
    const s=step(file,'FIREFOX_OLDEST');
    assert.equal(/FIREFOX_OLDEST: '(.+)'/.exec(s)?.[1],firefox,file);
    assert.match(s,/FIREFOX_SHA256: [0-9a-f]{64}\n?/);assert.match(s,/sha256sum -c/);
    for(const run of ['tests/firefox.py','tests/browser/run.py']) assert.ok(s.includes(run),file+' runs '+run);
  }
  for(const file of ['chromium.yml','release.yml']) {
    const s=step(file,'CHROME_OLDEST');
    assert.equal(/CHROME_OLDEST: (\d+)\./.exec(s)?.[1],chrome,file);
    for(const run of ['chromium/tests/chrome.py','chromium/tests/browser/run.py']) assert.ok(s.includes(run),file+' runs '+run);
  }
});
test('the oldest Chrome is compared with a known checksum before it runs',()=>{
  for(const file of ['chromium.yml','release.yml']) {
    const s=fs.readFileSync(path.join(__dirname,'..','.github','workflows',file),'utf8');
    assert.match(s,/CHROME_SHA256: [0-9a-f]{64}\n/,file);
    assert.ok(/chrome-linux64\.zip"\n +echo "\$CHROME_SHA256 {2}\$RUNNER_TEMP\/chrome\.zip" \| sha256sum -c -\n +unzip /.test(s),file);
  }
});
