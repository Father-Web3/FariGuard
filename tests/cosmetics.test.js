// Element hiding is split into one generic stylesheet with identical text on
// every site, which Firefox parses once, and a small sheet per site.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
global.FariLayout=require('../extension/layout.js');
global.FilterSyntax=require('../extension/syntax.js');
FilterSyntax.installSuffixes(fs.readFileSync('extension/public_suffix_list.dat','utf8'));
const Filters=require('../extension/rules.js');
const Cosmetics=require('../extension/cosmetics.js');
const index=Filters.compile({List:[
  '##.generic-ad','##.everywhere-ok','#@#.everywhere-ok',
  '~quiet.test##.negated-ad',
  'news.test##.news-only','news.test#$#.sticky { margin-top:0 !important; }',
  'shown.test#@#.generic-ad','shown.test#@#.ad-banner',
  'plain.test#@#.unrelated',
  '@@||nogeneric.test^$generichide'
].join('\n')});
const css=(site,ads=true)=>Cosmetics.build({extra:ads?index.styles(site):{hide:[],show:[]},ads,hidden:[],marker:''});
const has=(sheet,selector)=>sheet.split('\n').includes(selector+'{display:none!important}');

test('the generic stylesheet has the same text on every site',()=>{
  assert.equal(index.styles('a.test').generic,index.styles('b.test').generic);
  const a=css('a.test'),b=css('b.test'),news=css('news.test'),plain=css('plain.test');
  assert.equal(a.generic,b.generic);
  assert.equal(news.generic,a.generic);
  assert.equal(plain.generic,a.generic,'an exception for another selector keeps the shared sheet');
  assert.ok(has(a.generic,'.generic-ad') && has(a.generic,'.ad-banner'));
  assert.equal(has(a.generic,'.everywhere-ok'),false,'an exception without sites removes a selector everywhere');
});

test('site rules stay in the small per-site stylesheet',()=>{
  const news=css('news.test'),other=css('a.test');
  assert.ok(has(news.specific,'.news-only'));
  assert.match(news.specific,/\.sticky\{margin-top:0!important\}/);
  assert.equal(has(news.generic,'.news-only'),false);
  assert.equal(other.specific.includes('.news-only'),false);
  assert.ok(has(other.specific,'.negated-ad'));
  assert.equal(css('quiet.test').specific.includes('.negated-ad'),false);
});

test('a site exception for a generic selector gets its own generic copy',()=>{
  const shown=css('shown.test');
  assert.notEqual(shown.generic,css('a.test').generic);
  assert.equal(has(shown.generic,'.generic-ad'),false);
  assert.equal(has(shown.generic,'.ad-banner'),false);
  assert.ok(has(shown.generic,'[data-ad-slot]'));
});

test('generichide and turned-off element hiding skip the generic sheet',()=>{
  assert.equal(css('nogeneric.test').generic,'');
  assert.deepEqual(css('a.test',false),{generic:'',specific:''});
});
