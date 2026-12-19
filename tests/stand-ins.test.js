'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const StandIns=require('../extension/stand-ins.js');

// Run a stand-in in a fresh page-like context. Timers are queued and
// flushed explicitly so callback order and counts are observable.
function page(url,window={},document) {
  const timers=[];
  const source=StandIns.find(new URL(url).hostname,url);
  assert.match(source,/^data:application\/javascript,/,url);
  const context=vm.createContext({window,document,setTimeout:fn=>timers.push(fn)});
  const run=()=>vm.runInContext(decodeURIComponent(source.slice(source.indexOf(',')+1)),context);
  run();
  const flush=()=>{while(timers.length) timers.shift()();};
  flush();
  return {window,flush,run};
}

test('only exact HTTPS endpoints are replaced',()=>{
  assert.equal(StandIns.find('www.google-analytics.com','http://www.google-analytics.com/analytics.js'),'');
  assert.equal(StandIns.find('www.google-analytics.com','https://www.google-analytics.com/analytics.js.map'),'');
  assert.equal(StandIns.find('evil.test','https://evil.test/analytics.js'),'');
  assert.ok(StandIns.find('www.googletagservices.com','https://www.googletagservices.com/tag/js/gpt.js'));
  assert.ok(StandIns.find('www.googletagmanager.com','https://www.googletagmanager.com/gtag/js?id=G-TEST'));
});

test('analytics stand-in honors custom names, trackers and every callback form',()=>{
  const calls=[];
  const window={GoogleAnalyticsObject:'__gaTracker',__gaTracker:{q:[
    ['create','UA-1','auto'],
    ['create','UA-2','auto','second'],
    [tracker=>calls.push(['ready',tracker&&tracker.get('name')])],
    ['send','event','a','b',{hitCallback:()=>calls.push('object')}],
    ['second.send',{hitType:'pageview',hitCallback:()=>calls.push('named')}],
    ['set','hitCallback',()=>calls.push('field')],
    ['send','pageview'],
    ['ec:addProduct',{id:'1'}]
  ],l:1}};
  const {flush}=page('https://www.google-analytics.com/analytics.js',window);
  const ga=window.__gaTracker;
  assert.equal(ga.loaded,true);
  assert.equal(ga.getAll().length,2);
  assert.equal(ga.getByName('missing'),null);
  assert.equal(ga.getByName('t0').get('clientId'),undefined);
  ga('send','event',{hitCallback:()=>calls.push('late')});
  ga('unknown.send',{hitCallback:()=>calls.push('no tracker')});
  flush();
  assert.deepEqual(calls,[['ready','t0'],'object','named','field','late','no tracker']);
  assert.equal(window.ga,undefined);
});

test('gtag and Tag Manager stand-ins fire callbacks once on a custom layer',()=>{
  const calls=[];
  function args() {return arguments;}
  const window={events:[args('js',0),args('event','click',{event_callback:()=>calls.push('gtag')})]};
  const {flush,run}=page('https://www.googletagmanager.com/gtag/js?id=G-TEST&l=events',window);
  window.events.push(args('get','G-TEST','client_id',value=>calls.push(['get',value])));
  window.events.push({event:'go',eventCallback:()=>calls.push('gtm')});
  run();
  flush();
  assert.deepEqual(calls,['gtag',['get',undefined],'gtm']);
  assert.equal(window.events.length,4);
  assert.equal(window.dataLayer,undefined);
});

test('publisher tag stand-in covers common setup code without throwing',()=>{
  const events=[];
  const element={style:{setProperty:(k,v,p)=>{element.hidden=[k,v,p];}}};
  const document={getElementById:id=>id==='slot-1'?element:null};
  const window={googletag:{cmd:[function() {
    const g=this;
    const mapping=g.sizeMapping().addSize([1024,0],[[728,90]]).addSize([0,0],[]).build();
    const slot=g.defineSlot('/1/news',[[728,90]],'slot-1').defineSizeMapping(mapping)
      .setTargeting('pos',['top']).addService(g.pubads()).setSomethingNew('x');
    g.pubads().enableLazyLoad({fetchMarginPercent:50}).setPrivacySettings({limitedAds:true});
    g.pubads().collapseEmptyDivs();
    g.pubads().enableSingleRequest();
    g.pubads().addEventListener('slotRenderEnded',e=>events.push([e.slot.getSlotElementId(),e.isEmpty]));
    g.enableServices();
    g.display('slot-1');
    events.push(slot.getTargeting('pos')[0]);
  }]}};
  const {flush}=page('https://securepubads.g.doubleclick.net/tag/js/gpt.js',window,document);
  const g=window.googletag;
  assert.equal(g.apiReady,true);
  assert.equal(g.pubads().getSlots().length,1);
  assert.equal(g.pubads().then,undefined);
  assert.equal(g.defineSlot('/1/news',[1,1],'slot-1'),null);
  let ran=false;
  g.cmd.push(()=>{ran=true;});
  assert.ok(ran);
  flush();
  assert.deepEqual(events,['top',['slot-1',true]]);
  assert.deepEqual(element.hidden,['display','none','important']);
  assert.equal(g.destroySlots(),true);
  assert.equal(g.pubads().getSlots().length,0);
});

test('loading a stand-in twice keeps one wrapper',()=>{
  const calls=[];
  const window={dataLayer:[]};
  const {flush,run}=page('https://www.googletagmanager.com/gtm.js?id=GTM-TEST',window);
  run();
  window.dataLayer.push({eventCallback:()=>calls.push(1)});
  flush();
  assert.deepEqual(calls,[1]);
});
