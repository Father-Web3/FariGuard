// The optional list catalog: every list checks its exact title, Fari
// List can be switched alone, and Update all compiles once.
const test=require('node:test');
const assert=require('node:assert/strict');
global.Filters=require('../extension/rules.js');
const Feeds=require('../extension/feeds.js');

const body=(title,prefix,n=300)=>'[Adblock Plus 2.0]\n! Title: '+title+'\n! Expires: 5 days\n'+
  Array.from({length:n},(_,i)=>'||'+prefix+i+'.test^').join('\n')+'\n'+'! '+'x'.repeat(16000)+'\n';
const fresh=()=>({lists:{},custom:'',dates:{},off:{Georgian:true}});
const blocks=(index,host)=>!!index.match({url:'https://'+host+'/x.js',type:'script',thirdParty:true},'news.test',host);
function serve(map) {
  const original=global.fetch;
  global.fetch=async url=>{
    const text=map[url];
    if(text===undefined) return {ok:false};
    const bytes=new TextEncoder().encode(text);let sent=false;
    return {ok:true,headers:{get:()=>String(bytes.length)},body:{getReader:()=>({
      read:async()=>sent?{done:true}:(sent=true,{done:false,value:bytes}),cancel:async()=>{}})}};
  };
  return ()=>{global.fetch=original;};
}

