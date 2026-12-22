// What a settings file would change, asked before anything is saved.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
for(const [build,file] of [['Firefox','extension/background.js'],['Chromium','chromium/src/background.js']]) {
  const source=fs.readFileSync(file,'utf8'), from=source.search(/(?:async )?function review\(/);
  const make=(config,listed,scams)=>{
    const Engine=require('../'+file.replace('background','engine')), code=source.slice(from,source.indexOf('\n  }\n',from)+5);
    return Function('config','Engine','danger','dangerInFull','facts',`const domains=s=>[...Engine.list(s,false).set];${code};return review;`)(
      config,Engine,{set:new Set(listed)},async()=>({set:new Set(listed)}),{scams});
  };
  test(build+': counts what a file adds and removes, and names the allowed sites that have a warning',async()=>{
    const review=make({block:['a.test','b.test'],allow:['old.test']},['bad.test','deep.shop.test'],['scam.test']);
    const r=await review({block:'b.test\nc.test\nd.test',allow:'old.test\nwww.bad.test\nshop.test\nscam.test\nfine.test'});
    assert.deepEqual({...r.block},{added:2,removed:1});assert.deepEqual({...r.allow},{added:4,removed:0});
    assert.deepEqual([...r.warned].sort(),['scam.test','shop.test','www.bad.test']);
  });
  test(build+': a site that was allowed already isn’t named again',async()=>{
    const r=await make({block:[],allow:['bad.test']},['bad.test'],[])({block:'',allow:'bad.test'});
    assert.deepEqual([...r.warned],[]);
  });
}
