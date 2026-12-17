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
    '||ad*.t*st.org^','||ab**.test.org^','||cdn.*^','||*.com^']) {
    assert.equal(Filters.parse(line),undefined,line);
  }
});

test('wildcard labels never cross DNS boundaries or look into paths and credentials', () => {
  const match = check({A:'||ad*-x.cdn.test^$script\n||mkto-*.com/pixel'});
  for (const host of ['ad-x.cdn.test','ad12-x.cdn.test','edge.ad7-x.cdn.test:8443']) {
    assert.equal(match('https://'+host+'/'),false);
  }
  for (const host of ['cdn.test','ad.X-x.cdn.test','bad-x.cdn.test','ad-x.cdn.test.evil',
    'ad-x.cdn.test@safe.test','safe.test/?ad-x.cdn.test']) {
    assert.equal(match('https://'+host+'/'),undefined,host);
  }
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

test('generichide suppresses generic CSS only on the exception domain', () => {
  const index = Filters.compile({A:'##.ad\nnews.test##.local\n@@||news.test^$generichide'});
  assert.deepEqual(index.styles('sub.news.test'),{hide:['.local'],show:[],skipGeneric:true});
  assert.deepEqual(index.styles('othernews.test'),{hide:['.ad'],show:[]});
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
  assert.throws(() => Filters.compile({a:'!x\n'.repeat(400000),b:'||cdn.test^'}),/Too many/);
});
