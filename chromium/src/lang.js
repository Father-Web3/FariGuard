/* Fari Guard • GPL-3.0 • The language of the popup, Settings and the warning
 * page. The pages and scripts hold the English text, and that text is the key
 * to its translation in language-<code>.json. English is the default and reads
 * no file. The choice is made in Settings and saved apart from the settings
 * themselves. A text without a translation stays English. */
'use strict';
const Lang=(()=>{
  const names={en:'English',de:'Deutsch',es:'Español',fr:'Français',ka:'ქართული',pl:'Polski','pt-BR':'Português (Brasil)',
    tr:'Türkçe',ru:'Русский',uk:'Українська','zh-CN':'简体中文','zh-TW':'繁體中文'};
  let code='en', words=null, forms=null;
  // Numbers and dates. English follows the browser's own style. Chrome doesn't
  // know Georgian: there, a language that writes both the same way stands in.
  const known=next=>Intl.NumberFormat.supportedLocalesOf(next).length?next:next==='ka'?'ru':undefined;
  let locale;
  const lookup=text=>words && Object.hasOwn(words,text)?words[text]:undefined;
  const fill=(text,values)=>values?text.replace(/\{(\w+)\}/g,(all,name)=>Object.hasOwn(values,name)?String(values[name]):all):text;
  const t=(text,values)=>fill(lookup(text)??text,values);
  // Making a format is slow and using one is fast, so each is made once.
  const made=new Map();
  function format(Kind,options) {
    const key=Kind.name+JSON.stringify(options);
    if(!made.has(key)) made.set(key,new Kind(locale,options));
    return made.get(key);
  }
  const number=n=>format(Intl.NumberFormat).format(n);
  // A text with a number in it: one is for exactly 1 in English, many for the
  // rest. A translation has the forms its language needs, or a single one.
  function count(n,one,many,values) {
    const found=lookup(many), all={...values,n:number(n)};
    if(found===undefined) return fill(n===1?one:many,all);
    return fill(typeof found==='string'?found:found[forms.select(n)]??found.other,all);
  }
  const date=(value,options)=>format(Intl.DateTimeFormat,options).format(new Date(value));
  const time=value=>format(Intl.DateTimeFormat,{timeStyle:'medium'}).format(new Date(value));
  // The name of a list. Regional ones are 'Turkish · AdGuard'.
  function name(label) {
    const found=lookup(label);
    if(typeof found==='string') return found;
    const [first,...rest]=label.split(' · ');
    return rest.length?[t(first),...rest].join(' · '):label;
  }
  // Messages from the background script arrive in English, some with a name or
  // number in them. said() finds their translation. A sentence ends in a full
  // stop, and why() leaves it out, for use inside another sentence.
  const patterns=['Unexpected list format for {name}','List exceeds {n} MB','No built-in copy of {name}',
    'Up to {n} lists can be added by link. Remove one first',
    'Downloaded lists, My filters and saved sites need {n} rules, and the browser has room for {max}. Turn off a list first',
    'Downloaded lists, My filters and saved sites need {n} redirect rules, and the browser allows {max}. Turn off a list first',
    'Downloaded lists, My filters and saved sites need {n} regular-expression rules, and the browser allows {max}. Turn off a list first'];
  let matchers;
  function why(message) {
    const text=String(message).replace(/\.$/,'');
    const found=lookup(text)??lookup(text+'.');
    if(typeof found==='string') return found.replace(/[.。]$/,'');
    if(!words) return text;
    matchers??=patterns.map(p=>[p,new RegExp('^'+p.replace(/[.*+?^$()|[\]\\]/g,'\\$&').replace(/\{(\w+)\}/g,'(?<$1>.+?)')+'$')]);
    for(const [pattern,match] of matchers) {
      const groups=match.exec(text)?.groups;
      if(groups) return t(pattern,groups.name?{...groups,name:name(groups.name)}:groups);
    }
    return text;
  }
  const said=message=>{const text=why(message);return /[.!?…。！？]$/.test(text)?text:text+(code.startsWith('zh')?'。':'.');};
  // Sentences one after another. Chinese has no space between them.
  const join=(...parts)=>parts.filter(Boolean).join(code.startsWith('zh')?'':' ');
  // The text that is in the HTML file: every text node, and the attributes
  // people see or hear. Each keeps its English, for the next change.
  let fixed;
  const attributes=['title','aria-label','placeholder'];
  function collect() {
    const found=[], walk=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_TEXT);
    while(walk.nextNode()) {
      const node=walk.currentNode, text=node.data.trim();
      if(!text || node.parentElement.closest('script,style,textarea,#language')) continue;
      const [before,after]=node.data.split(text);
      found.push([text,v=>{node.data=before+v+after;}]);
    }
    for(const element of document.querySelectorAll('['+attributes.join('],[')+']')) for(const key of attributes) {
      const text=element.getAttribute(key);
      if(text) found.push([text,v=>element.setAttribute(key,v)]);
    }
    return found;
  }
  function page() {
    document.documentElement.lang=code;
    if(code!=='en') fixed??=collect();
    for(const [text,put] of fixed||[]) put(t(text));
  }
  async function load(next) {
    if(!Object.hasOwn(names,next)) next='en';
    const found=next==='en'?null:await (await fetch('language-'+next+'.json')).json();
    code=next;words=found;locale=next==='en'?undefined:known(next);made.clear();
    try {forms=new Intl.PluralRules(next);} catch {forms=new Intl.PluralRules('en');}
    page();
    // For the next page. See hint below.
    try {localStorage.setItem('language',next);} catch {}
  }
  // Settings pages tell each other. One channel for a page, because a second one
  // would hear the first.
  let channel;
  const others=()=>channel??=new BroadcastChannel('language');
  const follow=changed=>{others().onmessage=({data})=>{if(data!==code) load(data).then(changed,()=>{});};};
  async function use(next) {
    await load(next);
    await browser.storage.local.set({language:next});
    others().postMessage(next);
  }
  // The page's own storage answers at once, so it says which language to show.
  // The saved choice is read afterwards, and wins if the two differ.
  const saved=()=>browser.storage.local.get('language').then(({language})=>Object.hasOwn(names,language||'')?language:'en');
  const failed=e=>console.warn('Language not loaded',e.message);
  let hint;
  try {hint=localStorage.getItem('language');} catch {}
  if(!Object.hasOwn(names,hint||'')) hint='';
  const root=document.documentElement;
  if(hint && hint!=='en') root.style.visibility='hidden';
  const ready=(hint==='en'?Promise.resolve():hint?load(hint):saved().then(load)).catch(failed).finally(()=>{root.style.visibility='';});
  if(hint) setTimeout(()=>saved().then(next=>{if(next!==hint && next!==code) return load(next).then(()=>location.reload());}).catch(failed),1000);
  return {names,t,count,number,date,time,name,said,why,join,load,use,follow,ready,get code() {return code;}};
})();
