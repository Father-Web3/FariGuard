/* Fari Guard • GPL-3.0 • Reads scriptlet filters: site##+js(name, values).
 *
 * The functions themselves are in page-fixes.js, inside the package. A filter
 * can only pick one of them by name and give it a few values. Each value has to
 * fit the strict form that function asks for here, or the whole filter is
 * skipped. Nothing from a list is ever run, and no RegExp is made from one.
 */
'use strict';
const Scriptlets=(()=>{
  // What a cookie or a site's own storage may be set to: an answer to a notice,
  // or a small number. Never anything that could name a person or a session.
  const words=new Set(('true false yes no y n t f on off ok done none null undefined all agree agreed notagree accept accepted acceptall notaccepted '+
    'allow allowed deny denied reject rejected rejectall refuse refused decline declined dismiss dismissed disagree approved '+
    'essential necessary required mandatory functional minimal forbidden granted consent closed close hide hidden seen shown checked '+
    'enabled disabled enable disable forever').split(' '));
  const small=/^(?:-1|\d{1,4}|[01]{5,8})$/;
  const answer=v=>small.test(v) || words.has(v.toLowerCase());
  // Names that sign-in, payment, encryption or a page's own checks may rest on.
  const guarded=/sess|token|csrf|xsrf|auth|jwt|passw|pwd|secret|credential|wallet|mnemonic|vault|private.?key|api.?key|2fa|mfa|purify|saniti|escap|xss|origin(?!al)|safe.?html|signature|integrity|nonce|crypto|trusted|(?:^|[^a-z])(?:sid|otp|__host|__secure)(?:$|[^a-z])/i;
  // Where well-known sites and frameworks keep a sign-in, beside the words above.
  // A second cookie of that name would go to the site next to its own.
  const signIn=/^(?:li_at|li_rm|c_user|xs|fr|datr|ct0|twid|kdt|user_id|userid|uid|myacinfo|nid|nid_aut|nid_ses|(?:at|x|sst|ubid)-main|(?:connect\.)?[a-z]{0,6}sid(?:cc|ts)?|remember.?me|remember_\w+|(?:wordpress|wp)_logged_in\w*)$/i;
  // Nobody says for a person how old they are, or that they agree to a contract.
  const personal=n=>/(?:^|[^A-Za-z])age(?:$|[^a-z]|gate|check)|(?:^|[a-z])Age(?:[A-Z]|$)/.test(n) ||
    /(?:^|[^a-z])age.?(?:gate|verif|check|confirm|restrict|is)|adult|over.?18|over.?21|age.?verif|under.?age|mature|major(?!.?ver)|nsfw|is.?legal/i.test(n) ||
    (/terms|termos|(?:^|[^a-z])tos(?:$|[^a-z])|eula|\D18$|(?:^|[^a-z\d])18(?!\d)/i.test(n) || /(?:^|[^A-Za-z])tos[A-Z]/.test(n)) && !/cookie/i.test(n);
  const cookieName=n=>/^[\w.:|#%!$[\]-]{1,80}$/.test(n) && !guarded.test(n) && !signIn.test(n) && !personal(n);
  const storageName=n=>/^[\w.:|#@/^ [\]-]{1,100}$/.test(n) && !/^\/.*\/$/.test(n) && !guarded.test(n) && !personal(n);
  // name.name.name, as page scripts write it.
  const chain=(text,guard=guarded)=>{
    const names=text.replace(/^window\./,'').split('.');
    if(text.length>120 || names.length>8 || names.some(n=>!/^[A-Za-z_$][\w$-]{0,60}$/.test(n) || ['__proto__','constructor'].includes(n)) || guard.test(text)) return;
    return names;
  };
  // What the browser itself gives a page stays as it is, apart from what sites
  // use to block a right click or a copy, or to see whether the page is in front.
  const native=/^(?:(?:(?:HTML|SVG|CSS|RTC|IDB|DOM|Media|Mutation|Crypto|Subtle)\w*|Object|Array|String|Number|Boolean|Symbol|BigInt|Math|JSON|Date|Promise|Proxy|Reflect|RegExp|Error|Map|Set|WeakMap|WeakSet|Function|Intl|WebAssembly|Atomics|URL|URLSearchParams|Navigator|Document|Window|Element|Node|Event|EventTarget|XMLHttpRequest|Request|Response|Headers|WebSocket|Worker|FormData|Blob|File|FileReader|TextEncoder|TextDecoder|PublicKeyCredential|PasswordCredential|Notification|OfflineAudioContext|AudioContext|console|navigator|location|history|document|top|parent|self|globalThis|window|frames|opener|origin|fetch|eval|isNaN|isFinite|parseInt|parseFloat|atob|btoa|encodeURI|decodeURI|encodeURIComponent|decodeURIComponent|postMessage|addEventListener|removeEventListener|dispatchEvent|setTimeout|setInterval|clearTimeout|clearInterval|queueMicrotask|structuredClone|requestAnimationFrame|localStorage|sessionStorage|indexedDB|caches|cookieStore|performance|screen|alert|confirm|prompt|close|stop|print|isSecureContext|origin|name|status|length|customElements|Image|Audio|Option)(?:\.|$))/;
  const events=/^(?:document\.)?on(?:contextmenu|selectstart|dragstart|copy|cut|paste|mousedown|mouseup|keydown|keypress|keyup|beforeunload|blur|focus)$/;
  const constants=new Map([['undefined',['v']],['false',['v',false]],['true',['v',true]],['null',['v',null]],["''",['v','']],['',['v','']],
    ['{}',['o']],['emptyObj',['o']],['[]',['a']],['emptyArr',['a']],['emptyArray',['a']],
    ['noopFunc',['f']],['trueFunc',['f',true]],['falseFunc',['f',false]],['noopPromiseResolve',['p']],['noopPromiseReject',['r']]]);
  const constant=v=>constants.get(v)||(/^(?:-1|\d{1,5})$/.test(v)?['v',Number(v)]:undefined);

  // Text to look for in a script, a function or an address. As it is, or
  // /one|two/ made of plain pieces, with .* or [\s\S]* between them. Anything
  // else of a regular expression is refused. The result is data for fits() in
  // page-fixes.js: {not, fold, any: [[start, end, pieces, gaps], ...]}.
  function needle(text,least=3) {
    const not=text.startsWith('!') && text.length>1;
    if(not) text=text.slice(1);
    if(text.length>240 || /[\x00-\x08\x0b-\x1f]/.test(text)) return;
    const expression=/^\/(.+)\/(i?)$/.exec(text), result=not?{not:true}:{};
    if(!expression) return text.length<least?undefined:{...result,any:[[false,false,[text],[]]]};
    const source=expression[1], any=[];
    if(expression[2]) result.fold=true;
    let start=false, end=false, piece='', pieces=[], gaps=[];
    const close=()=>{
      if(piece) pieces.push(piece);
      const fits=pieces.length>0 && gaps.length===pieces.length-1 && pieces.join('').length>=least;
      any.push([start,end,pieces,gaps]);
      start=end=false;piece='';pieces=[];gaps=[];
      return fits;
    };
    for(let i=0;i<source.length;i++) {
      const c=source[i], gap=/^(?:\.\*|\[\\s\\S\]\*|\[\\S\\s\]\*)\??/.exec(source.slice(i));
      if(end && c!=='|') return;
      if(gap) {
        if(!piece) return;
        pieces.push(piece);gaps.push(gap[0][0]==='[');piece='';i+=gap[0].length-1;
        continue;
      }
      if(c==='^' && !start && !piece && !pieces.length) {start=true;continue;}
      if(c==='$' && (i===source.length-1 || source[i+1]==='|')) {end=true;continue;}
      if(c==='|') {if(!close()) return;continue;}
      if(c==='\\') {
        const next=source[++i];
        if(!next || /[A-Za-z0-9]/.test(next)) return;
        piece+=next;
      } else if('^$*+?.()[]{}/'.includes(c)) return;
      else piece+=c;
      if(/[*+?{]/.test(source[i+1]||'')) return;
    }
    if(!close() || any.length>12) return;
    return {...result,any};
  }
  const wait=text=>{
    const m=/^(!?)(\d{1,6})$/.exec(text);
    return m?[Number(m[2]),!!m[1]]:undefined;
  };

  // ---------- The functions a filter can name ----------
  // Each reads its values and gives what the function in the page gets, or
  // undefined. world: 'site' runs beside the page and never meets its scripts,
  // 'page' runs among them. task: one of the operations content.js has.
  const answerCookie=again=>a=>{
    const [name,value,path='']=a, out={};
    const text=value==='emptyObj'?'{}':value==='emptyArr'?'[]':value;
    if(!name || !text || !cookieName(name) || text===value && !answer(text)) return;
    const rest=['reload','domain'].includes(path)?a.slice(2):a.slice(3);
    // Written without the word, a fourth value is the domain.
    if(rest.length===1) rest.unshift('domain');
    // Always for the whole site: a cookie of one folder would come before the
    // site's own of the same name.
    if(!['','/','reload','domain'].includes(path) || rest.length%2) return;
    if(again) out.reload=true;
    for(let i=0;i<rest.length;i+=2) {
      if(rest[i]==='reload' && rest[i+1]==='1') out.reload=true;
      else if(rest[i]==='domain' && /^\.?[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(rest[i+1])) out.domain=rest[i+1].replace(/^\./,'').toLowerCase();
      else return;
    }
    return ['cookie',name,text,out];
  };
  const note=where=>([name,value,...rest])=>{
    if(!name || value===undefined || rest.length || !storageName(name)) return;
    const text=value==='emptyObj' || value==='{}'?'{}':value==='emptyArr' || value==='[]'?'[]':value;
    return ['{}','[]',''].includes(text) || answer(text)?['note',where,name,text]:undefined;
  };
  // The text a script must have before it is stopped for using a name.
  const stopScript=a=>{
    const names=a.length<3 && chain(a[0]), find=a[1]?needle(a[1]):null;
    return names && find!==undefined && (find || !native.test(names.join('.')))?['stopScript',names,find]:undefined;
  };
  const stopUse=how=>a=>{
    const names=a.length===1 && chain(a[0]);
    return names?['stopUse',how,names]:undefined;
  };
  const timer=which=>([what='',delay='',...rest])=>{
    if(rest.length || !what && !delay) return;
    const find=what?needle(what,2):null, ms=delay?wait(delay):null;
    return find===undefined || ms===undefined?undefined:['stopTimer',which,find,ms];
  };
  const faster=which=>([what='',delay='',by='0.05',...rest])=>{
    const find=needle(what,2), ms=delay==='*'?null:wait(delay||'1000'), rate=/^(?:0?\.\d{1,3}|1)$/.test(by)?Math.max(0.001,Number(by)):0;
    return rest.length || !find || find.not || ms===undefined || !rate?undefined:['fastTimer',which,find,ms,rate];
  };
  const eventName=t=>/^[\w.:-]{1,60}$/.test(t);
  const listener=([type='',what='',...rest])=>{
    const several=/^\/(?:\^?\((?:\?:)?)?([\w|.:-]+)(?:\)\$?)?\/$/.exec(type), types=!type?[]:several?several[1].split('|'):[type];
    const find=what?needle(what,2):null;
    return rest.length || !type && !what || find===undefined || !types.every(eventName)?undefined:['stopListener',types,find];
  };
  // Which requests get an empty answer. The page's own GET and HEAD requests only.
  const answers=new Map([['',''],['emptyStr',''],['emptyArr','[]'],['emptyObj','{}'],['true','']]);
  const request=kind=>([what='',body='',type='',...rest])=>{
    const wanted={};
    if(rest.length || !what || !answers.has(body) || body==='true' && kind==='xhr' || !['','opaque'].includes(type)) return;
    for(const part of what.split(/\s+/)) {
      const [,key,value]=/^(method|mode|url):(.+)$/.exec(part)||[,'url',part];
      if(wanted[key] || /^(?:body|cache|credentials|destination|headers|integrity|keepalive|priority|redirect|referrer\w*|signal):/.test(value)) return;
      if(key==='method') {
        if(!/^(?:GET|HEAD)$/i.test(value)) return;
        wanted.method=value.toUpperCase();
      } else if(key==='mode') {
        if(!/^(?:no-cors|cors|same-origin)$/.test(value)) return;
        wanted.mode=value;
      } else if(!(wanted.url=needle(value))) return;
    }
    return ['answer',kind,wanted,answers.get(body),type];
  };
  const opens=([what='',delay='',look='',...rest])=>{
    if(rest.length || ['0','1'].includes(what) || delay && !/^\d{1,2}$/.test(delay) || !['','obj'].includes(look)) return;
    const find=what?needle(what,2):null;
    return find===undefined?undefined:['stopWindow',find,!!(delay||look)];
  };
  // Removes the text of a script or another element. Never reads it out.
  const text=([node='',what='',...rest])=>{
    const find=needle(what);
    return rest.length || !find || find.not || !['script','#text','style'].includes(node)?undefined:['clearText',node,find];
  };
  const path=t=>/^(?:[A-Za-z_$][\w$-]{0,60}|\*|\[\]|\[-\]|\{\}|\d{1,3})(?:\.(?:[A-Za-z_$][\w$-]{0,60}|\*|\[\]|\[-\]|\{\}|\d{1,3})){0,9}$/.test(t);
  const prune=([what='',needs='',...rest])=>{
    const drop=what.split(/\s+/).filter(Boolean), needed=needs.split(/\s+/).filter(Boolean);
    return rest.length || !drop.length || drop.length+needed.length>20 || ![...drop,...needed].every(path) ||
      !needed.length && drop.some(p=>/^(?:\*|\[\]|\{\})$/.test(p))?undefined:['prune',drop.map(p=>p.split('.')),needed.map(p=>p.split('.'))];
  };
  const attributes=/^(?:style|class|id|href|disabled|inert|hidden|height|width|placeholder|title|scrolling|data-[\w-]+|on[a-z]+)$/i;
  const strip=kind=>([what='',selector='',when='',...rest],valid)=>{
    const keys=what.split('|').map(k=>k.trim()), attr=kind==='attr';
    if(rest.length || when && !/^(?:(?:stay|asap|complete)\s*)+$/.test(when) || keys.length>10 ||
       !keys.every(k=>attr?attributes.test(k):/^[\w-]{1,120}$/.test(k))) return;
    if(!selector) {
      if(!attr && !keys.every(k=>/^-?[a-z_]/i.test(k))) return;
      selector=keys.map(k=>attr?'['+k+']':'.'+k).join();
    }
    // Whole pages are fine here: no element goes, only a class or an attribute.
    if(!/^(?:body|html)(?:\s*,\s*(?:body|html))?$/i.test(selector) && !valid(selector)) return;
    return {task:{mutation:kind,key:keys.join('|'),selector}};
  };
  const known=new Map();
  const add=(world,names,read)=>{for(const n of names.split(' ')) known.set(n,{name:names.split(' ')[0],world,read});};
  add('site','set-cookie',answerCookie());
  add('site','set-cookie-reload',answerCookie(true));
  add('site','set-local-storage-item',note('local'));
  add('site','set-session-storage-item',note('session'));
  add('site','remove-node-text rmnt',text);
  add('page','set-constant set',a=>{
    const names=a.length===2 && chain(a[0]), value=constant(a[1]), whole=names && names.join('.');
    if(!names || !value || personal(whole)) return;
    if(whole==='document.hasFocus'?a[1]!=='trueFunc':whole==='open'?a[1]!=='noopFunc':native.test(whole) && !events.test(whole)) return;
    return ['set',names,value];
  });
  add('page','abort-current-script acs abort-current-inline-script acis',stopScript);
  add('page','abort-on-property-read aopr',stopUse('read'));
  add('page','abort-on-property-write aopw',stopUse('write'));
  add('page','abort-on-stack-trace aost',a=>{
    const names=a.length===2 && chain(a[0]), find=names && needle(a[1]);
    return find && !find.not?['stopCaller',names,find]:undefined;
  });
  add('page','no-setTimeout-if nostif prevent-setTimeout setTimeout-defuser',timer('setTimeout'));
  add('page','no-setInterval-if nosiif prevent-setInterval setInterval-defuser',timer('setInterval'));
  add('page','adjust-setTimeout nano-setTimeout-booster nano-stb',faster('setTimeout'));
  add('page','adjust-setInterval nano-setInterval-booster nano-sib',faster('setInterval'));
  add('page','addEventListener-defuser aeld prevent-addEventListener',listener);
  add('page','prevent-fetch no-fetch-if',request('fetch'));
  add('page','no-xhr-if prevent-xhr',request('xhr'));
  add('page','no-window-open-if nowoif prevent-window-open window.open-defuser',opens);
  add('page','json-prune',prune);
  add('task','remove-class rc',strip('class'));
  add('task','remove-attr ra',strip('attr'));

  // The values between the brackets. A comma inside a value is written \, .
  const split=text=>text.split(/(?<!\\),/).map(v=>v.trim().replace(/\\,/g,','));
  // What stands behind ##, as {id, world, job or task}. id names the same
  // function with the same values, however it is written, so an exception
  // finds it. +js() alone, in an exception, stands for all of them.
  function parse(text,{allow=false,valid=()=>false}={}) {
    const inside=/^\+js\((.*)\)$/.exec(text)?.[1];
    if(inside===undefined || text.length>1000) return;
    if(!inside.trim()) return allow?{id:'+js()'}:undefined;
    const [name,...values]=split(inside);
    while(values.length && values.at(-1)==='' && !['set-constant','set','set-local-storage-item','set-session-storage-item'].includes(name.replace(/\.js$/,''))) values.pop();
    const entry=known.get(name.replace(/\.js$/,'')), found=entry?.read(values,valid);
    if(!found) return;
    const id='+js('+JSON.stringify([entry.name,...values])+')';
    return found.task?{id,world:'task',task:found.task}:{id,world:entry.world,job:found};
  }
  return {parse,names:()=>[...known.keys()]};
})();
if(typeof module!=='undefined') module.exports=Scriptlets;
