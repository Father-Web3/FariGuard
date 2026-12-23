'use strict';
// The warning page inside another site's frame, and a selector the browser
// rejects in the content script. Both run against small stand-ins for the DOM.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function element(id) {
  return {id,hidden:false,textContent:'',onclick:null};
}

function warningPage({framed,scams=[]}) {
  const ids=['host','address','continue','back','status','source','title','what'];
  const nodes=Object.fromEntries(ids.map(id=>[id,element(id)]));
  const sent=[];
  let cleared=false;
  const window={addEventListener() {}};
  window.top=framed?{}:window;
  const context=vm.createContext({window,URL,Intl,localStorage:{getItem:()=>null},
    location:{hash:'#'+encodeURIComponent('https://malware-site.test/get.exe')},
    performance,document:{title:'',visibilityState:'visible',addEventListener() {},documentElement:{style:{}},getElementById:id=>cleared?null:nodes[id],body:{replaceChildren:()=>{cleared=true;}}},
    history:{length:1},
    browser:{storage:{local:{get:async()=>({})}},runtime:{sendMessage:async m=>{sent.push(m);return {ok:true,scams};}}}});
  vm.runInContext(fs.readFileSync('extension/lang.js','utf8'),context);
  vm.runInContext(fs.readFileSync('extension/blocked.js','utf8'),context);
  return {nodes,sent,cleared:()=>cleared,title:()=>context.document.title};
}

test('the warning page shows its buttons only as the page in a tab',async()=>{
  const page=warningPage({framed:false});
  assert.equal(page.nodes.host.textContent,'malware-site.test');
  assert.equal(typeof page.nodes.continue.onclick,'function');
  await new Promise(done=>setTimeout(done,5));
  assert.equal(page.title(),'Fari Guard stopped malware-site.test');assert.equal(page.nodes.title.textContent,'');
  // A click meant for what was there before does nothing.
  await page.nodes.continue.onclick();
  assert.deepEqual(page.sent.map(m=>m.action),['info']);
  await new Promise(done=>setTimeout(done,550));
  await page.nodes.continue.onclick();
  assert.deepEqual(page.sent.map(m=>m.action),['info','pass']);
});

test('a scam site named by Fari List gets its own words, and a site that only ends the same doesn’t',async()=>{
  for(const [scams,scam] of [[['malware-site.test'],true],[['ware-site.test'],false]]) {
    const page=warningPage({framed:false,scams});
    await new Promise(done=>setTimeout(done,5));
    assert.equal(page.nodes.title.textContent,scam?'This site is known for scams':'');
    assert.equal(page.nodes.what.textContent.includes('Fari List'),scam);
  }
});

test('inside another site’s frame the warning page is empty and asks nothing',()=>{
  const page=warningPage({framed:true});
  assert.equal(page.cleared(),true);
  assert.equal(page.nodes.continue.onclick,null);
  assert.deepEqual(page.sent,[]);
});

test('a selector the browser rejects skips only its own rule',async()=>{
  const removed=[];
  const node=name=>({remove:()=>removed.push(name)});
  const document={
    body:{},head:{},documentElement:{},
    querySelectorAll(selector) {
      if(selector==='div:unknown-pseudo(x)') throw Error('SyntaxError: not a valid selector');
      if(selector==='.ad') return [node('ad')];
      return [];
    }
  };
  let reply;
  const context=vm.createContext({document,setTimeout,clearTimeout,
    window:{addEventListener(){}},
    MutationObserver:class {observe(){} disconnect(){} takeRecords(){return [];}},
    matchMedia:()=>({matches:false}),
    browser:{runtime:{onMessage:{addListener(){}},sendMessage:async()=>{
      reply=Promise.resolve();
      return {ads:true,marker:'',tasks:[{remove:'div:unknown-pseudo(x)'},{remove:'.ad'}]};
    }}}});
  vm.runInContext(fs.readFileSync('extension/content.js','utf8'),context);
  await reply;await new Promise(done=>setImmediate(done));
  assert.deepEqual(removed,['ad']);
});
