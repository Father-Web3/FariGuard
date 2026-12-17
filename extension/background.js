/* Fari Guard • GPL-3.0 */
'use strict';
(() => {
  const api=browser, db=api.storage.local;
  const source='https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt';
  const pages=new Map(), tests=new Map(), timers=new Map();
  const types=['script','sub_frame','image','media','font','xmlhttprequest','websocket','beacon','ping','object'];
  let config=structuredClone(Engine.defaults), pack, base, decide=Engine.compile(config), loaded=false, updating=false;
  const compile=()=>{decide=Engine.compile(config,pack?.set);};
  const mode=site=>config.sites[site]?.mode || config.mode;
  const currentTest=(id,site)=>{
    const t=tests.get(id);
    if(!t || t.site!==site || (t.until && t.until<=Date.now())) {tests.delete(id); return;}
    return t;
  };
  function badge(id) {
    if(timers.has(id)) return;
    timers.set(id,setTimeout(()=>{
      timers.delete(id);
      const p=pages.get(id);
      const text=!p || !config.badge ? '' : mode(p.site)==='off' ? 'OFF' :
        p.blocked ? (p.blocked>999?'999+':String(p.blocked)) : '';
      api.browserAction.setBadgeText({tabId:id,text}).catch(()=>{});
    },120));
  }
  function begin(id,site) {
    const p={site,blocked:0,cleaned:0,popups:0,rows:new Map()};
    pages.set(id,p);currentTest(id,site);badge(id);return p;
  }
  function record(id,p,h,type,reason) {
    p.blocked++;
    if(type==='popup') p.popups++;
    const key=h+'|'+type;
    const row=p.rows.get(key);
    if(row) row.count++;
    else if(p.rows.size<120) p.rows.set(key,{key,host:h,type,reason,count:1});
    badge(id);
  }
  function filter(d) {
    if(d.tabId<0 || d.incognito) return {};
    const id=d.tabId, h=Engine.host(d.url);
    if(!h) return {};
    let p=pages.get(id);
    if(d.type==='main_frame') {
      const cleaned=p && d.requestId!==undefined && p.redirectId===d.requestId && p.site===h;
      p=begin(id,h);
      if(cleaned) p.cleaned=1;
    }
    const site=p?.site || Engine.host(d.documentUrl) || Engine.host(d.originUrl);
    if(!site) return {};
    if(!p) p=begin(id,site);
    const result=decide(d,site,mode(site));
    if(!result) return {};
    if(result.redirectUrl) {
      p.redirectId=d.requestId;p.cleaned=1;
      return {redirectUrl:result.redirectUrl};
    }
    if(currentTest(id,site)?.key===h+'|'+d.type) return {};
    record(id,p,h,d.type,result.reason);
    return {cancel:true};
  }
  const ready=(async()=>{
    const [local,raw]=await Promise.all([db.get(['config','list']),fetch(api.runtime.getURL('light.txt')).then(r=>r.text())]);
    base=pack=Engine.list(raw);
    if(local.list) {
      try { const newer=Engine.list(local.list); if(newer.version>=base.version) pack=newer; } catch {}
    }
    if(local.config) config={...config,...local.config};
    compile();
    api.browserAction.setBadgeBackgroundColor({color:'#12634f'}).catch(()=>{});
    await schedule();
  })().catch(e=>console.error('Fari Guard startup',e)).finally(()=>{loaded=true;});
  api.webRequest.onBeforeRequest.addListener(d=>loaded?filter(d):ready.then(()=>filter(d)),
    {urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},['blocking']);
  api.tabs.onRemoved.addListener(id=>{
    pages.delete(id);tests.delete(id);clearTimeout(timers.get(id));timers.delete(id);
  });
  api.webNavigation.onCommitted.addListener(d=>{
    if(d.frameId!==0 || d.tabId<0) return;
    const s=Engine.host(d.url);
    if(!s) {pages.delete(d.tabId);tests.delete(d.tabId);badge(d.tabId);}
    else if(pages.get(d.tabId)?.site!==s) begin(d.tabId,s);
  });
  // Only close new tabs reported by Firefox with a known source and blocked destination.
  api.webNavigation.onCreatedNavigationTarget.addListener(async d=>{
    if(!config.popups || d.tabId===d.sourceTabId) return;
    const p=pages.get(d.sourceTabId), h=Engine.host(d.url);
    if(!p || !h || h===p.site || mode(p.site)==='off') return;
    const hit=decide({url:d.url,type:'popup',thirdParty:true},p.site,'balanced');
    if(!hit?.cancel || currentTest(d.sourceTabId,p.site)?.key===h+'|popup') return;
    try {
      const tab=await api.tabs.get(d.tabId);
      if(tab.incognito || tab.pinned || (tab.url!=='about:blank' && Engine.host(tab.url)!==h)) return;
      await api.tabs.remove(d.tabId);
      record(d.sourceTabId,p,h,'popup',hit.reason);
    } catch {}
  });
  async function schedule() {
    await api.alarms.clear('list');
    if(config.auto) api.alarms.create('list',{delayInMinutes:5,periodInMinutes:1440});
  }
  async function update(reset=false) {
    if(updating) throw Error('Update in progress');
    updating=true;
    try {
      if(reset) {await db.remove('list');pack=base;}
      else {
        const r=await fetch(source,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
        if(!r.ok || Number(r.headers.get('content-length'))>6000000) throw Error('Download failed');
        const raw=await r.text();
        if(raw.length>6000000) throw Error('List too large');
        const candidate=Engine.list(raw);
        if(candidate.version<pack.version) throw Error('Older list rejected');
        await db.set({list:raw});pack=candidate;
      }
      compile();return info();
    } finally {updating=false;}
  }
  api.alarms.onAlarm.addListener(a=>{
    if(a.name==='list' && config.auto) update().catch(e=>console.warn('List unchanged',e.message));
  });
  const info=()=>({version:pack?.version || 'Unavailable',count:pack?.set.size || 0,config});
  async function save(next) {
    const previous=config.auto;
    await db.set({config:next});config=next;compile();
    if(config.auto!==previous) await schedule();
    for(const id of pages.keys()) badge(id);
  }
  function domains(s) {
    if(typeof s!=='string' || s.length>200000) throw Error('Rule list too long');
    return [...Engine.list(s,false).set];
  }
  async function handle(m,sender) {
    await ready;
    const internal=sender.url?.startsWith(api.runtime.getURL(''));
    const next=['styles','info','read','update','rollback'].includes(m.action)?null:structuredClone(config);
    if(internal) {
      if(m.action==='info') return info();
      if(m.action==='update' || m.action==='rollback') return update(m.action==='rollback');
      if(m.action==='settings') {
        for(const key of ['auto','clean','cosmetic','popups','fonts','badge']) next[key]=m[key]===true;
        next.block=domains(m.block);next.allow=domains(m.allow);
        const allowed=new Set(next.allow);
        if(next.block.some(x=>allowed.has(x))) throw Error('Remove domains present in both lists');
        await save(next);return info();
      }
      if(m.action==='forget') {
        delete next.sites[m.site];delete next.hidden[m.site];
        for(const [id,t] of tests) if(t.site===m.site) tests.delete(id);
        await save(next);return info();
      }
    }
    const id=internal ? m.id : sender.tab?.id;
    if(!Number.isInteger(id) || id<0) throw Error('No active tab');
    const tab=await api.tabs.get(id), site=Engine.host(tab.url);
    if(!site || Object.hasOwn(Object.prototype,site) || tab.incognito || (m.site && site!==m.site)) throw Error('Open a regular website and try again.');
    if(!internal && (sender.frameId!==0 || Engine.host(sender.url)!==site)) return;
    if(!internal && m.action==='styles') return {
      ads:mode(site)!=='off' && config.cosmetic, hidden:mode(site)==='off'?[]:config.hidden[site]||[]
    };
    if(!internal && m.action==='hide') {
      if(typeof m.selector!=='string' || !m.selector || m.selector.length>800 || /[{}@;]/.test(m.selector)) throw Error('Invalid selector');
      const saved=next.hidden[site]||[];
      if(saved.length>=100) throw Error('100 hidden items reached');
      next.hidden[site]=[...new Set([...saved,m.selector])];
      await save(next);return {ok:true};
    }
    if(!internal) return;
    const p=pages.get(id)?.site===site ? pages.get(id) : begin(id,site);
    const pref=(next||config).sites[site] || {rules:{}};
    const test=currentTest(id,site);
    if(m.action==='read') return {site,mode:mode(site),blocked:p.blocked,popups:p.popups,cleaned:p.cleaned,
      rows:[...p.rows.values()],test,types:pref.types||[],rules:Object.keys(pref.rules),
      hidden:config.hidden[site]?.length||0,clean:pref.clean??config.clean,count:pack?.set.size||0};
    if(!tab.active) throw Error('Tab changed');
    switch(m.action) {
      case 'profile':
        if(!Engine.modes.includes(m.mode)) throw Error('Invalid mode');
        pref.mode=m.mode;pref.types=types.filter(t=>m.types.includes(t));pref.clean=!!m.clean;
        next.sites[site]=pref;tests.delete(id);break;
      case 'test':
        if(!p.rows.has(m.key) || ![30,300,3600,0].includes(m.seconds)) throw Error('Refresh and try again');
        tests.set(id,{site,key:m.key,until:m.seconds?Date.now()+1000*m.seconds:0});return {ok:true};
      case 'undo': tests.delete(id);return {ok:true};
      case 'keep':
        if(!test) throw Error('Test expired');
        pref.rules[test.key]='allow';next.sites[site]=pref;tests.delete(id);break;
      case 'remove': delete pref.rules[m.key];next.sites[site]=pref;break;
      case 'unhide':
        next.hidden[site]?.pop();if(!next.hidden[site]?.length) delete next.hidden[site];break;
      default: throw Error('Unknown request');
    }
    await save(next);return {ok:true};
  }
  let queue=Promise.resolve();
  api.runtime.onMessage.addListener((m,sender)=>{
    const run=()=>handle(m,sender).catch(e=>({error:e.message}));
    if(['read','styles','info','update','rollback'].includes(m.action)) return run();
    queue=queue.then(run,run);return queue;
  });
})();
