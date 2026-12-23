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
// Selectors that are always valid share a rule, up to 500 of them. The others have one each.
const has=(sheet,selector)=>sheet.split('\n').some(line=>line===selector+'{display:none!important}' ||
  /^[.#]\w[\w-]*$/.test(selector) && line.slice(0,line.indexOf('{')).split(',').includes(selector));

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

test('rules are shared only by selectors that no browser refuses',()=>{
  const many=Array.from({length:1200},(_,i)=>'##.box-'+i), other=['.x:not(.y)','.p, .q','[data-ad]','.md\\:ad','.-dash'];
  const sheet=Cosmetics.build({extra:Filters.compile({A:[...many,...other.map(s=>'##'+s)].join('\n')}).styles('a.test'),ads:true,hidden:[]}).generic, lines=sheet.split('\n');
  for(const s of other) assert.ok(lines.includes(s+'{display:none!important}'),s);
  const shared=lines.filter(l=>l.includes(',') && !l.startsWith('.p')).map(l=>l.slice(0,l.indexOf('{')).split(','));
  assert.ok(shared.every(row=>row.length<=500 && row.every(s=>/^[.#][a-z_][\w-]*$/i.test(s))));
  assert.equal(shared.flat().filter(s=>s.startsWith('.box-')).length,1200);
  assert.equal(new Set(shared.flat()).size,shared.flat().length);
});

test('a frame gets what is in it, and together with the rest nothing is lost',()=>{
  const other=['a.tagged','#one.two','.lead > .in','.esc\\:aped','.p, .q','[data-ad]','.val[title="a,b"]','div[id^="x"]'];
  const index=Filters.compile({A:['##.box','##.not-here',...other.map(s=>'##'+s),'shown.test#@#.box','shown.test#@#a.tagged','@@||nogeneric.test^$generichide'].join('\n')});
  const light=site=>Cosmetics.light(index.styles(site)), rest=light('a.test').rest.split('\n');
  for(const s of ['.esc\\:aped','.p, .q','[data-ad]','.val[title="a,b"]','div[id^="x"]']) assert.ok(rest.includes(s+'{display:none!important}'),s);
  const names=['.box','.tagged','#one','.lead','.esc','.val','.nothing','.x{}*','.val[title="a,b"]'];
  assert.deepEqual(light('a.test').pick(names).split('\n').sort(),['.box','a.tagged','#one.two','.lead > .in'].map(s=>s+'{display:none!important}').sort());
  assert.ok(!/\.box|tagged/.test(light('shown.test').pick(names)));
  assert.equal(light('nogeneric.test'),null);
});
