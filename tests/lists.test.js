// The built-in EasyList and EasyPrivacy copies: unmodified, recorded in
// NOTICE.md, packaged, and compiled by Fari Guard's own engine.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
global.Filters=require('../extension/rules.js');
const Feeds=require('../extension/feeds.js');

const files={EasyList:'easylist.txt',EasyPrivacy:'easyprivacy.txt'};
const read=name=>fs.readFileSync('extension/'+files[name]);
const notice=fs.readFileSync('extension/NOTICE.md','utf8');

for(const name of Object.keys(files)) {
  test(name+' is an unmodified copy recorded in NOTICE.md',()=>{
    const data=read(name), head=data.toString('utf8',0,4000);
    assert.match(head,new RegExp('^! Title: '+name+'\\s*$','m'));
    assert.match(head,/^! Licen[cs]e: https:\/\/easylist\.to\/pages\/licence\.html\s*$/m);
    const version=/^! Version: (\d{12})\s*$/m.exec(head)[1];
    const digest=createHash('sha256').update(data).digest('hex');
    assert.ok(notice.includes(files[name]+' is an unmodified copy of '+name+', version '+version+','),'NOTICE.md version');
    assert.ok(notice.includes('SHA-256 '+digest+'.'),'NOTICE.md SHA-256');
  });
}

test('both builds hold the same built-in data, and say so',()=>{
  const names=[...Object.values(files),'georgian.txt','malware.txt','light.txt','public_suffix_list.dat'];
  for(const name of names) assert.ok(fs.readFileSync('extension/'+name).equals(fs.readFileSync('chromium/src/'+name)),name);
  const block=text=>/<!-- built-in lists -->.+<!-- \/built-in lists -->/s.exec(text)[0];
  assert.equal(block(fs.readFileSync('chromium/src/NOTICE.md','utf8')),block(notice));
});

test('the built-in copies carry a real date, at most a day ahead',()=>{
  const head=name=>fs.readFileSync('extension/'+name,'utf8').slice(0,4000);
  const day=/^! Version: (\d{4})\.?(\d\d)\.?(\d\d)/m;
  const found={'light.txt':/^# Version: (\d{4})\.(\d\d)(\d\d)\./m,'easylist.txt':day,'easyprivacy.txt':day,'georgian.txt':day,
    'malware.txt':/^#\s*Updated:\s*(\d{4})-(\d\d)-(\d\d)T/m};
  for(const [name,pattern] of Object.entries(found)) {
    const date=pattern.exec(head(name)).slice(1).join('-'), at=new Date(date+'T00:00:00Z');
    assert.ok(at.getTime()<=Date.now()+86400000,name+' '+date);
    assert.equal(at.toISOString().slice(0,10),date,name);
  }
});

test('both copies are packaged',()=>{
  const build=fs.readFileSync('build.py','utf8');
  for(const file of Object.values(files)) assert.ok(build.includes("'"+file+"'"),file);
});

test('the built-in copies compile on a fresh install, with no saved settings',()=>{
  Feeds.install({EasyList:read('EasyList').toString(),EasyPrivacy:read('EasyPrivacy').toString()});
  const fresh={lists:{},custom:'',dates:{}};
  assert.deepEqual(Feeds.active(fresh),['EasyList','EasyPrivacy']);
  const started=performance.now();
  const index=Feeds.build(fresh);
  const ms=performance.now()-started;
  console.log('Compiled EasyList and EasyPrivacy in '+Math.round(ms)+' ms');
  for(const name of Object.keys(files)) {
    const s=index.stats[name], used=s.network+s.cosmetic;
    console.log(name+': '+s.network+' network, '+s.cosmetic+' cosmetic, '+s.skipped+' skipped');
    assert.ok(used>10000,name+' usable rules');
    assert.ok(used/(used+s.skipped)>0.9,name+' supported share');
  }
  const report=Feeds.report(fresh,index);
  assert.equal(report.builtIn.EasyList.inUse,true);
  assert.equal(report.builtIn.EasyPrivacy.inUse,true);
  assert.ok(ms<20000,'compile time');
});
