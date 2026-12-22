/* Fari Guard • GPL-3.0 • Original local stand-ins for blocked tag scripts.
 *
 * When a known analytics or ad-tag script is already blocked, the page gets
 * one of these small scripts instead. Each one keeps page code that expects
 * the API working (callbacks fire, queues drain, methods exist) while sending
 * nothing and storing nothing outside the page's own memory.
 *
 * Every body below is serialized with Function.prototype.toString, so it must
 * be self-contained: no references to anything outside its own function.
 * A page may load the same script twice. The first run marks its object with an
 * unnamed symbol, so the second one leaves it alone.
 */
'use strict';
const StandIns=(()=>{
  // analytics.js. Supports custom global names, named trackers, ready
  // callbacks that receive a tracker, and hitCallback on every send form.
  function analytics() {
    const known=o=>Object.getOwnPropertySymbols(o).some(s=>s.description===undefined && o[s]===true);
    const configured=window.GoogleAnalyticsObject;
    const name=typeof configured==='string' && /^[A-Za-z_$][\w$]{0,63}$/.test(configured)?configured:'ga';
    const previous=window[name];
    if(previous && known(previous)) return;
    const queue=previous && Array.isArray(previous.q)?previous.q.slice():[];
    const later=(fn,...args)=>{if(typeof fn==='function') setTimeout(()=>fn(...args),0);};
    const trackers=new Map();
    function tracker(trackerName,initial) {
      const fields=new Map([['name',trackerName]]);
      const self={
        get:key=>fields.get(key),
        set(key,value) {
          if(key && typeof key==='object') for(const k of Object.keys(key)) fields.set(k,key[k]);
          else if(typeof key==='string') fields.set(key,value);
        },
        send(...args) {deliver(fields,args);}
      };
      self.set(initial||{});
      return self;
    }
    // A page waiting for hitCallback (outbound links, form submits) must
    // continue even though no hit is sent.
    function deliver(fields,args) {
      const options=args.filter(a=>a && typeof a==='object');
      const callback=options.map(o=>o.hitCallback).find(f=>typeof f==='function') ||
        (fields && fields.get('hitCallback'));
      later(callback);
    }
    function create(...args) {
      const options=args.find(a=>a && typeof a==='object') || {};
      const trackerName=typeof options.name==='string'?options.name:
        typeof args[2]==='string'?args[2]:'t0';
      const created=tracker(trackerName,{...options,trackingId:typeof args[0]==='string'?args[0]:options.trackingId});
      if(!trackers.has(trackerName)) trackers.set(trackerName,created);
      return trackers.get(trackerName);
    }
    const ga=function(command,...args) {
      if(typeof command==='function') {
        later(command,trackers.get('t0'));
        return;
      }
      if(typeof command!=='string') return;
      if(command==='create') {create(...args);return;}
      if(command==='remove') {trackers.delete(typeof args[0]==='string'?args[0]:'t0');return;}
      // [trackerName.][plugin:]method. Plugin methods are accepted silently.
      const parsed=/^(?:([\w$-]+)\.)?(?:([\w$-]+):)?([\w$]+)$/.exec(command);
      if(!parsed || parsed[2]) return;
      const target=trackers.get(parsed[1]||'t0');
      if(parsed[3]==='send') {
        if(target) target.send(...args);
        else deliver(null,args);
      } else if(parsed[3]==='set' && target) target.set(...args);
    };
    ga.create=(...args)=>create(...args);
    ga.getAll=()=>[...trackers.values()];
    ga.getByName=trackerName=>trackers.get(trackerName)||null;
    ga.remove=trackerName=>{trackers.delete(trackerName);};
    ga.loaded=true;
    ga.l=previous && previous.l || Date.now();
    Object.defineProperty(ga,Symbol(),{value:true});
    window[name]=ga;
    for(const entry of queue) {
      try {ga(...entry);} catch(error) {setTimeout(()=>{throw error;},0);}
    }
  }

  // gtag.js and gtm.js share one data layer. gtag() pushes argument lists,
  // Tag Manager pushes objects. Both styles can carry callbacks.
  function tagLayer(options) {
    const known=o=>Object.getOwnPropertySymbols(o).some(s=>s.description===undefined && o[s]===true);
    const name=options.layer;
    const layer=Array.isArray(window[name])?window[name]:(window[name]=[]);
    if(known(layer)) return;
    const seen=new WeakSet();
    const later=(fn,...args)=>{if(typeof fn==='function') setTimeout(()=>fn(...args),0);};
    const isArguments=v=>Object.prototype.toString.call(v)==='[object Arguments]';
    function handle(entry) {
      if(!entry || typeof entry!=='object' || seen.has(entry)) return;
      seen.add(entry);
      if(isArguments(entry) || Array.isArray(entry)) {
        const command=entry[0];
        // gtag('get', target, field, callback) expects one answer. There is
        // no identifier to give, so the callback receives undefined.
        if(command==='get') later(entry[3]);
        else for(let i=1;i<entry.length;i++) {
          const value=entry[i];
          if(value && typeof value==='object') later(value.event_callback);
        }
        return;
      }
      later(entry.eventCallback);
    }
    for(const entry of layer) handle(entry);
    const push=layer.push;
    Object.defineProperty(layer,'push',{configurable:true,writable:true,value:function(...items) {
      for(const item of items) handle(item);
      return push.apply(this,items);
    }});
    Object.defineProperty(layer,Symbol(),{value:true});
  }

  // Google Publisher Tag. Implements the documented surface page code relies
  // on, keeps targeting in memory so header-bidding code can read it back,
  // reports every slot as empty and honors the publisher's own
  // collapse-empty-div choice. Unknown slot or service methods chain safely.
  function publisherTag() {
    const known=o=>Object.getOwnPropertySymbols(o).some(s=>s.description===undefined && o[s]===true);
    const tag=window.googletag && typeof window.googletag==='object'?window.googletag:(window.googletag={});
    if(known(tag)) return;
    const pending=Array.isArray(tag.cmd)?tag.cmd.slice():[];
    const later=(fn,...args)=>{if(typeof fn==='function') setTimeout(()=>fn(...args),0);};
    const run=fn=>{
      if(typeof fn!=='function') return;
      try {fn.call(tag);} catch(error) {setTimeout(()=>{throw error;},0);}
    };
    // Never treat a stand-in as a promise or serialize it as a function.
    const tolerant=target=>{
      const proxy=new Proxy(target,{get(t,key,receiver) {
        if(typeof key==='symbol' || key in t || key==='then' || key==='toJSON') return Reflect.get(t,key,receiver);
        return ()=>proxy;
      }});
      return proxy;
    };
    const slots=new Map();
    let collapseAll=false, initialLoadDisabled=false, counter=0;
    function service(serviceName) {
      const listeners=new Map();
      const self={
        addEventListener(type,fn) {
          if(typeof fn==='function') {
            if(!listeners.has(type)) listeners.set(type,new Set());
            listeners.get(type).add(fn);
          }
          return proxy;
        },
        removeEventListener:(type,fn)=>!!(listeners.get(type) && listeners.get(type).delete(fn)),
        getName:()=>serviceName,
        getSlots:()=>[...slots.values()],
        getSlotIdMap:()=>Object.fromEntries([...slots.values()].map(s=>[s.getSlotId().getId(),s])),
        get:()=>null,
        getAttributeKeys:()=>[],
        getTargeting:()=>[],
        getTargetingKeys:()=>[],
        enableSingleRequest:()=>true,
        isInitialLoadDisabled:()=>initialLoadDisabled,
        disableInitialLoad() {initialLoadDisabled=true;},
        collapseEmptyDivs() {collapseAll=true;return true;},
        clear:()=>true,
        refresh(list) {render(Array.isArray(list)?list:[...slots.values()]);},
        // Legacy pubads().display(path, size, element)
        display(path,size,element) {
          const created=define(path,size,element);
          if(created) render([created]);
        }
      };
      const proxy=tolerant(self);
      return {proxy,emit:(type,event)=>{for(const fn of listeners.get(type)||[]) later(fn,event);}};
    }
    const publisher=service('publisher_ads');
    const companions=service('companion_ads');
    const content=service('content');
    function define(path,size,element,outOfPage) {
      const unitPath=String(path);
      const id=typeof element==='string' && element?element:'gpt_unit_'+unitPath.replace(/\W/g,'_')+'_'+(counter++);
      if(slots.has(id)) return null;
      const targeting=new Map();
      let collapse=false;
      const instance=counter++;
      const self={
        addService() {return proxy;},
        getAdUnitPath:()=>unitPath,
        getSlotElementId:()=>id,
        getDomId:()=>id,
        getSlotId:()=>({getAdUnitPath:()=>unitPath,getDomId:()=>id,getId:()=>unitPath+'_'+instance,
          getName:()=>unitPath,toString:()=>unitPath+'_'+instance}),
        getSizes:()=>[],
        getOutOfPage:()=>!!outOfPage,
        getTargeting:key=>(targeting.get(String(key))||[]).slice(),
        getTargetingKeys:()=>[...targeting.keys()],
        getTargetingMap:()=>Object.fromEntries([...targeting].map(([k,v])=>[k,v.slice()])),
        setTargeting(key,value) {
          targeting.set(String(key),Array.isArray(value)?value.map(String):[String(value)]);
          return proxy;
        },
        updateTargetingFromMap(map) {
          if(map && typeof map==='object') for(const k of Object.keys(map)) self.setTargeting(k,map[k]);
          return proxy;
        },
        clearTargeting(key) {
          if(key===undefined) targeting.clear(); else targeting.delete(String(key));
          return proxy;
        },
        setCollapseEmptyDiv(value) {collapse=!!value;return proxy;},
        getCollapseEmptyDiv:()=>collapse,
        getResponseInformation:()=>null,
        getHtml:()=>'',
        getCategoryExclusions:()=>[],
        getEscapedQemQueryId:()=>'',
        getConfig:()=>({})
      };
      const proxy=tolerant(self);
      slots.set(id,proxy);
      return proxy;
    }
    function render(list) {
      for(const item of list) {
        const slot=typeof item==='string'?slots.get(item):item;
        if(!slot || typeof slot.getSlotElementId!=='function') continue;
        const event={slot,serviceName:'publisher_ads'};
        publisher.emit('slotRequested',event);
        publisher.emit('slotResponseReceived',event);
        publisher.emit('slotRenderEnded',{...event,isEmpty:true,size:null,advertiserId:null,
          campaignId:null,creativeId:null,lineItemId:null,sourceAgnosticCreativeId:null,
          sourceAgnosticLineItemId:null,isBackfill:false,yieldGroupIds:null,companyIds:null,
          labelIds:null,slotContentChanged:false});
        if((collapseAll || slot.getCollapseEmptyDiv()) && typeof document!=='undefined') {
          const element=document.getElementById(slot.getSlotElementId());
          if(element) element.style.setProperty('display','none','important');
        }
      }
    }
    let queued=0;
    Object.assign(tag,{
      apiReady:true,
      pubadsReady:true,
      cmd:{push(...fns) {for(const fn of fns) run(fn);return queued+=fns.length;}},
      defineSlot:(path,size,element)=>define(path,size,element,false),
      defineOutOfPageSlot:(path,element)=>define(path,null,typeof element==='string'?element:undefined,true),
      destroySlots(list) {
        const targets=Array.isArray(list)?list:[...slots.values()];
        for(const s of targets) if(s && typeof s.getSlotElementId==='function') slots.delete(s.getSlotElementId());
        return true;
      },
      display(target) {
        if(initialLoadDisabled) return;
        const id=typeof target==='string'?target:target && typeof target.getSlotElementId==='function'?
          target.getSlotElementId():target && target.id;
        if(slots.has(id)) render([slots.get(id)]);
      },
      enableServices() {},
      disablePublisherConsole() {},
      openConsole() {},
      setAdIframeTitle() {},
      setConfig() {},
      getConfig:()=>({}),
      getVersion:()=>'',
      pubads:()=>publisher.proxy,
      companionAds:()=>companions.proxy,
      content:()=>content.proxy,
      sizeMapping() {
        const builder={addSize() {return builder;},build:()=>[]};
        return builder;
      },
      secureSignalProviders:{push() {},clearAllCache() {}},
      enums:{
        OutOfPageFormat:{TOP_ANCHOR:2,BOTTOM_ANCHOR:3,REWARDED:4,INTERSTITIAL:5,
          LEFT_SIDE_RAIL:6,RIGHT_SIDE_RAIL:7,GAME_MANUAL_INTERSTITIAL:8},
        TrafficSource:{ORGANIC:0,PURCHASED:1}
      }
    });
    Object.defineProperty(tag,Symbol(),{value:true});
    for(const fn of pending) run(fn);
  }

  const bodies=new Map([
    ['www.google-analytics.com/analytics.js',analytics],
    ['google-analytics.com/analytics.js',analytics],
    ['www.googletagmanager.com/gtag/js',tagLayer],
    ['www.googletagmanager.com/gtm.js',tagLayer],
    ['securepubads.g.doubleclick.net/tag/js/gpt.js',publisherTag],
    ['www.googletagservices.com/tag/js/gpt.js',publisherTag]
  ]);
  const hosts=new Set([...bodies.keys()].map(key=>key.split('/')[0]));
  const cache=new Map();
  // Tag Manager and gtag accept a custom data layer name in the l parameter.
  function layerName(url) {
    const value=url.searchParams.get('l');
    return value && /^[A-Za-z_$][\w$]{0,63}$/.test(value)?value:'dataLayer';
  }
  // Only exact HTTPS script endpoints qualify. Returns a data: URL or ''.
  function find(host,url) {
    if(!hosts.has(host) || !url.startsWith('https://'+host+'/')) return '';
    let parsed;
    try {parsed=new URL(url);} catch {return '';}
    const fn=bodies.get(host+parsed.pathname);
    if(!fn) return '';
    const options=fn===tagLayer?{layer:layerName(parsed)}:{};
    const key=host+parsed.pathname+'|'+(options.layer||'');
    if(!cache.has(key)) {
      if(cache.size>=32) cache.delete(cache.keys().next().value);
      cache.set(key,'data:application/javascript,'+encodeURIComponent('('+fn+')('+JSON.stringify(options)+');'));
    }
    return cache.get(key);
  }
  // The Chromium build writes each stand-in to a file, because Chrome can
  // only redirect to files in the package. layer: read the data layer name
  // from the script's own address, as find does. A module has no this, and no
  // currentScript either: there the file does nothing.
  function source(key) {
    const fn=bodies.get(key);
    if(!fn) return '';
    const options=fn===tagLayer?'(()=>{try{const l=new URL(document.currentScript.src).searchParams.get("l");'+
      'return {layer:l && /^[A-Za-z_$][\\w$]{0,63}$/.test(l)?l:"dataLayer"};}catch(e){return {layer:"dataLayer"};}})()':'{}';
    return 'this&&('+fn+')('+options+');\n';
  }
  return {find,source,keys:()=>[...bodies.keys()]};
})();
if(typeof module!=='undefined') module.exports=StandIns;
