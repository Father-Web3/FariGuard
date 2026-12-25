// The page that opens after a new install, the same for both builds: it opens
// once, only then, and Done saves everything or nothing. tests/setup.test.js and
// chromium/tests/setup.test.js run these cases, each against its own background
// script. start() is described in updates.js. For these cases it also has:
//
//   install(reason)      the browser says that Fari Guard was installed or updated
//   opened, noWindow     the tabs it opened. noWindow: there is no window for one
//   say(sender, …)       a message from any page. page: the address of our own
const assert=require('node:assert/strict');
const {lists,all,builtIn,hostOf,packaged}=require('./updates.js');
const HOUR=3600000, DAY=24*HOUR;
const extra=['an AdGuard list','EasyList Cookie List'];

module.exports=(test,start)=>{
  // A new install. Publishers have newer copies than the package.
  async function fresh(options={}) {
    const now=Date.now(), g=await start({now,files:packaged(now-3*DAY),...options});
    g.publish=(kinds,ms=now-HOUR,copy='newer')=>{for(const k of kinds) g.serve[lists[k].url]=lists[k].text(ms,hostOf(k,copy));};
    g.has=(kind,copy='newer')=>g.uses(hostOf(kind,copy));
    g.on=async()=>[...(await g.send('filters')).enabled];
    g.done=async(message={})=>structuredClone(await g.say({url:g.page+'setup.html'},'setup',{lists:[],language:'de',...message}));
    g.publish([...builtIn,...extra]);
    return g;
  }
  const installed=async options=>{const g=await fresh(options);await g.install('install');return g;};
  const files=g=>g.opened.map(url=>url.replace(g.page,''));

  // ---------- When it opens ----------
  test('setup: a new install opens the page once, protects already, and downloads nothing',async()=>{
    const g=await installed();
    assert.deepEqual(files(g),['setup.html']);
    for(const kind of builtIn) assert.ok(g.has(kind,'packaged'),kind);
    assert.deepEqual(g.asked,[]);
    // Closed without an answer: nothing changes, and it doesn't come back.
    await g.restart();await g.install('install');await g.install('update');await g.restart();
    assert.equal(g.opened.length,1);assert.deepEqual(g.asked,[]);
    assert.equal(g.db.language,undefined);assert.deepEqual((await g.on()).sort(),['EasyList','EasyPrivacy','Georgian']);
  });
  test('setup: an update never opens it, nor does an install with anything saved',async()=>{
    for(const reason of ['update','browser_update','chrome_update','shared_module_update',undefined]) {const g=await fresh();await g.install(reason);assert.deepEqual(g.opened,[],String(reason));}
    for(const db of [{config:{autoDefault:true}},{language:'ka'},{filters:{lists:{},custom:'||mine.test^',dates:{},off:{},links:{}}},{setup:'done'},{setup:'open'}]) {
      const g=await installed({db:structuredClone(db)});
      assert.deepEqual(g.opened,[],JSON.stringify(db));
      await g.restart();assert.deepEqual(g.opened,[],JSON.stringify(db)+' after a restart');
    }
  });
  test('setup: without a window it opens at the next start of the browser, once',async()=>{
    const g=await fresh();
    g.noWindow=true;await g.install('install');await g.restart();
    assert.deepEqual(g.opened,[]);
    g.noWindow=false;await g.restart();
    assert.deepEqual(files(g),['setup.html']);
    await g.restart();await g.restart();assert.equal(g.opened.length,1);
  });
  test('setup: when it can’t be noted that it opened, it stays closed',async()=>{
    const g=await fresh();
    g.full=()=>true;await g.install('install');assert.deepEqual(g.opened,[]);
  });

  // ---------- Done ----------
  test('setup: Done with nothing chosen saves the language and gets the newest lists',async()=>{
    const g=await installed(), r=await g.done();
    assert.deepEqual(r,{failed:[]});
    for(const kind of builtIn) assert.ok(g.has(kind),kind);
    assert.equal(g.db.language,'de');assert.equal(g.db.setup,'done');
    assert.deepEqual(g.asked.toSorted(),builtIn.map(k=>lists[k].url).sort());
  });
  test('setup: what was chosen is on, also after a restart, and stays when Settings is used',async()=>{
    const g=await installed();
    assert.deepEqual(await g.done({lists:['German','Cookies']}),{failed:[]});
    await g.restart();
    for(const kind of [...builtIn,...extra]) assert.ok(g.has(kind),kind);
    assert.deepEqual((await g.on()).sort(),['Cookies','EasyList','EasyPrivacy','Georgian','German']);
    await g.send('drop',{name:'German'});assert.ok(!(await g.on()).includes('German'));
  });
  test('setup: a list that fails is named, the rest is saved, and Try again gets only that one',async()=>{
    const g=await installed(), missing=lists['an AdGuard list'].url;
    for(const wrong of [null,404,'<html>Sign in to this Wi-Fi</html>']) {
      g.serve[missing]=wrong;g.asked.length=0;
      assert.deepEqual(await g.done({lists:['German','Cookies'],...(wrong===null?{}:{again:['German']})}),{failed:['German']});
      assert.ok(g.has('EasyList Cookie List'));assert.ok(!(await g.on()).includes('German'));
      assert.equal(g.db.language,'de');assert.notEqual(g.db.setup,'done');
      if(wrong!==null) assert.deepEqual(g.asked,[missing]);
    }
    g.publish(extra);g.asked.length=0;
    assert.deepEqual(await g.done({lists:['German','Cookies'],again:['German']}),{failed:[]});
    assert.deepEqual(g.asked,[missing]);assert.ok(g.has('an AdGuard list'));assert.equal(g.db.setup,'done');
  });
  test('setup: without internet the language is saved and protection stays',async()=>{
    const g=await installed();
    for(const k of all) g.serve[lists[k].url]=null;
    const {failed}=await g.done({lists:['German']});
    assert.deepEqual(failed.sort(),['EasyList','EasyPrivacy','Georgian','German','HaGeZi','malware']);
    for(const kind of builtIn) assert.ok(g.has(kind,'packaged'),kind);
    assert.equal(g.db.language,'de');assert.ok(!(await g.on()).includes('German'));
    // Back online: Try again gets all of it.
    g.publish([...builtIn,...extra]);
    assert.deepEqual(await g.done({lists:['German'],again:failed}),{failed:[]});
    for(const kind of [...builtIn,'an AdGuard list']) assert.ok(g.has(kind),kind);
  });
  test('setup: something saved by the first try and taken out before Try again is off',async()=>{
    const g=await installed();
    g.serve[lists['an AdGuard list'].url]=null;
    await g.done({lists:['German','Cookies']});
    assert.deepEqual(await g.done({lists:[],drop:['Cookies'],again:['German']}),{failed:[]});
    assert.deepEqual((await g.on()).sort(),['EasyList','EasyPrivacy','Georgian']);
    await g.restart();assert.ok(!g.has('EasyList Cookie List'));
  });

  // ---------- Nothing half saved ----------
  test('setup: a browser that stops at any moment has saved the language and the lists, or neither',async()=>{
    const found=new Set();
    for(let n=0;n<14;n++) {
      const g=await installed();
      g.stop=n;g.done({lists:['German','Cookies']});
      await new Promise(done=>setTimeout(done,250));
      g.stop=undefined;await g.restart();
      const on=await g.on(), state=[g.db.language==='de',on.includes('German'),on.includes('Cookies'),g.has('an AdGuard list'),g.has('EasyList Cookie List')];
      assert.ok(new Set(state).size===1,'after '+n+' changes: '+state);
      for(const kind of builtIn) assert.ok(g.has(kind,'packaged')!==g.has(kind),kind+' after '+n+' changes');
      assert.equal(g.opened.length,1);found.add(state[0]);
    }
    assert.equal(found.size,2,'both happened');
  });
  test('setup: with a full storage nothing changes, and it works once there is room',async()=>{
    const g=await installed();
    g.full=keys=>keys.some(k=>['filters','language'].includes(k));
    const r=await g.done({lists:['German']});
    assert.match(r.error,/couldn’t save this/);
    assert.equal(g.db.language,undefined);assert.ok(!(await g.on()).includes('German'));assert.ok(!g.has('an AdGuard list'));
    assert.match((await g.done()).error,/couldn’t save this/);
    g.full=undefined;
    assert.deepEqual(await g.done({lists:['German']}),{failed:[]});assert.ok(g.has('an AdGuard list'));
  });
  // A download that waits until the test lets it go.
  const slow=(g,kind)=>{
    let go;const text=g.serve[lists[kind].url], gate=new Promise(done=>{go=done;}), asked=new Promise((done,fail)=>{
      setTimeout(()=>fail(Error('not downloaded: '+kind)),5000);
      g.serve[lists[kind].url]=()=>{done();return gate.then(()=>text);};
    });
    return {go,asked};
  };
  test('setup: what Settings saves during the download stays',async()=>{
    const g=await installed(), {go,asked}=slow(g,'an AdGuard list'), job=g.done({lists:['German']});
    await asked;
    await g.send('flag',{key:'badge',value:false});
    await g.send('domains',{block:'mine.test',allow:'',was:{block:[],allow:[]}});
    go();assert.deepEqual(await job,{failed:[]});
    const {config}=await g.send('info');
    assert.deepEqual([config.badge,[...config.block]],[false,['mine.test']]);assert.ok(g.has('an AdGuard list'));
    await g.restart();assert.deepEqual([...(await g.send('info')).config.block],['mine.test']);
  });
  test('setup: Done waits for a list that Settings is downloading, and both are on',async()=>{
    const g=await installed(), {go,asked}=slow(g,'EasyList Cookie List'), first=g.send('fetchList',{name:'Cookies'});
    await asked;
    const job=g.done({lists:['German']});
    await new Promise(done=>setTimeout(done,50));go();
    assert.ok(!(await first).error);assert.deepEqual(await job,{failed:[]});
    const on=await g.on();assert.ok(on.includes('Cookies') && on.includes('German'));
  });
  test('setup: a language chosen in Settings during the download stays',async()=>{
    const g=await installed(), {go,asked}=slow(g,'an AdGuard list'), job=g.done({lists:['German']});
    await asked;
    g.db.language='fr';
    go();assert.deepEqual(await job,{failed:[]});
    assert.equal(g.db.language,'fr');assert.ok(g.has('an AdGuard list'));
  });
  test('setup: a list that Settings adds halfway doesn’t keep the newest copies out',async()=>{
    const g=await installed(), domains=slow(g,'HaGeZi Light'), cookies=slow(g,'EasyList Cookie List'), job=g.done();
    await domains.asked;
    const other=g.send('fetchList',{name:'Cookies'});
    await cookies.asked;domains.go();
    await new Promise(done=>setTimeout(done,50));cookies.go();
    assert.ok(!(await other).error);assert.deepEqual(await job,{failed:[]});
    for(const kind of [...builtIn,'EasyList Cookie List']) assert.ok(g.has(kind),kind);
  });
  test('setup: Done twice at once, or from two tabs, is answered twice and saved once',async()=>{
    const g=await installed(), found=await Promise.all([g.done({lists:['German']}),g.done({lists:['German','Cookies'],language:'fr'})]);
    assert.deepEqual(found,[{failed:[]},{failed:[]}]);
    const on=await g.on();assert.equal(new Set(on).size,on.length);assert.ok(on.includes('Cookies') && on.includes('German'));
    assert.equal(g.db.language,'fr');
  });

  // ---------- Who may ask ----------
  test('setup: only the page itself can save from it, and only after a new install',async()=>{
    const g=await installed(), message={lists:['German'],language:'de'};
    for(const sender of [{url:'https://evil.test/'},{url:'https://evil.test/setup.html'},{url:g.page+'popup.html'},{url:g.page+'settings.html'},{url:g.page+'blocked.html#https://evil.test/setup.html'},
      {url:g.page+'setup.html',frameId:3},{url:g.page+'setup.html.evil'},{url:g.page+'x/setup.html'},{url:g.page+'setup.html',id:'other'}]) {
      const r=await g.say(sender,'setup',message);
      assert.ok(r===undefined || r.error,JSON.stringify(sender));
    }
    assert.deepEqual(g.asked,[]);assert.equal(g.db.language,undefined);
    // Someone who used Fari Guard before never had the page, so it can't save.
    const old=await fresh({db:{config:{autoDefault:true}}});
    assert.ok((await old.done(message)).error);
    assert.deepEqual(old.asked,[]);assert.equal(old.db.language,undefined);
  });
  test('setup: only lists Fari Guard knows, and a language that looks like one',async()=>{
    const g=await installed();
    await g.done({lists:['German','__proto__','Link1','https://evil.test/list.txt',7,null],drop:['constructor',{}],again:'all',language:'<b>'});
    assert.deepEqual((await g.on()).sort(),['EasyList','EasyPrivacy','Georgian','German']);
    assert.equal(g.db.language,undefined);
    for(const wrong of [{lists:'German'},{lists:undefined,drop:7},{language:{}}]) assert.ok(await g.done(wrong));
    assert.ok(g.asked.every(url=>all.some(k=>lists[k].url===url)));
  });
};
