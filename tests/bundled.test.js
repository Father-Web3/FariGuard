// Built-in lists: on by default, offline until the user asks, and never
// replaced by an older copy. Uses small stand-in lists, so it runs anywhere.
const test=require('node:test');
const assert=require('node:assert/strict');
global.Filters=require('../extension/rules.js');
const Feeds=require('../extension/feeds.js');

const list=(name,version,hosts)=>'[Adblock Plus 2.0]\n! Version: '+version+'\n! Title: '+name+'\n'+
  hosts.map(h=>'||'+h+'^').join('\n')+'\n';
const many=(prefix,n)=>Array.from({length:n},(_,i)=>prefix+i+'.test');
const packed={EasyList:list('EasyList','202612190700',['packed-ad.test',...many('pa',300)]),
  EasyPrivacy:list('EasyPrivacy','202612190700',['packed-tracker.test',...many('pt',300)])};
Feeds.install({...packed,Turkish:'! Title: Turkish\n||nope.test^'});
const fresh=()=>({lists:{},custom:'',ge:false,dates:{}});
const blocks=(index,host)=>!!index.match({url:'https://'+host+'/x.js',type:'script',thirdParty:true},'news.test',host);
// Any download attempt fails the test unless a case replaces fetch on purpose.
const original=global.fetch;
global.fetch=async url=>{throw Error('Unexpected download of '+url);};
test.after(()=>{global.fetch=original;});

test('a fresh install uses the built-in copies without downloading',()=>{
  const saved=fresh(), index=Feeds.restore(saved);
  assert.deepEqual(Feeds.active(saved),['EasyList','EasyPrivacy']);
  assert.ok(blocks(index,'packed-ad.test'));
  assert.ok(blocks(index,'packed-tracker.test'));
  const r=Feeds.report(saved,index);
  assert.deepEqual(r.enabled,['EasyList','EasyPrivacy']);
  assert.deepEqual(Object.keys(r.builtIn),['EasyList','EasyPrivacy']);
  assert.equal(r.builtIn.EasyList.version,'202612190700');
  assert.equal(r.builtIn.EasyList.inUse,true);
});

test('only EasyList and EasyPrivacy can be built in, and only with their own title',()=>{
  Feeds.install({EasyList:'! Title: Something else\n||wrong.test^'});
  assert.ok(blocks(Feeds.build(fresh()),'packed-ad.test'));
  assert.equal(Feeds.active(fresh()).includes('Turkish'),false);
});

test('turning a built-in list off and on again never downloads',async()=>{
  const off=await Feeds.edit(fresh(),{action:'drop',name:'EasyList'});
  assert.deepEqual(off.next.off,{EasyList:true});
  assert.equal(blocks(off.index,'packed-ad.test'),false);
  assert.ok(blocks(off.index,'packed-tracker.test'));
  assert.deepEqual(Feeds.report(off.next,off.index).enabled,['EasyPrivacy']);
  const on=await Feeds.edit(off.next,{action:'enable',name:'EasyList'});
  assert.deepEqual(on.next.off,{});
  assert.ok(blocks(on.index,'packed-ad.test'));
  await assert.rejects(Feeds.edit(fresh(),{action:'enable',name:'Turkish'}),/No built-in copy/);
});

test('a downloaded update replaces the built-in copy only when newer',async()=>{
  try {
    global.fetch=async()=>new Response(list('EasyList','202601010000',many('old',2000)));
    await assert.rejects(Feeds.edit(fresh(),{action:'fetchList',name:'EasyList'}),/built-in copy is newer/);
    global.fetch=async()=>new Response(list('EasyList','202612200000',['fresh-ad.test',...many('new',2000)]));
    const {next,index}=await Feeds.edit(fresh(),{action:'fetchList',name:'EasyList'});
    assert.ok(blocks(index,'fresh-ad.test'));
    assert.equal(blocks(index,'packed-ad.test'),false);
    assert.equal(Feeds.report(next,index).builtIn.EasyList.inUse,false);
    // Downloading also turns a list back on.
    const off=await Feeds.edit(fresh(),{action:'drop',name:'EasyList'});
    const back=await Feeds.edit(off.next,{action:'fetchList',name:'EasyList'});
    assert.deepEqual(back.next.off,{});
    assert.ok(blocks(back.index,'fresh-ad.test'));
  } finally {global.fetch=async url=>{throw Error('Unexpected download of '+url);};}
});

test('a newer built-in copy from an extension update wins over an older download',()=>{
  const saved={...fresh(),lists:{EasyList:list('EasyList','202611010000',['stale-ad.test'])},dates:{EasyList:Date.UTC(2026,10,1)}};
  assert.ok(blocks(Feeds.build(saved),'packed-ad.test'));
  assert.equal(blocks(Feeds.build(saved),'stale-ad.test'),false);
  // A download without a version line counts from when it was saved.
  const plain={...fresh(),lists:{EasyList:'! Title: EasyList\n||plain-ad.test^'},dates:{EasyList:Date.UTC(2026,11,20)}};
  assert.ok(blocks(Feeds.build(plain),'plain-ad.test'));
  const older={...plain,dates:{EasyList:Date.UTC(2026,10,1)}};
  assert.equal(blocks(Feeds.build(older),'plain-ad.test'),false);
});

test('settings saved by an older version keep working and gain the built-in lists',()=>{
  const old={lists:{Turkish:'! Homepage: https://github.com/AdguardTeam/AdGuardFilters\n||tr-ad.test^'},
    custom:'',ge:false,dates:{Turkish:1}};
  const index=Feeds.restore(old);
  assert.deepEqual(Feeds.active(old),['EasyList','EasyPrivacy','Turkish']);
  assert.ok(blocks(index,'packed-ad.test') && blocks(index,'tr-ad.test'));
});

test('the optional EasyList Cookie List downloads only with its own header',async()=>{
  const cookie=(title,home='https://easylist.to/')=>'[Adblock Plus 2.0]\n! Title: '+title+'\n! Homepage: '+home+'\n'+
    Array.from({length:2000},(_,i)=>'##.consent-banner-'+i).join('\n')+'\n';
  try {
    global.fetch=async()=>new Response(cookie('Easylist Cookie List'));
    const {next,index}=await Feeds.edit(fresh(),{action:'fetchList',name:'Cookies'});
    assert.ok(next.lists.Cookies);assert.ok(index.stats.Cookies.cosmetic>=2000);
    assert.ok(Feeds.active(next).includes('Cookies'));
    assert.equal(Feeds.active(fresh()).includes('Cookies'),false,'off by default');
    global.fetch=async()=>new Response(cookie('Something Else'));
    await assert.rejects(Feeds.edit(fresh(),{action:'fetchList',name:'Cookies'}),/Unexpected list format/);
    global.fetch=async()=>new Response(cookie('Easylist Cookie List','https://example.com/'));
    await assert.rejects(Feeds.edit(fresh(),{action:'fetchList',name:'Cookies'}),/Unexpected list format/);
  } finally {global.fetch=async url=>{throw Error('Unexpected download of '+url);};}
});
