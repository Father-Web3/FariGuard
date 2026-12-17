/* Fari Guard • GPL-3.0 • Independent parser for a bounded subset of text filters. */
'use strict';
const Filters = (() => {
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
    const [pattern,options,...extra]=raw.split('$');
    if(extra.length || !pattern || options==='' || /^\/.*\/$/.test(pattern)) return;
    let sites=null,party,matchCase=false;
    const yes=[],no=[];
    for(const opt of options?options.toLowerCase().split(','):[]) {
      const neg=opt.startsWith('~'),key=neg?opt.slice(1):opt;
      if(resources.has(key)) (neg?no:yes).push(resources.get(key));
      else if(parties.has(key) && party===undefined) party=parties.get(key)!==neg;
      else if(opt==='match-case') matchCase=true;
      else if(!sites && /^(domain|from)=/.test(opt)) {
        sites=scope(opt.slice(opt.indexOf('=')+1),'|');
        if(!sites) return;
      } else return; // Unsupported modifiers must never broaden a rule.
    }
    if(yes.some(t=>no.includes(t))) return;
    let mask=pattern,host='',start=false,end=false;
    if(mask.startsWith('||')) {
      const m=mask.slice(2).match(/^([a-z0-9.-]+)(?=[^a-z0-9.-]|$)/i);
      if(!m || !validDomain(m[1].toLowerCase()) || !m[1].includes('.')) return;
      host=m[1].toLowerCase();mask=mask.slice(2+host.length);
      if(mask && !/^[^a-z\d.*_-]/i.test(mask)) return;
      start=true;
    } else if(mask.startsWith('|')) {start=true;mask=mask.slice(1);}
    if(mask.endsWith('|')) {end=true;mask=mask.slice(0,-1);}
    if(mask.includes('|') || mask.length>400 || (mask.match(/\*/g)||[]).length>8) return;
    if(mask.startsWith('*')) start=false;
    if(mask.endsWith('*')) end=false;
    if(!matchCase) mask=mask.toLowerCase();
    const parts=mask.split('*').filter(Boolean);
    const literal=mask.toLowerCase().split(/[*^]/).sort((a,b)=>b.length-a.length)[0];
    if(!host && literal.length<3 && !(pattern==='*' && (yes.length || sites?.yes.length))) return;
    // Only fixed strings and single separators are matched within each segment.
    // '*' is handled without concatenating user input into regular expressions.
    return {host,sites,party,yes,no,start,end,matchCase,parts,allow,token:literal.slice(0,3)};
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
    if(rule.party!==undefined && rule.party!==ctx.third) return false;
    if((rule.yes.length && !rule.yes.includes(ctx.type)) || rule.no.includes(ctx.type)) return false;
    if(!applies(ctx.site,rule.sites)) return false;
    if(rule.host && !rule.parts.length) return !rule.end || ctx.tail==='';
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
  function compile(lists) {
    const hosts=new Map(),tokens=new Map(),cosmetics=new Map(),seen=new Map(),stats={};
    let lines=0;
    for(const [name,body] of Object.entries(lists)) {
      const count=stats[name]={network:0,cosmetic:0,duplicates:0,conflicts:0,skipped:0,examples:[]};
      let conditional=0;
      for(const raw of body.split(/\r?\n/)) {
        const s=raw.trim();
        if(!s) continue;
        if(++lines>400000) throw Error('Too many filter lines');
        if(/^!#if\b/.test(s)) conditional++;
        if(/^!#endif\b/.test(s)) conditional=Math.max(0,conditional-1);
        if(s.startsWith('!') || s.startsWith('[') || s.startsWith('# ')) continue;
        const r=!conditional && s.length<=1200 && parse(s);
        if(!r) {
          count.skipped++;
          if(count.examples.length<3) count.examples.push(s.slice(0,110));
          continue;
        }
        const key=r.selector?s.replace('#@#','##'):s.replace(/^@@/,'');
        const bit=r.allow?2:1, previous=seen.get(key)||0;
        if(previous&bit) {count.duplicates++;continue;}
        if(previous) count.conflicts++;
        seen.set(key,previous|bit);
        r.name=name;
        if(r.selector) {
          count.cosmetic++;
          for(const h of r.sites?.yes.length?r.sites.yes:['']) add(cosmetics,h,r);
        } else {
          count.network++;
          if(r.host) add(hosts,r.host,r);else add(tokens,r.token,r);
        }
      }
    }
    function match(d,site,host) {
      if(!hosts.size && !tokens.size) return null;
      const url=d.url;
      const ctx={site,type:d.type==='beacon'?'ping':d.type,third:d.thirdParty,url,lower:url.toLowerCase()};
      let result=null;
      const check=rules=>{
        if(!rules) return false;
        for(const rule of rules) {
          if(!matches(rule,ctx)) continue;
          result=rule;
          if(rule.allow) return true;
        }
        return false;
      };
      for(const h of suffixes(host)) {
        const bucket=hosts.get(h);
        if(!bucket) continue;
        if(ctx.tail===undefined) {
          const u=new URL(url);
          ctx.tail=(u.port?':'+u.port:'')+u.pathname+u.search;
          ctx.tailLower=ctx.tail.toLowerCase();
        }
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
      for(const domain of ['',...suffixes(site)]) {
        for(const r of cosmetics.get(domain)||[]) {
          if(applies(site,r.sites)) (r.allow?show:hide).add(r.selector);
        }
      }
      for(const s of show) hide.delete(s);
      return {hide:[...hide],show:[...show]};
    }
    return {match,styles,stats};
  }
  return {compile,parse};
})();
if(typeof module!=='undefined') module.exports=Filters;
