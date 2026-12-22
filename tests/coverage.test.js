'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Syntax=require('../extension/syntax.js');
const Filters=require('../extension/rules.js');
const Engine=require('../extension/engine.js');

test('entity filters fail closed without valid local suffix data',()=>{
  assert.equal(Filters.parse('paper.*##.sponsor'),undefined);
  assert.equal(Filters.parse('/ads/$to=paper.*'),undefined);
  assert.throws(()=>Syntax.installSuffixes('com\nnet'),/suffix/);
  Syntax.installSuffixes(fs.readFileSync('extension/public_suffix_list.dat','utf8'));
  assert.equal(Syntax.ready,true);
});

test('ICANN, wildcard, exception and private suffixes respect DNS boundaries',()=>{
  for(const [name,expected] of [
    ['media.paper.co.uk','media.paper.*'],['paper.ge','paper.*'],
    ['paper.github.io','paper.*'],['github.io',''],['paper.ck',''],
    ['paper.other.ck','paper.*'],['www.ck','www.*'],['a.www.ck','a.www.*'],
    ['foo.city.kawasaki.jp','foo.city.*'],['paper.unknown-tld',''],
    ['127.0.0.1',''],['[::1]',''],['localhost',''],['co.uk','']
  ]) assert.equal(Syntax.entity(name),expected,name);
});

test('entity rules include positive, negative, mixed and reversible site scopes',()=>{
  const index=Filters.compile({A:[
    'paper.*,fixed.test,~paid.paper.*##.ad',
    'safe.paper.*#@#.ad',
    'paper.*#?#.card:has(> .tag:contains(Sponsored))',
    'safe.paper.*#@?#.card:has(> .tag:contains(Sponsored))',
    '@@||private.paper.ge^$specifichide'
  ].join('\n')});
  for(const site of ['paper.com','sub.paper.co.uk','paper.github.io','fixed.test'])
    assert.deepEqual(index.styles(site).hide,['.ad'],site);
  for(const site of ['safe.paper.com','paid.paper.com','private.paper.ge','fakepaper.ge',
    'paper.com.other.ge','paper.unknown-tld','paper.co.uk.evil.com'])
    assert.deepEqual(index.styles(site).hide,[],site);
  assert.equal(index.styles('safe.paper.ge').tasks,undefined);
  assert.deepEqual(index.styles('paper.ge').tasks,[{base:'.card',relative:':scope > .tag',text:'Sponsored'}]);
});

test('names under any ending and source and target restrictions are independent',()=>{
  const index=Filters.compile({A:[
    '||ads.*/promos/$script,domain=paper.*|~safe.paper.*',
    '@@||ads.*/promos/news.js$script',
    '/metrics$to=cdn.*|~safe.cdn.*'
  ].join('\n')});
  const run=(host,path,site='paper.com',type='script')=>
    index.match({url:'https://'+host+path,type,thirdParty:true},site,host)?.allow;
  assert.equal(run('ads.co.uk','/promos/x'),false);
  assert.equal(run('sub.ads.com','/promos/news.js'),true);
  assert.equal(run('ads.com','/promos/x','safe.paper.com'),undefined);
  assert.equal(run('ads.com','/promos/x','paper.com.evil.com'),undefined);
  assert.equal(run('ads.com','/promos/x','paper.com','image'),undefined);
  assert.equal(run('ads.com.other.ge','/promos/x'),false);
  assert.equal(run('ads.com','/v2/promos/x'),false);
  assert.equal(run('myads.com','/promos/x'),undefined);
  assert.equal(run('cdn.org','/metrics'),false);
  assert.equal(run('safe.cdn.ge','/metrics'),undefined);
  assert.equal(run('cdn.evil.org','/metrics'),undefined);
  for(const rule of ['||*.*/ad','||ads.*/x$document',
    '*.paper##.ad','paper.*.org##.ad','.*##.ad','paper..*##.ad'])
    assert.equal(Filters.parse(rule),undefined,rule);
});

