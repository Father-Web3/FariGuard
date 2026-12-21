/* Fari Guard • GPL-3.0 • Chrome declarativeNetRequest rules from Fari Guard
 * filters and settings. Runs in the Chromium service worker, and in Node when
 * the package is built.
 *
 * Chrome picks the matching rule with the highest priority. At equal priority
 * allow beats block, and block beats redirect. The bands below follow the
 * order of decisions in engine.js, highest first:
 *
 *   trial (Fix this site, one tab)      9000  allow
 *   Off on a site or domain             8000  allowAllRequests
 *   saved site exception                7000  allow or block
 *   Block and allow lists               6000  allow / 5900 block
 *   malware pass (Continue anyway)      5001  allow
 *   malware                             5000  block, or warning page
 *   local stand-in scripts              4500  redirect
 *   Strict, Maximum, Streaming, Custom  4000  block third party
 *   filter lists                        1000+ block, substitute, allow, important
 *   link cleaning                        100  redirect, 101 allow for signed links
 */
'use strict';
const Dnr=(()=>{
  const P=Object.freeze({clean:100,cleanSkip:101,list:1000,mode:4000,standIn:4500,malware:5000,pass:5001,
    block:5900,allow:6000,site:7000,off:8000,trial:9000});
  // Dynamic rule IDs: slot 0 holds rules made from settings, every list
  // that runs as dynamic rules has its own slot of 100,000 IDs.
  const SLOT=100000;
  const ALL=['main_frame','sub_frame','stylesheet','script','image','font','object','xmlhttprequest','ping',
    'csp_report','media','websocket','webtransport','webbundle','other'];
  // Fari Guard's type names, as used in profiles and saved exceptions.
  const typeMap=Object.freeze({script:'script',image:'image',stylesheet:'stylesheet',object:'object',
    sub_frame:'sub_frame',xmlhttprequest:'xmlhttprequest',media:'media',font:'font',websocket:'websocket',
    ping:'ping',beacon:'ping',csp_report:'csp_report',other:'other',main_frame:'main_frame'});
  const types=list=>[...new Set(list.map(t=>typeMap[t]).filter(Boolean))];
  const entity=d=>d.endsWith('.*');

  // Local files that replace a blocked request: $redirect=noopjs and friends.
  const extensions={'application/javascript':'js','text/plain':'txt','application/json':'json',
    'text/html':'html','application/xml':'xml','image/gif':'gif'};
  function resourceFiles(substitutes) {
    const files=new Map();
    for(const [name,data] of substitutes) {
      const m=/^data:([\w/+.-]+)(;base64)?,(.*)$/s.exec(data);
      if(!m || !extensions[m[1]]) throw Error('Unknown substitute '+name);
      const bytes=m[2]?Uint8Array.from(atob(m[3]),c=>c.charCodeAt(0)):new TextEncoder().encode(decodeURIComponent(m[3]));
      files.set(data,{path:'/resources/'+name+'.'+extensions[m[1]],bytes});
    }
    return files;
  }

  // One parsed network filter (rules.js) as Chrome rules: zero, one, or two
  // when $all also blocks the page itself. Each result is tagged with
  // "document" when it can stop a page visit, which only applies when page
  // blocking is on.
  function fromFilter(line,r,resources,skip) {
    const no=reason=>{skip[reason]=(skip[reason]||0)+1;return [];};
    if(r.glob || r.host?.endsWith('.*')) return no('wildcard domain');
    const yes=r.yes.filter(t=>t!=='popup');
    if(r.yes.length && !yes.length && !r.all) return no('popup only');
    const cond={};
    if(r.no.length) {
      const not=types(r.no.filter(t=>t!=='popup'));
      if(not.length) cond.excludedResourceTypes=not;
    }
    if(r.party!==undefined) cond.domainType=r.party?'thirdParty':'firstParty';
    if(r.sites) {
      const y=r.sites.yes.filter(d=>!entity(d)), n=r.sites.no.filter(d=>!entity(d));
      if(r.sites.yes.length && !y.length) return no('wildcard domain');
      if(y.length) cond.initiatorDomains=y;
      if(n.length) cond.excludedInitiatorDomains=n;
    }
    if(r.targets) {
      if(r.targets.yes.some(entity) || r.targets.no.some(entity)) return no('wildcard domain');
      if(r.targets.yes.length) cond.requestDomains=r.targets.yes;
      if(r.targets.no.length) cond.excludedRequestDomains=r.targets.no;
    }
    const body=r.allow?line.slice(2):line;
    if(r.compiled) {
      cond.regexFilter=body.slice(1,body.lastIndexOf('/'));
      if(cond.regexFilter.length>500) return no('long pattern');
      cond.isUrlFilterCaseSensitive=!!r.matchCase;
    } else if(r.host && !r.wildcard && !r.end && !r.targets && (!r.parts.length || (r.parts.length===1 && r.parts[0]==='^'))) {
      cond.requestDomains=[r.host];
    } else {
      let pattern=body.split('$')[0];
      if(pattern.startsWith('||*')) pattern=pattern.slice(2);
      if(pattern.startsWith('|*')) pattern=pattern.slice(1);
      if(/[^\x21-\x7e]/.test(pattern)) return no('non-ASCII pattern');
      if(pattern && pattern!=='*') cond.urlFilter=pattern;
      if(r.matchCase) cond.isUrlFilterCaseSensitive=true;
    }
    let action={type:r.allow?'allow':'block'}, priority=P.list+2*r.priority;
    if(r.substitute) {
      const file=resources.get(r.substitute);
      if(!file) return no('unknown substitute');
      action={type:'redirect',redirect:{extensionPath:file.path}};
      priority+=1;
    }
    const out=[];
    const pageOnly=yes.length===1 && yes[0]==='main_frame';
    if(!pageOnly) {
      const sub={...cond};
      const list=types(yes.filter(t=>t!=='main_frame'));
      if(list.length) sub.resourceTypes=list;
      if(!r.all && yes.length && !list.length) return no('popup only');
      out.push({priority,action,condition:sub});
    }
    if(r.all || yes.includes('main_frame')) {
      const page={...cond,resourceTypes:['main_frame'],requestMethods:['get']};
      delete page.excludedResourceTypes;
      out.push({priority,action,condition:page,document:true});
    }
    return out;
  }

  // Rules that differ only in the single domain they block become one rule
  // with a list of domains. EasyList's 55,000 filters become about 3,700.
  function group(rules) {
    const merged=new Map(), rest=[];
    for(const rule of rules) {
      const c=rule.condition;
      if(c.requestDomains?.length===1 && !c.urlFilter && !c.regexFilter && !c.excludedRequestDomains) {
        const {requestDomains,...other}=c;
        const key=JSON.stringify([rule.priority,rule.action,other,!!rule.document]);
        let target=merged.get(key);
        if(!target) merged.set(key,target={...rule,condition:{...other,requestDomains:[]}});
        target.condition.requestDomains.push(requestDomains[0]);
      } else rest.push(rule);
    }
    for(const rule of merged.values()) rule.condition.requestDomains=[...new Set(rule.condition.requestDomains)].sort();
    return [...merged.values(),...rest];
  }

  // Compiles list texts once. Returns the Filters index (stats, element
  // hiding, popups) and, for each list, its Chrome rules split into
  // ordinary rules and page-visit (document) rules.
  function compileLists(Filters,input,resources) {
    const collected={};
    const index=Filters.compile(input,undefined,(name,line,r)=>{(collected[name]??=[]).push([line,r]);});
    const lists={};
    for(const name of Object.keys(input)) {
      const skip={}, rules=[];
      for(const [line,r] of collected[name]||[]) rules.push(...fromFilter(line,r,resources,skip));
      const grouped=group(rules);
      lists[name]={rules:grouped.filter(x=>!x.document),documents:grouped.filter(x=>x.document).map(({document,...x})=>x),skipped:skip};
    }
    return {index,lists};
  }

  // A plain domain list (HaGeZi, malware hosts, Fari Guard's own ad domains).
  const domainRule=(domains,priority=P.list,extra={})=>({priority,action:{type:'block'},
    condition:{requestDomains:[...domains].map(d=>d.toLowerCase()).sort(),...extra}});
  const adPaths={priority:P.list,action:{type:'block'},condition:{
    regexFilter:'^https?://[^/]+/(pagead/|gampad/ads([?]|$)|adsbygoogle[.]js|prebid([.]min)?[.]js)',isUrlFilterCaseSensitive:false}};

  // Tracking parameters Chrome can remove. Engine.clean also removes any
  // other utm_ parameter; Chrome needs exact names.
  const trackingParams=['utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id','utm_name',
    'utm_source_platform','utm_creative_format','utm_marketing_tactic','utm_reader','utm_viz_id','utm_pubreferrer',
    'utm_swu','utm_social','utm_social-type','utm_brand','utm_place','utm_cid','utm_referrer','utm_keyword',
    'fbclid','gclid','dclid','gbraid','wbraid','msclkid','igshid','igsh','ttclid','twclid','yclid','li_fat_id',
    'mc_cid','mc_eid','_hsenc','_hsmi','mkt_tok','srsltid','vero_id','ref_src','epik','gad_source','gad_campaignid','_gl','_ga'];
  const paramRegex=names=>'[?&]('+names.map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')([=&#]|$)';
  const signedRegex='[?&](x-amz-[^=&]+|x-goog-[^=&]+|sig|signature|token|auth|access_token|id_token|key-pair-id|policy|expires|hmac|state|code|redirect_uri|oauth_[^=&]+|jwt|samlrequest|samlresponse|client_secret)([=&#]|$)';
  function cleanRule(scope) {
    return [{priority:P.clean,action:{type:'redirect',redirect:{transform:{queryTransform:{removeParams:trackingParams}}}},
      condition:{regexFilter:paramRegex(trackingParams),resourceTypes:['main_frame'],requestMethods:['get'],...scope}},
    {priority:P.cleanSkip,action:{type:'allow'},
      condition:{regexFilter:signedRegex,resourceTypes:['main_frame'],requestMethods:['get'],...scope}}];
  }

  // Profiles: which third-party types each mode blocks. Balanced adds nothing
  // to the lists. Maximum blocks every third-party type but the page itself.
  function modeTypes(mode,profile) {
    if(mode==='maximum') return null;
    if(mode==='streaming') return types(['beacon','ping','object']);
    if(mode==='strict') return types(['sub_frame','beacon','ping','object','script']);
    if(mode==='custom') return types(profile?.types||[]);
    return [];
  }
  const isDomain=h=>/^[a-z0-9.-]+$/.test(h) && h.includes('.') && !h.endsWith('.');
  // Subdomains of a name that have their own saved profile.
  const below=(name,names)=>names.filter(n=>n!==name && n.endsWith('.'+name));

  // Rules made from settings: profiles, Off, saved exceptions, Block and
  // allow, external fonts, link cleaning and the malware warning page.
  // top: whether this Chrome supports topDomains (Chrome 145+). Older
  // versions scope by the requesting frame instead.
  function settings(config,{warningUrl,malware=[],top=true}={}) {
    const rules=[];
    const scope=(names,exclude=[])=>{
      const out={};
      if(names) out[top?'topDomains':'initiatorDomains']=names;
      if(exclude.length) out[top?'excludedTopDomains':'excludedInitiatorDomains']=exclude;
      return out;
    };
    const sites=Object.entries(config.sites||{}).filter(([n])=>isDomain(n));
    const families=Object.entries(config.families||{}).filter(([n])=>isDomain(n));
    const profiled=[...sites,...families].filter(([,p])=>p?.mode).map(([n])=>n);
    // Off: nothing on the page is filtered. A subdomain with its own
    // profile keeps it.
    for(const [name,p] of [...families,...sites]) {
      if(p?.mode!=='off') continue;
      const keep=below(name,profiled).filter(n=>(config.sites[n]?.mode||config.families[n]?.mode)!=='off');
      rules.push({priority:P.off,action:{type:'allowAllRequests'},condition:{requestDomains:[name],resourceTypes:['main_frame'],
        ...(keep.length?{excludedRequestDomains:keep}:{})}});
    }
    // Profiles that block more third-party types.
    const globalMode=config.mode && config.mode!=='balanced' && config.mode!=='off' ? config.mode : null;
    for(const [name,p] of [...families,...sites,...(globalMode?[[null,{mode:globalMode}]]:[])]) {
      const list=modeTypes(p?.mode,p);
      if(Array.isArray(list) && !list.length) continue;
      const exclude=name?below(name,profiled):profiled;
      const cond={domainType:'thirdParty',...scope(name?[name]:null,exclude)};
      if(list) cond.resourceTypes=list;
      rules.push({priority:P.mode,action:{type:'block'},condition:cond});
    }
    if(config.fonts) rules.push({priority:P.mode,action:{type:'block'},condition:{domainType:'thirdParty',resourceTypes:['font']}});
    // Saved exceptions from Fix this site: one service on one site.
    for(const [site,p] of sites) {
      for(const [key,value] of Object.entries(p?.rules||{})) {
        const [host,type]=key.split('|');
        if(!isDomain(host) || !['allow','block'].includes(value)) continue;
        const action={type:value};
        if(type==='main_frame') {
          rules.push({priority:P.site,action,condition:{requestDomains:[host],resourceTypes:['main_frame'],initiatorDomains:[site]}});
        } else if(typeMap[type]) {
          rules.push({priority:P.site,action,condition:{requestDomains:[host],resourceTypes:[typeMap[type]],...scope([site])}});
        }
      }
    }
    // Block and allow: every page, subdomains included. Allow wins.
    const allow=(config.allow||[]).filter(isDomain), block=(config.block||[]).filter(isDomain);
    if(allow.length) rules.push({priority:P.allow,action:{type:'allow'},condition:{requestDomains:allow,resourceTypes:ALL}});
    if(block.length) rules.push({priority:P.block,action:{type:'block'},condition:{requestDomains:block}});
    // The malware warning page replaces a visit. The address rides in the
    // fragment and blocked.js only ever writes it as text.
    if(config.malware && warningUrl && malware.length) {
      rules.push({priority:P.malware,action:{type:'redirect',redirect:{regexSubstitution:warningUrl+'#\\0'}},
        condition:{regexFilter:'^https?://.+$',requestDomains:[...malware].sort(),resourceTypes:['main_frame']}});
    }
    // Link cleaning: globally with exceptions, or only where a profile asks.
    const cleanOff=[...sites,...families].filter(([,p])=>p?.clean===false).map(([n])=>n);
    const cleanOn=[...sites,...families].filter(([,p])=>p?.clean===true).map(([n])=>n);
    if(config.clean) rules.push(...cleanRule(cleanOff.length?{excludedRequestDomains:cleanOff}:{}));
    else if(cleanOn.length) {
      const keepOff=cleanOff.filter(n=>cleanOn.some(o=>n.endsWith('.'+o)));
      rules.push(...cleanRule({requestDomains:cleanOn,...(keepOff.length?{excludedRequestDomains:keepOff}:{})}));
    }
    return rules;
  }

  // Temporary rules for one tab: a Fix this site trial, or Continue anyway
  // on the malware warning.
  function trial(tabId,site,key,top=true) {
    const [host,type]=key.split('|');
    if(!isDomain(host) && !/^\d+(?:\.\d+){3}$/.test(host)) return null;
    if(type==='main_frame') return {priority:P.trial,action:{type:'allow'},condition:{tabIds:[tabId],requestDomains:[host],resourceTypes:['main_frame']}};
    if(!typeMap[type]) return null;
    return {priority:P.trial,action:{type:'allow'},condition:{tabIds:[tabId],requestDomains:[host],resourceTypes:[typeMap[type]],
      ...(top && isDomain(site)?{topDomains:[site]}:{})}};
  }
  const pass=(tabId,host)=>({priority:P.pass,action:{type:'allow'},condition:{tabIds:[tabId],requestDomains:[host],resourceTypes:ALL}});

  const number=(rules,base=0)=>rules.map((r,i)=>({id:base+i+1,...r}));
  // How many dynamic rules a slot uses and which are unsafe (redirects).
  const unsafe=rules=>rules.filter(r=>!['block','allow','allowAllRequests'].includes(r.action.type)).length;

  return {P,SLOT,ALL,fromFilter,group,compileLists,resourceFiles,domainRule,adPaths,settings,trial,pass,number,unsafe,
    cleanRule,trackingParams,isDomain};
})();
if(typeof module!=='undefined') module.exports=Dnr;
