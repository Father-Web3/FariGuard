'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Filters = require('../extension/rules.js');

function check(lists) {
  const index = Filters.compile(lists);
  return (url, site='news.example', type='script', thirdParty=true) =>
    index.match({url,type,thirdParty},site,new URL(url).hostname)?.allow;
}

test('scoped implicit patterns constrain both source and destination', () => {
  const match = check({A:'$3p,script,from=news.example|~safe.news.example,to=cdn.test|~ok.cdn.test'});
  const url = 'https://static.cdn.test/main.js';
  assert.equal(match(url),false);
  assert.equal(match(url,'safe.news.example'),undefined);
  assert.equal(match(url,'news.example','image'),undefined);
  assert.equal(match(url,'news.example','script',false),undefined);
  assert.equal(match('https://ok.cdn.test/'),undefined);
  assert.equal(match('https://cdn.test.invalid/'),undefined);
  assert.equal(match('https://fakecdn.test/'),undefined);
});

test('invalid modifiers cannot accidentally produce a broad rule', () => {
  for (const line of ['$script','$third-party,from=~news.example','||cdn.test^$to=',
    '||cdn.test^$to=site|','||cdn.test^$important,redirect=anything',
    '||cdn.test^$to=one,to=two','||cdn.test^$important,important',
    '@@||cdn.test/path$generichide','||cdn.test^$generichide',
    '||*.com^','||*.*^','||*/ad.js','||cdn.*/x^$document','||a.*^']) {
    assert.equal(Filters.parse(line),undefined,line);
  }
});

test('a wildcard in a host starts at a label and never looks at credentials', () => {
  const match = check({A:'||ad*-x.cdn.test^$script\n||mkto-*.com/pixel'});
  for (const host of ['ad-x.cdn.test','ad12-x.cdn.test','edge.ad7-x.cdn.test:8443']) {
    assert.equal(match('https://'+host+'/'),false);
  }
  for (const host of ['cdn.test','bad-x.cdn.test','ad-x.cdn.test.evil',
    'ad-x.cdn.test@safe.test','safe.test/?ad-x.cdn.test']) {
    assert.equal(match('https://'+host+'/'),undefined,host);
  }
  assert.equal(match('https://ad.X-x.cdn.test/'),false,'* covers a dot');
  assert.equal(match('https://mkto-site.com/pixel'),false);
  assert.equal(match('https://mkto-site.com/content'),undefined);
});

test('priority is independent of list order and host vs substring index', () => {
  const url = 'https://cdn.test/banner.js';
  for (const [a,b,expected] of [
    ['@@||cdn.test^','/banner.js$important',false],
    ['||cdn.test^$important','@@/banner.js',false],
    ['||cdn.test^$important','@@/banner.js$important',true],
    ['@@||cdn.test^','/banner.js',true]
  ]) {
    assert.equal(check({a,b})(url),expected);
    assert.equal(check({b,a})(url),expected);
  }
});

test('badfilter removes only exact block or exception targets, in either order', () => {
  const url = 'https://cdn.test/banner.js';
  const block = '||cdn.test^$image,script';
  const directive = '||cdn.test^$image,badfilter,script';
  for (const lists of [{block,directive},{directive,block}]) {
    const {stats} = Filters.compile(lists);
    assert.equal(stats.block.disabled,1);
    assert.equal(stats.directive.directives,1);
    assert.equal(check(lists)(url),undefined);
  }
  assert.equal(check({block,directive,other:'||cdn.test^$script'})(url),false);
  assert.equal(check({block,allow:'@@/banner.js',cancel:'@@/banner.js$badfilter'})(url),false);
  assert.equal(check({block,directive:'!#if false\n'+directive+'\n!#endif'})(url),false);
  assert.equal(check({Personal:block,directive})(url),false);
  assert.equal(check({Georgian:block,directive})(url),false);
  assert.equal(check({Personal:directive,block})(url),undefined);
});

