// The cases both builds must decide the same way, run through the Firefox
// build's own background script. chromium/tests/shared.test.js runs the same
// file. See the notes at the top of tests/shared/decisions.json.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {differences,groups,causes}=require('./shared/decisions.json');
const Causes=require('../extension/causes.js');
const BUILD='firefox', PAGE='https://news.test/';

const named={'{malware}':'malware-site.test','{easylist}':'bundled-ad.test'};
const fill=text=>text.replace(/\{\w+\}/g,name=>named[name]);
const builtIn={'light.txt':'# Title: HaGeZi\'s Multi LIGHT\n# Version: 2026.1219.1\n# Number of entries: 1\nhagezi-ad.test\n',
  'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||googletagmanager.com^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};

// A background script with these filters and settings saved, ready for requests.
// Firefox numbers its requests.
let visits=0;
async function start({filters=[],settings={},off=[]}) {
  const db={config:{autoDefault:true,auto:false,...settings},
    filters:{lists:{},custom:filters.map(fill).join('\n'),dates:{},off:Object.fromEntries(off.map(name=>[name,true])),links:{}}};
  let ask;
  const event=()=>({addListener(){}});
  const browser={
    storage:{local:{get:async keys=>structuredClone(Object.fromEntries(Object.entries(db).filter(([k])=>[].concat(keys).includes(k)))),set:async()=>{},remove:async()=>{}}},
    runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,onMessage:event()},alarms:{clear:async()=>{},create(){},onAlarm:event()},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event(),onBeforeRequest:{addListener:(fn,{types})=>{if(!types) ask=fn;}}},
    webNavigation:{onCommitted:event(),onCreatedNavigationTarget:event()},tabs:{onRemoved:event()}
  };
  const context=vm.createContext({browser,console,structuredClone,setTimeout:(fn,ms)=>ms<1000?setTimeout(fn,ms):0,clearTimeout,URL,crypto:globalThis.crypto,
    fetch:async url=>({text:async()=>{const name=new URL(url).pathname.slice(1);return builtIn[name]??fs.readFileSync('extension/'+name,'utf8');}})});
  for(const file of JSON.parse(fs.readFileSync('extension/manifest.json','utf8')).background.scripts) vm.runInContext(fs.readFileSync('extension/'+file,'utf8'),context);
  const syntax=vm.runInContext('FilterSyntax',context);
  return async ({url,type,page=PAGE,frame,method='GET',classified})=>{
    // .test isn't on the suffix list, so its last label is the suffix.
    const own=u=>{const h=new URL(u).hostname;return syntax.entity(h)?syntax.registrable(h):h.split('.').slice(-2).join('.');};
    // Firefox calls a request third party when any page or frame around it is.
    const thirdParty=type!=='main_frame' && [page,frame].some(u=>u && own(u)!==own(url));
    const result=await ask({requestId:String(++visits),tabId:1,url,type,method,thirdParty,incognito:false,
      ...(type==='main_frame'?{frameId:0,parentFrameId:-1,originUrl:page}:
        frame?{frameId:5,parentFrameId:0,documentUrl:frame,frameAncestors:[{frameId:0,url:page}]}:{frameId:0,parentFrameId:-1,documentUrl:page}),
      ...(classified?{urlClassification:{firstParty:[],thirdParty:classified}}:{})});
    if(result.cancel) return 'block';
    if(!result.redirectUrl) return 'allow';
    return result.redirectUrl.startsWith('moz-extension://test/blocked.html')?'warn':type==='main_frame'?'clean':'replace';
  };
}

for(const group of groups) test('shared decisions: '+group.name,async()=>{
  const decide=await start(group);
  for(const request of group.requests) {
    const url=fill(request.url), {expect}=request;
    assert.equal(await decide({...request,url}),expect[BUILD]??expect,request.type+' '+url+' on '+(request.page||PAGE)+(request.frame?' in '+request.frame:''));
  }
});

test('every listed difference is real, and every difference is listed',()=>{
  const seen=new Set();
  for(const {name,requests} of groups) for(const {url,expect,difference} of requests) {
    const label=name+': '+url;
    assert.equal(typeof expect==='object',!!difference,label);
    if(!difference) continue;
    assert.ok(Object.hasOwn(differences,difference),label);assert.notEqual(expect.firefox,expect.chromium,label);
    assert.deepEqual(Object.keys(expect).sort(),['chromium','firefox'],label);
    seen.add(difference);
  }
  assert.deepEqual([...seen].sort(),Object.keys(differences).sort());
});

for(const {name,site,family,tried=[],rows,first,last} of causes) test('shared causes: '+name,()=>{
  const list=rows.map(([host,type,count,kind,filter])=>({key:host+'|'+type,host,type,count,by:[{kind,list:'A list',filter}]}));
  // The order they came in doesn't matter.
  for(const order of [list,[...list].reverse()]) {
    const ranked=Causes.rank(order,{site,family,tried});
    assert.equal(ranked.length,list.length);
    assert.equal(ranked[0].likely?ranked[0].row.key:null,first);
    assert.equal(!!ranked[0].why,!!first);
    assert.ok(ranked.slice(1).every(r=>!r.likely));
    if(last) assert.equal(ranked.at(-1).row.key,last);
  }
});
