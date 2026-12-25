// How lists are kept current, the same for both builds: tests/updates.test.js
// and chromium/tests/updates.test.js run these cases, each against its own
// background script. start(options) gives a Fari Guard with storage, alarms and
// publishers of its own, and a clock that pass() moves:
//
//   send(action, extra)  a message from Settings
//   uses(host)           whether the lists in use block this host
//   pass(ms)             time goes by, and alarms go off when they are due
//   restart()            the browser starts again with the same storage
//   upgrade(files)       so does a newer Fari Guard with these lists inside
//   db                   what is in storage
//   full                 set to a function: true for the keys that can't be saved
//   stop                 storage takes this many changes more, as when the browser stops
//   serve                address: text, a status number, or null for no connection
//   asked, next()        what was downloaded, and when the next alarm is due
const assert=require('node:assert/strict');
const HOUR=3600000, DAY=24*HOUR;

// ---------- Lists as their publishers write them ----------
const digits=ms=>new Date(ms).toISOString().replace(/\D/g,'');
const pads=(name,n)=>Array.from({length:n},(_,i)=>'||'+name+'-pad-'+i+'.test^');
const abp=(title,line,extra='')=>(ms,host,n=900)=>['[Adblock Plus 2.0]','! Title: '+title,line(ms)+extra,'||'+host+'^',...pads('list',n)].join('\n')+'\n';
const long=ms=>'! Version: '+digits(ms).slice(0,12);
const short=(ms,n=1)=>'! Version: '+new Date(ms).toISOString().slice(0,10).replaceAll('-','.')+'.'+n;
const adguard='https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/';
const domains=Array.from({length:20000},(_,i)=>'domain-'+i+'.test').join('\n');
// file: the copy inside the package. Filter lists have a name in Settings.
const lists={
  'Fari List':{name:'Georgian',file:'georgian.txt',url:'https://raw.githubusercontent.com/Father-Web3/fari-list/main/fari-list.txt',
    text:abp('Fari List',short,'\n! Homepage: https://github.com/Father-Web3/fari-list')},
  EasyList:{name:'EasyList',file:'easylist.txt',url:'https://easylist.to/easylist/easylist.txt',text:abp('EasyList',long)},
  EasyPrivacy:{name:'EasyPrivacy',file:'easyprivacy.txt',url:'https://easylist.to/easylist/easyprivacy.txt',text:abp('EasyPrivacy',long)},
  'EasyList Cookie List':{name:'Cookies',url:'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt',text:abp('EasyList Cookie List',long,'\n! Homepage: https://easylist.to/')},
  'an AdGuard list':{name:'German',url:adguard+'6.txt',text:abp('AdGuard German filter',ms=>'! TimeUpdated: '+new Date(ms).toISOString().replace(/\.\d+Z/,'+00:00'))},
  'a list added by link':{name:'Link1',url:'https://lists.test/mine.txt',text:abp('Mine',long)},
  'HaGeZi Light':{file:'light.txt',url:'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt',
    text:(ms,host)=>{const d=digits(ms);return `# Title: HaGeZi's Multi LIGHT\n# Version: ${d.slice(0,4)}.${d.slice(4,8)}.${d.slice(8,12)}.${d.slice(12,14)}\n# Number of entries: 20001\n${host}\n${domains}\n`;}},
  'the malware list':{file:'malware.txt',url:'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt',
    text:(ms,host)=>'# Title: Online Malicious Domains Blocklist\n# Updated: '+new Date(ms).toISOString().replace(/\.\d+Z/,'Z')+'\n# Source: https://urlhaus.abuse.ch/api/\n'+
      [host,...Array.from({length:150},(_,i)=>'bad-'+i+'.test')].join('\n')+'\n'}
};
const all=Object.keys(lists), filters=all.filter(k=>lists[k].name), builtIn=all.filter(k=>lists[k].file);
const hostOf=(kind,copy)=>copy+'-'+all.indexOf(kind)+'.test';
const LATER=Date.UTC(2062,11,22,4);
// The copies inside the package, from three days before the test.
const packaged=(ms,copy='packaged')=>Object.fromEntries(builtIn.map(k=>[lists[k].file,lists[k].text(ms,hostOf(k,copy))]));

// Which copy of a list is in use, by the host only that copy blocks.
const inUse=(g,kind)=>['packaged','first','newer','next','last','long','half','old','ahead','right','back','one','two'].filter(copy=>g.uses(hostOf(kind,copy))).join(' and ');

