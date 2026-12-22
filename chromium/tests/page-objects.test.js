'use strict';
// The objects a stand-in puts on a page belong to the page. They hold what the
// original script defines, and nothing named after the extension.
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const StandIns=require('../src/stand-ins.js');

const sources=StandIns.keys().map(key=>[key,StandIns.source(key)]);
// Runs a stand-in twice, as a page with the same tag in two places does.
function page(source) {
  const context=vm.createContext({URL,setTimeout:()=>{},document:{currentScript:{src:'https://www.googletagmanager.com/gtm.js?l=ownLayer'}}});
  vm.runInContext('window=globalThis;asked=[];const shared=Symbol.for;Symbol.for=key=>{asked.push(key);return shared(key);};',context);
  vm.runInContext(source,context);vm.runInContext(source,context);
  return vm.runInContext(`(()=>{
    const objects=Object.entries({ga:globalThis.ga,dataLayer:globalThis.dataLayer,ownLayer:globalThis.ownLayer,googletag:globalThis.googletag,
      service:globalThis.googletag?.pubads(),slot:globalThis.googletag?.defineSlot('/1/a',[1,1],'a')}).filter(([,o])=>o);
    return JSON.stringify({ran:!!objects.length,asked,
      symbols:objects.flatMap(([name,o])=>Object.getOwnPropertySymbols(o).filter(s=>s.description!==undefined).map(s=>name+' has '+String(s)))});
  })()`,context);
}
const every=look=>Object.fromEntries(sources.map(([name,source])=>[name,look(source)]).filter(([,found])=>found.length));

test('stand-ins add no named symbols to the page’s objects',()=>{
  assert.deepEqual(every(source=>{const found=JSON.parse(page(source));assert.ok(found.ran);return found.symbols;}),{});
});
test('stand-ins use no symbol names the page shares',()=>{
  assert.deepEqual(every(source=>JSON.parse(page(source)).asked),{});
});
test('the text of a stand-in names only the interface it stands in for',()=>{
  assert.equal(sources.length,6);
  assert.deepEqual(every(source=>source.match(/\S*\bfari\b\S*/gi)||[]),{});
});
// What a page sees after its tag ran, or ran twice.
const after=(source,before,between,look)=>{
  const context=vm.createContext({URL,setTimeout:(fn,ms)=>vm.runInContext('later',context).push(fn),document:{currentScript:{src:'https://www.googletagmanager.com/gtm.js'}}});
  vm.runInContext('window=globalThis;later=[];ran=0;'+before,context);
  vm.runInContext(source,context);vm.runInContext(between,context);vm.runInContext(source,context);
  return vm.runInContext(look,context);
};
const named=part=>sources.find(([name])=>name.includes(part))[1];
test('a page that wraps the data layer between two tags gets each callback once',()=>{
  assert.equal(after(named('gtm.js').replaceAll('ownLayer','dataLayer'),'dataLayer=[{eventCallback:()=>{ran++;}}];',
    'const push=dataLayer.push;dataLayer.push=function(...x) {return push.apply(this,x);};',
    'dataLayer.push({eventCallback:()=>{ran++;}});later.forEach(f=>f());ran'),2);
});
test('a queue the page made first is worked through once',()=>{
  assert.equal(after(named('analytics.js'),'ga=function(...x) {(ga.q=ga.q||[]).push(x);};ga("send",{hitCallback:()=>{ran++;}});ga.l=5;','const first=ga;',
    'later.forEach(f=>f());ran+" "+ga.l+" "+(first===ga)'),'1 5 true');
  assert.equal(after(named('gpt.js'),'googletag={cmd:[()=>{ran++;}],mine:1};','googletag.cmd.push(()=>{ran++;});','ran+" "+googletag.mine'),'2 1');
});
test('a stand-in loaded as a module leaves the page as it is',()=>{
  for(const [name,source] of sources) {
    const context=vm.createContext({URL,document:{currentScript:null}});
    // Modules are strict, and have no this at the top.
    vm.runInContext('window=globalThis;(function(){"use strict";\n'+source+'})()',context);
    assert.equal(vm.runInContext('[typeof ga,typeof dataLayer,typeof googletag].join()',context),'undefined,undefined,undefined',name);
  }
});
