'use strict';
// How patterns read an address, against the plain definition: * stands for
// anything, ^ for one separator or, at the end of a piece, the end of the address.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const seeded=seed=>n=>{seed=Math.imul(seed^seed>>>15,2246822519)+0x9e3779b9|0;return (seed>>>0)%n;};
const escape=s=>s.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
function defined(mask,start,end) {
  const piece=p=>[...p].map((c,i)=>c!=='^'?escape(c):i===p.length-1?'(?:[^a-zA-Z0-9_.%-]|$)':'[^a-zA-Z0-9_.%-]').join('');
  return new RegExp((start?'^':'')+mask.split('*').map(piece).join('[^]*?')+(end?'$':''));
}
for(const folder of ['extension','chromium/src']) test('patterns match by their definition in '+folder,()=>{
  global.FilterSyntax=require('../'+folder+'/syntax.js');
  FilterSyntax.installSuffixes(fs.readFileSync('extension/public_suffix_list.dat','utf8'));
  const Filters=require('../'+folder+'/rules.js'), rnd=seeded(7), pick=a=>a[rnd(a.length)];
  const bits=['^','^','^^','*','/','?','.','ads','ad','-','_','%2f','=','&','é','ა',':','com','x'];
  const tails=['/','/ads','/ads/','/ads?','/ads?ad=1&x=','//ads//','/ad^ads^','/%2fads%2F','/é/ა/ads','/ADS/Ad.gif?X','/😀ads😀','/-ads-','/?'+'ad=x&'.repeat(40),'/x/ad.x/ads-ad_x=','/ads/?'];
  let used=0, hits=0;
  for(let n=0;n<4000;n++) {
    let mask='';for(let i=rnd(6);i>=0;i--) mask+=pick(bits);
    // /text/ is a regular expression.
    if(mask.startsWith('/')) mask='-'+mask;
    const start=!rnd(8) && mask[0]!=='*', end=!rnd(4) && !mask.endsWith('*'), exact=!rnd(5);
    const line=(start?'|https://a.com/':'')+mask+(end?'|':'')+'$script'+(exact?',match-case':'');
    const index=Filters.compile({A:line});
    if(!index.stats.A.network) continue;
    used++;
    const whole=(start?'https://a.com/':'')+mask, wanted=defined(exact?whole:whole.toLowerCase(),start,end);
    for(const tail of tails) {
      const url='https://a.com'+tail, hit=!!index.match({url,type:'script',thirdParty:true},'b.com','a.com');
      if(hit) hits++;
      assert.equal(hit,wanted.test(exact?url:url.toLowerCase()),line+' on '+url);
    }
  }
  assert.ok(used>1500 && hits>1000,used+' patterns, '+hits+' hits');
});
