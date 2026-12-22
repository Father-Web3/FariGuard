/* Fari Guard • GPL-3.0 • Names the filter behind a blocked request.
 *
 * Chrome blocks from its rules and doesn't say which one it used. So when Fix
 * this site is opened, the worker looks for the filter itself: it picks the
 * few lines of the lists in use that could match, reads them with the parser
 * the rules were made with, and takes the one Chrome ranks highest. That is a
 * best match: when several filters fit, Chrome may have used another. */
'use strict';
const Explain=(()=>{
  const gram=(s,i)=>(s.charCodeAt(i)&127)<<14|(s.charCodeAt(i+1)&127)<<7|s.charCodeAt(i+2)&127;
  const nameChar=c=>c>=97 && c<=122 || c>=48 && c<=57 || c===45 || c===46 || c>=65 && c<=90 || c===95;
  // What the requests have in common with a filter that could match them: the
  // names a host filter can be listed under, and every three letters in a row
  // of their addresses.
  function clues(requests) {
    const hosts=new Set(), grams=new Set();
    for(const {host,url} of requests) {
      for(let h=host;h;h=h.includes('.')?h.slice(h.indexOf('.')+1):'') hosts.add(h);
      const lower=(url||'').toLowerCase();
      for(let i=0;i+2<lower.length;i++) grams.add(gram(lower,i));
    }
    return {hosts,grams};
  }
  const cosmetic=/#@?[$?%]?\??#|#@?\^#/;
  // Whether a line could match one of the requests. It never says no to one
  // that does. Lines that change what others mean always stay.
  function possible(line,{hosts,grams}) {
    if(line.startsWith('!#') || line.includes('badfilter')) return true;
    const first=line.charCodeAt(0);
    if(!line || first===33 || first===91) return false;
    let at=line.startsWith('@@')?2:0;
    if(line.charCodeAt(at)===124 && line.charCodeAt(at+1)===124) {
      at+=2;
      let end=at;
      while(end<line.length && nameChar(line.charCodeAt(end))) end++;
      // A name with a wildcard, or one that isn't plain letters.
      const next=line.charCodeAt(end);
      if(next===42 || next>127 || line.charCodeAt(end-1)===46) return true;
      return hosts.has(line.slice(at,end).toLowerCase());
    }
    if(cosmetic.test(line)) return false;
    // A regular expression, or a pattern: its text must be in an address.
    if(line.charCodeAt(at)===47 && /^\/.+\/(?:\$[^/]*)?$/.test(line.slice(at))) return true;
    const options=line.indexOf('$',at), end=options<0?line.length:options;
    for(let i=at,run=0;i<end;i++) {
      const c=line.charCodeAt(i);
      run=c===42 || c===94 || c===124 || c>127?0:run+1;
      if(run>=3 && !grams.has(gram(line.slice(i-2,i+1).toLowerCase(),0))) return false;
    }
    return true;
  }
  // The lines of a list that could match, in order.
  function pick(body,requests) {
    const found=clues(requests), out=[];
    for(let start=0;start<body.length;) {
      const stop=body.indexOf('\n',start), end=stop<0?body.length:stop, line=body.slice(start,end).trim();
      if(possible(line,found)) out.push(line);
      start=end+1;
    }
    return out.join('\n');
  }
  // A filter that only names a host decides without the rest of the address.
  const hostOnly=r=>!!r.host && !r.compiled && !r.end && (!r.parts.length || r.parts.length===1 && r.parts[0]==='^');
  // An index over a few filters, for Engine.compile. Chrome reads domain= and
  // first or third party against the frame that asks (from), not the page. It
  // reports an empty copy (replaced) and a block apart, so a filter that asks
  // for one can't have made the other.
  // Of several that rank the same, the one for the longest host name wins, as
  // on Firefox: it says the most.
  const length=r=>!r.host || r.glob?0:r.host.endsWith('.*')?1:1+r.host.length;
  const index=(filters,fits,ordered=[...filters].sort((a,b)=>length(b)-length(a)))=>({match(d,site,host) {
    let best=null;
    for(const rule of ordered) if(!(best?.priority>=rule.priority) && (rule.allow || !!rule.substitute===!!d.replaced) &&
      (d.known || hostOnly(rule)) && fits(rule,d,d.from||site,host)) best=rule;
    return best;
  }});
  return {pick,index};
})();
if(typeof module!=='undefined') module.exports=Explain;