// What a page ends up hiding: shared generic rules minus this site's
// exceptions, then the site's own rules.
const effective=({generic=[],...s})=>({...s,hide:[...new Set([...generic.filter(g=>!s.show.includes(g)),...s.hide])]});
test('generichide suppresses generic CSS only on the exception domain', () => {
  const index = Filters.compile({A:'##.ad\nnews.test##.local\n@@||news.test^$generichide'});
  assert.deepEqual(effective(index.styles('sub.news.test')),{hide:['.local'],show:[],skipGeneric:true});
  assert.deepEqual(effective(index.styles('othernews.test')),{hide:['.ad'],show:[]});
  assert.equal(index.stats.A.network,0);
});

test('token collisions preserve case, anchors, separators and exceptions', () => {
  const lines = [];
  for (let i=0; i<250; i++) {
    lines.push('/assets/Banner'+i+'^$match-case', '@@/assets/Banner'+i+'/keep');
  }
  const match = check({A:lines.join('\n')});
  for (let i=0; i<250; i++) {
    const url = 'https://static.example/assets/Banner'+i;
    assert.equal(match(url+'?file'),false);
    assert.equal(match(url.toLowerCase()+'?file'),undefined);
    assert.equal(match(url+'/keep'),true);
    assert.equal(match(url+'.jpg'),undefined);
  }
});

test('line cap includes conditional content and comments', () => {
  assert.throws(() => Filters.compile({a:'!x\n'.repeat(1000000),b:'||cdn.test^'}),/Too many/);
});

test('denyallow excludes only named destinations and their subdomains on matching sites', () => {
  const rule = '*$script,denyallow=trusted.test|player.example,domain=news.test|~pro.news.test';
  const match = check({A:rule});
  const url = 'https://cdn.test/app';
  assert.equal(match(url,'news.test'),false);
  assert.equal(match(url,'pro.news.test'),undefined);
  assert.equal(match(url,'other.test'),undefined);
  assert.equal(match(url,'news.test','image'),undefined);
  assert.equal(match('https://sub.trusted.test/app','news.test'),undefined);
  assert.equal(match('https://player.example/app','news.test'),undefined);
  assert.equal(match('https://trusted.test.fake/app','news.test'),false);
  assert.equal(check({A:rule,B:'||trusted.test^'})('https://trusted.test/app','news.test'),false);
});

test('invalid or unscoped denyallow never becomes a catch-all block', () => {
  for (const rule of ['*$script,denyallow=cdn.test', '$domain=a.test,denyallow=',
    '*$domain=a.test,denyallow=~cdn.test','*$domain=a.test,denyallow=cdn.*',
    '||example.test^$domain=a.test,denyallow=cdn.test',
    '*$domain=a.test,to=api.test,denyallow=cdn.test',
    '*$domain=a.test,denyallow=cdn.test,to=api.test']) {
    assert.equal(Filters.parse(rule), undefined, rule);
  }
});

test('domain cancellations preserve remaining origins across lists and rule order', () => {
  const url = 'https://ads.test/promo';
  const rule = '/promo$script,domain=one.test|two.test|three.test';
  const off = '/promo$script,domain=one.test|other.test,badfilter';
  for (const lists of [{rule,off},{off,rule}]) {
    const match = check(lists);
    assert.equal(match(url,'sub.one.test'),undefined);
    assert.equal(match(url,'two.test'),false);
    assert.equal(match(url,'three.test'),false);
    assert.equal(match(url,'other.test'),undefined);
  }
  const all = '/promo$script,domain=two.test|three.test,badfilter';
  const index = Filters.compile({rule,off,all});
  assert.equal(index.stats.rule.disabled,1);
  assert.equal(index.stats.rule.network,0);
  assert.equal(check({rule,off,all})(url,'random.site'),undefined);
  assert.equal(check({Personal:rule,off})(url,'one.test'),false);
  assert.equal(check({rule,Personal:off})(url,'one.test'),undefined);
});

test('partial cancellations respect negation, pattern, type, and exception marker', () => {
  const rule = '/promo$script,domain=one.test|two.test';
  const url = 'https://ads.test/promo';
  for (const off of ['/promo$script,domain=one.test|~two.test,badfilter',
    '@@/promo$script,domain=one.test,badfilter', '/promo$image,domain=one.test,badfilter',
    '/different$script,domain=one.test,badfilter']) {
    assert.equal(check({rule,off})(url,'one.test'),false);
  }
  const off = '/promo$script,domain=one.test,badfilter';
  assert.equal(check({rule:rule+'|~three.test',off})(url,'one.test'),false);
  assert.equal(check({rule:'@@'+rule,off:'@@'+off})(url,'one.test'),undefined);
  assert.equal(check({rule:'@@'+rule,off:'@@'+off})(url,'two.test'),true);
});

