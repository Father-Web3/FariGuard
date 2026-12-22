'use strict';
// opening.js asks for the popup and Settings before the rest of the page is
// there. Both builds: the same questions, and nothing old is shown.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const builds=['extension','chromium/src'];
const NEWS={id:7,url:'https://news.test/a',incognito:false,active:true};

function open(dir,page,{tabs=[NEWS],answer,os='mac',reply=m=>({to:m.action})}={}) {
  const sent=[], heard=[];
  const api={extension:{getBackgroundPage:()=>answer?{answer}:null},
    runtime:{getPlatformInfo:async()=>({os}),sendMessage:async m=>{sent.push(m);return reply(m);},
      onMessage:{addListener:f=>heard.push(f),removeListener:f=>heard.splice(heard.indexOf(f),1)}},
    tabs:{query:async q=>tabs.filter(t=>!q.currentWindow || !t.other)}};
  const context=vm.createContext({console,structuredClone,location:{pathname:'/'+page+'.html'},...(dir==='extension'?{browser:api}:{chrome:api})});
  vm.runInContext(fs.readFileSync(dir+'/opening.js','utf8')+';globalThis.opening=opening;',context);
  return {opening:context.opening,sent:()=>JSON.parse(JSON.stringify(sent)),heard,browser:context.browser};
}

for(const dir of builds) {
  test(dir+': the popup asks about the tab in front, and sends it along',async()=>{
    const {opening,sent}=open(dir,'popup');
    const {tab,data}=await opening.page;
    assert.equal(tab.id,7);assert.deepEqual({...data},{to:'read'});
    assert.deepEqual(sent(),[{action:'read',id:7,tab:{url:NEWS.url,incognito:false}}]);
  });
  test(dir+': a tab without a website isn’t asked about, and only Android looks at other windows',async()=>{
    const tabs=[{id:1,url:'about:addons',incognito:true},{id:2,url:'https://b.test/',other:true},{id:3,url:'https://c.test/',other:true,incognito:true}];
    const desk=open(dir,'popup',{tabs});
    assert.equal((await desk.opening.page).tab,undefined);assert.deepEqual(desk.sent(),[]);
    assert.equal((await open(dir,'popup',{tabs,os:'android'}).opening.page).tab.id,3);
  });
  test(dir+': Settings asks both at once, and an answer from before a change isn’t used',async()=>{
    const {opening,sent,heard}=open(dir,'settings');
    assert.deepEqual(sent().map(m=>m.action),['info','filters']);
    assert.deepEqual({...await opening.answers.info},{to:'info'});
    heard[0]({changed:'config'});assert.deepEqual(Object.keys(opening.answers),[]);
    opening.listening();assert.deepEqual(heard,[]);
  });
  test(dir+': an answer that fails reaches who waits for it',async()=>{
    const {opening}=open(dir,'settings',{reply:()=>{throw Error('gone');}});
    await assert.rejects(opening.answers.info,/gone/);
  });
}
test('Firefox asks the background page itself, and gets a copy. Without one it sends a message',async()=>{
  const config={clean:true}, asked=[];
  const {opening,sent}=open('extension','settings',{answer:async m=>{asked.push(m.action);return {config};}});
  const info=await opening.answers.info;
  assert.deepEqual(asked,['info','filters']);assert.deepEqual(sent(),[]);
  assert.equal(info.config.clean,true);assert.notEqual(info.config,config);
  // While it starts, it has no answers yet.
  assert.equal(open('extension','settings').sent().length,2);
});
