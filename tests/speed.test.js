'use strict';
// Matching stays cheap whatever a list holds. The limits are far above what a
// request costs with every list in Settings on (0.01 ms), so a busy machine
// doesn't fail them.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const Syntax=require('../extension/syntax.js');
global.FilterSyntax=Syntax;
Syntax.installSuffixes(fs.readFileSync('extension/public_suffix_list.dat','utf8'));
const Filters=require('../extension/rules.js');
const query=Array.from({length:80},(_,i)=>'size'+i+'=value'+i*7).join('&');
const request=(url,type='image')=>({url,type,thirdParty:true,method:'GET'});
const picture='https://pics.shop.com/garden/photo-1.gif?'+query;
const lines=(bytes,line)=>{const out=[];for(let n=0,i=1;n<bytes;i++) {out.push(line(i));n+=out.at(-1).length+1;}return out.join('\n');};
const letters='abcdefghijklmnopqrstuvwxyz';
// One line of up to 1,200 characters that names many sites.
const names=(head,name)=>{let s=head;for(let i=0;s.length<1180;i++) s+='|'+name(i);return s;};
// The quickest of a few tries, in milliseconds.
function cost(run) {
  let best=Infinity;
  for(let i=0;best>1 && i<(best<60?20:2);i++) {const t=performance.now();run();best=Math.min(best,performance.now()-t);}
  return best;
}
const slow={
  'an address start and separators':i=>`https://*^^^^*$image,domain=~a${i}.ge`,
  'exceptions of that kind':i=>`@@https://*^^^^*$image,domain=~a${i}.ge`,
  'a different pattern in every line':i=>`://*^${letters[i%26]}${letters[Math.floor(i/26)%26]}^*^^^^*$image,domain=~a${i}.ge`,
  'many separators':i=>`https://*${'^'.repeat(300)}*$image,domain=~a${i}.ge`,
  'one part most addresses have':i=>`.com*^^^^$image,domain=~a${i}.ge`,
  'one server':i=>`||shop.com^*^^^^$image,domain=~a${i}.ge`,
  'stars in the server name':i=>`||pics.sh*${letters[i%26]}.com*/^^^^$image,domain=~a${i}.ge`,
  'any address, for long lists of sites':i=>names('*$image,domain=x'+i+'.ge',k=>letters[(i+k)%26]+'.*'),
};
for(const [name,line] of Object.entries(slow)) test('a request stays fast with 4 MB of filters with '+name,()=>{
  const input={Link1:lines(4e6,line)}, index=Filters.compile(input);
  const ms=cost(()=>index.match(request(picture),'www.news.com','pics.shop.com'));
  assert.ok(ms<20,ms.toFixed(1)+' ms for one request');
});
test('the first request after a restart stays fast too',()=>{
  const index=Filters.load(Filters.prepare({Link1:lines(4e6,slow['an address start and separators'])}),{});
  const t=performance.now();
  index.match(request('https://pics.shop.com/a.gif'),'www.news.com','pics.shop.com');
  const ms=performance.now()-t;
  assert.ok(ms<50,ms.toFixed()+' ms for the first request');
});
test('regular expressions are bounded',()=>{
  const index=Filters.compile({Link1:Array.from({length:256},(_,i)=>`/:\\/\\/${'.*'.repeat(20)}~${i%10}/$image,domain=~a${i}.ge`).join('\n')});
  assert.equal(index.stats.Link1.network,256);
  const ms=cost(()=>index.match(request(picture),'www.news.com','pics.shop.com'));
  assert.ok(ms<20,ms.toFixed(1)+' ms for one request');
});
// The most any of the 26 lists needed in December 2026, or all of them together,
// and some room.
test('filters like those in the lists in Settings all stay in use',()=>{
  const list=[
    ...Array.from({length:150},(_,i)=>`*$script,domain=site${i}.ge`),
    ...Array.from({length:20},(_,i)=>`://www.*.com/*/${i}/70/$script,third-party`),
    ...Array.from({length:600},(_,i)=>`||imasdk.googleapis.com/js/part${i}.js$script,domain=~a${i}.ge`),
    ...Array.from({length:100},(_,i)=>`/sli${i}de[0-9]+\\.js$/$script`),
    ...Array.from({length:40},(_,i)=>`.info/show${i}/?*=*&*=*&*=*%20*%20*&$third-party`),
    '||long.example/'+'a'.repeat(240)+'$script',
    names('||many.example^$script,domain=a.ge',k=>'site'+k+'.example')
  ];
  const {stats,match}=Filters.compile({Link1:list.join('\n')});
  assert.equal(stats.Link1.network,list.length);
  assert.equal(stats.Link1.skipped,0);
  const hit=(url,site='www.news.com')=>!!match(request(url,'script'),site,new URL(url).hostname);
  assert.ok(hit('https://cdn.shop.com/a.js','site149.ge') && !hit('https://cdn.shop.com/a.js'));
  assert.ok(hit('https://www.shop.com/x/19/70/a.js'));
  assert.ok(hit('https://imasdk.googleapis.com/js/part599.js'));
  assert.ok(hit('https://cdn.shop.com/sli99de12.js'));
  assert.ok(hit('https://cdn.shop.info/show39/?a=b&c=d&e=f%20g%20h&'));
  assert.ok(hit('https://many.example/a.js','site9.example'));
});
