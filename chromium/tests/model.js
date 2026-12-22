// How Chrome reads declarativeNetRequest rules, enough to say what it does with
// a request without a browser. chrome.py asks Chrome itself about the same cases.
'use strict';
const party=h=>{
  const known=globalThis.FilterSyntax?.entity(h);
  return known?FilterSyntax.registrable(h):/^[\d.]+$/.test(h)?h:h.split('.').slice(-2).join('.');
};
const under=(list,h)=>list.some(d=>h===d || h.endsWith('.'+d));
const compiled=new Map();
function pattern({regexFilter,urlFilter,isUrlFilterCaseSensitive}) {
  const key=(isUrlFilterCaseSensitive?'c':'i')+(regexFilter?'r'+regexFilter:'u'+urlFilter);
  if(!compiled.has(key)) {
    const source=regexFilter??urlFilter.replace(/^\|\|/,'\x01').replace(/^\|/,'\x02').replace(/\|$/,'\x03').split('')
      .map(ch=>ch==='\x01'?'^[a-z]+://([^/?#]*\\.)?':ch==='\x02'?'^':ch==='\x03'?'$':ch==='*'?'.*':ch==='^'?'(?:[^A-Za-z0-9_.%-]|$)':ch.replace(/[.+?${}()[\]\\/|]/g,'\\$&')).join('');
    compiled.set(key,new RegExp(source,isUrlFilterCaseSensitive?'':'i'));
  }
  return compiled.get(key);
}
// site: the frame that asks. page: the site in the address bar.
function matches(rule,{url,type,site,page=site,method='GET'}) {
  const c=rule.condition, host=new URL(url).hostname;
  if(c.resourceTypes?!c.resourceTypes.includes(type):c.excludedResourceTypes?c.excludedResourceTypes.includes(type):type==='main_frame') return false;
  if(c.requestMethods && !c.requestMethods.includes(method.toLowerCase())) return false;
  if(c.requestDomains && !under(c.requestDomains,host)) return false;
  if(c.excludedRequestDomains && under(c.excludedRequestDomains,host)) return false;
  if(c.initiatorDomains && !under(c.initiatorDomains,site)) return false;
  if(c.excludedInitiatorDomains && under(c.excludedInitiatorDomains,site)) return false;
  if(c.topDomains && !under(c.topDomains,page)) return false;
  if(c.excludedTopDomains && under(c.excludedTopDomains,page)) return false;
  if(c.domainType && (c.domainType==='thirdParty')!==(party(site)!==party(host))) return false;
  return c.regexFilter || c.urlFilter?pattern(c).test(url):true;
}
// The rule Chrome uses: the highest priority, then allow, block, redirect.
const order=['allow','allowAllRequests','block','upgradeScheme','redirect'];
function winner(rules,request) {
  let best=null;
  for(const rule of rules) {
    if(best && (rule.priority<best.priority || rule.priority===best.priority && order.indexOf(rule.action.type)>=order.indexOf(best.action.type))) continue;
    if(matches(rule,request)) best=rule;
  }
  return best;
}
// In the words of tests/shared/decisions.json.
function outcome(rule,url) {
  const {type,redirect}=rule?.action||{type:'allow'};
  if(type==='block') return 'block';
  if(type!=='redirect') return 'allow';
  if(redirect.extensionPath || redirect.url) return 'replace';
  if(redirect.regexSubstitution) return 'warn';
  // Chrome leaves an address alone when it has none of the parameters.
  const removed=redirect.transform.queryTransform.removeParams;
  return [...new URL(url).searchParams.keys()].some(k=>removed.includes(k))?'clean':'allow';
}
module.exports={matches,winner,outcome};
