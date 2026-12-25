// Findings from the 0.3.8 review: protection must survive storage errors,
// one bad list must not block the others, and updates must not repeat work.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const engine=require('../extension/engine.js');

const builtIn={'easylist.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyList\n||bundled-ad.test^\n',
  'easyprivacy.txt':'[Adblock Plus 2.0]\n! Version: 202612190700\n! Title: EasyPrivacy\n||bundled-tracker.test^\n',
  'malware.txt':'# Title: Online Malicious Domains Blocklist\n# Updated: 2026-12-20T00:00:00Z\n# Source: https://urlhaus.abuse.ch/api/\n'+
    ['malware-site.test',...Array.from({length:120},(_,i)=>'m'+i+'.test')].join('\n')+'\n'};
function start({get,set,network}={}) {
  const listeners={},db={};
  const event=k=>({addListener:fn=>listeners[k]=fn});
  const browser={
    storage:{local:{get:get||(async()=>db),set:set||(async o=>Object.assign(db,o)),remove:async()=>{}}},
    runtime:{id:'test',getURL:p=>'moz-extension://test/'+p,onMessage:event('message')},
    alarms:{clear:async()=>{},create:()=>{},onAlarm:event('alarm')},
    browserAction:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    webRequest:{onBeforeRedirect:event('redirect'),onBeforeRequest:event('filter')},
    webNavigation:{onCommitted:event('commit'),onCreatedNavigationTarget:event('new')},
    tabs:{onRemoved:event('closed'),get:async id=>({id,active:true,url:'https://news.test/'})}
  };
  const context=vm.createContext({Engine:engine,browser,console:{...console,error(){},warn(){}},structuredClone,setTimeout,clearTimeout,URL,
    crypto:globalThis.crypto,AbortSignal,TextDecoder,
    fetch:async url=>{
      const u=new URL(url);
      if(u.protocol==='moz-extension:') {
        const path=u.pathname.slice(1);
        return {text:async()=>builtIn[path]??fs.readFileSync('extension/'+path,'utf8')};
      }
      if(network) return network(url);
      throw Error('offline');
    }});
  for(const name of ['syntax','layout','scriptlets','rules','dns','feeds','backup','cosmetics','page-fixes','fixes','background'])
    vm.runInContext(fs.readFileSync('extension/'+name+'.js','utf8'),context);
  const settingsPage={id:'test',url:'moz-extension://test/settings.html'};
  const info=()=>listeners.message({action:'info'},settingsPage);
  const blocks=host=>!!listeners.filter({tabId:1,url:'https://'+host+'/x.js',type:'script',thirdParty:true,documentUrl:'https://news.test/'})?.cancel;
  const warns=host=>!!listeners.filter({tabId:1,url:'https://'+host+'/',type:'main_frame',method:'GET',requestId:'r'})?.redirectUrl;
  return {db,listeners,info,blocks,warns,settingsPage};
}

test('protection starts from the built-in lists when storage can’t be read',async()=>{
  const s=start({get:async()=>{throw Error('storage broken');}});
  const r=await s.info();
  assert.ok(r.count>1000);assert.equal(r.malware.count,121);
  assert.ok(s.blocks('bundled-ad.test'),'EasyList is active');
  assert.ok(s.blocks('bundled-tracker.test'),'EasyPrivacy is active');
  assert.ok(s.warns('malware-site.test'),'malware warning is active');
});

test('a failed save during the upgrade doesn’t leave protection off',async()=>{
  const db={config:{auto:false,mode:'balanced'}};
  const s=start({get:async()=>db,set:async()=>{throw Error('disk full');}});
  const r=await s.info();
  assert.equal(r.config.auto,true);
  assert.ok(s.blocks('bundled-ad.test'));
  assert.ok(s.warns('malware-site.test'));
});

for(const domainList of ['updates','fails']) test('a daily check downloads the malware list once when the domain list '+domainList,async()=>{
  const seen=[], light=fs.readFileSync('extension/light.txt','utf8');
  const s=start({network:async url=>{
    seen.push(url);
    if(url.includes('hagezi') && domainList==='updates') return new Response(light);
    throw Error('offline');
  }});
  await s.info();
  await s.listeners.alarm({name:'list'});
  assert.equal(seen.filter(u=>u.includes('urlhaus')).length,1);
  assert.equal(seen.filter(u=>u.includes('hagezi')).length,1);
});