test('internationalized hostnames match their ASCII form without allowing URL syntax',()=>{
  const domain='მაგალითი.გე';
  const hostname=new URL('https://'+domain).hostname;
  const index=Filters.compile({A:domain+'##.ad\n||'+domain+'^$script'});
  assert.deepEqual(index.styles(hostname).hide,['.ad']);
  assert.equal(index.match({url:'https://'+hostname+'/x',type:'script'},'other.ge',hostname).allow,false);
  for(const s of ['user@'+domain,domain+':80','x/'+domain,'%20'+domain,domain+'?x'])
    assert.equal(Filters.parse(s+'##.x'),undefined);
});

test('explicit document filtering requires opt-in, GET and an unprotected destination',()=>{
  const rules=Filters.compile({A:'||ads.test^$document\n@@||ads.test/good$doc\n||normal.test^'});
  function run(host='ads.test',path='/',options={},method='GET',mode='balanced',type='main_frame') {
    const decide=Engine.compile({...Engine.defaults,documents:true,...options},new Set(),rules);
    return !!decide({url:'https://'+host+path,method,type},host,mode)?.cancel;
  }
  assert.equal(Engine.defaults.documents,false);
  assert.equal(run(),true);
  assert.equal(run('ads.test','/good'),false);
  assert.equal(run('normal.test'),false);
  assert.equal(run('ads.test','/',{documents:false}),false);
  assert.equal(run('ads.test','/',{allow:['ads.test']}),false);
  assert.equal(run('ads.test','/',{},'POST'),false);
  assert.equal(run('ads.test','/',{},'GET','off'),false);
  assert.equal(run('ads.test','/',{},'GET','balanced','script'),false);
  for(const rule of ['*$document','$doc','/abc/$document','||ads.test^$document,image'])
    assert.equal(Filters.parse(rule),undefined,rule);
});

test('unknown conditions remain failures in the Firefox subset',()=>{
  const {A}=Filters.compile({A:[
    '!#if adguard_ext_safari','||other.test^','!#endif',
    '!#if future','||unknown.test^','!#else','news.test##.ad','!#endif',
    '||live.test^','||unsupported.test^$unknown','news.test#%#alert(1)'
  ].join('\n')}).stats;
  assert.deepEqual([A.network,A.skipped,A.inactive,A.unknown,A.networkSkipped],[1,5,3,2,2]);
});

test('nested text checks have bounded paths and reject selector injection',()=>{
  const index=Filters.compile({A:[
    'paper.ge#?#article.offer:has(> header > span:contains(რეკლამა))',
    'paper.ge#?#.article > h2:contains(პარტნიორი)',
    'paper.ge#$#body { margin-top:0!important }',
    'paper.ge#$#.slot { height:auto!important }'
  ].join('\n')});
  const styles=index.styles('paper.ge');
  assert.deepEqual(styles.tasks,[{base:'article.offer',relative:':scope > header > span',text:'რეკლამა'},
    {base:'.article > h2',text:'პარტნიორი'}]);
  assert.equal(styles.adjustments.length,2);
  for(const s of ['.x:has(~ .label:contains(Sponsored))','.x:has(> .a,body:contains(Sponsored))',
    '.x:has(.a:contains(/.*/))','body:has(.a:contains(Sponsored))',
    '.x:has(.y:has(.z:contains(Ad)))','.x:has(.a:contains(ad)) > html'])
    assert.equal(Filters.parse('paper.ge#?#'+s),undefined,s);
  for(const s of ['body {display:none!important}','html {height:0!important}','body {padding:0!important}'])
    assert.equal(Filters.parse('paper.ge#$#'+s),undefined);
});

test('names that start alike and repeated URL tokens still require an exact match',()=>{
  const rules=Filters.compile({A:[
    '||a.*/path/', '||sub.ads.*/path/', '||abc.*/path/', '||abd.*/path/',
    '/tracker/tracker', '@@/tracker/tracker/allowed'
  ].join('\n')});
  const query=(host,path='/path/test')=>rules.match({
    url:'https://'+host+path,type:'script',thirdParty:true
  },'paper.ge',host)?.allow;
  for(const host of ['a.org','sub.ads.co.uk','another.sub.ads.com','sub.ads.com.other.org','abc.ge','abd.co.uk'])
    assert.equal(query(host),false,host);
  for(const host of ['aa.org','ads.co.uk','abcd.ge','abx.co.uk'])
    assert.equal(query(host),undefined,host);
  assert.equal(query('abx.com','/tracker/tracker/'),false);
  assert.equal(query('abx.com','/tracker/tracker/allowed'),true);
});
