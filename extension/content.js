/* Fari Guard • GPL-3.0 */
(() => {
  const send=action=>browser.runtime.sendMessage(action);
  function fallback(css) {
    if(!css) return;
    const style=document.createElement('style');
    style.textContent=css;
    (document.head||document.documentElement).append(style);
  }
  // Only pages with matching opt-in filters need a DOM observer.
  // Reads each text, and searches each element for labels, once per check:
  // filters often look at the same elements, and at elements inside others.
  function reader() {
    const texts=new Map(), small=new Map(), inside=new Map();
    const kept=(map,key,make)=>{
      let value=map.get(key);
      if(value===undefined) map.set(key,value=make());
      return value;
    };
    let held=0;
    const text=node=>kept(texts,node,()=>{
      const value=node.textContent;
      // Not more than a long page has a few times over.
      if((held+=value.length)>2**24) {held=value.length;texts.clear();small.clear();}
      return value;
    });
    return {
      contains(node,rule) {
        if(!rule.choices) return text(node).includes(rule.text);
        const value=rule.fold?kept(small,node,()=>text(node).toLowerCase()):text(node);
        return rule.choices.some(c=>{
          const needle=rule.fold?c.value.toLowerCase():c.value;
          if(c.start) return c.end?value===needle:value.startsWith(needle);
          return c.end?value.endsWith(needle):value.includes(needle);
        });
      },
      labels:(node,path)=>kept(kept(inside,path,()=>new Map()),node,()=>Array.prototype.slice.call(all(path,node),0,20))
    };
  }
  // A selector the browser rejects skips only its own rule.
  const all=(selector,root=document)=>{try {return root.querySelectorAll(selector);} catch {return [];}};
  // What changed in the document between two checks: elements that were added
  // or got other attributes. Null when there is too much to follow, and the
  // next check then searches the whole document.
  function changes() {
    let parts=null, gone=false, moved=false, altered=false, waiting=false;
    return {
      // Whether anything changed since the last check began.
      get waiting() {return waiting;},
      note(records) {
        waiting||=!!records.length;
        for(const r of records) {
          if(!parts) return;
          if(r.type==='attributes') {parts.add(r.target);altered=true;}
          else {
            for(const node of r.removedNodes) if(node.nodeType===1) gone=moved=true;
            for(const node of r.addedNodes) if(node.nodeType===1) parts.add(node);
          }
          if(parts.size>1000) parts=null;
        }
      },
      take() {
        // Searching a changed part costs about as much as a hundred elements of
        // a full search, so a page that is mostly new is searched in full.
        const all=parts && parts.size*100<=document.getElementsByTagName('*').length?parts:null;
        const result=all && {gone,holds:null,groups:[]};
        parts=new Set();
        if(result) {
          const groups=new Map();
          for(const node of all) {
            const parent=node.parentNode;
            if(!parent || !node.isConnected) continue;
            if(groups.has(parent)) groups.get(parent).push(node); else groups.set(parent,[node]);
          }
          for(const [parent,nodes] of groups) {
            // New items at the end of a feed: no older element comes after them.
            let last=parent.lastElementChild, count=0;
            while(last && all.has(last)) {count++;last=last.previousElementSibling;}
            result.groups.push({parent,nodes,tail:count===nodes.length});
          }
          // Only an element that was here before can hold earlier matches.
          if(altered || moved) result.holds=node=>{for(;node;node=node.parentNode) if(all.has(node)) return true;return false;};
        }
        gone=altered=waiting=false;
        return result;
      },
      forget() {parts=null;}
    };
  }
  // The first elements in the document that match a selector, up to a limit.
  // Searching a long page again at every change is most of the work, so
  // update() searches only what changed. The elements are the ones a full
  // search would give; their order matters only when there are too many, and
  // then a full search decides.
  function matcher(selector,limit) {
    // A change can only make elements inside it match, unless the selector
    // looks at siblings, contents or state.
    const local=!/[:~+]/.test(selector);
    let nodes=[], more=false;
    function search() {
      const found=all(selector);
      nodes=Array.prototype.slice.call(found,0,limit);more=found.length>limit;
    }
    return {get nodes() {return nodes;},update(change) {
      if(!local || !change) return search();
      const {gone,holds,groups}=change;
      if(gone || holds) {
        const kept=nodes.filter(node=>node.isConnected && !holds?.(node));
        if(more && kept.length<nodes.length) return search();
        nodes=kept;
      }
      const last=nodes[nodes.length-1], found=[];
      for(const {parent,nodes:parts,tail} of groups) {
        if(more && (tail && parent.contains(last) || !parent.contains(last) && last.compareDocumentPosition(parent)&4)) continue;
        for(const part of parts) {
          if(part.matches(selector)) found.push(part);
          found.push(...part.querySelectorAll(selector));
        }
      }
      if(!found.length) return;
      if(more) return search();
      nodes=[...new Set([...nodes,...found])];
      if(nodes.length>limit) search();
    }};
  }
  function watch(tasks,marker) {
    const matching=(list,selector,limit)=>list.map(t=>({...t,matches:matcher(t[selector],limit)}));
    const mutations=matching(tasks.filter(t=>t.mutation),'selector',200);
    const textRules=matching(tasks.filter(t=>t.base),'base',200);
    const removals=matching(tasks.filter(t=>t.remove),'remove',100);
    const pings=tasks.some(t=>t.removePing)?matcher('a[ping]',500):null;
    let previous=new Set(), timer, rest;
    const seen=changes();
    // A check that takes long goes on in short pieces, so the page never waits
    // for all of it. What it finds takes effect at its end, as in one go.
    const PIECE=30;
    function later() {if(timer===undefined && !rest) timer=setTimeout(scan,250);}
    function scan() {
      timer=undefined;
      run(check());
    }
    function run(work) {
      rest=undefined;
      if(!work.next().done) rest=setTimeout(run,PIECE,work);
      else if(seen.waiting) later();
    }
    function* check(first) {
      let until=Date.now()+PIECE;
      const change=seen.take(), read=reader();
      for(const {matches} of textRules) matches.update(change);
      // The rules below change the page, and each one sees what those before
      // it did. The next check looks at those changes again.
      let acted=false;
      function match(matches) {
        const own=observer.takeRecords();
        if(first) acted=true;
        else if(own.length) {
          acted=true;seen.note(own);later();
        }
        matches.update(acted?null:change);
        return matches.nodes;
      }
      const next=new Set();
      for(const rule of textRules) {
        const {relative}=rule, answers=new Map();
        // Elements inside each other share labels.
        const holds=node=>{
          let found=answers.get(node);
          if(found===undefined) answers.set(node,found=read.contains(node,rule));
          return found;
        };
        function mark(node) {
          for(let i=0;i<rule.up && node;i++) node=node.parentElement;
          if(node && node!==document.body && node!==document.documentElement) next.add(node);
        }
        for(const node of rule.matches.nodes) {
          if(node===document.body || node===document.documentElement) continue;
          for(const label of relative?read.labels(node,relative):[node]) {
            if(Date.now()>until) {
              yield;
              // The page may have changed in between: search it in full below.
              until=Date.now()+PIECE;acted=true;
            }
            if(holds(label)) {mark(node);break;}
          }
        }
      }
      // The first check doesn't look at its own changes again.
      if(first) seen.note(observer.takeRecords());
      for(const node of previous) if(!next.has(node)) node.removeAttribute(marker);
      for(const node of next) if(!previous.has(node)) node.setAttribute(marker,'');
      previous=next;
      for(const {matches,key,mutation} of mutations) for(const node of match(matches)) {
        if(mutation==='attr') for(const name of key.split('|')) node.removeAttribute(name);
        else for(const name of key.split('|')) if(node.classList.contains(name)) node.classList.remove(name);
      }
      for(const {matches} of removals) for(const node of match(matches))
        if(node!==document.body && node!==document.head && node!==document.documentElement) node.remove();
      for(const link of pings?match(pings):[]) link.removeAttribute('ping');
      if(first) observer.takeRecords();
    }
    const attributes=new Set(['class','id']);
    if(pings) attributes.add('ping');
    for(const t of mutations) if(t.mutation==='attr') for(const name of t.key.split('|')) attributes.add(name);
    for(const {base,relative='',selector,remove} of tasks) {
      if(!base && !selector && !remove) continue;
      for(const attr of ((base||selector||remove)+' '+relative).matchAll(/\[([\w-]+)/g)) attributes.add(attr[1].toLowerCase());
    }
    const observer=new MutationObserver(records=>{
      seen.note(records);later();
    });
    function start() {
      seen.forget();
      run(check(true));
      observer.observe(document,{childList:true,subtree:true,characterData:!!textRules.length,
        attributes:true,attributeFilter:[...attributes]});
    }
    // The browser's own events only, not ones the page makes.
    window.addEventListener('pagehide',event=>{
      if(!event.isTrusted) return;
      clearTimeout(timer);clearTimeout(rest);
      timer=rest=undefined;
      observer.disconnect();
    });
    window.addEventListener('pageshow',event=>{if(event.isTrusted && event.persisted) start();});
    start();
  }
  // In a new tab that Fari Guard follows, for a moment, in case it goes on to
  // an ad site by itself. After a click or a key, also in a frame, it no longer
  // does.
  function attend() {
    const types=['pointerdown','keydown','blur'], end=Date.now()+20000;
    let timer;
    function note(e) {
      if(!e.isTrusted) return;
      // The frame that took the focus is known a moment later.
      if(e.type==='blur') {clearTimeout(timer);timer=setTimeout(look);}
      else tell();
    }
    // A page can put the focus in a frame by itself. A click or a key there
    // also counts for this page, and it can come later than the focus.
    function look() {
      if(document.activeElement?.localName!=='iframe') return;
      if(navigator.userActivation.hasBeenActive) tell();
      else if(Date.now()<end) timer=setTimeout(look,50);
    }
    function tell() {
      clearTimeout(timer);
      for(const type of types) window.removeEventListener(type,note,true);
      send({action:'touched'}).catch(()=>{});
    }
    for(const type of types) window.addEventListener(type,note,true);
  }
  send({action:'styles'}).then(p=>{
    if(!p || p.error) return;
    if(p.followed) attend();
    fallback(p.fallback);
    if(p.ads && p.tasks?.length) watch(p.tasks,p.marker);
  }).catch(()=>{});
  let active=false, untell=()=>{};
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
  // The second click of the double click that picked an item would reach the
  // page, and open the link that was picked. Only a pointer's click on the same
  // spot is dropped, and only one.
  function swallowSecond({clientX:x,clientY:y}) {
    const drop=e=>{
      if(!e.isTrusted || !e.detail || Math.abs(e.clientX-x)>8 || Math.abs(e.clientY-y)>8) return;
      e.preventDefault();e.stopImmediatePropagation();end();
    };
    const end=()=>window.removeEventListener('click',drop,true);
    window.addEventListener('click',drop,true);setTimeout(end,400);
  }
  // words: these texts in the language chosen in Settings, from the popup.
  function pick(words) {
    if(active) return;
    active=true;untell();
    // A touch screen has no pointer to hover with: the first tap selects,
    // then the bar below asks to hide it, pick the larger box or cancel.
    const t=text=>words?.[text]||text;
    const touch=matchMedia('(hover: none)').matches;
    const box=document.createElement('div');
    box.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #1dd5a2;box-sizing:border-box;background:#00c98a30';
    const hint=document.createElement('div');
    hint.textContent=['Fari Guard',...(touch?[t('Tap what you want to hide')]:[t('Click to hide on this site'),t('Esc to cancel')])].join('   ·   ');
    hint.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);background:#103e39;color:white;padding:10px 18px;z-index:2147483647;pointer-events:none;border-radius:12px;font:600 14px system-ui;max-width:90vw;text-align:center';
    // In a closed shadow root, so the page's own styles and scripts leave the
    // words alone.
    const host=document.createElement('div'), root=host.attachShadow({mode:'closed'});
    host.style.cssText='all:initial';root.append(hint);
    const bar=document.createElement('div');
    bar.style.cssText='position:fixed;left:12px;right:12px;bottom:16px;display:flex;gap:8px;z-index:2147483647;font:600 15px system-ui';
    const button=(label,primary)=>{
      const b=document.createElement('button');b.type='button';b.textContent=label;
      b.style.cssText='flex:1;min-height:48px;border-radius:12px;border:1px solid #1dd5a2;font:inherit;'+
        (primary?'background:#14805a;color:white':'background:#103e39;color:white');
      bar.append(b);return b;
    };
    const hideButton=touch&&button(t('Hide'),true), largerButton=touch&&button(t('Larger')), cancelButton=touch&&button(t('Cancel'));
    document.documentElement.append(box,host);
    let chosen=null;
    const show=el=>{
      const r=el.getBoundingClientRect();
      Object.assign(box.style,{left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});
    };
    const move=e=>{if(!touch) show(e.target);};
    const stop=()=>{
      box.remove();host.remove();active=false;
      for(const [type,fn] of handlers) window.removeEventListener(type,fn,true);
    };
    // Says why an item wasn't hidden, in the label, for a few seconds. The
    // browser's own words come after a sentence of ours.
    const tell=text=>{
      const [start,...rest]=text.replace(/\.$/,'').split(': '), known=words?.[start+': {why}'];
      const said=!words?text:known?known.replace('{why}',()=>rest.join(': ')):words[text.replace(/\.$/,'')]||t('Something went wrong: {why}').replace('{why}',()=>text);
      bar.remove();hint.textContent='Fari Guard   ·   '+said;
      document.documentElement.append(host);
      const timer=setTimeout(()=>untell(),6000);
      untell=()=>{clearTimeout(timer);host.remove();untell=()=>{};};
    };
    const hide=async(el,click)=>{
      const s=selector(el);
      stop();swallowSecond(click);
      if(!s || document.querySelector(s)!==el) return tell('This item can’t be hidden');
      try {
        const reply=await send({action:'hide',selector:s});
        if(reply?.ok) fallback(reply.fallback);
        else if(reply?.error) tell(reply.error);
      } catch(e) {tell('Something went wrong: '+e.message);}
    };
    const click=e=>{
      if(touch && e.target===host) {
        e.preventDefault();e.stopImmediatePropagation();
        const on=e.detail?root.elementFromPoint(e.clientX,e.clientY):root.activeElement;
        if(on===hideButton && chosen) hide(chosen,e);
        else if(on===largerButton && chosen?.parentElement && chosen.parentElement!==document.body && chosen.parentElement!==document.documentElement) {chosen=chosen.parentElement;show(chosen);}
        else if(on===cancelButton) stop();
        return;
      }
      e.preventDefault();e.stopImmediatePropagation();
      if(!touch) {hide(e.target,e);return;}
      chosen=e.target;show(chosen);
      hint.textContent='Fari Guard   ·   '+t('Hide this? Tap again to choose another');
      if(!bar.isConnected) root.append(bar);
    };
    const scroll=()=>{if(chosen) show(chosen);};
    const key=e=>{if(e.key==='Escape'){e.preventDefault();stop();}};
    // What the person or the browser does, not events the page makes.
    const handlers=[['mousemove',move],['click',click],['keydown',key],['pagehide',stop],['scroll',scroll]]
      .map(([type,fn])=>[type,e=>{if(e.isTrusted) fn(e);}]);
    for(const [type,fn] of handlers) window.addEventListener(type,fn,true);
  }
  browser.runtime.onMessage.addListener(m=>{
    if(m.action==='followed') attend();
    if(m.action==='pick') {pick(m.words);return Promise.resolve(true);}
  });
})();
