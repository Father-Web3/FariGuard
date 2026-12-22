// What a ||host filter sees after the host name, in both builds. Pop-ups go
// through the same code. The shared cases cover addresses that end in ? or #.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
function load(folder) {
  const file=name=>path.join(__dirname,'..',folder,name), before=[global.FilterSyntax,global.FariLayout];
  global.FilterSyntax=require(file('syntax.js'));global.FariLayout=require(file('layout.js'));
  FilterSyntax.installSuffixes(fs.readFileSync(file('public_suffix_list.dat'),'utf8'));
  const Filters=require(file('rules.js'));
  [global.FilterSyntax,global.FariLayout]=before;
  return Filters;
}
const cases=[
  ['||name.test/ad.js|',['https://name.test/ad.js','https://user@name.test/ad.js','https://user:pass@www.name.test/ad.js'],
    ['https://name.test/ad.js?','https://name.test/ad.js#','https://name.test:8443/ad.js','https://name.test/x@y/ad.js','https://name.test/x:1/ad.js']],
  ['||name.test:8443/ad',['https://name.test:8443/ad','https://user:1@name.test:8443/ad'],['https://name.test/ad','https://name.test/:8443/ad']],
  ['||name.test/Ad.js$match-case',['https://NAME.test/Ad.js'],['https://NAME.test/ad.js']],
  ['||name.test/|',['https://name.test/','https://name.test'],['https://name.test/?','https://name.test?x','https://name.test/x']],
  ['||name.test/?',['https://name.test/?','https://name.test?','https://name.test/?x'],['https://name.test/','https://name.test/x?']],
  ['||მაგალითი.გე/ad?',['https://მაგალითი.გე/ad?','https://მაგალითი.გე/ad?x'].map(u=>new URL(u).href),[new URL('https://მაგალითი.გე/ad').href]],
  ['||name.test/a^|',['https://name.test/a','https://name.test/a?','https://name.test/a/'],['https://name.test/a?x','https://name.test/ab']],
  ['/bare?|',['https://[2001:db8::1]:8443/bare?','https://[::1]/bare?'],['https://[::1]/bare','https://[::1]:80/bare?x']]
];
for(const folder of ['extension','chromium/src']) test('addresses are read as they were asked for: '+folder,()=>{
  const Filters=load(folder);
  for(const type of ['script','popup']) for(const [filter,yes,no] of cases) {
    const line=type==='popup'?filter.includes('$')?filter+',popup':filter+'$popup':filter;
    const index=Filters.compile({List:line});
    const hit=url=>{const host=new URL(url).hostname;return !!index.match({url,type,thirdParty:true},'news.test',host);};
    for(const url of yes) assert.equal(hit(url),true,line+' '+url);
    for(const url of no) assert.equal(hit(url),false,line+' '+url);
  }
});