test('site-specific and all-cosmetic exceptions keep their scopes separate', () => {
  const index = Filters.compile({A:[
    '##.generic','##.header','a.test,b.test,c.test##.local','a.test#@#.header',
    '@@||a.test^$specifichide','@@||b.test^$elemhide','@@||c.test^$generichide'
  ].join('\n')});
  assert.deepEqual(effective(index.styles('sub.a.test')),{hide:['.generic'],show:['.header']});
  assert.deepEqual(effective(index.styles('b.test')),{hide:[],show:[],skipGeneric:true});
  assert.deepEqual(effective(index.styles('c.test')),{hide:['.local'],show:[],skipGeneric:true});
  assert.deepEqual(effective(index.styles('b.test.fake')).hide,['.generic','.header']);
  for(const rule of ['||a.test^$elemhide','@@||a.test/path$specifichide','@@||a.test^$elemhide,script']) {
    assert.equal(Filters.parse(rule),undefined);
  }
});

test('declaration and native extended selectors are scoped and independently reversible', () => {
  const selector = '.promo[style*="padding: 4px;"]';
  const index = Filters.compile({A:[
    'a.test,b.test#$#'+selector+' {display: none!important;}',
    'b.test#@$#'+selector+' { display : none !important }',
    'a.test,b.test#?#aside:has(> .ad)','b.test#@?#aside:has(> .ad)',
    'b.test##aside:has(> .ad)'
  ].join('\n')});
  assert.deepEqual(index.styles('a.test').hide,[selector,'aside:has(> .ad)']);
  assert.deepEqual(index.styles('b.test').hide,['aside:has(> .ad)']);
  assert.deepEqual(index.styles('c.test').hide,[]);
  assert.equal(index.stats.A.cosmetic,5);
});

test('list declarations never inject styles, procedural rules or global page hiding', () => {
  const lines = ['a.test#$#.ad {display:none}', 'a.test#$#.ad {display:grid!important}',
    'a.test#$#.ad {display:none!important;background:red}', 'a.test#$#.ad {display:none!important} .x{}',
    '#$#.ad {display:none!important}', '~only.test#$#.ad {display:none!important}',
    'a.test#$#body {display:none!important}', 'a.test##.ad;body',
    'a.test##.ad, *', 'a.test#?#aside:contains(ad)', 'a.test#?#aside:has-text(Ad)',
    'a.test#?#.ad:style(display:none)', 'a.test#?#[-ext-has=".x"]','a.test#%#alert(1)'];
  const index = Filters.compile({A:lines.join('\n')});
  assert.equal(index.stats.A.skipped,lines.length);
  assert.deepEqual(index.styles('a.test').hide,[]);
});

test('domain cancellation equals set subtraction for every pair of four-site scopes', () => {
  const sites = ['a.example','b.example','c.example','d.example'];
  const domains = mask => sites.filter((_,i) => mask & (1 << i)).join('|');
  const url = 'https://track.test/a';
  // 15 source sets × 15 cancellation sets × 2 orders × 2 rule kinds
  // × 4 sites × 2 resource types = 7,200 decisions.
  for (let active=1; active<16; active++) {
    for (let removed=1; removed<16; removed++) {
      for (const allow of [true,false]) {
        const base = (allow?'@@':'') + '||track.test^$script,domain=';
        const rule = base + domains(active);
        const off = base + domains(removed) + ',badfilter';
        for (const lists of [{rule,off},{off,rule}]) {
          const match = check(lists);
          for (const [i,host] of sites.entries()) {
            const site = 'www.' + host;
            const applies = (active & ~removed) & (1 << i);
            assert.equal(match(url,site,'script'),applies ? allow : undefined);
            assert.equal(match(url,site,'image'),undefined);
          }
        }
      }
    }
  }
});
