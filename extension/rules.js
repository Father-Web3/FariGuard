/* Fari Guard • GPL-3.0 • Independent parser for a bounded subset of text filters. */
'use strict';
const Filters = (() => {
  const empty=Object.freeze([]),separator=Object.freeze(['^']);
  const resources=new Map(Object.entries({
    script:'script', image:'image', stylesheet:'stylesheet', object:'object',
    subdocument:'sub_frame', frame:'sub_frame', xhr:'xmlhttprequest',
    xmlhttprequest:'xmlhttprequest', media:'media', font:'font',
    websocket:'websocket', ping:'ping', other:'other', popup:'popup'
  }));
  const parties=new Map([['third-party',true],['3p',true],['first-party',false],['1p',false]]);
  const validDomain=s=>s.length<=253 && s.split('.').every(v=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(v));
  const within=(h,base)=>h===base || h.endsWith('.'+base);
  const applies=(site,scope)=>!scope || ((!scope.yes.length || scope.yes.some(d=>within(site,d))) &&
    !scope.no.some(d=>within(site,d)));
  function scope(raw,sep) {
    const yes=[],no=[];
    for(const v of raw.toLowerCase().split(sep)) {
      const neg=v.startsWith('~'),s=neg?v.slice(1):v;
      if(!validDomain(s)) return;
      (neg?no:yes).push(s);
    }
    return {yes,no};
  }
  // Selectors can only hide elements. No rule-provided CSS declarations, scriptlets,
  // external URLs, procedural filters or ABP extended pseudo-selectors are evaluated.
  function validSelector(s) {
    if(!s || s.length>320 || /[{};@\\\x00-\x1f]|\/\*|\*\/|\+js\(|:style\(|:has-text\(|:matches-|:-abp-|:xpath\(|:contains\(|:remove\(|url\(/i.test(s)) return false;
    if(!/^[.#[:a-zA-Z_*]/.test(s) || /^(?:\*|body|html|:root)$/i.test(s)) return false;
    if(typeof CSS!=='undefined') return CSS.supports('selector('+s+')');
    return true;
  }
  function parse(raw) {
    const allow=raw.startsWith('@@');
    if(allow) raw=raw.slice(2);
    const cosmetic=raw.match(/^([^#]*?)(#@#|##)(.+)$/);
    if(cosmetic) {
      if(allow) return;
      const selector=cosmetic[3].trim();
      const sites=cosmetic[1]?scope(cosmetic[1],','):null;
      if(!validSelector(selector) || sites===undefined) return;
      return {selector,sites,allow:cosmetic[2]==='#@#'};
    }
    if(/#(?:@?[%$?]|@?\$[?]|@?\^)?#|#@#|[\\\s{}]/.test(raw)) return;
    const [source,options,...extra]=raw.split('$');
    const pattern=source || '*';
    if(extra.length || !raw || options==='' || /^\/.*\/$/.test(pattern)) return;
    let sites=null,targets=null,party,matchCase=false,important=false;
    if(allow && options==='generichide') {
      const domain=pattern.match(/^\|\|([a-z0-9.-]+)\^$/i)?.[1].toLowerCase();
      if(!domain?.includes('.') || !validDomain(domain)) return;
      return {genericException:domain,allow};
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
      } else if(!sites && /^(domain|from)=/.test(opt)) {
        sites=scope(opt.slice(opt.indexOf('=')+1),'|');
        if(!sites) return;
      } else return; // Unsupported modifiers must never broaden a rule.
    }
    if(yes.some(t=>no.includes(t))) return;
    if(!source && !sites?.yes.length && !targets?.yes.length) return;
    let mask=pattern,host='',start=false,end=false,wildcard;
    if(mask.startsWith('||')) {
      const anchor=mask.slice(2).match(/^[a-z0-9.*-]+/i)?.[0].toLowerCase();
      if(!anchor?.includes('.')) return;
      mask=mask.slice(2+anchor.length);
      host=anchor;
      if(anchor.includes('*')) {
        const dot=anchor.indexOf('.');
        host=anchor.slice(dot+1);
        const label=anchor.slice(0,dot);
        if(!validDomain(label.replace('*','x')) || !label.includes('*')) return;
        const [prefix,suffix]=label.split('*');
        if(!host.includes('.') && prefix.length+suffix.length<3) return;
        wildcard={prefix,suffix};
      }
      if(!validDomain(host)) return;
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
  function matches(rule,ctx) {
    if(ctx.type==='popup' && !rule.yes.includes('popup')) return false;
    if(rule.party!==undefined && rule.party!==ctx.third) return false;
    if((rule.yes.length && !rule.yes.includes(ctx.type)) || rule.no.includes(ctx.type)) return false;
    if(!applies(ctx.site,rule.sites) || !applies(ctx.host,rule.targets)) return false;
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
  const common=new Set('htt ttp tps ps: p:/ s:/ :// //w /ww www ww. .co com .or org .ne net .js /ad ads /im ima age .pn png .jp jpg .cs css /as ass set'.split(' '));
  function tokenFor(literal,tokens) {
    if(literal.length<3) return '';
    let best='',score=Infinity;
    for(let i=0;i+2<literal.length;i++) {
      const key=literal.slice(i,i+3);
      const cost=(tokens.get(key)?.length||0)+(common.has(key)?1000:0);
      if(cost<score) {best=key;score=cost;}
      if(!score) break;
    }
    return best;
  }
  function* linesOf(body) {
    let conditional=0;
    for(let start=0;start<body.length;) {
      const end=body.indexOf('\n',start);
      const s=body.slice(start,end<0?body.length:end).trim();
      start=end<0?body.length:end+1;
      if(/^!#if\b/.test(s)) conditional++;
      if(/^!#endif\b/.test(s)) conditional=Math.max(0,conditional-1);
      if(!s || s.startsWith('!') || s.startsWith('[') || s.startsWith('# ')) continue;
      yield {s,eligible:!conditional && s.length<=1200};
    }
  }
  // Only exact textual cancellations. Never reinterpret unsupported syntax
  // (including an embedded $badfilter in a cosmetic selector) as a directive.
  function cancellation(line) {
    if(!line.includes('badfilter') || line.includes('#')) return;
    const [pattern,options,...rest]=line.split('$');
    if(rest.length || !options) return;
    const modifiers=options.split(',');
    const index=modifiers.indexOf('badfilter');
    if(index<0) return;
    modifiers.splice(index,1);
    const target=pattern+(modifiers.length?'$'+modifiers.join(','):'');
    if(parse(target)) return target;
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
    const genericExceptions=new Set(),personal=new Set(),external=new Set();
    for(const [name,body] of Object.entries(lists)) {
      if(!body.includes('badfilter')) continue;
      for(const {s,eligible} of linesOf(body)) {
        const target=eligible && cancellation(s);
        if(target) (name==='Personal'?personal:external).add(target);
      }
    }
    const hosts=new Map(),tokens=new Map(),cosmetics=new Map(),seen=new Map(),stats={};
    for(const [name,body] of Object.entries(lists)) {
      const count=stats[name]={network:0,cosmetic:0,duplicates:0,conflicts:0,
        directives:0,disabled:0,skipped:0,examples:[]};
      for(const {s,eligible} of linesOf(body)) {
        if(eligible && cancellation(s)) {count.directives++;continue;}
        if(eligible && (personal.has(s) || (name!=='Personal' && name!=='Georgian' && external.has(s)))) {
          count.disabled++;
          continue;
        }
        const r=eligible && parse(s);
        if(!r) {
          count.skipped++;
          onSkip?.(name,s,eligible);
          if(count.examples.length<3) count.examples.push(s.slice(0,110));
          continue;
        }
        const key=r.selector?s.replace('#@#','##'):s.replace(/^@@/,'');
        const bit=r.allow?2:1, previous=seen.get(key)||0;
        if(previous&bit) {count.duplicates++;continue;}
        if(previous) count.conflicts++;
        seen.set(key,previous|bit);
        r.name=name;
        if(r.genericException) {
          count.cosmetic++;
          genericExceptions.add(r.genericException);
        } else if(r.selector) {
          count.cosmetic++;
          for(const h of r.sites?.yes.length?r.sites.yes:['']) add(cosmetics,h,r);
        } else {
          count.network++;
          if(r.host) add(hosts,r.host,r);
          else {
            r.token=tokenFor(r.token,tokens);
            add(tokens,r.token,r);
          }
        }
      }
    }
    function match(d,site,host) {
      if(!hosts.size && !tokens.size) return null;
      const url=d.url;
      const ctx={site,host,type:d.type==='beacon'?'ping':d.type,third:d.thirdParty,url,lower:url.toLowerCase()};
      let result=null;
      const check=rules=>{
        if(!rules) return false;
        for(const rule of rules) {
          if(!matches(rule,ctx)) continue;
          if(!result || rule.priority>result.priority) result=rule;
          if(result.priority===3) return true;
        }
        return false;
      };
      for(const h of suffixes(host)) {
        const bucket=hosts.get(h);
        if(!bucket) continue;
        if(check(bucket)) return result;
      }
      if(!tokens.size || check(tokens.get(''))) return result;
      const used=new Set();
      for(let i=0;i+2<ctx.lower.length;i++) {
        const k=ctx.lower.slice(i,i+3);
        if(!tokens.has(k) || used.has(k)) continue;
        used.add(k);
        if(check(tokens.get(k))) break;
      }
      return result;
    }
    function styles(site) {
      const hide=new Set(),show=new Set();
      const domains=[...suffixes(site)];
      const skipGeneric=domains.some(domain=>genericExceptions.has(domain));
      if(!skipGeneric) domains.unshift('');
      for(const domain of domains) {
        for(const r of cosmetics.get(domain)||[]) {
          if(applies(site,r.sites)) (r.allow?show:hide).add(r.selector);
        }
      }
      for(const s of show) hide.delete(s);
      const result={hide:[...hide],show:[...show]};
      if(skipGeneric) result.skipGeneric=true;
      return result;
    }
    return {match,styles,stats};
  }
  return {compile,parse};
})();
if(typeof module!=='undefined') module.exports=Filters;
