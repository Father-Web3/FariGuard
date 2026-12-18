/* Fari Guard • GPL-3.0 */
(() => {
  const send=action=>browser.runtime.sendMessage(action);
  const adSelectors=[
    'ins.adsbygoogle','[data-ad-slot]','[data-ad-client]','[data-google-query-id]',
    '[id^="div-gpt-ad"]','[id^="google_ads_iframe"]','iframe[src*="doubleclick.net/"]',
    '.ad-banner','.advertisement','.advertisement-container','.ad-container','.ad-wrapper',
    '.ad-unit','.ad-slot','.ad-leaderboard','.ad-placeholder','aside[aria-label="Advertisement"]',
    'ytd-ad-slot-renderer','ytd-display-ad-renderer','ytd-promoted-sparkles-web-renderer'
  ];
  // The background sends operation names only. Declarations always come
  // from this local table, never from a subscription or a page.
  const styles=new Map([
    ['invisible','visibility:hidden'],['clearBackground','background:none'],
    ['clearImage','background-image:none'],['resetMargin','margin-top:0'],
    ['resetPadding','padding-top:0'],['clearBottom','margin-bottom:0'],
    ['clearPaddingBottom','padding-bottom:0'],['clearPadding','padding:0'],
    ['autoMargin','margin-top:auto'],['zeroHeight','height:0'],
    ['autoHeight','height:auto'],['pixelHeight','height:1px'],
    ['clearMinHeight','min-height:0'],['autoMinHeight','min-height:auto'],
    ['transparent','background:transparent']
  ]);
  function applyStyles(selectors,declaration='display:none!important') {
    if(!selectors.length) return;
    const style=document.createElement('style');
    style.textContent=selectors.map(s=>s+'{'+declaration+'}').join('\n');
    (document.head||document.documentElement).append(style);
  }
  // Only pages with matching opt-in filters need a DOM observer.
  function contains(node,rule) {
    let value=node.textContent;
    if(!rule.choices) return value.includes(rule.text);
    if(rule.fold) value=value.toLowerCase();
    return rule.choices.some(c=>{
      const needle=rule.fold?c.value.toLowerCase():c.value;
      if(c.start) return c.end?value===needle:value.startsWith(needle);
      return c.end?value.endsWith(needle):value.includes(needle);
    });
  }
  function watch(tasks) {
    const mutations=tasks.filter(t=>t.mutation);
    const textRules=tasks.filter(t=>t.base);
    const removals=tasks.filter(t=>t.remove);
    const removePing=tasks.some(t=>t.removePing);
    const marker='data-fari-'+crypto.getRandomValues(new Uint32Array(2)).join('-');
    let previous=new Set(), timer;
    if(textRules.length) applyStyles(['['+marker+']']);
    function scan() {
      timer=undefined;
      const next=new Set();
      for(const rule of textRules) {
        const {base,relative}=rule;
        function mark(node) {
          for(let i=0;i<rule.up && node;i++) node=node.parentElement;
          if(node && node!==document.body && node!==document.documentElement) next.add(node);
        }
        const matches=document.querySelectorAll(base);
        for(let i=0;i<Math.min(matches.length,200);i++) {
          const node=matches[i];
          if(node===document.body || node===document.documentElement) continue;
          if(!relative) {
            if(contains(node,rule)) mark(node);
            continue;
          }
          const labels=node.querySelectorAll(relative);
          for(let j=0;j<Math.min(labels.length,20);j++) {
            if(contains(labels[j],rule)) {mark(node);break;}
          }
        }
      }
      for(const node of previous) if(!next.has(node)) node.removeAttribute(marker);
      for(const node of next) if(!previous.has(node)) node.setAttribute(marker,'');
      previous=next;
      for(const {selector,key,mutation} of mutations) {
        const nodes=document.querySelectorAll(selector);
        for(let i=0;i<Math.min(nodes.length,200);i++) {
          if(mutation==='attr') nodes[i].removeAttribute(key);
          else if(nodes[i].classList.contains(key)) nodes[i].classList.remove(key);
        }
      }
      for(const {remove} of removals) {
        const nodes=document.querySelectorAll(remove);
        for(let i=0;i<Math.min(nodes.length,100);i++) {
          const node=nodes[i];
          if(node!==document.body && node!==document.head && node!==document.documentElement) node.remove();
        }
      }
      if(removePing) {
        const links=document.querySelectorAll('a[ping]');
        for(let i=0;i<Math.min(links.length,500);i++) links[i].removeAttribute('ping');
      }
    }
    const attributes=new Set(['class','id']);
    if(removePing) attributes.add('ping');
    for(const t of mutations) if(t.mutation==='attr') attributes.add(t.key);
    for(const {base,relative='',selector,remove} of tasks) {
      if(!base && !selector && !remove) continue;
      for(const attr of ((base||selector||remove)+' '+relative).matchAll(/\[([\w-]+)/g)) attributes.add(attr[1].toLowerCase());
    }
    const observer=new MutationObserver(()=>{
      if(timer===undefined) timer=setTimeout(scan,250);
    });
    function start() {
      scan();
      observer.observe(document,{childList:true,subtree:true,characterData:!!textRules.length,
        attributes:true,attributeFilter:[...attributes]});
    }
    window.addEventListener('pagehide',()=>{
      clearTimeout(timer);
      timer=undefined;
      observer.disconnect();
    });
    window.addEventListener('pageshow',event=>{if(event.persisted) start();});
    start();
  }
  send({action:'styles'}).then(p=>{
    if(!p || p.error) return;
    const exceptions=new Set(p.extra.show);
    const selectors=new Set([...adSelectors.filter(s=>!p.extra.skipGeneric && !exceptions.has(s)),...p.extra.hide]);
    applyStyles([...(p.ads?selectors:[]),...p.hidden]);
    if(p.ads) {
      for(const group of p.extra.adjustments||[]) {
        if(group.effect.startsWith('css:')) {
          const css=FariLayout.parse(group.effect.slice(4));
          if(css) applyStyles(group.selectors,css);
          continue;
        }
        const declaration=styles.get(group.effect);
        if(declaration) applyStyles(group.selectors,declaration+'!important');
      }
    }
    if(p.ads && p.extra.tasks?.length) watch(p.extra.tasks);
  }).catch(()=>{});
  let active=false;
  function selector(node) {
    const path=[];
    while(node && node!==document.body && node!==document.documentElement) {
      if(/^[a-zA-Z][a-zA-Z0-9_-]{0,80}$/.test(node.id) &&
          document.querySelectorAll('#'+node.id).length===1) {
        path.unshift('#'+node.id);return path.join(' > ');
      }
      const tag=node.localName;
      if(!/^[a-z][a-z\d-]*$/i.test(tag)) return '';
      const siblings=[...node.parentElement.children].filter(s=>s.localName===tag);
      path.unshift(tag+':nth-of-type('+(siblings.indexOf(node)+1)+')');
      node=node.parentElement;
    }
    return path.length ? 'body > '+path.join(' > ') : '';
  }
  function pick() {
    if(active) return;
    active=true;
    const box=document.createElement('div');
    box.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #1dd5a2;box-sizing:border-box;background:#00c98a30';
    const hint=document.createElement('div');
    hint.textContent='Fari Guard   ·   Click to hide on this site   ·   Esc to cancel';
    hint.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);background:#103e39;color:white;padding:10px 18px;z-index:2147483647;pointer-events:none;border-radius:12px;font:600 14px system-ui';
    document.documentElement.append(box,hint);
    const move=e=>{
      const r=e.target.getBoundingClientRect();
      Object.assign(box.style,{left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});
    };
    const stop=()=>{
      box.remove();hint.remove();active=false;
      for(const [type,fn] of handlers) window.removeEventListener(type,fn,true);
    };
    const click=async e=>{
      if(!e.isTrusted) return;
      e.preventDefault();e.stopImmediatePropagation();
      const s=selector(e.target);
      stop();
      if(!s || document.querySelector(s)!==e.target) return;
      const reply=await send({action:'hide',selector:s});
      if(reply?.ok) applyStyles([s]);
    };
    const key=e=>{if(e.key==='Escape'){e.preventDefault();stop();}};
    const handlers=[['mousemove',move],['click',click],['keydown',key],['pagehide',stop]];
    for(const [type,fn] of handlers) window.addEventListener(type,fn,true);
  }
  browser.runtime.onMessage.addListener(m=>{if(m.action==='pick') {pick();return Promise.resolve(true);}});
})();
