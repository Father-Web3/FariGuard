// Which sites have their scriptlets registered in Firefox while pages load and
// settings change.
const test=require('node:test');
const assert=require('node:assert/strict');
global.PageFixes=require('../extension/page-fixes.js');
const Fixes=require('../extension/fixes.js');

const turn=()=>new Promise(done=>setImmediate(done));
function make() {
  const live=[], api={contentScripts:{register:async({matches,js})=>{
    await turn();
    const it={host:matches[0].slice(4,-2),code:js[0].code};
    live.push(it);
    return {unregister:async()=>{await turn();live.splice(live.indexOf(it),1);}};
  }},tabs:{reload:async()=>{}}};
  const fixes=Fixes(api), scripts=word=>({site:[],page:[['set',[word],['v',true]]]});
  let request=0;
  // A request for a page, as far as the moment the browser may send it.
  const load=async(id,host,word='flag')=>{const n=++request;await fixes.before(id,host,'GET',word && scripts(word),n);return n;};
  const has=(host,word='flag')=>live.filter(x=>x.host===host && x.code.includes('"'+word+'"')).length;
  const settled=async()=>{for(let i=0;i<10;i++) await turn();};
  return {fixes,live,load,has,settled,shown:(id,host)=>{fixes.shown?.(id,host);fixes.read?.(id);}};
}

test('a page that is loading while something is saved keeps its scriptlets',async()=>{
  const f=make();
  await f.load(1,'a.test');await f.load(2,'b.test');f.shown(2,'b.test');
  f.fixes.clear();await f.settled();
  assert.equal(f.has('a.test'),1);assert.equal(f.has('b.test'),0,'a site without such a page has none left');
  f.fixes.shown(1,'a.test');await f.settled();
  assert.equal(f.has('a.test'),1,'its scripts may still be to come');
  f.fixes.read(1);await f.settled();
  assert.equal(f.has('a.test'),0,'once it has been read they go');
});

test('the next page of the site gets what is right by then',async()=>{
  for(const [name,word,left] of [['turned off',null,[0,0]],['another filter','other',[0,1]],['the same filters','flag',[1,0]]]) {
    const f=make();
    await f.load(1,'a.test');
    f.fixes.clear();await f.load(2,'a.test',word);
    assert.deepEqual([f.has('a.test'),f.has('a.test','other')],left,name);
    f.shown(1,'a.test');f.shown(2,'a.test');await f.settled();
    f.fixes.clear();await f.settled();
    assert.equal(f.live.length,0,name+', in the end');
  }
});

test('a page that never comes holds nothing back',async()=>{
  const ends={'a failed request':(f,n)=>f.fixes.failed(1,n),'a closed tab':f=>f.fixes.gone(1),'another page':f=>f.load(1,'c.test',null)};
  for(const [name,end] of Object.entries(ends)) {
    const f=make(), n=await f.load(1,'a.test');
    f.fixes.clear();await f.settled();assert.equal(f.has('a.test'),1,name);
    await end(f,n);await f.settled();
    assert.equal(f.has('a.test'),0,name);
  }
  // The end of an earlier request says nothing about this one.
  const f=make(), n=await f.load(1,'a.test');await f.load(1,'a.test');
  f.fixes.failed(1,n);f.fixes.read(1);f.fixes.clear();await f.settled();
  assert.equal(f.has('a.test'),1);
});

test('any number of sites can load at once, and few stay afterwards',async()=>{
  const f=make(), all=Array.from({length:45},(_,i)=>'s'+i+'.test');
  await Promise.all(all.map((host,i)=>f.load(i,host)));await f.settled();
  assert.deepEqual(all.filter(host=>!f.has(host)),[]);
  all.forEach((host,i)=>f.shown(i,host));
  await f.load(99,'last.test');await f.settled();
  assert.ok(f.has('last.test') && f.live.length<=30,f.live.length+' left');
});
