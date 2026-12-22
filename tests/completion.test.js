'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Syntax=require('../extension/syntax.js');
const Filters=require('../extension/rules.js');
const Engine=require('../extension/engine.js');
Syntax.installSuffixes(fs.readFileSync('extension/public_suffix_list.dat','utf8'));

test('site layout values are bounded, normalized, and individually reversible',()=>{
  const index=Filters.compile({A:[
    'paper.test#$#.space { margin-top:-60px !important; display:block !important; }',
    'paper.test#$#body { overflow:auto!important }',
    'news.paper.test#@$#body { overflow: auto !important; }'
  ].join('\n')});
  assert.deepEqual(index.styles('news.paper.test').adjustments,[
    {effect:'css:margin-top:-60px!important;display:block!important',selectors:['.space']}
  ]);
  assert.equal(index.styles('paper.test').adjustments.length,2);
  assert.equal(index.styles('outside.test').adjustments,undefined);
  for(const css of ['opacity:0','position:absolute','margin-top:-4000px',
    'background:url(https://other.test)','display:block!important;display:none',
    'overflow:auto!important;height:0']) {
    assert.equal(Filters.parse('paper.test#$#body { '+css+'!important }'),undefined,css);
  }
});

test('long site lists retain selector checks and domain boundaries',()=>{
  const scope=Array.from({length:150},(_,i)=>'s'+i+'.test').join(',');
  const index=Filters.compile({A:scope+'##.promo\n'+scope+'##.bad{color:red}'});
  assert.deepEqual(index.styles('s149.test').hide,['.promo']);
  assert.deepEqual(index.styles('s150.test').hide,[]);
  assert.equal(index.stats.A.skipped,1);
});

test('DOM tasks honor scoped exceptions and reject unsupported operations',()=>{
  const rules=['#%#//scriptlet("remove-class", "noscroll", "#panel")',
    '#$?#.banner { remove:true; }','#?#h3:contains(/^Sponsored$/):upward(1)'];
  const index=Filters.compile({A:rules.flatMap(r=>['paper.test'+r,'news.paper.test#@'+r.slice(1)]).join('\n')});
  assert.equal(index.styles('paper.test').tasks.length,3);
  assert.equal(index.styles('news.paper.test').tasks,undefined);
  for(const rule of ['#$?#body { remove:true }','#?#h3:contains(/.*/):upward(1)',
    '#%#//scriptlet("remove-attr", "href", "a[href]")']) {
    assert.equal(Filters.parse('paper.test'+rule),undefined);
  }
});

test('a wildcard in a host covers more labels, but the name before it must be in the host',()=>{
  const index=Filters.compile({A:'||cdn.ad*.example.org/promo/\n||sponsor*.*/pixel/'});
  const hit=(host,path='/promo/')=>!!index.match({type:'image',url:'https://'+host+path},'paper.test',host);
  assert.ok(hit('www.cdn.ad12.example.org'));
  assert.ok(hit('sponsor12.co.uk','/pixel/'));
  assert.ok(hit('cdn.ad.more.example.org'));
  assert.ok(!hit('cdn.ad.example.org.invalid'));
  assert.ok(!hit('outside.org','/cdn.ad12.example.org/promo/'));
  assert.ok(hit('sponsor12.other.co.uk','/pixel/'));
  assert.ok(!hit('mysponsor.co.uk','/pixel/'));
});

test('only named substitutes redirect GET resources and explicit exceptions still win',()=>{
  const rules=Filters.compile({A:'/slot.js$script,redirect=noopjs\n@@/slot.js?allow$script\n||video.test^$all'});
  const decide=Engine.compile(Engine.defaults,new Set(),rules);
  const check=(path,method='GET',type='script')=>decide({type,method,url:'https://paper.test'+path},'paper.test','balanced');
  assert.match(check('/slot.js').redirectUrl,/^data:application\/javascript,/);
  assert.equal(check('/slot.js?allow'),null);
  assert.equal(check('/slot.js','POST').cancel,true);
  assert.equal(check('/slot.js','GET','main_frame'),null);
  assert.equal(Filters.parse('/slot.js$redirect=https://other.test/'),undefined);
  const page={url:'https://video.test/',type:'main_frame',method:'GET'};
  assert.equal(decide(page,'video.test','balanced'),null);
  const optedIn=Engine.compile({...Engine.defaults,documents:true},new Set(),rules);
  assert.equal(optedIn(page,'video.test','balanced').cancel,true);
});