module.exports=(test,start)=>{
  // Every list on, each at a good copy from yesterday.
  async function ready(options={}) {
    const now=Date.now(), g=await start({now,files:packaged(now-3*DAY),...options});
    g.publish=(ms,copy,kinds=all,...rest)=>{for(const k of kinds) g.serve[lists[k].url]=lists[k].text(ms,hostOf(k,copy),...rest);};
    g.has=(kind,copy)=>g.uses(hostOf(kind,copy));
    g.copy=kind=>inUse(g,kind);
    g.update=kind=>lists[kind].name?g.send('fetchList',{name:lists[kind].name}):g.send('update');
    g.now=()=>now+g.moved();
    g.publish(now-DAY,'first');
    for(const kind of ['an AdGuard list','EasyList Cookie List']) await g.update(kind);
    await g.send('addLink',{url:lists['a list added by link'].url});
    await g.send('update');await g.send('refreshLists');
    for(const kind of all) assert.ok(g.has(kind,'first'),'set up: '+kind);
    return g;
  }
  const each=async(t,kinds,fn)=>{for(const kind of kinds) await t.test(kind,()=>fn(kind));};

  test('daily check: the next right copy follows one with a date far ahead',async t=>{
    const g=await ready();
    g.publish(LATER,'ahead');await g.pass(DAY);
    g.publish(g.now(),'right');await g.pass(DAY);
    await each(t,all,kind=>assert.equal(g.copy(kind),'right'));
    await g.restart();
    await t.test('and after a browser restart',()=>{for(const kind of all) assert.equal(g.copy(kind),'right',kind+': '+g.copy(kind));});
  });

  test('Update: the next right copy follows one with a date far ahead',async t=>{
    await each(t,all,async kind=>{
      const g=await ready();
      g.publish(LATER,'ahead',[kind]);await g.update(kind);
      assert.equal(g.copy(kind),'ahead','set up');
      g.publish(g.now(),'right',[kind]);
      const {error}=await g.update(kind);
      assert.equal(error,undefined);assert.equal(g.copy(kind),'right');
    });
  });

  test('a new version of Fari Guard: its built-in copy follows a saved one with a date far ahead',async t=>{
    const now=Date.now(), bad=k=>lists[k].text(LATER,hostOf(k,'ahead')), named=builtIn.filter(k=>lists[k].name);
    const g=await start({now,files:packaged(now-DAY),db:{list:bad('HaGeZi Light'),malware:bad('the malware list'),
      filters:{custom:'',off:{},links:{},lists:Object.fromEntries(named.map(k=>[lists[k].name,bad(k)])),dates:Object.fromEntries(named.map(k=>[lists[k].name,now-4*DAY]))}}});
    await each(t,builtIn,kind=>assert.equal(inUse(g,kind),'packaged'));
  });

  test('daily check: the next right copy follows a built-in one with a date far ahead',async t=>{
    await each(t,builtIn,async kind=>{
      const now=Date.now(), {file,url,text}=lists[kind], g=await start({now,files:{...packaged(now-DAY),[file]:text(LATER,hostOf(kind,'ahead'))}});
      for(const copy of ['next','right']) {
        g.serve[url]=text(now+g.moved(),hostOf(kind,copy));await g.pass(DAY);
        assert.equal(inUse(g,kind),copy);
      }
      await g.restart();assert.equal(inUse(g,kind),'right','after a restart');
      await g.pass(2*DAY);await g.upgrade(packaged(now+3*DAY));assert.equal(inUse(g,kind),'packaged','a newer version with the date put right');
    });
  });

  test('daily check: a normal copy follows a much longer one, within three days',async t=>{
    const g=await ready();
    g.publish(g.now(),'long',filters,3000);await g.pass(DAY);
    for(const kind of filters) assert.ok(g.has(kind,'long'),'set up: '+kind);
    for(let i=0;i<3;i++) {g.publish(g.now(),'right',filters);await g.pass(DAY);}
    await each(t,filters,kind=>assert.equal(g.copy(kind),'right'));
  });

  test('Update: a normal copy follows a much longer one, at once for a built-in list and a day later for others',async t=>{
    const g=await ready();
    await g.send('flag',{key:'auto',value:false});
    g.publish(g.now(),'long',filters,3000);await g.send('refreshLists');
    g.publish(g.now()+60000,'right',filters);
    const errors={};
    for(const kind of filters) errors[kind]=(await g.update(kind)).error;
    await g.pass(DAY);
    for(const kind of filters) if(!lists[kind].file) errors[kind]=(await g.update(kind)).error;
    await each(t,filters,kind=>{assert.equal(errors[kind],undefined);assert.equal(g.copy(kind),'right');});
  });

  test('daily check: a list that goes back to its earlier version is followed within three days',async t=>{
    const g=await ready(), back=['Fari List','a list added by link'], before=g.now()-DAY;
    g.publish(g.now(),'newer',back);await g.pass(DAY);
    for(const kind of back) assert.ok(g.has(kind,'newer'),'set up: '+kind);
    g.publish(before,'first',back);await g.pass(3*DAY);
    await each(t,back,kind=>assert.equal(g.copy(kind),'first'));
  });

  test('a list that went back below the built-in version stays there, until a newer Fari Guard brings a newer one',async t=>{
    const now=Date.now(), g=await start({now,files:packaged(now-DAY)});
    for(const k of builtIn) g.serve[lists[k].url]=lists[k].text(now-6*DAY,hostOf(k,'first'));
    await g.pass(3*DAY);
    for(const kind of builtIn) assert.equal(inUse(g,kind),'first',kind);
    await g.restart();
    await t.test('after a browser restart',()=>{for(const kind of builtIn) assert.equal(inUse(g,kind),'first',kind);});
    await g.upgrade(packaged(now-DAY));
    await t.test('after a new version with the same lists',()=>{for(const kind of builtIn) assert.equal(inUse(g,kind),'first',kind);});
    for(const k of builtIn) g.serve[lists[k].url]=lists[k].text(now-5*DAY,hostOf(k,'next'));
    await g.pass(DAY);
    await t.test('its next version is used at once',()=>{for(const kind of builtIn) assert.equal(inUse(g,kind),'next',kind);});
    await g.upgrade(packaged(now+3*DAY));
    await t.test('a newer built-in copy',()=>{for(const kind of builtIn) assert.equal(inUse(g,kind),'packaged',kind);});
  });

  test('an update that can’t be saved leaves the newer built-in copy in use, also after a restart',async t=>{
    const now=Date.now(), text=k=>lists[k].text(now-9*DAY,hostOf(k,'old')), named=builtIn.filter(k=>lists[k].name);
    const g=await start({now,files:packaged(now-3*DAY),db:{config:{auto:false,autoDefault:true,malware:true},list:text('HaGeZi Light'),malware:text('the malware list'),
      filters:{custom:'',off:{},links:{},lists:Object.fromEntries(named.map(k=>[lists[k].name,text(k)])),dates:Object.fromEntries(named.map(k=>[lists[k].name,now-9*DAY]))}}});
    for(const kind of builtIn) assert.equal(inUse(g,kind),'packaged','set up: '+kind);
    for(const k of builtIn) g.serve[lists[k].url]=lists[k].text(now,hostOf(k,'next'));
    g.full=keys=>['list','malware','filters'].some(k=>keys.includes(k));
    assert.match((await g.send('update')).error,/disk full/);await g.send('refreshLists');
    for(const kind of named) await g.send('fetchList',{name:lists[kind].name});
    g.full=undefined;
    await g.upgrade(packaged(now-3*DAY));
    await each(t,builtIn,kind=>assert.equal(inUse(g,kind),'packaged'));
    await g.send('update');await g.send('refreshLists');
    await t.test('and the next update that can be saved is used',()=>{for(const kind of builtIn) assert.equal(inUse(g,kind),'next',kind);});
  });

  test('Use built-in list, stopped in the middle, leaves no button for a copy that is gone',async()=>{
    const now=Date.now(), {url,text}=lists['HaGeZi Light'];
    for(let n=0;n<8;n++) {
      const g=await start({now,files:packaged(now-3*DAY),db:{config:{auto:false,autoDefault:true}}});
      for(const [i,copy] of ['one','two'].entries()) {g.serve[url]=text(now+i*60000,hostOf('HaGeZi Light',copy));await g.send('update');}
      assert.ok((await g.send('info')).earlier.HaGeZi,'set up');
      g.stop=n;g.send('rollback');
      for(let i=0;i<50;i++) await new Promise(done=>setImmediate(done));
      g.stop=undefined;await g.restart();
      const {earlier}=await g.send('info'), {earlier:again}=await g.send('filters'), after=' after '+n+' changes';
      assert.equal('HaGeZi' in {...earlier,...again},typeof g.db['earlier:HaGeZi']==='string','the button and its copy'+after);
      const copy=inUse(g,'HaGeZi Light');
      assert.ok(['two','packaged'].includes(copy),copy);
      if(copy==='packaged') {await g.upgrade(packaged(now-3*DAY));assert.equal(inUse(g,'HaGeZi Light'),'packaged','it stays'+after);}
    }
  });

  test('after going back, a built-in copy that is newer than the one that was left is not called the older one',async t=>{
    const now=Date.now(), g=await start({now,files:packaged(now-9*DAY),db:{config:{auto:false,autoDefault:true,malware:true}}});
    const key=kind=>lists[kind].name||(kind==='HaGeZi Light'?'HaGeZi':'malware'), publish=(ms,copy)=>{for(const k of builtIn) g.serve[lists[k].url]=lists[k].text(ms,hostOf(k,copy));};
    const update=async()=>{await g.send('update');await g.send('refreshLists');}, earlier=async kind=>({...(await g.send('info')).earlier,...(await g.send('filters')).earlier})[key(kind)];
    publish(now-8*DAY,'one');await update();publish(now-5*DAY,'two');await update();
    for(const kind of builtIn) {assert.equal((await g.send('goBack',{name:key(kind)})).error,undefined);assert.equal(inUse(g,kind),'one',kind);}
    // Newer than the copy in use, and older than the one that was left.
    await g.upgrade(packaged(now-6*DAY));
    await t.test('older than the one that was left',async()=>{for(const kind of builtIn) {assert.equal(inUse(g,kind),'packaged',kind);assert.equal((await earlier(kind)).undo,true,kind);}});
    await update();
    await t.test('which still isn’t taken again',()=>{for(const kind of builtIn) assert.equal(inUse(g,kind),'packaged',kind);});
    await g.upgrade(packaged(now-2*DAY,'next'));
    await each(t,builtIn,async kind=>{
      assert.equal(inUse(g,kind),'next');
      const copy=await earlier(kind);
      assert.ok(copy);assert.equal(copy.undo,undefined);
      // It is the earlier copy now, and the built-in one can come back.
      await g.send('goBack',{name:key(kind)});
      assert.equal(inUse(g,kind),'two');assert.equal((await earlier(kind)).undo,true);
      await g.send('goBack',{name:key(kind)});
      assert.equal(inUse(g,kind),'next');
    });
  });

  // ---------- What must stay as it is ----------
  test('a new version of Fari Guard: its built-in copy follows a longer one from before',async()=>{
    const now=Date.now(), kinds=builtIn.filter(k=>lists[k].name), g=await start({now,files:packaged(now-DAY),db:{filters:{custom:'',off:{},links:{},
      lists:Object.fromEntries(kinds.map(k=>[lists[k].name,lists[k].text(now-4*DAY,hostOf(k,'long'),3000)])),dates:Object.fromEntries(kinds.map(k=>[lists[k].name,now-4*DAY]))}}});
    for(const kind of kinds) assert.equal(inUse(g,kind),'packaged',kind);
  });

  test('lists saved by an earlier version stay in use, as they were saved',async()=>{
    const now=Date.now(), text=k=>lists[k].text(now-DAY,hostOf(k,'first')), named=builtIn.filter(k=>lists[k].name);
    const filters={custom:'||mine.test^',off:{},links:{},lists:Object.fromEntries(named.map(k=>[lists[k].name,text(k)])),dates:Object.fromEntries(named.map(k=>[lists[k].name,now-DAY]))};
    const g=await start({now,files:packaged(now-3*DAY),db:{list:text('HaGeZi Light'),malware:text('the malware list'),filters:structuredClone(filters)}});
    for(const kind of builtIn) assert.equal(inUse(g,kind),'first',kind);
    assert.ok(g.uses('mine.test'));assert.deepEqual(g.db.filters,filters);
  });

  test('one old or half-empty copy in between changes nothing',async()=>{
    const g=await ready();
    g.publish(g.now()-20*DAY,'old');await g.pass(DAY);
    for(const kind of all) assert.ok(g.has(kind,'first') && !g.has(kind,'old'),'old: '+kind);
    g.publish(g.now(),'next');await g.pass(DAY);
    g.publish(g.now(),'half',filters,200);await g.pass(DAY);
    for(const kind of filters) assert.ok(g.has(kind,'next') && !g.has(kind,'half'),'half-empty: '+kind);
    g.publish(g.now(),'last');await g.pass(DAY);
    for(const kind of all) assert.ok(g.has(kind,'last'),'the next good one: '+kind);
  });

  test('a computer with a slow clock still gets every update, and keeps it after a restart',async()=>{
    // The last one is behind its own package.
    for(const [behind,age] of [[2*DAY,40*DAY],[30*DAY,40*DAY],[10*DAY,DAY]]) {
      const real=Date.now(), g=await start({now:real-behind,files:packaged(real-age)}), publish=(ms,copy)=>{
        for(const k of builtIn) g.serve[lists[k].url]=lists[k].text(ms,hostOf(k,copy));};
      for(const [day,copy] of [[1,'one'],[2,'two']]) {
        publish(real+(day-1)*DAY,copy);await g.pass(DAY+HOUR);
        for(const kind of builtIn) assert.equal(inUse(g,kind),copy,kind+', '+behind/DAY+' days behind');
        await g.restart();
        for(const kind of builtIn) assert.equal(inUse(g,kind),copy,kind+', '+behind/DAY+' days behind, after a restart');
      }
    }
  });

  test('several versions on one day all count',async()=>{
    const g=await ready(), day=g.now(), {url,text,name}=lists['Fari List'];
    for(const n of [1,2,9,10]) {
      g.serve[url]=text(day,'today-'+n+'.test').replace(/^! Version: .*$/m,short(day,n));
      const {error}=await g.send('fetchList',{name});
      assert.equal(error,undefined);assert.ok(g.uses('today-'+n+'.test'));
    }
  });

  // ---------- When the daily check fails ----------
  const offline=g=>{for(const k of all) g.serve[lists[k].url]=null;};
  test('after a daily check without a connection, the next try comes the same day',async t=>{
    const g=await ready();
    offline(g);await g.pass(DAY);
    const wait=g.next()-g.now();
    await t.test('the next try is less than 6 hours away',()=>assert.ok(wait>0 && wait<=6*HOUR,'in '+(wait/HOUR).toFixed(1)+' hours'));
    await t.test('also after a browser restart',async()=>{
      await g.restart();
      const left=g.next()-g.now();
      assert.ok(left>0 && left<=6*HOUR,'in '+(left/HOUR).toFixed(1)+' hours');
    });
    await t.test('and back online it brings every list up to date',async()=>{
      g.publish(g.now(),'back');await g.pass(6*HOUR);
      for(const kind of all) assert.ok(g.has(kind,'back'),kind);
      const again=g.next()-g.now();
      assert.ok(again>17*HOUR && again<=24*HOUR,'then daily again: in '+(again/HOUR).toFixed(1)+' hours');
    });
  });

  test('after days with the browser closed, every list is checked and not only the one that failed',async()=>{
    const g=await ready();
    g.serve[lists.EasyList.url]=503;await g.pass(DAY);
    delete g.serve[lists.EasyList.url];g.publish(g.now()+3*DAY,'later');
    await g.closed(3*DAY);await g.pass(HOUR);
    for(const kind of all) assert.ok(g.has(kind,'later'),kind);
  });

  test('one publisher that was down is asked again the same day',async t=>{
    for(const down of ['EasyList','HaGeZi Light']) await t.test(down,async()=>{
      const g=await ready();
      g.publish(g.now(),'next');g.serve[lists[down].url]=503;await g.pass(DAY);
      for(const kind of all) assert.equal(g.has(kind,'next'),kind!==down,kind);
      g.publish(g.now(),'next',[down]);g.asked.length=0;await g.pass(6*HOUR);
      assert.ok(g.has(down,'next'),'it is up to date again');
      assert.deepEqual(g.asked,[lists[down].url],'and only it was asked');
    });
  });

  test('a day without a connection means a few tries, not hundreds',async()=>{
    const g=await ready();
    offline(g);g.asked.length=0;await g.pass(3*DAY);
    const tries=g.asked.filter(url=>url===lists.EasyList.url).length;
    assert.ok(tries>=2 && tries<=3*12,tries+' tries in three days');
  });

  test('after a daily check that worked the next one is a day later, and there is none with daily checks off',async()=>{
    const g=await ready();
    g.publish(g.now(),'next');g.asked.length=0;await g.pass(DAY);
    const wait=g.next()-g.now();
    assert.ok(wait>23*HOUR && wait<=24*HOUR,'in '+(wait/HOUR).toFixed(1)+' hours');
    assert.equal(g.asked.length,all.length,'each list once');
    offline(g);await g.pass(DAY);
    await g.send('flag',{key:'auto',value:false});g.asked.length=0;await g.pass(3*DAY);
    assert.deepEqual(g.asked,[]);
  });
};
Object.assign(module.exports,{lists,all,builtIn,hostOf,packaged});
