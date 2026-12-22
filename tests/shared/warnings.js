// Which sites Fari List may put the warning page on, the same for both builds.
// start() is described in tests/shared/updates.js. does(url, type) says what
// happens to a request made on https://news.test/: allow, block or warn.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const URL_='https://raw.githubusercontent.com/Father-Web3/fari-list/main/fari-list.txt';
// The list as it is today, and the scam sites it names.
const list=fs.readFileSync(path.join(__dirname,'..','..','extension','georgian.txt'),'utf8');
const scams=[...list.matchAll(/^\|\|(\S+)\^\$document$/gm)].map(m=>m[1]);
const pads=name=>Array.from({length:900},(_,i)=>'||'+name+'-'+i+'.test^').join('\n');
const packed=(title,version)=>'[Adblock Plus 2.0]\n! Title: '+title+'\n! Version: '+version+'\n'+pads(title.toLowerCase().replace(/\W/g,''))+'\n';
const files={'easylist.txt':packed('EasyList','202612010000'),'easyprivacy.txt':packed('EasyPrivacy','202612010000'),'georgian.txt':packed('Fari List','2026.12.01.1'),
  'light.txt':'# Title: HaGeZi\'s Multi LIGHT\n# Version: 2026.1201.0000.00\n# Number of entries: 20000\n'+Array.from({length:20000},(_,i)=>'d'+i+'.test').join('\n')+'\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-01T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+Array.from({length:120},(_,i)=>'m'+i+'.test').join('\n')+'\n'};

module.exports=(test,start)=>{
  // Fari Guard after it downloaded Fari List with these lines at its end.
  async function using(lines=[],custom='') {
    const g=await start({now:Date.now(),files});
    g.serve[URL_]=list.replace(/^! Version: .*$/m,'! Version: '+new Date().toISOString().slice(0,10).replaceAll('-','.')+'.99').trimEnd()+'\n'+lines.map(l=>l+'\n').join('');
    const {error}=await g.send('fetchList',{name:'Georgian'});
    assert.equal(error,undefined);
    if(custom) assert.equal((await g.send('rules',{custom})).error,undefined);
    return g;
  }
  const each=async(t,kinds,fn)=>{for(const kind of kinds) await t.test(kind,()=>fn(kind));};
  const broad=['google.com','gov.ge','com.ge','github.io'], on={'google.com':'www.google.com','gov.ge':'my.gov.ge','com.ge':'a-shop.com.ge','github.io':'somebody.github.io'};

  test('Fari List: a line for a whole ending or a very well-known site gives no warning page',async t=>{
    const g=await using(broad.map(h=>'||'+h+'^$document'));
    await each(t,broad,h=>{
      for(const host of [h,on[h]]) assert.equal(g.does('https://'+host+'/','main_frame'),'allow',host);
    });
  });

  test('Fari List: such a line leaves their files alone on other pages',async t=>{
    const g=await using(broad.map(h=>'||'+h+'^$document'));
    await each(t,broad,h=>{
      for(const [file,type] of [['app.js','script'],['logo.png','image'],['widget','sub_frame'],['data','xmlhttprequest']])
        assert.equal(g.does('https://'+on[h]+'/'+file,type),'allow',type);
    });
  });

  test('My filters: an exception opens a site that Fari List warns about, and lets its files load',async t=>{
    const g=await using([],'@@||adjarabet.top^$document\n@@||gpost-ge.ink^');
    await t.test('@@||adjarabet.top^$document: the site opens',()=>assert.equal(g.does('https://adjarabet.top/','main_frame'),'allow'));
    await t.test('@@||gpost-ge.ink^: its files load on other pages',()=>assert.equal(g.does('https://gpost-ge.ink/logo.png','image'),'allow'));
    await t.test('the other sites still get the warning',()=>assert.equal(g.does('https://gpoost-ge.shop/','main_frame'),'warn'));
  });

  // ---------- What must stay as it is ----------
  test('Fari List: every scam site it names today keeps its warning page, and its files stay blocked',async()=>{
    const g=await using();
    assert.ok(scams.length>=9 && scams.includes('roblox.com.ge') && scams.includes('trustwallet-verify1.klubik.ge'));
    for(const h of scams) for(const host of [h,'login.'+h]) {
      assert.equal(g.does('https://'+host+'/','main_frame'),'warn',host);
      assert.equal(g.does('https://'+host+'/a.js','script'),'block',host);
    }
    for(const host of ['klubik.ge','other.klubik.ge','shop.com.ge','bankofgeorgia.ge','adjarabet.com']) assert.equal(g.does('https://'+host+'/','main_frame'),'allow',host);
  });

  test('the Block and allow list opens a site that Fari List warns about',async()=>{
    const g=await using();
    await g.send('domains',{block:'',allow:'adjarabet.top',was:{block:[],allow:[]}});
    assert.equal(g.does('https://adjarabet.top/','main_frame'),'allow');
    assert.equal(g.does('https://gpost-ge.ink/','main_frame'),'warn');
  });
};
