/* Fari Guard • GPL-3.0 • Independent parser for a bounded subset of text filters. */
'use strict';
const Filters = (() => {
  const syntax=typeof module==='undefined'?FilterSyntax:require('./syntax.js');
  const empty=Object.freeze([]),separator=Object.freeze(['^']);
  const resources=new Map(Object.entries({
    script:'script', image:'image', stylesheet:'stylesheet', object:'object',
    subdocument:'sub_frame', frame:'sub_frame', xhr:'xmlhttprequest',
    xmlhttprequest:'xmlhttprequest', media:'media', font:'font',
    websocket:'websocket', ping:'ping', other:'other', popup:'popup', document:'main_frame', doc:'main_frame'
  }));
  const parties=new Map([['third-party',true],['3p',true],['first-party',false],['1p',false]]);
  const validDomain=s=>s.length<=253 && s.split('.').every(v=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(v));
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
  function validSelector(s) {
    if(!s || s.length>320 || /[{}\x00-\x1f]|\/\*|\*\/|\+js\(|:style\(|:has-text\(|:matches-|:-abp-|:xpath\(|:contains\(|:remove\(/i.test(s)) return false;
    // Style attribute values frequently contain semicolons. Outside quoted
    // attribute values they must never enter a generated stylesheet.
    // Only escaped punctuation and leading decimal digits in class/ID
    // names. Hex escapes for structural characters remain unsupported.
    if(s.includes('\\') && /\\(?![:.\[\]\/!%&])/.test(s.replace(/[.#]\\3[0-9] /g,'.x'))) return false;
    const unquoted=/[;@]|url\(/i.test(s) ? s.replace(/\[\s*[\w-]+\s*[*^$|~]?=\s*(?:"[^"]*"|'[^']*')\s*[is]?\s*\]/gi,'[]') : s;
    if(/[;@]|url\(/i.test(unquoted) || !/^[.#[:a-zA-Z_*]/.test(s) ||
       /(?:^|,)\s*(?:\*|body|html|:root)\s*(?:,|$)/i.test(unquoted)) return false;
    if(/\[-(?:ext|abp)-/i.test(s)) return false;
    if(typeof CSS!=='undefined') return CSS.supports('selector('+s+')');
    return true;
  }
  // Restrict procedural matching to simple CSS paths. A nested text
  // test always runs relative to the outer node, never its siblings.
  function textPath(s) {
    if(!validSelector(s) || s.length>200 || /[,():+\\]/.test(s)) return false;
    const pieces=s.split(/\s*>\s*|\s+/);
    return pieces.length<=6 && pieces.every(p=>p.length<=90 &&
      /^(?:[a-z][\w-]*)?(?:[.#][\w-]+|\[[\w-]+(?:[*^$|~]?=(?:"[^"]*"|'[^']*'))?\]){0,4}$/i.test(p) && p.length);
  }
  function textTask(selector) {
    if(selector.length>320) return;
    const nested=selector.endsWith('))') && selector.includes(':has(');
    const path=nested?selector.slice(0,-1):selector;
    const match=path.match(/^(.+):(?:contains|has-text|-abp-contains)\(([^()\\/\x00-\x1f]{2,80})\)$/);
    if(!match) return;
    const [,prefix,text]=match;
    if(text!==text.trim()) return;
    const [base,relative,extra]=prefix.split(':has(');
    if(extra!==undefined || !textPath(base) || /^(?:body|html)(?:[.#\[][^ >]*)?$/i.test(base)) return;
    if(!nested) {
      if(relative!==undefined || !/[.#\[]/.test(base)) return;
      return {base,text};
    }
    if(!relative || !textPath(relative.replace(/^>\s*/,'')) || !/[.#\[]/.test(prefix)) return;
    return {base,text,relative:':scope '+relative};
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
    if(!allow && raw.includes('%#')) return pingTask(raw);
    const cosmetic=raw.match(/^([^#]*?)(#@?[$?]?#)(.+)$/);
    if(cosmetic) {
      if(allow) return;
      const [,domains,operator,payload]=cosmetic;
      const sites=domains?scope(domains,','):null;
      if(sites===undefined) return;
      let selector=payload.trim();
      let kind=operator.replace('@','');
      if(kind!=='##' && !sites?.yes.length) return;
      if(kind==='#$#') {
        const declaration=selector.match(/^([^{}]+)\{\s*([a-z-]+)\s*:\s*([a-z0-9]+)\s*!\s*important\s*;?\s*\}$/i);
        if(!declaration) return;
        const property=declaration[2].toLowerCase();
        const value=declaration[3].toLowerCase().replace(/^0px$/,'0');
        const effect=effects.get(property+':'+value);
        if(!effect) return;
        // Exceptions apply to one operation, even when a selector is reused.
        kind='#$#'+effect;
        selector=declaration[1].trim();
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
    for(const opt of options?options.toLowerCase().split(','):[]) {
      const neg=opt.startsWith('~'),key=neg?opt.slice(1):opt;
      if(resources.has(key)) (neg?no:yes).push(resources.get(key));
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
      return {sites,targets,party,yes,no,allow,compiled,token:compiled.literal,
        priority:(important?2:0)+(allow?1:0)};
    }
    let mask=pattern,host='',start=false,end=false,wildcard;
    if(mask.startsWith('||')) {
      const anchor=mask.slice(2).match(/^[\p{L}\p{M}\p{N}.*-]+/u)?.[0].toLowerCase();
      if(!anchor?.includes('.')) return;
      mask=mask.slice(2+anchor.length);
      host=normalize(anchor);
      if(host?.endsWith('.*') && (documentRule || !mask.startsWith('/') || mask.length<3)) return;
      if(!host && anchor.includes('*')) {
        const dot=anchor.indexOf('.');
        host=anchor.slice(dot+1);
        const label=anchor.slice(0,dot);
        if(!validDomain(label.replace('*','x')) || !label.includes('*')) return;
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
    const literal=mask.toLowerCase().split(/[*^]/).sort((a,b)=>b.length-a.length)[0];
    if(!host && literal.length<3 && !(pattern==='*' && (yes.length || sites?.yes.length || targets?.yes.length))) return;
    // Only fixed strings and single separators are matched within each segment.
    // '*' is handled without concatenating user input into regular expressions.
    return {host,wildcard,sites,targets,party,yes:yes.length?yes:empty,no:no.length?no:empty,
      start,end,matchCase,parts,allow,
      priority:(important?2:0)+(allow?1:0),token:host?'':literal};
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
    if(!r.wildcard && !r.end && !r.sites && !r.targets && !r.yes.length && !r.no.length &&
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
  function matches(rule,ctx) {
    if(ctx.type==='main_frame' && (rule.simple || !rule.yes.includes('main_frame'))) return false;
    if(rule.simple) return ctx.type!=='popup' && (rule.party===undefined || rule.party===ctx.third);
    if(ctx.type==='popup' && !rule.yes.includes('popup')) return false;
    if(rule.party!==undefined && rule.party!==ctx.third) return false;
    if((rule.yes.length && !rule.yes.includes(ctx.type)) || rule.no.includes(ctx.type)) return false;
    if(!applies(ctx.site,rule.sites) || !applies(ctx.host,rule.targets)) return false;
    if(rule.compiled) return ctx.lower.includes(rule.compiled.literal) && rule.compiled.test(ctx.url);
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
    if(rule.host && ctx.tail===undefined) {
      const u=new URL(ctx.url);
      ctx.tail=(u.port?':'+u.port:'')+u.pathname+u.search;
      ctx.tailLower=ctx.tail.toLowerCase();
    }
    const url=rule.host?(rule.matchCase?ctx.tail:ctx.tailLower):(rule.matchCase?ctx.url:ctx.lower);
    let offset=0;
    for(let i=0;i<rule.parts.length;i++) {
      offset=findPart(url,rule.parts[i],offset,i===0 && rule.start,i===rule.parts.length-1 && rule.end);
      if(offset===-1) return false;
    }
    return true;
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
      yield {s,eligible:branches.active && s.length<=1200,inactive:!branches.active,unknown:branches.unknown};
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
      rule.sites.yes=rule.sites.yes.filter(site=>!removed.has(site));
      return rule.sites.yes.length===0;
    }
    return {directives,disabled};
  }
  // A two-byte prefix can rule out entity work. A positive hit must
  // still pass the full public suffix and exact entity checks.
  function prefixKey(name,start) {
    return ((name.charCodeAt(start)&127)<<7) | (name.charCodeAt(start+1)&127);
  }
  function compile(lists,onSkip) {
    let totalLines=0;
    for(const body of Object.values(lists)) {
      if(body) totalLines++;
      for(let i=body.indexOf('\n');i!==-1;i=body.indexOf('\n',i+1)) {
        if(i+1<body.length && ++totalLines>400000) throw Error('Too many filter lines');
      }
      if(totalLines>400000) throw Error('Too many filter lines');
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
        const key=r.selector?s.replace(/^([^#]*)#@/,'$1#'):s.replace(/^@@/,'');
        const bit=r.allow?2:1, previous=seen.get(key)||0;
        if(previous&bit) {count.duplicates++;continue;}
        if(previous) count.conflicts++;
        seen.set(key,previous|bit);
        r.name=name;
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
          if(r.yes.includes('main_frame')) count.documents++;
          if(r.host?.endsWith('.*')) {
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
    function match(d,site,host) {
      if(!hosts.size && !tokens.size && !entities.size) return null;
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
        const bucket=hosts.get(host.slice(start));
        if(bucket && check(bucket)) return result;
        if(entityPrefixes && entityPrefixes[prefixKey(host,start)]) candidate=true;
        const dot=host.indexOf('.',start);
        if(dot===-1) break;
        start=dot+1;
      }
      if(candidate) {
        for(const key of suffixes(syntax.entity(host))) {
          const bucket=entities.get(key);
          if(bucket && check(bucket)) return result;
        }
      }
      if(!tokens.size) return result;
      const fallback=tokens.get('');
      if(fallback && check(fallback)) return result;
      let first,used;
      for(let i=0;i+2<ctx.lower.length;i++) {
        const k=trigram(ctx.lower,i);
        const bucket=tokens.get(k);
        if(!bucket) continue;
        if(first===undefined) first=k;
        else {
          if(k===first) continue;
          used ??= new Set();
          if(used.has(k)) continue;
          used.add(k);
        }
        if(check(bucket)) break;
      }
      return result;
    }
    function styles(site) {
      const hide=new Set(),show=new Set();
      const domains=[...suffixes(site)];
      const skipGeneric=domains.some(domain=>genericExceptions.has(domain));
      const skipSpecific=domains.some(domain=>specificExceptions.has(domain));
      domains.push(...suffixes(syntax.entity(site)));
      if(!skipGeneric) domains.unshift('');
      const extra=new Map(),tasks=new Map(),except=new Set();
      for(const domain of domains) {
        for(const r of cosmetics.get(domain)||[]) {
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
      const result={hide:[...hide],show:[...show]};
      if(adjustments.length) result.adjustments=adjustments;
      if(skipGeneric) result.skipGeneric=true;
      for(const key of except) tasks.delete(key);
      if(tasks.size) result.tasks=[...tasks.values()].slice(0,24);
      return result;
    }
    return {match,styles,stats};
  }
  return {compile,parse};
})();
if(typeof module!=='undefined') module.exports=Filters;
