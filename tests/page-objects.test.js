'use strict';
// The objects a stand-in puts on a page belong to the page. They hold what the
// original script defines, and nothing named after the extension.
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const StandIns=require('../extension/stand-ins.js');

const sources=['https://www.google-analytics.com/analytics.js','https://google-analytics.com/analytics.js',
  'https://www.googletagmanager.com/gtag/js','https://www.googletagmanager.com/gtm.js?l=ownLayer',
  'https://securepubads.g.doubleclick.net/tag/js/gpt.js','https://www.googletagservices.com/tag/js/gpt.js']
  .map(url=>[url,decodeURIComponent(StandIns.find(new URL(url).hostname,url).replace('data:application/javascript,',''))]);
// Runs a stand-in twice, as a page with the same tag in two places does.
function page(source) {
  const context=vm.createContext({URL,setTimeout:()=>{},document:{currentScript:{src:'https://www.googletagmanager.com/gtm.js?l=ownLayer'}}});
  vm.runInContext('window=globalThis;asked=[];const shared=Symbol.for;Symbol.for=key=>{asked.push(key);return shared(key);};',context);
  vm.runInContext(source,context);vm.runInContext(source,context);
  return vm.runInContext(`(()=>{
    const objects=Object.entries({ga:globalThis.ga,dataLayer:globalThis.dataLayer,ownLayer:globalThis.ownLayer,googletag:globalThis.googletag,
      service:globalThis.googletag?.pubads(),slot:globalThis.googletag?.defineSlot('/1/a',[1,1],'a')}).filter(([,o])=>o);
    return JSON.stringify({ran:!!objects.length,asked,
      symbols:objects.flatMap(([name,o])=>Object.getOwnPropertySymbols(o).map(s=>name+' has '+String(s)))});
  })()`,context);
}
const every=look=>Object.fromEntries(sources.map(([name,source])=>[name,look(source)]).filter(([,found])=>found.length));

test('stand-ins add no symbols to the page’s objects',()=>{
  assert.deepEqual(every(source=>{const found=JSON.parse(page(source));assert.ok(found.ran);return found.symbols;}),{});
});
test('stand-ins use no symbol names the page shares',()=>{
  assert.deepEqual(every(source=>JSON.parse(page(source)).asked),{});
});
test('the text of a stand-in names only the interface it stands in for',()=>{
  assert.equal(sources.length,6);
  assert.deepEqual(every(source=>source.match(/\S*\bfari\b\S*/gi)||[]),{});
});
