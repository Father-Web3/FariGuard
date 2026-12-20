/* Fari Guard • GPL-3.0 • Restricted, site-specific layout adjustments. */
'use strict';
const FariLayout=(()=>{
  const keywords=new Map(Object.entries({
    opacity:['0'],'pointer-events':['none'],display:['block','inline','flex','none'],visibility:['hidden','visible'],
    overflow:['auto','visible','unset'],cursor:['default','auto'],
    position:['static','relative','inherit','unset'], 'background-image':['none','unset'],
    background:['none','transparent','black','white','unset'],
    'background-color':['transparent','black','white','unset'],
    'border-bottom':['0'],border:['none'],transform:['none'],filter:['none']
  }));
  function valid(property,value) {
    if(keywords.get(property)?.includes(value)) return true;
    if(/^background(?:-color)?$/.test(property)) return /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/.test(value);
    if(!/^(?:(?:margin|padding)(?:-(?:top|bottom|left|right))?|(?:min-|max-)?(?:width|height)|top|bottom|left|right)$/.test(property)) return false;
    if(value==='unset') return true;
    const parts=value.split(' ');
    if(parts.length>(['margin','padding'].includes(property)?4:1)) return false;
    return parts.every(part=>{
      if(part==='auto') return !property.startsWith('padding');
      if(part==='0') return true;
      const m=part.match(/^(-?\d{1,4}(?:\.\d{1,2})?)(px|%|em|vw)$/);
      if(!m) return false;
      const n=Number(m[1]);
      if(n<0 && !property.startsWith('margin')) return false;
      return Math.abs(n)<=(m[2]==='px'?1600:100);
    });
  }
  function parse(input) {
    if(typeof input!=='string' || input.length>320) return;
    const normalized=input.toLowerCase().trim().replace(/;$/,'').split(';');
    if(normalized.length>5) return;
    const seen=new Set(),out=[];
    for(const raw of normalized) {
      const m=raw.match(/^\s*([a-z-]+)\s*:\s*([a-z0-9.%# -]+?)\s*!\s*important\s*$/);
      if(!m || seen.has(m[1])) return;
      const [,property,rawValue]=m;
      const value=rawValue.trim().replace(/ +/g,' ');
      if(!valid(property,value) && !(property==='position' && value==='absolute') &&
         !(['left','top'].includes(property) && /^-(3000|9999|10000)px$/.test(value))) return;
      seen.add(property);
      out.push(property+':'+value+'!important');
    }
    const css=out.join(';');
    // Only allow absolute positioning as a complete off-screen recipe.
    if(seen.has('opacity') && !seen.has('pointer-events')) return;
    if(css.includes('position:absolute') || /(?:^|;)(?:left|top):-/.test(css)) {
      if(!/^position:absolute!important;(left|top):-(3000|9999|10000)px!important(;height:\d+px!important)?$/.test(css)) return;
    }
    return css;
  }
  return {parse};
})();
if(typeof module!=='undefined') module.exports=FariLayout;
