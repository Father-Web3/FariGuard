'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Filters = require('../extension/rules.js');
const Syntax = require('../extension/syntax.js');
const query = (index,url,type='script',site='news.ge') =>
  index.match({url,type,thirdParty:true},site,new URL(url).hostname)?.allow;

test('conditional syntax respects precedence, product identity and unknown names', () => {
  const cases = [
    ['env_firefox',true], ['env_mobile || env_chromium',false],
    ['env_firefox && !adguard_ext_firefox && !ext_ublock',true],
    ['env_firefox||env_mobile&&adguard',true],['(env_firefox || env_mobile) && adguard',false],
    ['!!env_firefox',true],['unknown',undefined],['!unknown',undefined],
    ['env_firefox || unknown',undefined],['env_firefox &&',undefined],
    ['(env_firefox',undefined],['',undefined],['env_firefox;alert(1)',undefined],
    ['!'.repeat(18)+'env_firefox',undefined]
  ];
  for(const [source,expected] of cases) assert.equal(Syntax.condition(source),expected,source);
});

test('inactive conditions cannot add rules, exceptions or cancellations', () => {
  const rules = [
    '!#if env_firefox','||ads.test^','!#if env_mobile','@@||ads.test^','!#else',
    'news.ge##.promo','!#endif','!#else','||ads.test^$badfilter','!#endif',
    '!#if !unknown','||legit.test^','!#else','||legit.test^','!#endif',
    '!#if !env_mobile','||retired.test^$badfilter','!#endif','||retired.test^'
  ];
  const index=Filters.compile({A:rules.join('\r\n')});
  assert.equal(query(index,'https://ads.test/a'),false);
  assert.equal(query(index,'https://legit.test/a'),undefined);
  assert.equal(query(index,'https://retired.test/a'),undefined);
  assert.deepEqual(index.styles('news.ge').hide,['.promo']);
  assert.equal(index.stats.A.inactive,4);
  assert.equal(index.stats.A.skipped,4);
  assert.equal(index.stats.A.disabled,1);
});

test('unbalanced conditions fail the entire edit and retain previous rules',async()=>{
  global.Filters=Filters;
  const Feeds=require('../extension/feeds.js');
  const saved={lists:{},custom:'||ads.test^',ge:false,dates:{}};
  for (const custom of ['!#else','!#endif','!#if env_firefox\n||a.test^',
    '!#if env_firefox\n!#else\n!#else\n!#endif',
    '!#if env_firefox\n!#elif env_mobile\n!#endif','!#if env_firefox\n'.repeat(17)]) {
    await assert.rejects(Feeds.edit(saved,{action:'rules',custom}),/filter|conditional/i);
  }
  assert.equal(query(Feeds.build(saved),'https://ads.test/a'),false);
});

test('indexed regex rules respect resource types, sites, case, exceptions and anchors',()=>{
  const block='/tracker-[0-9]+\\.js$/$script,domain=news.ge';
  const allow='@@/tracker-42\\.js$/$script';
  const index=Filters.compile({A:block+'\n'+allow});
  const url='https://cdn.test/Tracker-14.js';
  assert.equal(query(index,url),false);
  assert.equal(query(index,url+'?v=1'),undefined);
  assert.equal(query(index,url,'image'),undefined);
  assert.equal(query(index,url,'script','other.ge'),undefined);
  assert.equal(query(index,'https://cdn.test/tracker-42.js'),true);
  assert.equal(query(Filters.compile({A:block+',match-case'}),url),undefined);
  assert.equal(query(Filters.compile({A:block,B:block+',badfilter'}),url),undefined);
});

test('bounded automaton agrees with fixed reference patterns on generated ASCII inputs',()=>{
  const patterns=[/promo[0-9]+\.js$/i,/^https?:\/\/cdn\.test\/ads.*/i,
    /track.*pixel\d?$/i,/ads[ab]?x*y+$/i,/banner[_-]\w+/,/slot\.js\?v=\d+/,
    /sponsor.*a*b*c?$/i,/abc.*xyz/i];
  const bases=['','https://cdn.test/','http://cdn.test/','https://other.test/'];
  const stems=['ads','adsa','ADSb','track','promo','abc','sponsor','slot.js?v=','banner_','banner-','ad'];
  const tails=['','01.js','3.js?','.js','pixel','pixel1','xyz','7','xxyy','y','abc','_','00abc','aXyZ'];
  for(const reference of patterns) {
    const compiled=Syntax.pattern(reference.source,!reference.ignoreCase);
    assert.ok(compiled,reference.source);
    for(const base of bases) for(const stem of stems) for(const tail of tails) {
      const text=base+stem+tail;
      const expected=reference.test(text);
      assert.equal(compiled.test(text),expected,String(reference)+' '+text);
      if(expected) assert.ok(text.toLowerCase().includes(compiled.literal));
    }
  }
});

test('unsupported expressions, nested repeats and unindexable patterns stay inactive',()=>{
  for(const source of ['(ads+)+','foo|bar','(?=abc)','abc\\1','abc{2,5}','abc**',
    'abc[]','abc[z-a]','abc[^x]','abc[','abc\\','\\d+', 'x'.repeat(31)]) {
    assert.equal(Syntax.pattern(source,false),undefined,source);
  }
  const pattern=Syntax.pattern('tracker.*finish$',false);
  assert.equal(pattern.test('tracker'+'x'.repeat(8192)+'finish'),false);
  assert.equal(pattern.test('tracker'+'x'.repeat(8100)+'finish'),true);
  const rules=Array.from({length:257},(_,i)=>'/tracker'+i+'[0-9]/');
  assert.throws(()=>Filters.compile({A:rules.join('\n')}),/Too many regular expression/);
});

