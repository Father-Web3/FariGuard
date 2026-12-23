// The copy of a list that an update replaced is saved with the update, unless
// there is no room for it. The same in both builds.
const test=require('node:test');
const assert=require('node:assert/strict');
for(const [build,dir] of [['Firefox','extension'],['Chromium','chromium/src']]) {
  const use=()=>{global.Engine=require('../'+dir+'/engine.js');return require('../'+dir+'/feeds.js');};
  // Storage that holds so many characters.
  const make=(room,data={})=>{
    const db={data,removed:[],set:async x=>{
      const next={...db.data,...structuredClone(x)};
      if(JSON.stringify(next).length>room) throw Error('QuotaExceededError: over its quota');
      db.data=next;
    },remove:async keys=>{for(const k of [].concat(keys)) {delete db.data[k];db.removed.push(k);}}};
    return db;
  };
  const run=async(room,data,earlier,replaced,options)=>{
    const db=make(room,data), checks={refused:{},over:{},earlier};
    let error='';
    await use().keep(db,checks,x=>db.set({filters:'n'.repeat(100),...x}),replaced,options).catch(e=>{error=e.message;});
    return {db,checks,error};
  };
  const old={text:'o'.repeat(300),date:5};
  test(build+': the replaced copy is saved in the same call',async()=>{
    const {db,checks,error}=await run(5000,{},{},{A:old});
    assert.equal(error,'');assert.deepEqual(db.data,{filters:'n'.repeat(100),'earlier:A':old.text,checks:{refused:{},over:{},earlier:{A:{date:5}}}});
    assert.deepEqual(checks.earlier,{A:{date:5}});
    const back=await run(5000,db.data,checks.earlier,{A:{...old,date:6}},{undo:true});
    assert.deepEqual(back.checks.earlier,{A:{date:6,undo:true}});
  });
  test(build+': without room for it, the update is saved alone',async()=>{
    const {db,checks,error}=await run(400,{},{},{A:old});
    assert.equal(error,'');assert.equal(db.data.filters.length,100);assert.ok(!('earlier:A' in db.data));assert.deepEqual(checks.earlier,{});
  });
  test(build+': the copy from before makes room for the list itself',async()=>{
    const {db,checks,error}=await run(400,{'earlier:A':'x'.repeat(290),'earlier:B':'b'},{A:{date:1},B:{date:2}},{A:old});
    assert.equal(error,'');assert.equal(db.data.filters.length,100);assert.ok(!('earlier:A' in db.data));assert.equal(db.data['earlier:B'],'b');assert.deepEqual(checks.earlier,{B:{date:2}});
  });
  test(build+': when nothing can be saved, everything stays',async()=>{
    const {db,checks,error}=await run(50,{x:1},{},{A:old});
    assert.match(error,/quota/);assert.deepEqual(db.data,{x:1});assert.deepEqual(checks.earlier,{});
    // Going back never drops the copy that is left.
    const back=await run(400,{'earlier:A':'x'.repeat(200)},{A:{date:1}},{A:old},{undo:true});
    assert.match(back.error,/quota/);assert.equal(back.db.data['earlier:A'].length,200);assert.deepEqual(back.checks.earlier,{A:{date:1}});
  });
  test(build+': a list that is off takes its copy along, and damaged records are left out',async()=>{
    const {db,checks}=await run(5000,{'earlier:A':'a','earlier:B':'b'},{A:{date:1},B:{date:2}},{},{gone:['A','C']});
    assert.deepEqual(db.removed,['earlier:A']);assert.deepEqual(checks.earlier,{B:{date:2}});
    assert.deepEqual(use().copies({A:{date:1,undo:true,version:'2',x:1},B:{date:'1'},C:null,D:{date:3,undo:1}}),{A:{date:1,undo:true,version:'2'},D:{date:3}});
    for(const bad of [undefined,null,[],'x']) assert.deepEqual(use().copies(bad),{});
  });
  test(build+': versions of the domain and malware lists give their date',()=>{
    const f=use().published;
    assert.equal(f('2026.1222.0743.41'),Date.UTC(2026,11,22,7,43));assert.equal(f('2026-12-22T07:43:41Z'),Date.UTC(2026,11,22,7,43));assert.equal(f('20261222'),Date.UTC(2026,11,22));assert.equal(f(''),0);
  });
  test(build+': a copy the person went back to stays until the package or the publisher has a newer one',async()=>{
    const Feeds=use();
    global.FilterSyntax=require('../'+dir+'/syntax.js');global.FariLayout=require('../'+dir+'/layout.js');global.Filters=require('../'+dir+'/rules.js');
    const list=(version,host)=>'[Adblock Plus 2.0]\n! Version: '+version+'\n! Title: EasyList\n||'+host+'.test^\n'+Array.from({length:900},(_,i)=>'||ad-server-number-'+i+'.test^').join('\n')+'\n';
    const pack=list('202612010000','pack'), a=list('202612100000','a'), b=list('202612200000','b');
    Feeds.install({EasyList:pack});
    const start={lists:{},custom:'',dates:{},off:{},links:{}}, only=x=>Feeds.sources(x).EasyList;
    const first=await Feeds.edit({...start,lists:{EasyList:b},dates:{EasyList:9},over:{EasyList:202612010000}},{action:'goBack',name:'EasyList',copy:{text:a,date:7}},null);
    assert.equal(only(first.next),a);assert.equal(first.next.dates.EasyList,7);assert.deepEqual(first.replaced,{EasyList:{text:b,date:9,version:'202612200000'}});
    // The same package keeps it, a newer one takes over.
    assert.equal(only(first.next),a);
    const back=await Feeds.edit(first.next,{action:'goBack',name:'EasyList',copy:{text:pack,date:1}},null);
    assert.equal(only(back.next),pack);assert.deepEqual(back.next.lists,{},'the packaged copy isn’t stored');
    Feeds.install({EasyList:list('202612150000','newer')});
    assert.match(only(first.next),/newer\.test/);
    // The copy that was left isn’t taken again, the one after it is.
    Feeds.install({EasyList:pack});
    const c=list('202612210000','c'), left={EasyList:b};
    let r=await Feeds.refresh(first.next,null,async()=>b,undefined,{left});
    assert.deepEqual([r.updated,r.next],[[],first.next]);
    r=await Feeds.refresh(first.next,null,async()=>c,undefined,{left});
    assert.equal(only(r.next),c);assert.deepEqual(r.replaced,{EasyList:{text:a,date:7,version:'202612100000'}});
    await assert.rejects(Feeds.edit(start,{action:'goBack',name:'EasyList',copy:{}},null),/no earlier copy/);
  });
}
