/* Fari Guard • GPL-3.0 • Independent parser for a bounded subset of text filters. */
'use strict';
const Filters = (() => {
  const layout=typeof module==='undefined'?FariLayout:require('./layout.js');
  const syntax=typeof module==='undefined'?FilterSyntax:require('./syntax.js');
  const scriptlets=typeof module==='undefined'?Scriptlets:require('./scriptlets.js');
  const empty=Object.freeze([]),separator=Object.freeze(['^']);
  // Local responses only. No filter text is copied into a redirect.
  const substitutes=new Map([
    ['noopjs','data:application/javascript,%2F%2A%20%2A%2F'],
    ['nooptext','data:text/plain,'],['noopjson','data:application/json,%7B%7D'],
    ['noopframe','data:text/html,%3C!doctype%20html%3E'],
    ['noopvast-2.0','data:application/xml,%3CVAST%20version=%222.0%22/%3E'],
    ['noopvast-3.0','data:application/xml,%3CVAST%20version=%223.0%22/%3E'],
    ['noopvmap-1.0','data:application/xml,%3Cvmap:VMAP%20xmlns:vmap=%22http://www.iab.net/videosuite/vmap%22%20version=%221.0%22/%3E'],
    ['1x1-transparent.gif','data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7']
  ]);
  const resources=new Map(Object.entries({
    script:'script', image:'image', stylesheet:'stylesheet', object:'object',
    subdocument:'sub_frame', frame:'sub_frame', xhr:'xmlhttprequest',
    xmlhttprequest:'xmlhttprequest', media:'media', font:'font',
    websocket:'websocket', ping:'ping', other:'other', popup:'popup', document:'main_frame', doc:'main_frame'
  }));
  const parties=new Map([['third-party',true],['3p',true],['first-party',false],['1p',false]]);
  // Each dot-separated label: letters, digits and inner hyphens, 1-63 long.
  const domainPattern=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
  const validDomain=s=>s.length<=253 && domainPattern.test(s);
  // The leading run of letters, marks, digits, dots, '*' and '-'. Plain ASCII,
  // nearly every rule, is scanned directly; anything else uses the Unicode
  // pattern, which gives the same result but is much slower.
  function leadingHost(text) {
    let i=0;
    for(;i<text.length;i++) {
      const c=text.charCodeAt(i);
      if(c>127) return text.match(/^[\p{L}\p{M}\p{N}.*-]+/u)?.[0];
      if(!(c>=97 && c<=122 || c>=65 && c<=90 || c>=48 && c<=57 || c===46 || c===42 || c===45)) break;
    }
    return i ? text.slice(0,i) : undefined;
  }
  // The first of the longest pieces between '*' and '^'.
  function longestLiteral(text) {
    let best='',start=0;
    for(let i=0;i<=text.length;i++) {
      const c=i<text.length ? text.charCodeAt(i) : 42;
      if(c===42 || c===94) {
        if(i-start>best.length) best=text.slice(start,i);
        start=i+1;
      }
    }
    return best;
  }
  function normalize(host) {
    if(validDomain(host)) return host;
    if(host.endsWith('.*') && syntax.ready && validDomain(host.slice(0,-2)) &&
       /[a-z]/.test(host.slice(0,-2))) return host;
    if(!/^[\p{L}\p{M}\p{N}.-]+$/u.test(host) || !/[^\x00-\x7f]/.test(host)) return;
    try {
      const ascii=new URL('https://'+host).hostname;
      if(validDomain(ascii)) return ascii;
    } catch {}
  }
  // The names a filter can use for a host: the host, every name above it, and
  // the same with name.* for any ending. Requests of a page ask for one site.
  let namesFor, latest;
  function namesOf(host) {
    if(host===namesFor && latest.ready===syntax.ready) return latest;
    const out=[];
    for(const name of [host,syntax.entity(host)])
      for(let h=name;h;h=h.includes('.')?h.slice(h.indexOf('.')+1):'') out.push(h);
    namesFor=host;out.ready=syntax.ready;
    return latest=out;
  }
  // Long lists of sites are looked up instead of read through.
  const sets=new WeakMap();
  function lists(sites,names) {
    if(sites.length<9) return sites.some(d=>names.includes(d));
    let set=sets.get(sites);
    if(!set) sets.set(sites,set=new Set(sites));
    return names.some(d=>set.has(d));
  }
  const applies=(names,scope)=>!scope || ((!scope.yes.length || lists(scope.yes,names)) && !lists(scope.no,names));
  function scope(raw,sep) {
    const yes=[],no=[];
    if(!raw.includes(sep) && validDomain(raw)) return {yes:[raw],no};
    for(const v of raw.toLowerCase().split(sep)) {
      const neg=v.startsWith('~'),s=normalize(neg?v.slice(1):v);
      if(!s) return;
      (neg?no:yes).push(s);
    }
    return {yes,no};
  }
  // Only native selectors enter the stylesheet. Text checks and ping removal
  // are separate, fixed local operations.
  const single=/^[.#][a-z_][\w-]*$/i;
  function selectorShape(s) {
    // open: the brackets that wait for their end, innermost last.
    const open=[];let quote=0;
    for(let i=0;i<s.length;i++) {
      const c=s.charCodeAt(i);
      if(c===92) i++;
      else if(quote) {if(c===quote) quote=0;}
      else if(c===34 || c===39) {if(!open.length) return false;quote=c;}
      else if(c===91 || c===40) open.push(c===91?93:41);
      else if((c===93 || c===41) && open.pop()!==c) return false;
    }
    if(quote || open.length) return false;
    return !s.includes('=') || !/\[\s*[\w-]+\s*[*^$|~]?=\s*[^\s"'\]]+\s+(?![is]\s*\])[^\]]/i.test(s);
  }
  function validSelector(s) {
    // One class or ID is all most have.
    if(single.test(s) && s.length<=640) return true;
    if(!s || s.length>640 || /[{}\x00-\x1f]|\/\*|\*\/|\+js\(|:style\(|:has-text\(|:matches-|:-abp-|:xpath\(|:contains\(|:remove\(/i.test(s)) return false;
    // Style attribute values frequently contain semicolons. Outside quoted
    // attribute values they must never enter a generated stylesheet.
    // Only escaped punctuation and leading decimal digits in class/ID
    // names. Hex escapes for structural characters remain unsupported.
    if(s.includes('\\') && /\\(?![:.\[\]\/!%&#()])/.test(s.replace(/[.#]\\3[0-9] /g,'.x'))) return false;
    const unquoted=/[;@]|url\(/i.test(s) ? s.replace(/\[\s*[\w-]+\s*[*^$|~]?=\s*(?:"[^"]*"|'[^']*')\s*[is]?\s*\]/gi,'[]') : s;
    if(/[;@]|url\(/i.test(unquoted) || !/^[.#[:a-zA-Z_*]/.test(s) ||
       /(?:^|,)\s*(?:\*|body|html|:root)\s*(?:,|$)/i.test(unquoted)) return false;
    if(/\[-(?:ext|abp)-/i.test(s)) return false;
    if(typeof CSS!=='undefined') {
      if(CSS.supports('selector('+s+')')) return true;
      if(!s.includes(',') || typeof document==='undefined') return false;
      try {document.createDocumentFragment().querySelector(s);return true;} catch {return false;}
    }
    // The Chromium service worker has no CSS object. Check the shape instead:
    // brackets and quotes must pair up, and an unquoted attribute value
    // can't hold a space.
    return selectorShape(s);
  }
  // Restrict procedural matching to simple CSS paths. A nested text
  // test always runs relative to the outer node, never its siblings.
  function textPath(s) {
    if(!validSelector(s) || s.length>220 || /[,\\]/.test(s)) return false;
    const stripped=s.replace(/\[[\w-]+(?:[*^$|~]?=(?:"[^"]*"|'[^']*'))?\]/g,'.attr');
    return /^[\w.# >~-]+$/.test(stripped) && !/^[>~]|[>~]$/.test(stripped) &&
      stripped.split(/\s*[>~]\s*|\s+/).every(p=>/^(?:[a-z][\w-]*)?(?:[.#][\w-]+)*$/i.test(p) && p);
  }
  function textTask(selector) {
    if(selector.length>420) return;
    const upward=selector.match(/:upward\(([1-3])\)$/);
    if(upward) selector=selector.slice(0,-upward[0].length);
    const nested=selector.endsWith('))') && selector.includes(':has(');
    const path=nested?selector.slice(0,-1):selector;
    const match=path.match(/^(.+):(?:contains|has-text|-abp-contains)\(([^()\\\x00-\x1f]{2,100})\)$/);
    if(!match) return;
    const [,prefix,text]=match;
    if(text!==text.trim()) return;
    const [base,relative,extra]=prefix.split(':has(');
    if(extra!==undefined || !textPath(base) || /^(?:body|html|head)(?:[.#\[][^ >]*)?$/i.test(base)) return;
    const task={base,text};
    if(text.includes('/')) {
      const literal=text.match(/^\/([^/]+)\/(i?)$/);
      if(!literal) return;
      const choices=literal[1].split('|');
      if(choices.length>6 || choices.some(s=>!/^(\^)?[\p{L}\p{N} #:_!,–-]{2,80}\$?$/u.test(s))) return;
      task.choices=choices.map(s=>({start:s.startsWith('^'),end:s.endsWith('$'),
        value:s.replace(/^\^|\$$/g,'')}));
      task.fold=!!literal[2];
    }
    if(upward) task.up=Number(upward[1]);
    if(!nested) {
      if(relative!==undefined || (!/[.#\[]/.test(base) && !/(?:^|[ >])h[1-6]$/i.test(base))) return;
    } else {
      if(!relative || !textPath(relative.replace(/^>\s*/,''))) return;
      task.relative=':scope '+relative;
    }
    return task;
  }
  function attributeTask(raw) {
    const m=raw.match(/^([^#]+)#(@?)%#\/\/scriptlet\(\s*(['"])remove-(class|attr)\3\s*,\s*(['"])([\w-]+)\5\s*,\s*(['"])([^\\\n]+)\7\s*\)$/);
    if(!m || m[8].includes(m[7])) return;
    const sites=scope(m[1],','),key=m[6],base=m[8];
    if(!sites?.yes.length || sites.yes.some(h=>!h.includes('.')) ||
       (base!=='body' && !validSelector(base))) return;
    if(m[4]==='attr' && !/^(?:style|data-[\w-]+|onclick|onload|placeholder)$/.test(key)) return;
    return {sites,kind:'#%#',selector:[m[4],key,base].join(':'),allow:!!m[2],
      task:{mutation:m[4],key,selector:base}};
  }
  // Only a fixed local operation is recognized. Reject other function names,
  // arguments and selectors rather than evaluating list-provided JavaScript.
  function pingTask(raw) {
    const match=raw.match(/^([^#]+)#(@?)%#\/\/scriptlet\(\s*(['"])remove-attr\3\s*,\s*(['"])ping\4\s*,\s*(['"])a\[ping\]\5\s*\)$/);
    if(!match) return;
    const sites=scope(match[1],',');
    if(!sites?.yes.length || !sites.yes.every(host=>host.includes('.'))) return;
    return {selector:'a[ping]',kind:'#%#',sites,allow:!!match[2],task:{removePing:true}};
  }
  const effects=new Map([
    ['display:none','hide'],['visibility:hidden','invisible'],
    ['background:none','clearBackground'],['background-image:none','clearImage'],
    ['padding-top:0','resetPadding'],['margin-top:0','resetMargin'],
    ['margin-bottom:0','clearBottom'],['padding-bottom:0','clearPaddingBottom'],
    ['padding:0','clearPadding'],['margin-top:auto','autoMargin'],
    ['height:0','zeroHeight'],['height:auto','autoHeight'],['height:1px','pixelHeight'],
    ['min-height:0','clearMinHeight'],['min-height:auto','autoMinHeight'],
    ['background:transparent','transparent']
  ]);
  function parse(raw) {
    // ||host^ is what most network filters look like.
    if(raw.startsWith('||') && raw.endsWith('^')) {
      const host=raw.slice(2,-1);
      if(host.includes('.') && validDomain(host)) return {host,stem:'',all:false,substitute:undefined,sites:null,targets:null,
        party:undefined,yes:empty,no:empty,start:true,end:false,matchCase:false,parts:separator,allow:false,priority:0,token:''};
    }
    const allow=raw.startsWith('@@');
    if(allow) raw=raw.slice(2);
    const at=raw.indexOf('#'), hash=at>=0;
    // site##.class and ##.class, more than half of all hiding filters.
    if(hash && !allow && raw.charCodeAt(at+1)===35 && !(at && '%?'.includes(raw[at-1]))) {
      const selector=raw.slice(at+2);
      if(selector.length<=640 && single.test(selector)) {
        const sites=at?scope(raw.slice(0,at),','):null;
        return sites===undefined?undefined:{selector,sites,kind:'##',allow};
      }
    }
    // site##+js(name, values): picks one of the functions in page-fixes.js. Only
    // for named sites. An exception can stand for every site.
    if(hash && raw.includes('+js(',at)) {
      const m=/^#(@?)#(\+js\(.*)$/.exec(raw.slice(at));
      if(allow || !m) return;
      const sites=at?scope(raw.slice(0,at),','):null, found=scriptlets.parse(m[2].trim(),{allow:!!m[1],valid:validSelector});
      if(!found || sites===undefined || !m[1] && !(sites?.yes.length && sites.yes.every(h=>h.includes('.')))) return;
      return {selector:found.id,sites,kind:'+js',allow:!!m[1],task:found};
    }
    if(hash && !allow && raw.includes('%#')) return pingTask(raw)||attributeTask(raw);
    const cosmetic=hash && raw.match(/^([^#]*?)(#@?[$?]?#)(.+)$/);
    if(hash && !allow && raw.includes('$?#')) {
      const removal=raw.match(/^([^#]+)#(@?)\$\?#([^{}]+)\{\s*remove\s*:\s*true\s*;?\s*\}$/);
      if(!removal) return;
      const sites=scope(removal[1],','),selector=removal[3].trim();
      if(!sites?.yes.length || !sites.yes.every(h=>h.includes('.')) || !validSelector(selector) ||
         /^(?:html|body|head)(?!\s+)|,|:root/i.test(selector) || !/[.#\[]|iframe/.test(selector)) return;
      return {sites,selector,kind:'#$?#',allow:!!removal[2],task:{remove:selector}};
    }
    if(cosmetic) {
      if(allow) return;
      const [,domains,operator,payload]=cosmetic;
      const sites=domains?scope(domains,','):null;
      if(sites===undefined) return;
      let selector=payload.trim();
      let kind=operator.replace('@','');
      if(kind!=='##' && !sites?.yes.length) return;
      // uBO's ##selector:style(declarations) means #$#selector { declarations }
      // and goes through the same checks. Only for named sites.
      if(kind==='##' && sites?.yes.length) {
        const styled=selector.match(/^(.+?):style\(([^()]+)\)$/);
        if(styled) {kind='#$#';selector=styled[1].trim()+' { '+styled[2]+' }';}
      }
      if(kind==='#$#') {

        const parts=selector.match(/^([^{}]+)\{([^{}]+)\}$/);
        if(!parts) return;
        const css=layout.parse(parts[2]);
        if(!css) return;
        const target=parts[1].trim();
        const root=/^(body|html)$/i.test(target);
        const effect=effects.get(css.slice(0,-'!important'.length).replace(/:0px$/,':0'));
        if(!effect) {
          if(!sites.yes.every(h=>h.includes('.'))) return;
          if(root && /(?:^|;)(?:height|padding):0/.test(css)) return;
          if(root ? !css.split(';').every(p=>/^(overflow|background|background-image|background-color|padding(-right|-top)?|margin(-right|-top)?|cursor|height):/.test(p)) :
             !validSelector(target)) return;
          return {selector:target,sites,kind:'#$#css:'+css,allow:operator.includes('@')};
        }
        // Exceptions apply to one operation, even when a selector is reused.
        kind='#$#'+effect;
        selector=target;
      } else if(sites?.yes.length && selector.endsWith(')')) {
        const task=textTask(selector);
        if(task) return {selector,sites,kind,allow:operator.includes('@'),task};
      }
      const pageReset=/^(?:body|html)$/i.test(selector) &&
        ['#$#clearBackground','#$#clearImage','#$#resetMargin','#$#resetPadding'].includes(kind);
      if(!pageReset && !validSelector(selector)) return;
      return {selector,sites,kind,allow:operator.includes('@')};
    }
    const closing=raw.startsWith('/')?raw.lastIndexOf('/'):-1;
    const regex=closing>0 && (closing===raw.length-1 || raw[closing+1]==='$');
    if(!regex && /#(?:@?[%$?]|@?\$[?]|@?\^)?#|#@#|[\\\s{}]/.test(raw)) return;
    const [source,options,...extra]=regex
      ? [raw.slice(0,closing+1),closing===raw.length-1?undefined:raw.slice(closing+2)]
      : raw.split('$');
    const pattern=source || '*';
    if(extra.length || !raw || options==='' || options?.includes('$')) return;
    let sites=null,targets=null,party,matchCase=false,important=false,denyallow=false;
    if(allow && ['generichide','specifichide','elemhide'].includes(options)) {
      const domain=pattern.match(/^\|\|([a-z0-9.-]+)\^$/i)?.[1].toLowerCase();
      if(!domain?.includes('.') || !validDomain(domain)) return;
      return {cosmeticException:domain,kind:options,allow};
    }
    const yes=[],no=[];
    let substitute,all=false;
    for(const opt of options?options.toLowerCase().split(','):[]) {
      const neg=opt.startsWith('~'),key=neg?opt.slice(1):opt;
      if(opt==='all' && !all) all=true;
      else if(opt.startsWith('redirect=') && !substitute && !allow && !regex) {
        substitute=substitutes.get(opt.slice(9));
        if(!substitute) return;
      } else if(resources.has(key)) (neg?no:yes).push(resources.get(key));
      else if(parties.has(key) && party===undefined) party=parties.get(key)!==neg;
      else if(opt==='match-case') matchCase=true;
      else if(opt==='important' && !important) important=true;
      else if(opt.startsWith('to=') && !targets) {
        targets=scope(opt.slice(3),'|');
        if(!targets) return;
      } else if(opt.startsWith('denyallow=') && !targets) {
        if(pattern.startsWith('|')) return;
        const exclusions=scope(opt.slice(10),'|');
        if(!exclusions || exclusions.no.length || exclusions.yes.some(d=>d.endsWith('.*'))) return;
        targets={yes:[],no:exclusions.yes};
        denyallow=true;
      } else if(!sites && /^(domain|from)=/.test(opt)) {
        sites=scope(opt.slice(opt.indexOf('=')+1),'|');
        if(!sites) return;
      } else return; // Unsupported modifiers must never broaden a rule.
    }
    if(all && (yes.length || no.length || regex || !source || pattern.replace(/[|^*]/g,'').length<4)) return;
    if(substitute && (all || yes.includes('main_frame') || yes.includes('popup'))) return;
    if(yes.some(t=>no.includes(t))) return;
    // Document rules have a separate opt-in navigation path. Never let
    // implicit matches, broad wildcards or negations opt a request in.
    const documentRule=yes.includes('main_frame');
    if(documentRule && (yes.length!==1 || no.length || regex || !source ||
       pattern.replace(/[|^*]/g,'').length<4)) return;
    // Only support denyallow rules scoped to explicit source sites.
    if(denyallow && !sites?.yes.length) return;
    if(!source && !sites?.yes.length && !targets?.yes.length) return;
    if(regex) {
      const compiled=syntax.pattern(source.slice(1,-1),matchCase);
      if(!compiled) return;
      return {sites,targets,party,yes,no,allow,compiled,matchCase,token:compiled.literal,
        priority:(important?2:0)+(allow?1:0)};
    }
    let mask=pattern,host='',stem='',start=false,end=false;
    // ||site.com*/file, ||name.*/path, ||ad*.site.com^ and ||name. alone: what
    // stands before the first * is where a label of the host starts, and *
    // stands for anything, dots, a port and folders included.
    const open=(mask.includes('*') || mask.endsWith('.')) && /^\|\|(?:([a-z\d][a-z\d.-]*)(?:\*|(?<=\.)$)|\*)/i.exec(mask);
    if(open) {
      stem=(open[1]||'').toLowerCase();mask=mask.slice(open[0].length);
      const rest=leadingHost(mask)?.toLowerCase()||'';
      // ||*.site.com^ can stand anywhere, so it has to name a site: never ||*.com^.
      if(stem?!validDomain(stem+'x'):!/[a-z][^.]*\./.test(rest)) return;
      // Page visits need a site that is spelled out after one open label.
      if((documentRule || all) && !(all && stem.endsWith('.') && /^\/../.test(mask)) &&
         (stem.includes('.') || !validDomain(rest.match(/^[a-z\d-]*\.(.+)$/)?.[1]||'-'))) return;
    } else if(mask.startsWith('||')) {
      const anchor=leadingHost(mask.slice(2))?.toLowerCase();
      if(!anchor?.includes('.') || anchor.includes('*')) return;
      mask=mask.slice(2+anchor.length);
      host=normalize(anchor);
      if(!host || (mask && !/^[^a-z\d.*_-]/i.test(mask))) return;
      start=true;
    } else if(mask.startsWith('|')) {start=true;mask=mask.slice(1);}
    if(mask.endsWith('|')) {end=true;mask=mask.slice(0,-1);}
    if(mask.includes('|') || mask.length>400 || (mask.match(/\*/g)||[]).length>8) return;
    if(mask.startsWith('*')) start=false;
    if(mask.endsWith('*')) end=false;
    if(!matchCase) mask=mask.toLowerCase();
    const parts=mask==='^'?separator:mask.split('*').filter(Boolean);
    const literal=longestLiteral(stem+'*'+(matchCase ? mask.toLowerCase() : mask));
    if(!host && literal.length<3 && !(pattern==='*' && (yes.length || sites?.yes.length || targets?.yes.length))) return;
    // Only fixed strings and single separators are matched within each segment.
    // '*' is handled without concatenating user input into regular expressions.
    return {host,stem,all,substitute,sites,targets,party,yes:yes.length?yes:empty,no:no.length?no:empty,
      start,end,matchCase,parts,allow,
      priority:(important?2:0)+(allow?1:0),token:host?'':literal};
  }
  // A text to search, and a copy in which ^ stands for every separator, plus
  // one at the end: ^ also matches the end of an address.
  const other=/[^a-z0-9_.%-]/gi;
  function searchable(ctx,kind,lower) {
    if(!kind) return {text:lower?ctx.lower:ctx.url};
    const tail=ctx.tail??=afterHost(ctx.url);
    return {text:(kind===4?ctx.host:'')+(lower?tail.toLowerCase():tail)};
  }
  // Letters, digits, _ . % and -: what ^ doesn't stand for.
  const nameCode=c=>c>=97 && c<=122 || c>=48 && c<=57 || c>=65 && c<=90 || c===45 || c===46 || c===95 || c===37;
  const plain=t=>t.plain??=t.text.replace(other,'^')+'^';
  // A piece of a pattern the same way, and where it asks for one certain
  // separator, such as / or ?.
  const pieces=new Map();
  function piece(part) {
    let p=pieces.get(part);
    if(p) return p;
    p={plain:part.replace(other,'^'),exact:[]};
    for(let i=0;i<part.length;i++) if(p.plain[i]==='^' && part[i]!=='^') p.exact.push(i);
    if(pieces.size>=20000) pieces.clear();
    pieces.set(part,p);
    return p;
  }
  // Where a piece ends in the text when it first stands at offset or after it,
  // or -1. start: only at offset. end: only where the text ends.
  function findPart(target,part,offset,start,end) {
    const {text}=target, length=part.length, stop=i=>Math.min(i+length,text.length);
    const sep=part.indexOf('^');
    if(sep<0) {
      if(end) return text.length-length>=offset && (!start || text.length-length===offset) && text.endsWith(part)?text.length:-1;
      if(start) return text.startsWith(part,offset)?offset+length:-1;
      const i=text.indexOf(part,offset);
      return i<0?-1:i+length;
    }
    // The usual kind: one ^ after some text.
    if(sep===length-1 && sep && !end) {
      const first=part.slice(0,sep);
      for(let i=start?offset:text.indexOf(first,offset);i>=0;i=text.indexOf(first,i+1)) {
        if((!start || text.startsWith(first,i)) && !nameCode(text.charCodeAt(i+sep))) return stop(i);
        if(start) break;
      }
      return -1;
    }
    const {plain:wanted,exact}=piece(part);
    const all=plain(target);
    const stands=i=>all.startsWith(wanted,i) && exact.every(n=>text[i+n]===part[n]);
    if(end) {
      // The last ^ may stand for the end itself.
      for(const i of [text.length-length,text.length-length+1])
        if(i>=offset && (!start || i===offset) && stands(i)) return text.length;
      return -1;
    }
    if(start) return stands(offset)?stop(offset):-1;
    for(let i=all.indexOf(wanted,offset);i>=0;i=all.indexOf(wanted,i+1))
      if(!exact.length || exact.every(n=>text[i+n]===part[n])) return stop(i);
    return -1;
  }
  const plainHost=r=>!r.all && !r.substitute && !r.end && !r.sites && !r.targets && !r.yes.length && !r.no.length &&
    (r.parts===separator || !r.parts.length);
  // A plain host match only depends on the suffix lookup and the party.
  // Share immutable decisions within each list, preserving list attribution.
  function indexHost(hosts,shared,r) {
    let value=r;
    if(plainHost(r)) {
      const key=r.priority+(r.party===undefined?0:r.party?4:8);
      value=shared[key] ??= Object.freeze({simple:true,name:r.name,priority:r.priority,
        party:r.party,allow:r.allow});
    }
    const existing=hosts.get(r.host);
    if(!existing) hosts.set(r.host,value);
    else if(Array.isArray(existing)) existing.push(value);
    else hosts.set(r.host,[existing,value]);
  }
  // Where a name first stands at the start of a label, or -1. What follows a *
  // may be anywhere after it, so a later place can't match more.
  function labelStart(host,name) {
    let i=host.indexOf(name);
    while(i>0 && host.charCodeAt(i-1)!==46) i=host.indexOf(name,i+1);
    return i;
  }
  // What follows the host name, as it was asked for: a port, the path, and a
  // lone ? or # that URL would drop. Browsers give addresses in standard form.
  function afterHost(url) {
    let at=url.indexOf('//')+2, end=at;
    for(;end<url.length;end++) {
      const c=url.charCodeAt(end);
      if(c===47 || c===63 || c===35) break;
      if(c===64) at=end+1;
    }
    const port=url.indexOf(':',at);
    const path=url[end]==='/'?url.slice(end):'/'+url.slice(end);
    return port<0 || port>=end?path:url.slice(port,end)+path;
  }
  // A request as matches() reads it. What several filters need is worked out
  // once, when the first one asks.
  const asked=({url,type,thirdParty},site,host)=>({site,host,url,lower:url.toLowerCase(),
    type:type==='beacon'?'ping':type,third:thirdParty,texts:[]});
  function matches(rule,ctx) {
    if(ctx.type==='main_frame' && !rule.all && (rule.simple || !rule.yes.includes('main_frame'))) return false;
    if(rule.simple) return ctx.type!=='popup' && (rule.party===undefined || rule.party===ctx.third);
    if(ctx.type==='popup' && !rule.all && !rule.yes.includes('popup')) return false;
    if(rule.party!==undefined && rule.party!==ctx.third) return false;
    if((rule.yes.length && !rule.yes.includes(ctx.type)) || rule.no.includes(ctx.type)) return false;
    if(rule.sites && !applies(ctx.sites??=namesOf(ctx.site),rule.sites) ||
       rule.targets && !applies(ctx.hosts??=namesOf(ctx.host),rule.targets)) return false;
    if(rule.compiled) return ctx.lower.includes(rule.compiled.literal) && rule.compiled.test(ctx.url);
    if(rule.host && !rule.parts.length) return !rule.end;
    // Canonical HTTP and WS URLs always have a separator after the hostname.
    if(rule.host && !rule.end && rule.parts.length===1 && rule.parts[0]==='^') return true;
    let from=0;
    if(rule.stem) {
      from=labelStart(ctx.host,rule.stem);
      if(from<0) return false;
      from+=rule.stem.length;
    }
    // The whole address, what follows the host, or the host and what follows.
    const kind=rule.stem?4:rule.host?2:0;
    const target=ctx.texts[rule.matchCase?kind:kind+1]??=searchable(ctx,kind,!rule.matchCase);
    let offset=from;
    for(let i=0;i<rule.parts.length;i++) {
      offset=findPart(target,rule.parts[i],offset,i===0 && rule.start,i===rule.parts.length-1 && rule.end);
      if(offset===-1) return false;
    }
    return true;
  }
  // Whether one parsed filter matches a request from asked(), without an index.
  // Slow for a whole list, enough for the few filters that explain.js picks.
  const fits=(rule,ctx)=>(!rule.host || (ctx.hosts??=namesOf(ctx.host)).includes(rule.host)) && matches(rule,ctx);
  function add(map,key,rule) {
    const bucket=map.get(key);
    if(bucket) bucket.push(rule); else map.set(key,[rule]);
  }
  // Every matching URL must contain every trigram of this literal. Choose
  // a small bucket and steer clear of common scheme, path and suffix tokens.
  // Pack three ASCII bytes without creating a substring for each URL offset.
  // Non-ASCII trigrams remain strings and cannot collide with numeric keys.
  function trigram(s,i) {
    const a=s.charCodeAt(i),b=s.charCodeAt(i+1),c=s.charCodeAt(i+2);
    return (a|b|c)>127 ? s.slice(i,i+3) : (a<<16)|(b<<8)|c;
  }
  const common=new Set('htt ttp tps ps: p:/ s:/ :// //w /ww www ww. .co com .or org .ne net .js /ad ads /im ima age .pn png .jp jpg .cs css /as ass set'.split(' ').map(s=>trigram(s,0)));
  function tokenFor(literal,tokens) {
    if(literal.length<3) return '';
    let best='',score=Infinity;
    for(let i=0;i+2<literal.length;i++) {
      const key=trigram(literal,i);
      const cost=(tokens.get(key)?.length||0)+(common.has(key)?1000:0);
      if(cost<score) {best=key;score=cost;}
      if(!score) break;
    }
    return best;
  }
  // ---------- Limits ----------
  // How many filters one list may have of each kind that costs time on every
  // page or request. Behind each: the most any of the 26 lists in Settings had
  // in December 2026, and all of them together.
  // Every list is counted on its own, by its own lines in order. So a list never
  // costs another one a filter, and it loses the same ones wherever it is
  // compiled: with other lists, alone, in the worker or as a waking worker's
  // few lines ($popup and $all are counted apart for that).
  const most={
    weak:300,        // looked at for nearly every address (35, 118)
    same:2000,       // looked up by the same host or three letters (235, 363)
    everywhere:{count:1500,bare:1500,has:30,sibling:20,heavy:5}, // (274, 429, 2, 7, 1; 495, 2053, 3, 30, 1)
    site:{count:1000,bare:300,has:200,sibling:25,heavy:8},       // (174, 81, 70, 8, 5; 277, 120, 72, 11, 6)
    scripts:40       // scriptlets for one site (20, 25), see scripts() too
  };
  const popups=/[$,](?:popup|all)\b/;
  const forPopups=(r,line)=>(r.all || r.yes.includes('popup')) && popups.test(line);
  // What a selector asks of the browser. bare: the element it hides needs no
  // class or ID, so every element is tried. has: more for a longer path in
  // :has(). sibling: ~ looks at every element before. heavy: ~ together with
  // :has() or a position, which can take a millisecond for each element.
  const attribute=/\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]/g, bareOnly=Object.freeze({bare:1,has:0,sibling:0,heavy:0});
  const isSpace=c=>c===32 || c>8 && c<14 || c>159 && /\s/.test(String.fromCharCode(c));
  const joins=c=>c===62 || c===126 || c===43;
  function demands(s) {
    let depth=0, inside=-1, steps=0, escaped=-1, named=false, bare=false, has=false, sibling=false;
    for(let i=0;i<s.length;i++) {
      const c=s.charCodeAt(i);
      if(c===92) {escaped=++i;continue;}
      if(c===91) {
        // [attribute="value"] can hold anything.
        for(let quote=0;++i<s.length;) {
          const v=s.charCodeAt(i);
          if(v===92) i++;
          else if(quote) {if(v===quote) quote=0;}
          else if(v===34 || v===39) quote=v;
          else if(v===93) break;
        }
        continue;
      }
      if(c===126) sibling=true;
      if(c===40) {
        if(escaped<i-4 && s.startsWith(':has',i-4)) {has=true;if(inside<0) inside=depth;}
        depth++;
      } else if(c===41) {if(--depth===inside) inside=-1;}
      else if(inside>=0) {
        // One step for each >, ~ or +, and for a space between two names.
        if(joins(c)) steps++;
        else if(c===32) {
          const a=s.charCodeAt(i-1), b=s.charCodeAt(i+1);
          if(!(isSpace(a) || joins(a) || a===44 || a===40 || isSpace(b) || joins(b) || b===44 || b===41)) steps++;
        }
      } else if(!depth) {
        if(c===46 || c===35) named=true;
        else if(c===44) {bare||=!named;named=false;}
        else if(joins(c) || isSpace(c)) named=false;
      }
    }
    bare||=!named;
    if(!has && !sibling) return bare?bareOnly:undefined;
    return {bare:bare?1:0,has:has?1+Math.floor(steps/4):0,sibling:sibling?1:0,
      heavy:sibling && (has || /:(?:nth|only|last|first)-/.test(s.replace(/\\./g,'x').replace(attribute,'[]')))?1:0};
  }
  const noSite=[''];
  // Says for each filter of one list, in order, whether it still fits.
  function limiter() {
    const network=new Map(), selectors=new Map(), costs=new Map();
    function counted(map,key,max) {
      const n=map.get(key)||0;
      if(n>=max) return false;
      map.set(key,n+1);
      return true;
    }
    function request(r,line) {
      if(r.compiled) return true;
      const kind=(forPopups(r,line)?2:0)+(r.allow?1:0);
      if(!network.has(kind)) network.set(kind,new Map());
      const map=network.get(kind);
      if(r.host) return plainHost(r) || counted(map,r.host,most.same);
      let best='', least=Infinity;
      for(let i=0;i+2<r.token.length && least;i++) {
        const key=trigram(r.token,i);
        if(common.has(key)) continue;
        const n=map.get(key)||0;
        if(n<least) {best=key;least=n;}
      }
      return best===''?counted(map,'',most.weak):counted(map,best,most.same);
    }
    function hiding(r) {
      // An exception adds nothing to a page.
      if(r.allow) return true;
      if(r.kind==='+js') {
        const keys=r.sites.yes.map(name=>'+js'+name);
        return keys.every(k=>(selectors.get(k)||0)<most.scripts) && keys.every(k=>counted(selectors,k,most.scripts));
      }
      const names=r.sites?.yes.length?r.sites.yes:noSite, cost=r.task?undefined:demands(r.selector);
      const counts=!!r.sites || r.kind!=='##', max=names===noSite?most.everywhere:most.site;
      // Nearly every filter is like this one.
      if(!cost && names.length===1) return !counts || counted(selectors,names[0],max.count);
      if(counts) for(const name of names) if(selectors.get(name)>=max.count) return false;
      if(cost) {
        for(const name of names) {
          const n=costs.get(name);
          if(n && (cost.bare && n.bare>=max.bare || cost.has && n.has+cost.has>max.has || cost.sibling && n.sibling>=max.sibling ||
            cost.heavy && n.heavy>=max.heavy)) return false;
        }
        for(const name of names) {
          const n=costs.get(name);
          if(n) for(const k in cost) n[k]+=cost[k];
          else costs.set(name,{...cost});
        }
      }
      if(counts) for(const name of names) selectors.set(name,(selectors.get(name)||0)+1);
      return true;
    }
    return (r,line)=>r.cosmeticException?true:r.selector?hiding(r):request(r,line);
  }
  // Without some of its exceptions a list could block what its author wanted
  // to load. When they don't all fit, its blocking filters of that kind are
  // left out too: 1 for requests, 2 for pop-ups, 3 for both.
  const server=/@@\|\|[a-z0-9.-]+[\^/]/iy;
  function exposed(body) {
    // Nearly every list has too few to be over a limit.
    let named=0, open=0;
    for(let i=body.indexOf('@@');i>=0 && named<=most.same && open<=most.weak;i=body.indexOf('@@',i+2)) {
      server.lastIndex=i;
      if(server.test(body)) named++; else open++;
    }
    if(named<=most.same && open<=most.weak) return 0;
    const takes=limiter();
    let kinds=0;
    eachLine(body,(s,eligible)=>{
      const r=eligible && s.startsWith('@@') && parse(s);
      if(r && !takes(r,s)) kinds|=forPopups(r,s)?2:1;
    });
    return kinds;
  }
  // Calls use(line, eligible, inactive, unknown) for each line that isn't a comment.
  function eachLine(body,use) {
    const branches=syntax.branches();
    for(let start=0;start<body.length;) {
      const end=body.indexOf('\n',start);
      const s=body.slice(start,end<0?body.length:end).trim();
      start=end<0?body.length:end+1;
      const c=s.charCodeAt(0);
      if(c===33 && s[1]==='#') branches.directive(s);
      // Empty lines, comments, [headers] and "# " comments.
      if(!s || c===33 || c===91 || c===35 && s[1]===' ') continue;
      // A long domain list may precede a normal-sized cosmetic payload.
      const hash=s.length>1200 && s.length<=8192 ? s.indexOf('#') : -1;
      const bounded=s.length<=1200 || (hash>0 && s.length-hash<=1200 && s.slice(0,hash).includes(','));
      use(s,branches.active && bounded,!branches.active,branches.unknown);
    }
    branches.finish();
  }
  // Never reinterpret unsupported syntax or cosmetic selector text as a directive.
  function cancellation(line) {
    if(!line.includes('badfilter') || line.includes('#')) return;
    const split=line.lastIndexOf('$');
    if(split<0) return;
    const pattern=line.slice(0,split),options=line.slice(split+1);
    const modifiers=options.split(',');
    const index=modifiers.indexOf('badfilter');
    if(index<0) return;
    modifiers.splice(index,1);
    const target=pattern+(modifiers.length?'$'+modifiers.join(','):'');
    const rule=parse(target);
    if(rule) return {target,rule};
  }
  // Preserve the exception marker, pattern, modifier order and other values.
  // Only the positive domain list can differ between directive and target.
  function domainKey(line,rule) {
    if(!rule.sites?.yes.length || rule.sites.no.length || !line.includes('domain=')) return;
    const offset=line.lastIndexOf('$');
    const options=line.slice(offset);
    const key=options.replace(/([$,]domain=)[^,]+/,'$1');
    if(key!==options) return line.slice(0,offset)+key;
  }
  function cancellations(lists) {
    const exact=new Set(),partial=new Map(),directives=new Set();
    for(const body of lists) {
      if(!body.includes('badfilter')) continue;
      const take=(s,eligible)=>{
        const entry=eligible && cancellation(s);
        if(!entry) return;
        directives.add(s);
        exact.add(entry.target);
        const key=domainKey(entry.target,entry.rule);
        if(!key) return;
        if(!partial.has(key)) partial.set(key,new Set());
        const domains=partial.get(key);
        for(const site of entry.rule.sites.yes) domains.add(site);
      };
      // Only conditions make a line depend on those before it.
      if(body.includes('!#')) {eachLine(body,take);continue;}
      for(let at=body.indexOf('badfilter');at>=0;) {
        const end=body.indexOf('\n',at), stop=end<0?body.length:end;
        eachLine(body.slice(body.lastIndexOf('\n',at)+1,stop),take);
        at=body.indexOf('badfilter',stop);
      }
    }
    function disabled(line,rule) {
      if(exact.size && exact.has(line)) return true;
      if(!partial.size || !rule.sites || rule.selector) return false;
      const removed=partial.get(domainKey(line,rule));
      if(!removed) return false;
      const all=rule.sites.yes.length;
      rule.sites.yes=rule.sites.yes.filter(site=>!removed.has(site));
      if(rule.sites.yes.length<all) rule.trimmed=true;
      return rule.sites.yes.length===0;
    }
    return {directives,disabled};
  }
  // onRule, when given, receives each network rule that is in use, after
  // duplicates and cancellations: the list name, the line and the parsed rule.
  // The Chromium build turns these into declarativeNetRequest rules.
  // onKeep receives every rule that is in use, element hiding included.
  function build(lists,onSkip,onRule,onKeep) {
    let totalLines=0;
    for(const body of Object.values(lists)) {
      if(body) totalLines++;
      for(let i=body.indexOf('\n');i!==-1;i=body.indexOf('\n',i+1)) {
        if(i+1<body.length && ++totalLines>1000000) throw Error('Too many filter lines');
      }
      if(totalLines>1000000) throw Error('Too many filter lines');
    }
    const genericExceptions=new Set(),specificExceptions=new Set();
    const protectedList=name=>name==='Personal' || name==='Georgian';
    const personal=cancellations([lists.Personal || '']);
    const external=cancellations(Object.keys(lists).filter(n=>!protectedList(n)).map(n=>lists[n]));
    let regexCount=0;
    const hosts=new Map(),tokens=new Map(),cosmetics=new Map(),seen=new Map(),stats={};
    for(const [name,body] of Object.entries(lists)) {
      const local=protectedList(name),shared=[],takes=limiter(),without=exposed(body);
      const count=stats[name]={network:0,cosmetic:0,duplicates:0,conflicts:0,
        directives:0,disabled:0,inactive:0,unknown:0,documents:0,networkSkipped:0,skipped:0,examples:[]};
      eachLine(body,(s,eligible,inactive,unknown)=>{
        if(inactive) count.inactive++;
        if(unknown) count.unknown++;
        if(eligible && (personal.directives.has(s) || external.directives.has(s))) {
          count.directives++;
          return;
        }
        let r=eligible && parse(s);
        // A list added by link can come from anyone, so it names no functions.
        // Catalog lists the person turned on may still run the packaged ones,
        // which cookie-notice lists need.
        if(r && r.kind==='+js' && !r.allow && /^Link\d/.test(name)) r=undefined;
        if(!r) {
          count.skipped++;
          // Audit the network subset independently. Unknown conditions and
          // length failures remain in scope. Exclude only clearly marked
          // cosmetic, HTML and scriptlet operators.
          if((!inactive || unknown) && !/#@?[$?%]?\??#|#@?\^#|\$\$/.test(s)) count.networkSkipped++;
          onSkip?.(name,s,eligible);
          if((!inactive || unknown) && count.examples.length<3) count.examples.push(s.slice(0,110));
          return;
        }
        const fits=takes(r,s) && !(without && !r.selector && !r.cosmeticException && !r.allow && without&(forPopups(r,s)?2:1));
        if(personal.disabled(s,r) || (!local && external.disabled(s,r))) {
          count.disabled++;
          return;
        }
        if(!fits) {
          count.skipped++;
          count.limited=(count.limited||0)+1;
          onSkip?.(name,s,eligible);
          if(count.examples.length<3) count.examples.push(s.slice(0,110));
          return;
        }
        // Exceptions share a key with the rule they cancel: '#@' becomes '#'
        // at the first '#', and a leading '@@' is dropped.
        let key=s;
        if(r.selector) {
          const at=s.indexOf('#');
          if(at>=0 && s.charCodeAt(at+1)===64) key=s.slice(0,at)+'#'+s.slice(at+2);
        } else if(s.charCodeAt(0)===64 && s.charCodeAt(1)===64) key=s.slice(2);
        const bit=r.allow?2:1, previous=seen.get(key)||0;
        if(previous&bit) {count.duplicates++;return;}
        if(previous) count.conflicts++;
        seen.set(key,previous|bit);
        r.name=name;
        onKeep?.(name,s,r);
        if(r.cosmeticException) {
          count.cosmetic++;
          if(r.kind!=='specifichide') genericExceptions.add(r.cosmeticException);
          if(r.kind!=='generichide') specificExceptions.add(r.cosmeticException);
        } else if(r.selector) {
          count.cosmetic++;
          for(const h of r.sites?.yes.length?r.sites.yes:noSite) add(cosmetics,h,r);
        } else {
          if(r.compiled && ++regexCount>256) throw Error('Too many regular expression filters');
          count.network++;
          r.line=s;
          if(r.all || r.yes.includes('main_frame')) count.documents++;
          onRule?.(name,s,r);
          if(r.host) indexHost(hosts,shared,r);
          else {
            r.token=tokenFor(r.token,tokens);
            add(tokens,r.token,r);
          }
        }
      });
    }
    // A plain ## rule without sites hides the same elements everywhere. Keep
    // those in one frozen list, so every page gets an identical stylesheet
    // built once. Exceptions without sites remove a selector here; site
    // exceptions are applied per page.
    const generic=[],everywhere=new Set();
    if(cosmetics.has('')) {
      const hide=new Set(),rest=[];
      for(const r of cosmetics.get('')) {
        if(r.kind==='##' && !r.sites && !r.task) {
          (r.allow?everywhere:hide).add(r.selector);
          if(!r.allow) continue;
        }
        rest.push(r);
      }
      for(const s of hide) if(!everywhere.has(s)) generic.push(s);
      cosmetics.set('',rest);
    }
    Object.freeze(generic);
    return {hosts,tokens,cosmetics,generic,everywhere,genericExceptions,specificExceptions,
      stats,lines:totalLines,regexes:regexCount};
  }
  const compile=(lists,onSkip,onRule)=>view([build(lists,onSkip,onRule)]);

  // One index over one or more compiled parts, looked up in the order a
  // single compile of all their lists would use: same results, same ties.
  function view(parts) {
    const network=parts.filter(p=>p.hosts.size || p.tokens.size);
    const tokened=network.filter(p=>p.tokens.size);
    const generic=parts.length===1?parts[0].generic:joinGeneric(parts);
    function match(d,site,host) {
      if(!network.length) return null;
      const ctx=asked(d,site,host);
      let result=null;
      const consider=rule=>{
        if((result && result.priority>=rule.priority) || !matches(rule,ctx)) return false;
        result=rule;
        return rule.priority===3;
      };
      const check=rules=>{
        if(!Array.isArray(rules)) return consider(rules);
        for(const rule of rules) if(consider(rule)) return true;
        return false;
      };
      for(let start=0;start<host.length;) {
        const name=host.slice(start);
        for(const p of network) {
          const bucket=p.hosts.get(name);
          if(bucket && check(bucket)) return result;
        }
        const dot=host.indexOf('.',start);
        if(dot===-1) break;
        start=dot+1;
      }
      if(!tokened.length) return result;
      for(const p of tokened) {
        const fallback=p.tokens.get('');
        if(fallback && check(fallback)) return result;
      }
      let first,used;
      for(let i=0;i+2<ctx.lower.length;i++) {
        const k=trigram(ctx.lower,i);
        let seen=false;
        for(const p of tokened) {
          const bucket=p.tokens.get(k);
          if(!bucket) continue;
          if(!seen) {
            seen=true;
            if(first===undefined) first=k;
            else {
              if(k===first) break;
              used ??= new Set();
              if(used.has(k)) break;
              used.add(k);
            }
          }
          if(check(bucket)) return result;
        }
      }
      return result;
    }
    function styles(site) {
      const hide=new Set(),show=new Set();
      const names=namesOf(site), domains=[...names];
      const skipGeneric=domains.some(domain=>parts.some(p=>p.genericExceptions.has(domain)));
      const skipSpecific=domains.some(domain=>parts.some(p=>p.specificExceptions.has(domain)));
      if(!skipGeneric) domains.unshift('');
      const extra=new Map(),tasks=new Map(),except=new Set();
      for(const domain of domains) for(const p of parts) {
        for(const r of p.cosmetics.get(domain)||[]) {
          // Keep scoped exceptions even when site-specific hiding is off.
          if(r.kind==='+js' || (domain && skipSpecific && !r.allow) || !applies(names,r.sites)) continue;
          if(r.task) {
            const key=r.kind+r.selector;
            if(r.allow) except.add(key);
            else tasks.set(key,r.task);
          } else if(r.kind==='##') (r.allow?show:hide).add(r.selector);
          else {
            if(!extra.has(r.kind)) extra.set(r.kind,{hide:new Set(),show:new Set()});
            const group=extra.get(r.kind);
            (r.allow?group.show:group.hide).add(r.selector);
          }
        }
      }
      for(const s of show) hide.delete(s);
      const adjustments=[];
      for(const [kind,group] of extra) {
        const selectors=[...group.hide].filter(s=>!group.show.has(s));
        if(!selectors.length) continue;
        if(kind==='#?#' || kind==='#$#hide') {
          for(const s of selectors) hide.add(s);
        } else adjustments.push({effect:kind.slice(3),selectors});
      }
      const result={hide:[...hide],show:[...show],generic:skipGeneric?Object.freeze([]):generic};
      if(adjustments.length) result.adjustments=adjustments;
      if(skipGeneric) result.skipGeneric=true;
      for(const key of except) tasks.delete(key);
      const more=scripts(site)?.tasks||[];
      if(tasks.size || more.length) result.tasks=[...tasks.values(),...more].slice(0,24);
      return result;
    }
    // The scriptlets for a site, by where they run, or null. $elemhide and the
    // like are about hiding and leave them alone; #@#+js() turns them off.
    function scripts(site) {
      let found, except, names;
      const take=bucket=>{
        for(const r of bucket||[]) if(r.kind==='+js' && applies(names,r.sites)) {
          if(r.allow) (except??=new Set()).add(r.selector);
          else (found??=new Map()).set(r.selector,r.task);
        }
      };
      names=namesOf(site);
      for(const name of names) for(const p of parts) take(p.cosmetics.get(name));
      if(!found) return null;
      for(const p of parts) take(p.cosmetics.get(''));
      if(except?.has('+js()')) return null;
      for(const id of except||[]) found.delete(id);
      const out={site:[],page:[],tasks:[]};
      for(const {world,job,task} of [...found.values()].slice(0,60)) if(task) out.tasks.push(task); else out[world].push(job);
      return found.size?out:null;
    }
    return {match,styles,scripts,stats:Object.assign({},...parts.map(p=>p.stats)),parts};
  }
  // Selectors that hide on every site, from all parts, in order and once
  // each. An exception without sites in one part removes them from the others.
  function joinGeneric(parts) {
    const adding=parts.filter(p=>p.generic.length), shown=parts.filter(p=>p.everywhere.size);
    // Usually only the prepared lists have any. Pages then share one stylesheet.
    if(adding.length<2 && !shown.some(p=>p!==adding[0])) return adding[0]?.generic||Object.freeze([]);
    const all=new Set(adding.flatMap(p=>p.generic));
    for(const p of shown) for(const s of p.everywhere) all.delete(s);
    return Object.freeze([...all]);
  }
  // Puts one index in front of another, as if their lists had been compiled
  // together, and refuses what a joint compile would refuse.
  function join(...indexes) {
    const parts=indexes.flatMap(i=>i.parts);
    if(parts.reduce((n,p)=>n+p.lines,0)>1000000) throw Error('Too many filter lines');
    if(parts.reduce((n,p)=>n+p.regexes,0)>256) throw Error('Too many regular expression filters');
    return view(parts);
  }

  // ---------- Prepared lists ----------
  // A compiled index as text, made when lists change and read back when
  // Fari Guard starts. It keeps the original filter lines and where each one
  // is looked up; a line is parsed again the first time something asks for
  // it. Reading 90,000 filters back this way takes a few milliseconds.
  const FORMAT=3;
  // Lookup keys hold no spaces. '' (any site, any address) is written as '*'.
  const keyText=k=>k===''?'*':typeof k==='number'?String(k):'"'+k;
  const textKey=(t,numeric)=>t==='*'?'':t[0]==='"'?t.slice(1):numeric?Number(t):t;
  function prepare(lists) {
    const lines=[],names=[],trimmed={},numbers=new Map(),kept=new Map();
    const part=build(lists,undefined,undefined,(name,s,r)=>{kept.set(r,s);});
    const simple=[],codes=new Map();
    const code=r=>{
      if(!r.simple) return numbers.get(r);
      if(!codes.has(r)) {codes.set(r,-1-simple.length);simple.push([r.name,r.priority,r.party===undefined?null:r.party,[]]);}
      return codes.get(r);
    };
    // Which rules have to be looked up, numbered in list order.
    const wanted=new Set();
    for(const map of [part.hosts,part.tokens,part.cosmetics])
      for(const bucket of map.values()) for(const r of Array.isArray(bucket)?bucket:[bucket]) if(!r.simple) wanted.add(r);
    for(const [r,s] of kept) {
      if(!wanted.has(r)) continue;
      if(names.at(-1)?.[0]!==r.name) names.push([r.name,lines.length]);
      if(r.trimmed) trimmed[lines.length]=r.sites.yes;
      numbers.set(r,lines.length);lines.push(s);
    }
    const table=map=>{
      const keys=[],values=[];
      for(const [key,bucket] of map) {
        const list=Array.isArray(bucket)?bucket:[bucket];
        if(!list.length) continue;
        if(list.length===1 && list[0].simple && map===part.hosts) {simple[-1-code(list[0])][3].push(key);continue;}
        keys.push(keyText(key));values.push(list.map(code).join());
      }
      return [keys.join(' '),values.join(' ')];
    };
    const data={format:FORMAT,hosts:table(part.hosts),tokens:table(part.tokens),
      cosmetics:table(part.cosmetics)};
    return JSON.stringify({...data,simple:simple.map(([name,priority,party,hosts])=>[name,priority,party,hosts.join(' ')]),
      names,trimmed,lines:lines.join('\n'),generic:part.generic.join('\n'),everywhere:[...part.everywhere],
      genericExceptions:[...part.genericExceptions],specificExceptions:[...part.specificExceptions],
      stats:part.stats,counted:[part.lines,part.regexes]});
  }
  function load(text) {
    const d=typeof text==='string'?JSON.parse(text):text;
    if(d?.format!==FORMAT) throw Error('Prepared lists in another format');
    const lines=d.lines?d.lines.split('\n'):[],made=new Array(lines.length);
    const simple=d.simple.map(([name,priority,party])=>Object.freeze({simple:true,name,priority,
      party:party===null?undefined:party,allow:priority%2===1}));
    function rule(n) {
      if(n<0) return simple[-1-n];
      if(made[n]===undefined) {
        const r=parse(lines[n]);
        if(r) {
          let i=d.names.length-1;
          while(d.names[i][1]>n) i--;
          r.name=d.names[i][0];r.line=lines[n];
          if(Object.hasOwn(d.trimmed,n)) r.sites.yes=d.trimmed[n];
        }
        made[n]=r||null;
      }
      return made[n];
    }
    // Buckets stay text until something looks them up.
    function table([keys,values],numeric) {
      const map=new Map();
      if(keys) {
        const v=values.split(' ');
        keys.split(' ').forEach((k,i)=>{map.set(textKey(k,numeric),v[i]);});
      }
      return map;
    }
    const lazy=map=>({size:map.size,get(key) {
      let bucket=map.get(key);
      if(typeof bucket==='string') {
        bucket=bucket.split(',').map(n=>rule(Number(n))).filter(Boolean);
        map.set(key,bucket);
      }
      return bucket;
    },keys:()=>map.keys()});
    const hosts=table(d.hosts);
    d.simple.forEach((s,i)=>{if(s[3]) for(const h of s[3].split(' ')) hosts.set(h,simple[i]);});
    return view([{hosts:lazy(hosts),tokens:lazy(table(d.tokens,true)),
      cosmetics:lazy(table(d.cosmetics)),generic:Object.freeze(d.generic?d.generic.split('\n'):[]),
      everywhere:new Set(d.everywhere),genericExceptions:new Set(d.genericExceptions),
      specificExceptions:new Set(d.specificExceptions),stats:d.stats,lines:d.counted[0],regexes:d.counted[1]}]);
  }
  return {compile,join,prepare,load,parse,asked,fits,substitutes};
})();
if(typeof module!=='undefined') module.exports=Filters;
