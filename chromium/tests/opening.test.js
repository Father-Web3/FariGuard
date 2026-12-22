'use strict';
// Chrome's opening.js asks for the popup and Settings before the rest of the
// page is there: the right questions, and nothing old is shown. Firefox asks in
// popup.js and settings.js, which tests/browser/opening.py covers.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const NEWS={id:7,url:'https://news.test/a',incognito:false,active:true};

function open(page,{tabs=[NEWS],os='mac',reply=m=>({to:m.action})}={}) {
  const sent=[], heard=[];
  const chrome={runtime:{getPlatformInfo:async()=>({os}),sendMessage:async m=>{sent.push(m);return reply(m);},
      onMessage:{addListener:f=>heard.push(f),removeListener:f=>heard.splice(heard.indexOf(f),1)}},
    tabs:{query:async q=>tabs.filter(t=>!q.currentWindow || !t.other)}};
  const context=vm.createContext({console,location:{pathname:'/'+page+'.html'},chrome});
  vm.runInContext(fs.readFileSync('chromium/src/opening.js','utf8')+';globalThis.opening=opening;',context);
  return {opening:context.opening,sent:()=>JSON.parse(JSON.stringify(sent)),heard};
}

test('the popup asks about the tab in front, and sends it along',async()=>{
  const {opening,sent}=open('popup');
  const {tab,data}=await opening.page;
  assert.equal(tab.id,7);assert.deepEqual({...data},{to:'read'});
  assert.deepEqual(sent(),[{action:'read',id:7,tab:{url:NEWS.url,incognito:false}}]);
});
test('a tab without a website isn’t asked about, and only Android looks at other windows',async()=>{
  const tabs=[{id:1,url:'about:addons',incognito:true},{id:2,url:'https://b.test/',other:true},{id:3,url:'https://c.test/',other:true,incognito:true}];
  const desk=open('popup',{tabs});
  assert.equal((await desk.opening.page).tab,undefined);assert.deepEqual(desk.sent(),[]);
  assert.equal((await open('popup',{tabs,os:'android'}).opening.page).tab.id,3);
});
test('Settings asks both at once, and an answer from before a change isn’t used',async()=>{
  const {opening,sent,heard}=open('settings');
  assert.deepEqual(sent().map(m=>m.action),['info','filters']);
  assert.deepEqual({...await opening.answers.info},{to:'info'});
  heard[0]({changed:'config'});assert.deepEqual(Object.keys(opening.answers),[]);
  opening.listening();assert.deepEqual(heard,[]);
});
test('an answer that fails reaches who waits for it',async()=>{
  const {opening}=open('settings',{reply:()=>{throw Error('gone');}});
  await assert.rejects(opening.answers.info,/gone/);
});