test('literal labels are scoped, reversible and independent of generic hiding',()=>{
  const index=Filters.compile({A:[
    'news.ge##.sponsor-label:has-text(რეკლამა)',
    'news.ge#?#div[class^="Offer"]:contains(Sponsored)',
    'safe.news.ge#@#.sponsor-label:has-text(რეკლამა)',
    'safe.news.ge#@?#div[class^="Offer"]:contains(Sponsored)',
    '@@||news.ge^$generichide','@@||private.news.ge^$specifichide'
  ].join('\n')});
  assert.deepEqual(index.styles('sub.news.ge').tasks,[
    {base:'.sponsor-label',text:'რეკლამა'}, {base:'div[class^="Offer"]',text:'Sponsored'}
  ]);
  for(const site of ['safe.news.ge','private.news.ge','news.ge.invalid','news.com']) {
    assert.equal(index.styles(site).tasks,undefined,site);
  }
  assert.deepEqual(index.styles('news.ge').hide,[]);
});

test('broad, nested or regex text-hiding directives are ignored',()=>{
  for(const rule of ['##.slot:has-text(promo)','news.ge##body:has-text(promo)',
    'news.ge#?#*:contains(Ad)','news.ge#?#.slot:contains(/.*/)',
    'news.ge##.slot:has-text(foo):remove()','news.ge##.slot:has-text(  )',
    'news.ge##.slot:has-text(x)','news.ge##.slot:has-text(foo) > body',
    'news.ge##.slot:has-text(abc),.article']) {
    assert.equal(Filters.parse(rule),undefined,rule);
  }
});

test('only the scoped anchor ping operation is allowed and exceptions cancel it',()=>{
  const task='//scriptlet("remove-attr", "ping", "a[ping]")';
  const index=Filters.compile({A:'news.ge#%#'+task+'\nsafe.news.ge#@%#'+task});
  assert.deepEqual(index.styles('news.ge').tasks,[{removePing:true}]);
  assert.equal(index.styles('safe.news.ge').tasks,undefined);
  for(const rule of ['#%#'+task,'ge#%#'+task,'news.ge#%#'+task+';alert(1)',
    'news.ge#%#'+task.replace('ping','href'), 'news.ge#%#'+task.replace('a[ping]','*'),
    'news.ge#%#'+task.replace('remove-attr','other')]) {
    assert.equal(Filters.parse(rule),undefined,rule);
  }
});

test('Georgian label checks require explicit opt-in and stay on .ge domains',()=>{
  global.Filters=Filters;
  const Feeds=require('../extension/feeds.js');
  // As at startup: suffix data first, so site families such as mykadri.* work.
  Syntax.installSuffixes(require('node:fs').readFileSync('extension/public_suffix_list.dat','utf8'));
  Feeds.install({Georgian:require('node:fs').readFileSync('extension/georgian.txt','utf8')});
  const settings={custom:'',lists:{},dates:{},ge:false};
  assert.equal(Feeds.build(settings).styles('paper.ge').tasks,undefined);
  const enabled=Feeds.build({...settings,ge:true});
  assert.equal(enabled.styles('paper.ge').tasks.length,2);
  // 3 starter network rules for .ge sites plus 20 for Georgian movie sites.
  assert.equal(enabled.stats.Georgian.network,23);
  assert.equal(enabled.stats.Georgian.skipped,0);
  for(const [path,type] of [['banners/tile.jpg','image'],['popup/deal','popup'],['ads.js','script']]) {
    const url='https://other.test/reklama/'+path;
    assert.equal(query(enabled,url,type,'paper.ge'),false);
    assert.equal(query(enabled,url,'font','paper.ge'),undefined);
    assert.equal(query(enabled,url,type,'paper.ge.com'),undefined);
  }
  assert.equal(enabled.styles('paper.ge.com').tasks,undefined);
});

test('upgrade isolates unsupported saved filters and never overwrites the failing text',async()=>{
  global.Filters=Filters;
  const Feeds=require('../extension/feeds.js');
  const invalid='!#if env_firefox\n||broken.test^';
  const saved={ge:true,custom:invalid,lists:{EasyList:'||ads.test^',Turkish:'!#else'},dates:{}};
  const before=structuredClone(saved);
  const index=Feeds.restore(saved);
  assert.deepEqual(Object.keys(index.failures),['Personal','Turkish']);
  assert.ok(index.stats.Georgian);
  assert.equal(query(index,'https://ads.test/'),false);
  assert.equal(query(index,'https://broken.test/'),undefined);
  assert.equal(Feeds.report(saved,index).custom,invalid);
  assert.deepEqual(saved,before);
  await assert.rejects(Feeds.edit(saved,{action:'rules',custom:invalid,ge:true},index),/Unclosed/);
  const repaired=await Feeds.edit(saved,{action:'rules',ge:true,custom:'||fixed.test^'},index);
  assert.deepEqual(Object.keys(repaired.index.failures),['Turkish']);
  assert.equal(repaired.next.lists.Turkish,'!#else');
  assert.equal(query(repaired.index,'https://fixed.test/'),false);
  const clean=await Feeds.edit(repaired.next,{action:'drop',name:'Turkish'},repaired.index);
  assert.deepEqual(clean.index.failures,{});
  assert.equal(query(clean.index,'https://ads.test/'),false);
  assert.deepEqual(saved,before);
});
