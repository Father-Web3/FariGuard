'use strict';
// How many costly filters one list may have, and that nothing else decides it.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const lines=(n,line)=>Array.from({length:n},(_,i)=>line(i));
const text=name=>fs.readFileSync('extension/'+name,'utf8');
for(const folder of ['extension','chromium/src']) {
  const Syntax=require('../'+folder+'/syntax.js');
  Syntax.installSuffixes(text('public_suffix_list.dat'));
  global.FilterSyntax=Syntax;
  const Filters=require('../'+folder+'/rules.js');
  const check=(name,run)=>test(name+' ('+folder+')',()=>{global.FilterSyntax=Syntax;run();});
  const reload=(input,index)=>Filters.load(Filters.prepare(input),index.stats);
  const hits=(index,path,type='image',site='news.com')=>!!index.match({url:'https://cdn.shop.com/'+path,type,thirdParty:true},site,'cdn.shop.com');
  const allowed=(index,path)=>!!index.match({url:'https://cdn.shop.com/'+path,type:'image',thirdParty:true},'news.com','cdn.shop.com')?.allow;
  const weak=i=>`https://*^p${i}^$image`;

  check('the built-in lists keep every filter',()=>{
    const {stats}=Filters.compile({Georgian:text('georgian.txt'),EasyList:text('easylist.txt'),EasyPrivacy:text('easyprivacy.txt')});
    for(const [name,s] of Object.entries(stats)) assert.equal(s.limited,undefined,name);
  });
  check('a list keeps its first filters of a costly kind, and Settings counts the others',()=>{
    const {stats,match}=Filters.compile({Link1:[...lines(500,weak),'||banners.example^'].join('\n')});
    const index={match};
    assert.deepEqual([stats.Link1.network,stats.Link1.skipped,stats.Link1.limited],[301,200,200]);
    assert.ok(stats.Link1.examples.includes(weak(300)));
    assert.ok(hits(index,'a/p299/') && !hits(index,'a/p300/'));
    assert.ok(match({url:'https://banners.example/',type:'image',thirdParty:true},'news.com','banners.example'));
  });
  check('a list never costs another one a filter',()=>{
    const {stats,match}=Filters.compile({EasyList:lines(4000,weak).join('\n'),Link1:lines(4000,weak).join('\n'),Personal:'https://*^mine^$image'});
    assert.equal(stats.Personal.network,1);assert.ok(hits({match},'a/mine/'));
    assert.equal(stats.EasyList.limited,3700);assert.equal(stats.Link1.limited,3700);
  });
  const mixed=[...lines(700,weak),...lines(500,i=>`https://*^q${i}^$popup`),...lines(1500,i=>`||shop.com^r${i}^$image`),
    ...lines(60,i=>`##[data-a${i}] ~ .b`),...lines(300,i=>`news.com##.c${i}:has(> .d)`),...lines(1400,i=>`news.com##.e${i}`),
    ...lines(1700,i=>`##[data-f${i}]`),...lines(1700,i=>`~x${i}.com##.g${i}`),'news.com##.d ~ .h:has(.i)','##.plain'];
  check('the same filters are left out alone, beside other lists and after a restart',()=>{
    const alone={Link1:mixed.join('\n')}, beside={Personal:'##.own\n'+weak(3),EasyList:mixed.slice(300,900).join('\n'),Link1:alone.Link1,Link2:mixed.join('\n')};
    const a=Filters.compile(alone), b=Filters.compile(beside);
    assert.equal(a.stats.Link1.limited,b.stats.Link1.limited);
    assert.equal(a.stats.Link1.limited,b.stats.Link2.limited);
    const read=reload(alone,a);
    for(let i=0;i<1500;i+=7) for(const [path,type] of [['p'+i+'/','image'],['q'+i+'/','popup'],['r'+i+'/','image']]) {
      const url=type==='image' && path[0]==='r'?path:'x/'+path;
      assert.equal(hits(read,url,type),hits(a,url,type),url);
    }
    for(const site of ['news.com','other.org']) assert.deepEqual(read.styles(site),a.styles(site));
    const css=a.styles('news.com');
    assert.ok(css.generic.includes('.plain') && css.generic.includes('[data-a19] ~ .b') && !css.generic.includes('[data-a20] ~ .b'));
    assert.ok(css.hide.includes('.e700') && css.hide.length<4000);
  });
  check('when exceptions don’t all fit, the blocking filters beside them are left out too',()=>{
    const input={Link1:[...lines(400,i=>'@@'+weak(i)),weak(399),'||shop.com^*r1$image','https://*^q1^$popup','##.plain'].join('\n'),
      Link2:'||shop.com^*r2$image'};
    for(const index of [Filters.compile(input),reload(input,Filters.compile(input))]) {
      assert.ok(allowed(index,'a/p1/') && !hits(index,'a/p399/') && !hits(index,'r1'));
      assert.ok(hits(index,'r2') && hits(index,'a/q1/','popup'));
      assert.deepEqual(index.styles('news.com').generic,['.plain']);
    }
    // Up to the limit everything stays.
    const few=Filters.compile({Link1:[...lines(300,i=>'@@'+weak(i)),'||shop.com^*r1$image'].join('\n')});
    assert.ok(hits(few,'r1'));
  });
  if(folder==='extension') check('a selector Firefox doesn’t know doesn’t change which filters the worker leaves out',()=>{
    const body=lines(60,i=>i%3?`##[data-a${i}] ~ .b`:`##[data-a${i}]:unknown ~ .b`).join('\n');
    const prepared=Filters.prepare({Link1:body});
    global.CSS={supports:s=>!s.includes(':unknown')};
    try {
      const index=Filters.compile({Link1:body});
      assert.deepEqual(Filters.load(prepared,index.stats).styles('news.com').generic,index.styles('news.com').generic);
    } finally {delete global.CSS;}
  });
}
