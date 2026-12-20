'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Filters = require('../extension/rules.js');

test('small toolbar and full-size artwork are self-contained and used by the UI', () => {
  const manifest = require('../extension/manifest.json');
  for (const size of [16,32,48,64,96,128]) {
    const icon = size<=32 ? 'toolbar.svg' : 'shield.svg';
    assert.equal(manifest.icons[size],icon);
    if (size<=48) assert.equal(manifest.browser_action.default_icon[size],icon);
    const svg = fs.readFileSync('extension/'+icon,'utf8');
    assert.match(svg, /viewBox="0 0 (16 16|128 128)"/);
    assert.doesNotMatch(svg, /<script|<foreignObject|href=|url\(|\son\w+=/i);
  }
  for (const file of ['popup','settings']) {
    const html = fs.readFileSync('extension/'+file+'.html','utf8');
    assert.ok(html.includes('src="'+(file==='popup'?'toolbar':'shield')+'.svg"'));
    assert.match(html, /rel="icon"[^>]*href="toolbar.svg"/);
  }
});

test('compact host decisions preserve party, priority, list, and popup exclusions', () => {
  const lists = {A:[], B:[]};
  const checks = [];
  for (const list of Object.keys(lists)) {
    for (const party of ['','1p','3p']) {
      for (let priority=0; priority<4; priority++) {
        const host = 'r'+priority+(party||'all')+'.'+list.toLowerCase()+'.test';
        const options = [party,priority>=2?'important':''].filter(Boolean);
        lists[list].push((priority%2?'@@':'')+'||'+host+'^'+(options.length?'$'+options.join(','):''));
        checks.push({host,priority,list,party});
      }
    }
  }
  const index=Filters.compile({A:lists.A.join('\n'),B:lists.B.join('\n')});
  for (const {host,priority,list,party} of checks) {
    for (const thirdParty of [true,false]) {
      for (const type of ['script','beacon','popup']) {
        for (const domain of [host,'cdn.'+host,'fake'+host,host+'.invalid']) {
          const rule=index.match({url:'https://'+domain+'/a',type,thirdParty},'news.test',domain);
          const expected=(domain===host || domain==='cdn.'+host) && type!=='popup' &&
            (!party || (party==='3p')===thirdParty);
          if (!expected) assert.equal(rule,null);
          else assert.deepEqual([rule.priority,rule.name,rule.allow],[priority,list,!!(priority%2)]);
        }
      }
    }
  }
});

test('mixed host buckets preserve scoped overrides in both insertion orders', () => {
  const lines=['||ads.test^','@@||ads.test/public','||ads.test/public$xHr,important',
    '@@||ads.test/public$xhr,important,domain=trusted.test','||ads.test^$popup'];
  for (const body of [lines,lines.slice().reverse()]) {
    const index=Filters.compile({A:body.join('\n')});
    const match=(path,type,site='news.test')=>index.match({
      url:'https://img.ads.test/'+path,type,thirdParty:true},site,'img.ads.test')?.priority;
    assert.equal(match('private','script'),0);
    assert.equal(match('private','popup'),0);
    assert.equal(match('public','image'),1);
    assert.equal(match('public','xmlhttprequest'),2);
    assert.equal(match('public','xmlhttprequest','trusted.test'),3);
  }
});

test('ASCII tokens and Unicode tokens preserve case, repeats and anchored exceptions', () => {
  const index=Filters.compile({A:'/აბგ*\u00e9\n/ABCabc$match-case\n@@/ABCabc/a|\n$script,domain=x.test'});
  const match=(path,site='a.test')=>index.match({url:'https://cdn.test/'+path,type:'script'},site,'cdn.test')?.allow;
  assert.equal(match('აბგ-ab-é'),false);
  assert.equal(match('აბგ-xx'),undefined);
  assert.equal(match('abcabc'),undefined);
  assert.equal(match('ABCabc'),false);
  assert.equal(match('ABCabc/a'),true);
  assert.equal(match('ABCabc/abcabc'),false);
  assert.equal(match('normal','x.test'),false);
});

test('fixed cosmetic operations are independent of hiding, scoped and reversible', () => {
  const index=Filters.compile({A:[
    'news.test#$#.slot { margin-top:0px !important; }',
    'news.test#$#.slot { padding-top:0 !important; }',
    'news.test#$#.slot { background-image: NONE !important; }',
    'news.test#$#.other { background:none!important }',
    'news.test#$#.other { visibility:hidden !important }',
    'news.test##.slot',
    'sub.news.test#@$#.slot { margin-top:0!important }',
    '@@||safe.news.test^$specifichide','@@||off.news.test^$elemhide'
  ].join('\n')});
  assert.equal(index.stats.A.skipped,0);
  const groups=index.styles('news.test').adjustments;
  assert.deepEqual(groups.map(g=>g.effect),['resetMargin','resetPadding','clearImage','clearBackground','invisible']);
  assert.deepEqual(index.styles('sub.news.test').adjustments,groups.slice(1));
  assert.deepEqual(index.styles('sub.news.test').hide,['.slot']);
  for (const site of ['safe.news.test','off.news.test','news.test.invalid']) {
    assert.equal(index.styles(site).adjustments,undefined);
  }
});

test('utility classes and quoted attributes work without accepting arbitrary CSS', () => {
  const selectors=['.md\\:hidden','.w-1\\/2','.mt-\\[15px\\]','a[href*="@sponsor"]'];
  const invalid=['.ad\\3a root','.ad\\;body','.ad\\{x','@import','a[href=x]@media'];
  // visibility:visible is allowed since 0.3.7: it can only show an element a site hid.
  const declarations=['margin-top:99999px','margin-top:0; padding-top:0','background:url(https://bad.test)',
    'overflow:scroll','visibility:collapse','display:contents','margin-top:var(--x)','opacity:0'];
  const lines=[...selectors,...invalid].map(s=>'news.test##'+s);
  for (const d of declarations) lines.push('news.test#$#.box { '+d+'!important; }');
  const index=Filters.compile({A:lines.join('\n')});
  assert.deepEqual(index.styles('news.test').hide,selectors);
  assert.equal(index.stats.A.skipped,invalid.length+declarations.length);
  assert.equal(index.styles('news.test').adjustments,undefined);
});
