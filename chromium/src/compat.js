/* Fari Guard for Chromium • GPL-3.0 • The browser.* API the pages and
 * scripts use, made from chrome.*. Chrome's APIs return promises already.
 * runtime.onMessage differs: a listener there answers through sendResponse,
 * so a returned promise is passed to it here, errors as {error}. */
'use strict';
(()=>{
  if(typeof chrome==='undefined' || !chrome.runtime?.id) return;
  const native=chrome, wrapped=new WeakMap();
  const onMessage={
    addListener(fn) {
      const listener=(message,sender,respond)=>{
        let result;
        try {result=fn(message,sender);}
        catch(e) {respond({error:e?.message||String(e)});return false;}
        if(!result || typeof result.then!=='function') return false;
        result.then(respond,e=>respond({error:e?.message||String(e)}));
        return true;
      };
      wrapped.set(fn,listener);native.runtime.onMessage.addListener(listener);
    },
    removeListener(fn) {
      const listener=wrapped.get(fn);
      if(listener) {native.runtime.onMessage.removeListener(listener);wrapped.delete(fn);}
    },
    hasListener:fn=>wrapped.has(fn)
  };
  const bound=(target,extra={})=>new Proxy(target,{get(t,key) {
    if(Object.hasOwn(extra,key)) return extra[key];
    const value=t[key];
    return typeof value==='function'?value.bind(t):value;
  }});
  const browser=bound(native,{runtime:bound(native.runtime,{onMessage})});
  Object.defineProperty(globalThis,'browser',{value:browser,configurable:true,writable:true});
})();
