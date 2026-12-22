/* Fari Guard • GPL-3.0 • Independent parser for a bounded subset of text filters. */
'use strict';
const Filters = (() => {
  const layout=typeof module==='undefined'?FariLayout:require('./layout.js');
  const syntax=typeof module==='undefined'?FilterSyntax:require('./syntax.js');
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
  const within=(h,base)=>{
    if(base.charCodeAt(base.length-1)===42) {
      if(!h.includes(base.slice(0,-1))) return false;
      h=syntax.entity(h);
    }
    return h===base || h.endsWith('.'+base);
  };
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
  const applies=(site,scope)=>!scope || ((!scope.yes.length || scope.yes.some(d=>within(site,d))) &&
    !scope.no.some(d=>within(site,d)));
  function scope(raw,sep) {
    const yes=[],no=[];
    for(const v of raw.toLowerCase().split(sep)) {
      const neg=v.startsWith('~'),s=normalize(neg?v.slice(1):v);
      if(!s) return;
      (neg?no:yes).push(s);
    }
    return {yes,no};
  }
  // Only native selectors enter the stylesheet. Text checks and ping removal
  // are separate, fixed local operations.
  function selectorShape(s) {
    const open=[];let quote='';
    for(let i=0;i<s.length;i++) {
      const c=s[i];
      if(c==='\\') {i++;continue;}
      if(quote) {if(c===quote) quote='';continue;}
      if(c==='"' || c==="'") {if(!open.length) return false;quote=c;continue;}
      if(c==='[' || c==='(') open.push(c);
      else if(c===']' || c===')') {if(open.pop()!==(c===']'?'[':'(')) return false;}
    }
    if(quote || open.length) return false;
    return !/\[\s*[\w-]+\s*[*^$|~]?=\s*[^\s"'\]]+\s+(?![is]\s*\])[^\]]/i.test(s);
  }
  function validSelector(s) {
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
    const allow=raw.startsWith('@@');
    if(allow) raw=raw.slice(2);
    if(!allow && raw.includes('%#')) return pingTask(raw)||attributeTask(raw);
    const cosmetic=raw.match(/^([^#]*?)(#@?[$?]?#)(.+)$/);
    if(!allow && raw.includes('$?#')) {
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
    let mask=pattern,host='',stem='',start=false,end=false,wildcard,glob;
    // ||site.com*/file: * right after a host stands for anything, a port and
    // folders included, and for more of the host name too.
    const open=/^\|\|([a-z\d][a-z\d.-]*)\*/i.exec(mask), name=open?.[1].toLowerCase();
    if(open && name.includes('.') && validDomain(name) && !leadingHost(mask.slice(open[0].length))?.includes('.')) {
      if(documentRule || all) return;
      stem=name;mask=mask.slice(open[0].length);
    } else if(mask.startsWith('||')) {
      const anchor=leadingHost(mask.slice(2))?.toLowerCase();
      if(!anchor || !anchor.includes('.') || anchor.includes('**')) return;
      mask=mask.slice(2+anchor.length);
      host=normalize(anchor);
      // More complex DNS masks use a required literal for indexing. Match
      // each label independently against the parsed hostname only.
      if(!host && !documentRule && !all &&
         (/^[a-z0-9.-]+\*\.[*]$/.test(anchor) || anchor.indexOf('*')>anchor.indexOf('.') ||
          (anchor.endsWith('.') && anchor.length>=6) || anchor.endsWith('*'))) {
        const entity=anchor.endsWith('.*'),prefix=anchor.endsWith('.');
        const stem=(entity?anchor.slice(0,-2):prefix?anchor.slice(0,-1):anchor);
        const labels=stem.split('.');
        const literal=stem.split('*').sort((a,b)=>b.length-a.length)[0];
        if(!syntax.ready || literal.length<3 || !/[a-z]/.test(literal) ||
           !validDomain(stem.replaceAll('*','x')) || (entity && !mask.startsWith('/')) ||
           (stem.endsWith('*') && !entity && !mask.startsWith('/')) ||
           labels.some(l=>l.split('*').length>2)) return;
        glob={entity,prefix,literal,labels:labels.map(l=>l.split('*'))};
        host=anchor;
      }
      if(host?.endsWith('.*') && (documentRule || !mask.startsWith('/') || mask.length<3)) return;
      if(!host && anchor.includes('*')) {
        const dot=anchor.indexOf('.');
        host=anchor.slice(dot+1);
        const label=anchor.slice(0,dot);
        if(label.split('*').length!==2 || !validDomain(label.replaceAll('*','x'))) return;
        const [prefix,suffix]=label.split('*');
        if(!host.includes('.') && prefix.length+suffix.length<3) return;
        wildcard={prefix,suffix};
      }
      if(!host || (wildcard && !validDomain(host))) return;
      if(mask && !/^[^a-z\d.*_-]/i.test(mask)) return;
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
    return {host,stem,wildcard,glob,all,substitute,sites,targets,party,yes:yes.length?yes:empty,no:no.length?no:empty,
      start,end,matchCase,parts,allow,
      priority:(important?2:0)+(allow?1:0),token:glob?glob.literal:host?'':literal};
  }
  function findPart(url,part,offset,start,end) {
    const sep=part.indexOf('^');
    if(sep===-1) {
      const i=end ? url.length-part.length : url.indexOf(part,offset);
      return i>=offset && (!start || i===offset) && (!end || url.endsWith(part)) ? i+part.length : -1;
    }
    const prefix=part.slice(0,sep);
    for(let i=offset;i<=url.length;i++) {
      if(prefix) {
        i=url.indexOf(prefix,i);
        if(i===-1 || (start && i!==offset)) return -1;
      }
      let j=0,k=i;
      for(;j<part.length;j++) {
        if(part[j]==='^') {
          if(k===url.length && j===part.length-1) continue;
          if(k===url.length || /[a-z0-9_.%-]/i.test(url[k])) break;
        } else if(url[k]!==part[j]) break;
        k++;
      }
      if(j===part.length && (!end || k===url.length)) return k;
      if(start) break;
    }
    return -1;
  }
  // A plain host match only depends on the suffix lookup and the party.
  // Share immutable decisions within each list, preserving list attribution.
  function indexHost(hosts,shared,r) {
    let value=r;
    if(!r.all && !r.substitute && !r.wildcard && !r.end && !r.sites && !r.targets && !r.yes.length && !r.no.length &&
       (r.parts===separator || !r.parts.length)) {
      const key=r.priority+(r.party===undefined?0:r.party?4:8);
      value=shared[key] ??= Object.freeze({simple:true,name:r.name,priority:r.priority,
        party:r.party,allow:r.allow});
    }
    const existing=hosts.get(r.host);
    if(!existing) hosts.set(r.host,value);
    else if(Array.isArray(existing)) existing.push(value);
    else hosts.set(r.host,[existing,value]);
  }
  function globMatches(glob,host) {
    const name=glob.entity?syntax.entity(host).slice(0,-2):host;
    if(!name) return false;
    const labels=name.split('.'),n=glob.labels.length;
    const end=labels.length-n-(glob.prefix?1:0);
    for(let i=glob.prefix?0:end;i>=0 && i<=end;i++) {
      if(glob.labels.every(([left,right],j)=>{
        const label=labels[i+j];
        return right===undefined ? label===left :
          label.length>=left.length+right.length && label.startsWith(left) && label.endsWith(right);
      })) return true;
    }
    return false;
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
  function matches(rule,ctx) {
    if(ctx.type==='main_frame' && !rule.all && (rule.simple || !rule.yes.includes('main_frame'))) return false;
    if(rule.simple) return ctx.type!=='popup' && (rule.party===undefined || rule.party===ctx.third);
    if(ctx.type==='popup' && !rule.all && !rule.yes.includes('popup')) return false;
    if(rule.party!==undefined && rule.party!==ctx.third) return false;
    if((rule.yes.length && !rule.yes.includes(ctx.type)) || rule.no.includes(ctx.type)) return false;
    if(!applies(ctx.site,rule.sites) || !applies(ctx.host,rule.targets)) return false;
    if(rule.compiled) return ctx.lower.includes(rule.compiled.literal) && rule.compiled.test(ctx.url);
    if(rule.glob && !globMatches(rule.glob,ctx.host)) return false;
    if(rule.wildcard) {
      // Match a single DNS label immediately before the fixed suffix.
      const end=ctx.host.length-rule.host.length-1;
      if(end<=0) return false;
      const label=ctx.host.slice(ctx.host.lastIndexOf('.',end-1)+1,end);
      const {prefix,suffix}=rule.wildcard;
      if(!label || label.length<prefix.length+suffix.length ||
         !label.startsWith(prefix) || !label.endsWith(suffix)) return false;
    }
    if(rule.host && !rule.parts.length) return !rule.end;
    // Canonical HTTP and WS URLs always have a separator after the hostname.
    if(rule.host && !rule.end && rule.parts.length===1 && rule.parts[0]==='^') return true;
    let from=0;
    if(rule.stem) {
      from=labelStart(ctx.host,rule.stem);
      if(from<0) return false;
      from+=rule.stem.length;
    }
    if((rule.host || rule.stem) && ctx.tail===undefined) {
      ctx.tail=afterHost(ctx.url);
      ctx.tailLower=ctx.tail.toLowerCase();
    }
    const tail=rule.matchCase?ctx.tail:ctx.tailLower;
    const url=rule.stem?ctx.host.slice(from)+tail:rule.host?tail:rule.matchCase?ctx.url:ctx.lower;
    let offset=0;
    for(let i=0;i<rule.parts.length;i++) {
      offset=findPart(url,rule.parts[i],offset,i===0 && rule.start,i===rule.parts.length-1 && rule.end);
      if(offset===-1) return false;
    }
    return true;
  }
  // Whether one parsed filter matches a request, without an index. Slow for a
  // whole list, enough for the few filters that explain.js picks.
  function fits(rule,d,site,host) {
    if(rule.host && !rule.glob && !within(host,rule.host)) return false;
    return matches(rule,{site,host,type:d.type==='beacon'?'ping':d.type,third:d.thirdParty,url:d.url,lower:d.url.toLowerCase()});
  }
  function add(map,key,rule) {
    if(!map.has(key)) map.set(key,[]);
    map.get(key).push(rule);
  }
  function* suffixes(host) {
    while(host) {
      yield host;
      const i=host.indexOf('.');
      if(i<0) break;
      host=host.slice(i+1);
    }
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
  function* linesOf(body) {
    const branches=syntax.branches();
    for(let start=0;start<body.length;) {
      const end=body.indexOf('\n',start);
      const s=body.slice(start,end<0?body.length:end).trim();
      start=end<0?body.length:end+1;
      if(s.startsWith('!#')) branches.directive(s);
      if(!s || s.startsWith('!') || s.startsWith('[') || s.startsWith('# ')) continue;
      // A long domain list may precede a normal-sized cosmetic payload.
      const hash=s.length>1200 && s.length<=8192 ? s.indexOf('#') : -1;
      const bounded=s.length<=1200 || (hash>0 && s.length-hash<=1200 && s.slice(0,hash).includes(','));
      yield {s,eligible:branches.active && bounded,inactive:!branches.active,unknown:branches.unknown};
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
      for(const {s,eligible} of linesOf(body)) {
        if(!eligible) continue;
        const entry=cancellation(s);
        if(!entry) continue;
        directives.add(s);
        exact.add(entry.target);
        const key=domainKey(entry.target,entry.rule);
        if(!key) continue;
        if(!partial.has(key)) partial.set(key,new Set());
        const domains=partial.get(key);
        for(const site of entry.rule.sites.yes) domains.add(site);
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
  // A two-byte prefix can rule out entity work. A positive hit must
  // still pass the full public suffix and exact entity checks.
  function prefixKey(name,start) {
    return ((name.charCodeAt(start)&127)<<7) | (name.charCodeAt(start+1)&127);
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
    const entities=new Map();
    let entityPrefixes;
    for(const [name,body] of Object.entries(lists)) {
      const local=protectedList(name),shared=[];
      const count=stats[name]={network:0,cosmetic:0,duplicates:0,conflicts:0,
        directives:0,disabled:0,inactive:0,unknown:0,documents:0,networkSkipped:0,skipped:0,examples:[]};
      for(const {s,eligible,inactive,unknown} of linesOf(body)) {
        if(inactive) count.inactive++;
        if(unknown) count.unknown++;
        if(eligible && (personal.directives.has(s) || external.directives.has(s))) {
          count.directives++;
          continue;
        }
        const r=eligible && parse(s);
        if(!r) {
          count.skipped++;
          // Audit the network subset independently. Unknown conditions and
          // length failures remain in scope. Exclude only clearly marked
          // cosmetic, HTML and scriptlet operators.
          if((!inactive || unknown) && !/#@?[$?%]?\??#|#@?\^#|\$\$/.test(s)) count.networkSkipped++;
          onSkip?.(name,s,eligible);
          if((!inactive || unknown) && count.examples.length<3) count.examples.push(s.slice(0,110));
          continue;
        }
        if(personal.disabled(s,r) || (!local && external.disabled(s,r))) {
          count.disabled++;
          continue;
        }
        // Exceptions share a key with the rule they cancel: '#@' becomes '#'
        // at the first '#', and a leading '@@' is dropped.
        let key=s;
        if(r.selector) {
          const at=s.indexOf('#');
          if(at>=0 && s.charCodeAt(at+1)===64) key=s.slice(0,at)+'#'+s.slice(at+2);
        } else if(s.charCodeAt(0)===64 && s.charCodeAt(1)===64) key=s.slice(2);
        const bit=r.allow?2:1, previous=seen.get(key)||0;
        if(previous&bit) {count.duplicates++;continue;}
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
          for(const h of r.sites?.yes.length?r.sites.yes:['']) add(cosmetics,h,r);
        } else {
          if(r.compiled && ++regexCount>256) throw Error('Too many regular expression filters');
          count.network++;
          r.line=s;
          if(r.all || r.yes.includes('main_frame')) count.documents++;
          onRule?.(name,s,r);
          if(r.glob) add(tokens,tokenFor(r.token,tokens),r);
          else if(r.host?.endsWith('.*')) {
            entityPrefixes ??= new Uint8Array(16384);
            const label=r.host.lastIndexOf('.',r.host.length-3)+1;
            entityPrefixes[prefixKey(r.host,label)]=1;
            indexHost(entities,shared,r);
          } else if(r.host) indexHost(hosts,shared,r);
          else {
            r.token=tokenFor(r.token,tokens);
            add(tokens,r.token,r);
          }
        }
      }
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
    return {hosts,entities,entityPrefixes,tokens,cosmetics,generic,everywhere,genericExceptions,specificExceptions,
      stats,lines:totalLines,regexes:regexCount};
  }
  const compile=(lists,onSkip,onRule)=>view([build(lists,onSkip,onRule)]);

  // One index over one or more compiled parts, looked up in the order a
  // single compile of all their lists would use: same results, same ties.
  function view(parts) {
    const network=parts.filter(p=>p.hosts.size || p.tokens.size || p.entities.size);
    const tokened=network.filter(p=>p.tokens.size), named=network.filter(p=>p.entities.size);
    const generic=parts.length===1?parts[0].generic:joinGeneric(parts);
    function match(d,site,host) {
      if(!network.length) return null;
      const url=d.url;
      const ctx={site,host,type:d.type==='beacon'?'ping':d.type,third:d.thirdParty,url,lower:url.toLowerCase()};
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
      let candidate=false;
      for(let start=0;start<host.length;) {
        const name=host.slice(start);
        for(const p of network) {
          const bucket=p.hosts.get(name);
          if(bucket && check(bucket)) return result;
        }
        for(const p of named) if(p.entityPrefixes[prefixKey(host,start)]) candidate=true;
        const dot=host.indexOf('.',start);
        if(dot===-1) break;
        start=dot+1;
      }
      if(candidate) {
        for(const key of suffixes(syntax.entity(host))) for(const p of named) {
          const bucket=p.entities.get(key);
          if(bucket && check(bucket)) return result;
        }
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
      const domains=[...suffixes(site)];
      const skipGeneric=domains.some(domain=>parts.some(p=>p.genericExceptions.has(domain)));
      const skipSpecific=domains.some(domain=>parts.some(p=>p.specificExceptions.has(domain)));
      domains.push(...suffixes(syntax.entity(site)));
      if(!skipGeneric) domains.unshift('');
      const extra=new Map(),tasks=new Map(),except=new Set();
      for(const domain of domains) for(const p of parts) {
        for(const r of p.cosmetics.get(domain)||[]) {
          // Keep scoped exceptions even when site-specific hiding is off.
          if((domain && skipSpecific && !r.allow) || !applies(site,r.sites)) continue;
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
      if(tasks.size) result.tasks=[...tasks.values()].slice(0,24);
      return result;
    }
    return {match,styles,stats:Object.assign({},...parts.map(p=>p.stats)),parts};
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
  const FORMAT=1;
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
    for(const map of [part.hosts,part.entities,part.tokens,part.cosmetics])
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
    const data={format:FORMAT,hosts:table(part.hosts),entities:table(part.entities),tokens:table(part.tokens),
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
    const hosts=table(d.hosts),entities=table(d.entities);
    d.simple.forEach((s,i)=>{if(s[3]) for(const h of s[3].split(' ')) hosts.set(h,simple[i]);});
    let entityPrefixes;
    if(entities.size) {
      entityPrefixes=new Uint8Array(16384);
      for(const host of entities.keys()) entityPrefixes[prefixKey(host,host.lastIndexOf('.',host.length-3)+1)]=1;
    }
    return view([{hosts:lazy(hosts),entities:lazy(entities),entityPrefixes,tokens:lazy(table(d.tokens,true)),
      cosmetics:lazy(table(d.cosmetics)),generic:Object.freeze(d.generic?d.generic.split('\n'):[]),
      everywhere:new Set(d.everywhere),genericExceptions:new Set(d.genericExceptions),
      specificExceptions:new Set(d.specificExceptions),stats:d.stats,lines:d.counted[0],regexes:d.counted[1]}]);
  }
  return {compile,join,prepare,load,parse,fits,substitutes};
})();
if(typeof module!=='undefined') module.exports=Filters;
