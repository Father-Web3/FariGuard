// What a settings file would change, asked before anything is saved, and what
// of it can be used at all. The same in both builds.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
for(const [build,dir] of [['Firefox','extension'],['Chromium','chromium/src']]) {
  const load=name=>require('../'+dir+'/'+name+'.js');
  const use=()=>{
    global.Engine=load('engine');global.FilterSyntax=load('syntax');global.Feeds=load('feeds');
    if(!FilterSyntax.ready) FilterSyntax.installSuffixes(fs.readFileSync(dir+'/public_suffix_list.dat','utf8'));
    return load('backup');
  };
  const source=fs.readFileSync(dir+'/background.js','utf8'), from=source.search(/(?:async )?function review\(/);
  const make=(config,listed,scams,custom='')=>{
    const Backup=use(), code=source.slice(from,source.indexOf('\n  }\n',from)+5);
    return Function('config','Backup','saved','danger','dangerInFull','facts','Filters',`const domains=s=>[...Engine.list(s,false).set];${code};return review;`)(
      {sites:{},families:{},hidden:{},...config},Backup,{custom},{set:new Set(listed)},async()=>({set:new Set(listed)}),{scams},{compile() {}});
  };
  test(build+': the sites that only a list warns about are named when a file turns that list off',async()=>{
    const review=(...rest)=>make({block:[],allow:['open.test'],...rest[0]},['both.test'],['scam.test','www.open.test','both.test']);
    const warned=async data=>[...(await review()({block:'',allow:'open.test',data})).warned].sort();
    assert.deepEqual(await warned({lists:[]}),['scam.test']);
    assert.deepEqual(await warned({lists:['EasyList']}),['scam.test']);
    assert.deepEqual(await warned({lists:['Georgian']}),[]);assert.deepEqual(await warned({}),[]);
  });
  test(build+': names what a file adds and removes, and the allowed sites that have a warning',async()=>{
    const review=make({block:['a.test','b.test'],allow:['old.test']},['bad.test','deep.shop.test'],['scam.test']);
    const r=await review({block:'b.test\nc.test\nd.test',allow:'old.test\nwww.bad.test\nshop.test\nscam.test\nfine.test'});
    assert.deepEqual({...r.block},{added:['c.test','d.test'],removed:['a.test']});assert.deepEqual({...r.allow},{added:['www.bad.test','shop.test','scam.test','fine.test'],removed:[]});
    assert.deepEqual([...r.warned].sort(),['scam.test','shop.test','www.bad.test']);
  });
  test(build+': a site that was allowed already isn’t named again',async()=>{
    const r=await make({block:[],allow:['bad.test']},['bad.test'],[])({block:'',allow:'bad.test'});
    assert.deepEqual([...r.warned],[]);
  });
  test(build+': every other way to open a site without its warning is named too',async()=>{
    const review=make({block:[],allow:[]},['one.test','two.test','three.test','four.test','five.test'],[]);
    const r=await review({block:'',allow:'',data:{sites:{'one.test':{mode:'off'},'two.test':{rules:{'two.test|main_frame':'allow'}},'five.test':{mode:'strict'}},
      families:{'three.test':{mode:'off'}},filters:'@@||four.test^$document'}});
    assert.deepEqual([...r.warned].sort(),['four.test','one.test','three.test','two.test']);
  });
  const read=(data,...rest)=>JSON.parse(JSON.stringify(use().read(data,...rest)));
  test(build+': a full file comes through as it was saved',()=>{
    const data={sites:{'news.test':{mode:'custom',types:['script','font'],clean:true,rules:{'cdn.test|script':'allow','x.test|image':'block'}},'kept.test':{rules:{'a.test|popup':'allow'}},
        '127.0.0.1':{mode:'off',types:[],clean:false,rules:{}},'[::1]':{mode:'strict',types:[],rules:{}},'localhost':{mode:'off',types:[],rules:{}}},
      families:{'shop.co.uk':{mode:'streaming',types:[],clean:false}},hidden:{'news.test':['#side','body > div:nth-of-type(2) > my-box:nth-of-type(1)']},
      language:'pt-BR',lists:['EasyList','German']};
    const links=[{url:'https://lists.test/a.txt?x=1',title:'Mine'}];
    assert.deepEqual(read({format:2,...data,links,filters:'##.x\n'}),{dropped:0,...data,links,custom:'##.x\n'});
    assert.equal(read({filters:'||a.test^\r\n##.x\r##.y\n'}).custom,'||a.test^\n##.x\n##.y\n','line ends as a text box has them');
    assert.deepEqual(read({}),{dropped:0},'a file from before 0.7.0 leaves the rest alone');
  });
  test(build+': an exception for an imageset, Firefox’s name for a picture from srcset, is one for images',()=>{
    const r=read({sites:{'news.test':{rules:{'a.test|imageset':'allow','b.test|image':'block','b.test|imageset':'allow'}}}});
    assert.deepEqual(r,{dropped:0,sites:{'news.test':{rules:{'a.test|image':'allow','b.test|image':'block'}}}});
  });
  test(build+': what Fari Guard couldn’t have saved is left out and counted',()=>{
    const sites=JSON.parse('{"__proto__":{"mode":"off"},"constructor":{"mode":"off"},"com":{"mode":"off"},"co.uk":{"mode":"off"},"a.test/x":{"mode":"off"},"A.test":{"mode":"off"},"a.test:80":{"mode":"off"},'+
      '"<b>x</b>":{"mode":"off"},"":{"mode":"off"},"u@a.test":{"mode":"off"},"one.test":{"mode":"none"},"two.test":"off","three.test":{"mode":"off","rules":[]},"four.test":{"rules":{"x.test|script":"allow","x.test|bad":"allow","x.test":"allow","*|script":"allow","x.test|script|y":"allow","y.test|script":"yes"},"extra":1}}');
    const r=read({sites});
    assert.deepEqual(r.sites,{'four.test':{rules:{'x.test|script':'allow'}}});assert.equal(r.dropped,18);
    assert.deepEqual(read({families:{'www.shop.com':{mode:'off'},'com':{mode:'off'},'github.io':{mode:'off'},'1.2.3.4':{mode:'off'},'shop.test':{mode:'off',rules:{'a|b':'allow'}}}}),
      {dropped:4,families:{'shop.test':{mode:'off',types:[]}}});
    const items=['*','body','a{}','#x, body','body > div','#a > b:nth-of-type(1)/**/','x'.repeat(900),{},'#ok'];
    assert.deepEqual(read({hidden:{'a.test':items,'b.test':'#x','c.test':['*']}}),{dropped:10,hidden:{'a.test':['#ok']}});
    assert.equal(read({hidden:{'a.test':Array.from({length:150},(_,i)=>'#i'+i)}}).hidden['a.test'].length,100);
    const links=[{url:'http://a.test/x'},{url:'javascript:alert(1)'},{url:'https://u:p@a.test/x'},{url:'https://easylist.to/easylist/easylist.txt'},{},null,'https://a.test',{url:'https://a.test/1',title:'<b>\u0000x'},{url:'https://a.test/1'}];
    assert.deepEqual(read({links}),{dropped:8,links:[{url:'https://a.test/1',title:'<b>x'}]});
    assert.equal(read({links:Array.from({length:14},(_,i)=>({url:'https://a.test/'+i}))}).links.length,10);
    assert.deepEqual(read({lists:['EasyList','EasyList','__proto__','Nope',1]}),{dropped:4,lists:['EasyList']});
    assert.deepEqual(read({language:'../x'}),{dropped:1});
  });
  test(build+': a part of another kind, or a file from a newer version, is refused as a whole',()=>{
    for(const data of [null,[],'x',{sites:[]},{sites:null},{families:'x'},{hidden:1},{filters:{}},{lists:{}},{links:'x'},{language:1},{format:'2'},{format:1.5}]) assert.throws(()=>read(data),/Invalid settings file/,JSON.stringify(data));
    assert.throws(()=>read({format:3}),/newer Fari Guard/);assert.throws(()=>read({filters:'x'.repeat(200001)}),/200,000/);
    const many=n=>Object.fromEntries(Array.from({length:n},(_,i)=>['s'+i+'.test',{mode:'off'}]));
    assert.equal(Object.keys(read({sites:many(5000)}).sites).length,5000);assert.throws(()=>read({sites:many(5001)}),/File too large/);
    assert.throws(()=>read({sites:{'a.test':{rules:Object.fromEntries(Array.from({length:5001},(_,i)=>['h'+i+'.test|script','allow']))}}}),/File too large/);
  });
}
