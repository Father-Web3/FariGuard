'use strict';
// What the worker works out itself, pop-ups to close and the filters Fix this
// site names, stays cheap whatever a list holds.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const src=path.join(__dirname,'..','src');
const FilterSyntax=global.FilterSyntax=require(src+'/syntax.js');
FilterSyntax.installSuffixes(fs.readFileSync(src+'/public_suffix_list.dat','utf8'));
const Filters=require(src+'/rules.js'), Dnr=require(src+'/dnr.js'), Explain=require(src+'/explain.js');
const query=Array.from({length:80},(_,i)=>'size'+i+'=value'+i*7).join('&');
const address=host=>'https://'+host+'/garden/photo-1.gif?'+query;
const list=(count,line)=>Array.from({length:count},(_,i)=>line(i)).join('\n');
// The quickest of a few tries, in milliseconds.
function cost(run) {
  let best=Infinity;
  for(let i=0;i<4 && best>1;i++) {const t=performance.now();run();best=Math.min(best,performance.now()-t);}
  return best;
}
test('checking a pop-up stays fast with 25,000 slow pop-up filters',()=>{
  const index=Filters.compile({Link1:list(25000,i=>`https://*^^^^*$popup,domain=~a${i}.ge`)});
  const ms=cost(()=>index.match({url:address('pics.shop.com'),type:'popup',thirdParty:true,method:'GET'},'www.news.com','pics.shop.com'));
  assert.ok(ms<3,ms.toFixed(1)+' ms for one pop-up');
});
for(const [name,start] of [['filters',''],['exceptions','@@']]) test('naming the filter behind a request stays fast with 25,000 slow '+name,()=>{
  const requests=Array.from({length:20},(_,i)=>({host:'pics'+i+'.shop.com',url:address('pics'+i+'.shop.com'),type:'image',method:'GET',thirdParty:true,known:true,from:'www.news.com'}));
  const files=Dnr.resourceFiles(Filters.substitutes), found=[];
  const body=Explain.pick(list(25000,i=>`${start}https://*^^^^*$image,domain=~a${i}.ge`)+'\n||shop.com^*photo-1.gif$image',requests);
  Filters.compile({Link1:body},undefined,(_,line,rule)=>{if(Dnr.fromFilter(line,rule,files,{}).length) found.push(rule);});
  const index=Explain.index(found,Filters.fits);
  let hit;
  const ms=cost(()=>{hit=index.match(requests[0],'www.news.com',requests[0].host);});
  assert.equal(hit?.line,'||shop.com^*photo-1.gif$image');
  // A page can have 360 addresses to look up.
  assert.ok(ms<10,ms.toFixed(1)+' ms for one address');
});
