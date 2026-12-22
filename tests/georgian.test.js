// Fari List, the built-in list for Georgian websites
// (https://github.com/Father-Web3/fari-list): every filter is supported, the
// requests captured for it are decided right, and films keep playing.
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

const captured=require('./shared/fari-list.json');
const others={EasyList:fs.readFileSync('extension/easylist.txt','utf8'),EasyPrivacy:fs.readFileSync('extension/easyprivacy.txt','utf8')};

test('every filter of Fari List is supported',()=>{
  const skipped=[];
  const s=Filters.compile({Georgian:text},(name,line)=>skipped.push(line)).stats.Georgian;
  assert.deepEqual(skipped,[]);
  assert.ok(s.network>50 && s.cosmetic>40);
  assert.match(text,/^\[Adblock Plus 2\.0\]\n! Title: .*Fari List/);
  assert.ok(fs.readFileSync('build.py','utf8').includes("'georgian.txt'"));
  assert.ok(text===fs.readFileSync('chromium/src/georgian.txt','utf8'),'both builds ship the same copy');
});

test('captured ads, trackers and scam sites are blocked with the built-in lists, films and players are not',()=>{
  const all=Filters.compile({Georgian:text,...others});
  const party=h=>FilterSyntax.entity(h)?FilterSyntax.registrable(h):h;
  const blocked=(from,[url,type,page])=>{
    const h=new URL(url).hostname, site=type==='main_frame'?h:new URL(page).hostname;
    const r=from.match({url,type,thirdParty:party(h)!==party(site),method:'GET'},site,h);
    return !!r && !r.allow;
  };
  assert.ok(captured.block.length>50 && captured.allow.length>30);
  for(const request of captured.block) assert.ok(blocked(all,request),'not blocked: '+request.join(' '));
  for(const request of captured.allow) {
    assert.ok(!blocked(index,request),'Fari List blocks: '+request.join(' '));
    assert.ok(!blocked(all,request),'blocked: '+request.join(' '));
  }
});

test('each site gets its own hiding rules',()=>{
  for(const site of ['mykadri.com','mykadri.ge','mykadri.ai']) {
    const s=index.styles(site);
    for(const sel of ['.mykadri-catfish','.mykadri-device-banner','.avc-asvla','a[href*="slotebi.co"]']) assert.ok(s.hide.includes(sel),site+' '+sel);
  }
  for(const sel of ['.top-banner','.c-baner-1','.avc-asvla','a[href*="crocoslots"]','a[href*="asvla-show"]']) assert.ok(index.styles('kinolab.cc').hide.includes(sel),sel);
  assert.ok(index.styles('mykino.cc').hide.includes('.promo-banner'));
  assert.ok(index.styles('paper.ge').hide.includes('[aria-label="რეკლამა"]'));
  // Rules stay on their sites.
  assert.equal(index.styles('example.com').hide.includes('.top-banner'),false);
  assert.equal(index.styles('notmykino.cc').hide.includes('.promo-banner'),false);
  assert.equal(index.styles('paper.ge.com').hide.includes('[aria-label="რეკლამა"]'),false);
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

test('on by default, and someone who turned the old Georgian switch off keeps it off',async()=>{
  Feeds.install({Georgian:text});
  const fresh=()=>({custom:'',lists:{},dates:{},off:{},links:{}});
  assert.ok(Feeds.build(fresh()).stats.Georgian.network>50);
  // Saved by 0.5.0 or earlier, on and off.
  const on={...fresh(),ge:true,geDefault:true}, off={...fresh(),ge:false,geDefault:true,off:{EasyPrivacy:true}};
  assert.deepEqual(Feeds.upgrade(on),fresh());
  assert.deepEqual(Feeds.upgrade(off),{...fresh(),off:{EasyPrivacy:true,Georgian:true}});
  assert.equal(off.off.Georgian,undefined);
  assert.equal(Feeds.build(Feeds.upgrade(off)).stats.Georgian,undefined);
  // 0.3.6 or earlier, where it was off by default.
  assert.deepEqual(Feeds.upgrade({...fresh(),ge:false}),fresh());
  // The choice stays across restarts, and turning it back on needs no download.
  const {next}=await Feeds.edit(fresh(),{action:'drop',name:'Georgian'});
  assert.equal(next.off.Georgian,true);assert.equal(Feeds.upgrade(next),next);
  const back=await Feeds.edit(next,{action:'enable',name:'Georgian'});
  assert.ok(back.index.stats.Georgian.network>50);
});

test('Fari List updates like the other built-in lists: newer copies only, and only its own',async t=>{
  Feeds.install({Georgian:text});
  const saved={custom:'',lists:{},dates:{},off:{},links:{}}, original=global.fetch;
  t.after(()=>{global.fetch=original;});
  const at=version=>text.replace(/^! Version: .*$/m,'! Version: '+version), asked=[];
  const answer=body=>{global.fetch=async url=>{asked.push(url);return new Response(body);};};
  answer(at('2027.01.05.2').replace('! Homepage','||new-ad.ge^\n! Homepage'));
  const {index:newer,next}=await Feeds.edit(saved,{action:'fetchList',name:'Georgian'});
  assert.deepEqual(asked,['https://raw.githubusercontent.com/Father-Web3/fari-list/main/fari-list.txt']);
  assert.ok(newer.match({url:'https://new-ad.ge/x',type:'script',thirdParty:true},'paper.ge','new-ad.ge'));
  // Ten updates in a day still count up.
  answer(at('2027.01.05.10'));
  assert.ok((await Feeds.edit(next,{action:'fetchList',name:'Georgian'})).next.lists.Georgian.includes('2027.01.05.10'));
  answer(at('2027.01.06'));
  assert.ok((await Feeds.edit(next,{action:'fetchList',name:'Georgian'})).next.lists.Georgian.includes('2027.01.06'));
  answer(at('2026.01.05.2'));
  await assert.rejects(Feeds.edit(next,{action:'fetchList',name:'Georgian'}),/copy in use is newer/);
  for(const bad of [at('2027.02.01.1').replace('Fari List','Other List'),at('2027.02.01.1').replace('Father-Web3/fari-list\n','someone/fari-list\n'),'<html>'+text]) {
    answer(bad);
    await assert.rejects(Feeds.edit(next,{action:'fetchList',name:'Georgian'}),/Unexpected list format/);
  }
});