test('the catalog groups every list and keeps the built-in pair first',()=>{
  const r=Feeds.report(fresh(),Feeds.build(fresh()));
  assert.ok(r.catalog.length>=25);
  const groups=new Set(r.catalog.map(c=>c.group));
  assert.deepEqual([...groups],['ads','privacy','cookies','social','annoyances','regions']);
  assert.deepEqual(r.catalog.map(c=>c.name).filter(n=>['EasyList','EasyPrivacy'].includes(n)),['EasyList','EasyPrivacy']);
  for(const c of r.catalog) {
    assert.match(c.home,/^https:\/\//);
    assert.ok(c.label.length>2);
  }
});

test('a download must carry the expected title',async t=>{
  const base='https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/';
  const restore=serve({[base+'7.txt']:body('AdGuard German filter','wrong'),[base+'6.txt']:body('AdGuard German filter','de')});
  t.after(restore);
  await assert.rejects(Feeds.edit(fresh(),{action:'fetchList',name:'Japanese'}),/Unexpected list format/);
  const {index,next}=await Feeds.edit(fresh(),{action:'fetchList',name:'German'});
  assert.ok(blocks(index,'de5.test'));
  assert.ok(next.lists.German);
});

test('Fari List switches off and on without touching personal filters',async()=>{
  Feeds.install({Georgian:require('node:fs').readFileSync('extension/georgian.txt','utf8')});
  const saved={...fresh(),off:{},custom:'||mine.test^'};
  const off=await Feeds.edit(saved,{action:'drop',name:'Georgian'});
  assert.equal(off.next.off.Georgian,true);assert.equal(off.next.custom,'||mine.test^');assert.equal(off.index.stats.Georgian,undefined);
  const on=await Feeds.edit(off.next,{action:'enable',name:'Georgian'});
  assert.ok(on.index.stats.Georgian);assert.equal(on.next.custom,'||mine.test^');
});

test('Update all downloads every list that is on and keeps a failed one',async()=>{
  const saved={...fresh(),lists:{German:body('AdGuard German filter','old'),Dutch:body('AdGuard Dutch filter','nl')},dates:{German:1,Dutch:1}};
  const seen=[];
  const get=async name=>{
    seen.push(name);
    if(name==='Dutch') throw Error('offline');
    if(name==='German') return body('AdGuard German filter','new');
    throw Error('Unexpected '+name);
  };
  const {index,next,errors,updated}=await Feeds.refresh(saved,Feeds.build(saved),get);
  assert.deepEqual(seen.sort(),['Dutch','German']);
  assert.deepEqual(updated,['German']);
  assert.equal(errors.Dutch,'offline');
  assert.ok(blocks(index,'new1.test'));assert.ok(!blocks(index,'old1.test'));
  assert.ok(blocks(index,'nl1.test'));
  assert.equal(next.lists.Dutch,saved.lists.Dutch);
});

test('Update all puts back a download with almost no rules',async()=>{
  const saved={...fresh(),lists:{German:body('AdGuard German filter','keep')},dates:{German:1}};
  const get=async()=>'[Adblock Plus 2.0]\n! Title: AdGuard German filter\n||one.test^\n! '+'x'.repeat(40000);
  const {index,next,errors,updated}=await Feeds.refresh(saved,Feeds.build(saved),get);
  assert.deepEqual(updated,[]);assert.equal(errors.German,'Too few usable rules');
  assert.equal(next.lists.German,saved.lists.German);assert.ok(blocks(index,'keep1.test'));
});

const dated=(title,prefix,when)=>body(title,prefix).replace('! Expires: 5 days','! TimeUpdated: '+when+'\n! Expires: 5 days');

test('Update all still updates healthy lists when one breaks compiling',async()=>{
  const saved={...fresh(),lists:{German:body('AdGuard German filter','old'),Dutch:body('AdGuard Dutch filter','nl-old')},dates:{German:1,Dutch:1}};
  // Far past the total line limit, so compiling it throws.
  const huge='[Adblock Plus 2.0]\n! Title: AdGuard Dutch filter\n'+'||huge.test^\n'+'!x\n'.repeat(1000001);
  const get=async name=>name==='German'?body('AdGuard German filter','new'):huge;
  const {index,next,errors,updated}=await Feeds.refresh(saved,Feeds.build(saved),get);
  assert.deepEqual(updated,['German']);
  assert.match(errors.Dutch,/Too many filter lines/);
  assert.ok(blocks(index,'new1.test'));assert.ok(blocks(index,'nl-old1.test'));
  assert.equal(next.lists.Dutch,saved.lists.Dutch);
});

test('Update all skips compiling when nothing changed',async()=>{
  const saved={...fresh(),lists:{German:body('AdGuard German filter','same')},dates:{German:1}};
  const previous=Feeds.build(saved);
  const r=await Feeds.refresh(saved,previous,async()=>saved.lists.German);
  assert.equal(r.index,previous);assert.equal(r.next,saved);assert.deepEqual(r.updated,[]);
});

test('an older copy never replaces a newer one',async t=>{
  const saved={...fresh(),lists:{German:dated('AdGuard German filter','newer','2026-12-20T10:00:00+00:00')},dates:{German:1}};
  const stale=dated('AdGuard German filter','stale','2026-12-18T10:00:00+00:00');
  const r=await Feeds.refresh(saved,Feeds.build(saved),async()=>stale);
  assert.deepEqual(r.updated,[]);assert.equal(r.next.lists.German,saved.lists.German);
  const url='https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/6.txt';
  t.after(serve({[url]:stale}));
  await assert.rejects(Feeds.edit(saved,{action:'fetchList',name:'German'}),/copy in use is newer/);
});

test('a scheduled check stops before the next request once daily checks are off',async()=>{
  const saved={...fresh(),lists:{German:body('AdGuard German filter','de'),Dutch:body('AdGuard Dutch filter','nl')},dates:{German:1,Dutch:1}};
  const asked=[];let auto=true;
  const get=async name=>{asked.push(name);auto=false;return body(name==='German'?'AdGuard German filter':'AdGuard Dutch filter',name+'-new');};
  const r=await Feeds.refresh(saved,Feeds.build(saved),get,()=>!auto);
  assert.equal(asked.length,1,'no request after the opt-out');
  assert.equal(r.updated.length,1);
});

test('Update on an unchanged list saves and rebuilds nothing',async t=>{
  const url='https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/6.txt';
  const text=body('AdGuard German filter','same');
  const saved={...fresh(),lists:{German:text},dates:{German:1}};
  const index=Feeds.build(saved);
  t.after(serve({[url]:text}));
  const r=await Feeds.edit(saved,{action:'fetchList',name:'German'},index);
  assert.equal(r.unchanged,true);assert.equal(r.index,index);assert.equal(r.next,saved);
});

test('EasyList downloads must carry exactly the EasyList title',async t=>{
  t.after(serve({'https://easylist.to/easylist/easylist.txt':body('EasyList Cookie List','cookie')}));
  await assert.rejects(Feeds.edit(fresh(),{action:'fetchList',name:'EasyList'}),/Unexpected list format/);
});
