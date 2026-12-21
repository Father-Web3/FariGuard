// Fari Guard's Georgian filters: every rule is supported, each site gets
// its rules, and nothing reaches ordinary content.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
global.FilterSyntax=require('../extension/syntax.js');
global.FariLayout=require('../extension/layout.js');
FilterSyntax.installSuffixes(fs.readFileSync('extension/public_suffix_list.dat','utf8'));
const Filters=require('../extension/rules.js');
global.Filters=Filters;
const Feeds=require('../extension/feeds.js');
const text=fs.readFileSync('extension/georgian.txt','utf8');
const index=Filters.compile({Georgian:text});
const blocks=(url,site,type='script')=>{
  const h=new URL(url).hostname, r=index.match({url,type,thirdParty:h!==site,method:'GET'},site,h);
  return !!r && !r.allow;
};

test('every Georgian rule is supported',()=>{
  const skipped=[];
  const s=Filters.compile({Georgian:text},(name,line)=>skipped.push(line)).stats.Georgian;
  assert.deepEqual(skipped,[]);
  // 3 + 20 network rules; 11 + 10 hiding rules.
  assert.equal(s.network,23);assert.equal(s.cosmetic,21);
  assert.ok(text.startsWith('[Adblock Plus 2.0]\n! Title: Fari Guard Georgian filters'));
  assert.ok(fs.readFileSync('build.py','utf8').includes("'georgian.txt'"));
});

test('movie site players and ad files are blocked, ordinary videos are not',()=>{
  for(const site of ['mykadri.com','mykadri.ge']) {
    assert.ok(blocks('https://'+site+'/preroll/intro.mp4',site,'media'),site);
    assert.equal(blocks('https://'+site+'/video/movie.mp4',site,'media'),false,site);
  }
  assert.ok(blocks('https://hdd.mykadri.com/x.mp4','mykadri.com','media'));
  assert.ok(blocks('https://img.mykadri.click/ad7.png','mykadri.com','image'));
  assert.equal(blocks('https://img.mykadri.click/poster.png','mykadri.com','image'),false);
  assert.ok(blocks('https://kinolab.cc/preroll/a.mp4','kinolab.cc','media'));
  assert.ok(blocks('https://ftp.kinolab.cc/ads/a.mp4','kinolab.cc','media'));
  assert.equal(blocks('https://ftp.kinolab.cc/movies/a.mp4','kinolab.cc','media'),false);
  assert.ok(blocks('https://mondostudio.net/uploads/pc/ambs/a.webp','mondostudio.net','image'));
  assert.ok(blocks('https://mondostudio.net/engine/modules/player/rol/amindi.xml','mondostudio.net','xmlhttprequest'));
});

test('ad, casino and tracking domains are blocked everywhere',()=>{
  for(const url of ['https://asvla.com/x','https://cdn.asvla.tv/x','https://statline.cc/p','https://cdn.7kprtners.com/a.js',
    'https://vsembed.ru/e','https://cloudorchestranova.com/x','https://stravers.live/player']) assert.ok(blocks(url,'kinolab.cc'),url);
  assert.ok(blocks('https://adjaranetto.com/_next/static/chunks/aee6c7720838f8a2.js','adjaranetto.com'));
  assert.equal(blocks('https://adjaranetto.com/_next/static/chunks/main.js','adjaranetto.com'),false);
});

test('each site gets its own hiding rules and page fixes',()=>{
  for(const site of ['mykadri.com','mykadri.ge']) {
    const s=index.styles(site);
    for(const sel of ['.mykadri-catfish','.mykadri-device-banner','.avc-asvla','a[href*="slotebi.co"]']) assert.ok(s.hide.includes(sel),site+' '+sel);
  }
  const kinolab=index.styles('kinolab.cc');
  for(const sel of ['.top-banner','.c-baner-1','.avc-asvla','a[href*="crocoslots"]','a[href*="asvla-show"]']) assert.ok(kinolab.hide.includes(sel),sel);
  const mykino=index.styles('mykino.cc');
  assert.ok(mykino.hide.includes('.promo-banner'));
  // Rules stay on their sites.
  assert.equal(index.styles('example.com').hide.includes('.top-banner'),false);
  assert.equal(index.styles('notmykino.cc').hide.includes('.promo-banner'),false);
});

test('age, consent, security and payment notices are never hidden or worked around',()=>{
  assert.equal(index.styles('mykino.cc').adjustments,undefined);
  const notice=/(?<![a-z])(?:age|adult|18|consent|cookies?|gdpr|warning|security|captcha|login|payment|checkout)(?![a-z])|გაფრთხილება|ასაკ/i;
  const hiding=text.split('\n').filter(l=>!l.startsWith('!') && /#@?[$?%]?\??#/.test(l));
  assert.ok(hiding.length>10);
  for(const line of hiding) assert.doesNotMatch(line.slice(line.indexOf('#')),notice,line);
});

test(':style() works like #$# and keeps the same limits',()=>{
  const a=Filters.parse('site.test##.box:style(overflow: auto !important)');
  const b=Filters.parse('site.test#$#.box { overflow: auto !important; }');
  assert.deepEqual({...a,sites:undefined},{...b,sites:undefined});
  for(const bad of ['##.box:style(overflow: auto !important)','site.test##.box:style(background: url(x) !important)',
    'site.test##.box:style(content: "x" !important)','site.test##.box:style(display: block)'])
    assert.equal(Filters.parse(bad),undefined,bad);
});

test('on by default, turned on once for earlier installs, and a later choice stays',async()=>{
  Feeds.install({Georgian:text});
  const off=Feeds.build({custom:'',lists:{},dates:{},ge:false});
  assert.equal(off.stats.Georgian,undefined);
  // Settings saved by 0.3.6 or earlier, where the switch was off by default.
  const old={custom:'',lists:{},dates:{},ge:false};
  const upgraded=Feeds.upgrade(old);
  assert.equal(upgraded.ge,true);assert.equal(upgraded.geDefault,true);assert.equal(old.ge,false);
  assert.equal(Feeds.build(upgraded).stats.Georgian.skipped,0);
  // Turning it off afterwards is kept across restarts.
  const {next}=await Feeds.edit(upgraded,{action:'georgian',ge:false});
  assert.equal(next.ge,false);assert.equal(next.geDefault,true);
  assert.equal(Feeds.upgrade(next),next);
});
