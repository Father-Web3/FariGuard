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
 *   Strict, Maximum, Streaming, Custom  4000  block third party
 *   filter lists                        1000+ block, substitute, allow, important
 *   local stand-in scripts              1001  redirect: replaces a plain block,
 *                                             loses to an @@ exception, as on Firefox
 *   link cleaning                        100  redirect, 101 allow for signed links
 */
'use strict';
const Dnr=(()=>{
  const P=Object.freeze({clean:100,cleanSkip:101,list:1000,standIn:1001,mode:4000,malware:5000,pass:5001,
    block:5900,allow:6000,site:7000,off:8000,trial:9000});
  // Dynamic rule IDs: slot 0 holds rules made from settings, every list
  // that runs as dynamic rules has its own slot of 100,000 IDs.
  const SLOT=100000;
  const ALL=['main_frame','sub_frame','stylesheet','script','image','font','object','xmlhttprequest','ping',
    'csp_report','media','websocket','webtransport','webbundle','other'];
  const SUB=ALL.filter(t=>t!=='main_frame');
  // Fari Guard's type names, as used in profiles and saved exceptions.
  const typeMap=Object.freeze({script:'script',image:'image',stylesheet:'stylesheet',object:'object',
    sub_frame:'sub_frame',xmlhttprequest:'xmlhttprequest',media:'media',font:'font',websocket:'websocket',
    ping:'ping',beacon:'ping',csp_report:'csp_report',other:'other',main_frame:'main_frame'});
  const types=list=>[...new Set(list.map(t=>typeMap[t]).filter(Boolean))];
  const entity=d=>d.endsWith('.*');
  const ipv4=/^\d+(?:\.\d+){3}$/;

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
  // ||name.*/path, the same site under any top-level domain. Chrome has no
  // condition for that, so it becomes a small regular expression.
  const escapeRe=t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  // A filter's path as a regular expression: * is anything, ^ a separator.
  const pathRegex=r=>r.parts.join('*').split('').map(c=>c==='*'?'.*':c==='^'?'([^A-Za-z0-9_.%-]|$)':escapeRe(c)).join('');
  function entityRegex(r) {
    const g=r.glob;
    let labels;
    if(r.host?.endsWith('.*') && !g && !r.wildcard) labels=r.host.slice(0,-2).split('.');
    else if(g?.entity && !g.prefix && !r.wildcard && g.labels.every(l=>l.length===1)) labels=g.labels.map(l=>l[0]);
    if(!labels?.length || labels.some(l=>!/^[a-z0-9-]+$/.test(l))) return null;
    const name=labels.map(escapeRe).join('\\.');
    const path=pathRegex(r);
    if(!path.startsWith('/')) return null;
    return '^[a-z][a-z0-9+.-]*://([^/:?#]*\\.)?'+name+'\\.([a-z]{2,3}\\.[a-z]{2}|[a-z0-9-]+)(:[0-9]+)?'+path+(r.end?'$':'');
  }
  // ||ad*.example.com, a wildcard inside one host label. In Chrome's own
  // patterns * also crosses dots and slashes, so the name would match when it
  // only appears in a path. A regular expression keeps it to that label.
  function wildcardRegex(r) {
    if(!r.wildcard) return null;
    const {prefix,suffix}=r.wildcard;
    const label=escapeRe(prefix)+'[^./:?#]'+(prefix||suffix?'*':'+')+escapeRe(suffix);
    const path=pathRegex(r);
    return '^[a-z][a-z0-9+.-]*://([^/:?#]*\\.)?'+label+'\\.'+escapeRe(r.host)+
      (!path || path===pathRegex({parts:['^']})?'[:/]':'(:[0-9]+)?'+path+(r.end?'$':''));
  }
  function fromFilter(line,r,resources,skip) {
    const no=reason=>{skip[reason]=(skip[reason]||0)+1;return [];};
    const hostPattern=entityRegex(r) || wildcardRegex(r);
    if(!hostPattern && (r.glob || r.host?.endsWith('.*'))) return no('wildcard domain');
    const yes=r.yes.filter(t=>t!=='popup');
    if(r.yes.length && !yes.length && !r.all) return no('popup only');
    const cond={};
    if(r.no.length) {
      const not=types(r.no.filter(t=>t!=='popup'));
      // Chrome leaves page visits out of a rule only when it names no types
      // at all. A rule that only excludes types has to exclude visits itself.
      if(not.length) cond.excludedResourceTypes=[...new Set(['main_frame',...not])];
    }
    if(r.party!==undefined) cond.domainType=r.party?'thirdParty':'firstParty';
    if(r.sites) {
      const y=r.sites.yes.filter(d=>!entity(d)), n=r.sites.no.filter(d=>!entity(d));
      // An exclusion Chrome can't express would make the rule reach sites its
      // author left out, so the whole rule is skipped.
      if((r.sites.yes.length && !y.length) || r.sites.no.length>n.length) return no('wildcard domain');
      if(y.length) cond.initiatorDomains=y;
      if(n.length) cond.excludedInitiatorDomains=n;
    }
    if(r.targets) {
      if(r.targets.yes.some(entity) || r.targets.no.some(entity)) return no('wildcard domain');
      if(r.targets.yes.length) cond.requestDomains=r.targets.yes;
      if(r.targets.no.length) cond.excludedRequestDomains=r.targets.no;
    }
    const body=r.allow?line.slice(2):line;
    if(hostPattern) {
      if(hostPattern.length>300) return no('long pattern');
      cond.regexFilter=hostPattern;
      cond.isUrlFilterCaseSensitive=!!r.matchCase;
    } else if(r.compiled) {
      cond.regexFilter=body.slice(1,body.lastIndexOf('/'));
      if(cond.regexFilter.length>500) return no('long pattern');
      cond.isUrlFilterCaseSensitive=!!r.matchCase;
    } else if(r.host && !r.wildcard && !r.end && !r.targets && (!r.parts.length || (r.parts.length===1 && r.parts[0]==='^'))) {
      cond.requestDomains=[r.host];
    } else {
      let pattern=body.split('$')[0];
      if(pattern.startsWith('|*')) pattern=pattern.slice(1);
      if(/[^\x21-\x7e]/.test(pattern)) return no('non-ASCII pattern');
      if(pattern && pattern!=='*') cond.urlFilter=pattern;
      if(r.matchCase) cond.isUrlFilterCaseSensitive=true;
    }
    let action={type:r.allow?'allow':'block'}, priority=P.list+2*r.priority, inline;
    if(r.substitute) {
      const file=resources.get(r.substitute);
      if(!file) return no('unknown substitute');
      // A script that asks for data can read the address of the answer, so it
      // gets the copy itself. Other requests get the file, which also works on
      // a site whose own policy allows no data: addresses.
      const answer=yes.length?yes.includes('xmlhttprequest'):!r.no.includes('xmlhttprequest');
      if(answer) inline={type:'redirect',redirect:{url:r.substitute}};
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
      if(inline) {
        const {excludedResourceTypes,...rest}=sub;
        out.push({priority,action:inline,condition:{...rest,resourceTypes:['xmlhttprequest']}});
        if(list.length) sub.resourceTypes=list.filter(t=>t!=='xmlhttprequest');
        else sub.excludedResourceTypes=[...new Set(['main_frame',...sub.excludedResourceTypes||[],'xmlhttprequest'])];
      }
      if(sub.resourceTypes?.length!==0) out.push({priority,action,condition:sub});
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
    regexFilter:'^https?://[^/]+/(pagead/|gampad/ads([?]|$)|(adsbygoogle|prebid([.]min)?)[.]js([^a-z0-9_]|$))',isUrlFilterCaseSensitive:false}};

  // The rule that swaps a known tag script, named as in stand-ins.js by its host
  // and path, for a local file.
  function standIn(key) {
    const [host,...rest]=key.split('/'), escape=s=>s.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
    const file='/stand-ins/'+key.replace(/[^a-z0-9.]+/gi,'-')+'.js';
    return {file,rule:{priority:P.standIn,action:{type:'redirect',redirect:{extensionPath:file}},
      condition:{regexFilter:'^https://'+escape(host)+escape('/'+rest.join('/'))+'([?#]|$)',resourceTypes:['script'],requestMethods:['get']}}};
  }

  // Tracking parameters Chrome can remove. Engine.clean also removes any
  // other utm_ parameter; Chrome needs exact names.
  const trackingParams=['utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id','utm_name',
    'utm_source_platform','utm_creative_format','utm_marketing_tactic','utm_reader','utm_viz_id','utm_pubreferrer',
    'utm_swu','utm_social','utm_social-type','utm_brand','utm_place','utm_cid','utm_referrer','utm_keyword',
    'fbclid','gclid','dclid','gbraid','wbraid','msclkid','igshid','igsh','ttclid','twclid','yclid','li_fat_id',
    'mc_cid','mc_eid','_hsenc','_hsmi','mkt_tok','srsltid','vero_id','ref_src','epik','gad_source','gad_campaignid','_gl','_ga'];
  // Parameters of signed and sign-in links, which must reach the site as
  // they are. Plain address filters, not regular expressions: Chrome refuses
  // a case-insensitive list of these as a regular expression over its 2 KB limit.
  const signedNames=['sig','signature','token','auth','access_token','id_token','key-pair-id','policy','expires',
    'hmac','state','code','redirect_uri','jwt','samlrequest','samlresponse','client_secret'];
  const signedPrefixes=['x-amz-','x-goog-','oauth_'];
  // One cleaning rule per scope. It matches any address with a query, and
  // Chrome leaves the address alone when none of the listed parameters is in it.
  const cleanRule=scope=>({priority:P.clean,action:{type:'redirect',redirect:{transform:{queryTransform:{removeParams:trackingParams}}}},
    condition:{urlFilter:'?',resourceTypes:['main_frame'],requestMethods:['get'],...scope}});
  const signedRules=()=>[...signedNames.map(n=>n+'='),...signedPrefixes].flatMap(name=>['?','&'].map(sep=>
    ({priority:P.cleanSkip,action:{type:'allow'},condition:{urlFilter:sep+name,resourceTypes:['main_frame'],requestMethods:['get']}})));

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
  // Hosts a rule can name: domain names, one-word names such as localhost,
  // and IP addresses.
  const isHost=h=>typeof h==='string' && h.length<=253 &&
    (/^\[[0-9a-f:.]+\]$/.test(h) || /^[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?$/.test(h));
  // Hosts that can have their own profile. A rule for a name always covers the
  // names below it, so a bare public suffix (http://dev/) can't have one: it
  // would reach every site under that suffix.
  const isSite=h=>isHost(h) && (/[.[]/.test(h) || !(typeof FilterSyntax!=='undefined' && FilterSyntax.known(h)));
  // The host itself, then each name above it.
  function names(host) {
    if(ipv4.test(host) || host.startsWith('[')) return [host];
    const out=[];
    for(let h=host;h;h=h.includes('.')?h.slice(h.indexOf('.')+1):'') out.push(h);
    return out;
  }
  // The saved profile that governs a host, and the name it is saved on: the
  // host's own, or else the nearest name above it. This is how the browser
  // applies the rules below, so the toolbar, element hiding and the counts ask
  // here instead of working it out on their own.
  function governing(config,host) {
    for(const name of names(host)) {
      const own=config.sites?.[name], shared=config.families?.[name];
      const profile=own?.mode?own:shared?.mode?shared:null;
      if(profile && isSite(name)) return {name,profile};
    }
    return null;
  }
  // One host and nothing below it, for exceptions that name one service.
  const exactly=(host,type)=>(type==='websocket'?['wss','ws']:['https','http'])
    .map(scheme=>({urlFilter:'|'+scheme+'://'+host+'^',requestDomains:[host]}));
  // Subdomains of a name that have their own saved profile.
  const below=(name,names)=>names.filter(n=>n!==name && n.endsWith('.'+name));

  // Rules made from settings: profiles, Off, saved exceptions, Block and
  // allow, external fonts, link cleaning and the malware warning page.
  // topDomains scopes a rule to the site in the address bar, as on Firefox.
  // scams: the scam sites named by Fari List. Their files are blocked by its
  // ||host^ filters. visits: hosts that My filters opens all the same.
  function settings(config,{warningUrl,malware=[],scams=[],visits=[]}={}) {
    const rules=[];
    const scope=(names,exclude=[])=>{
      const out={};
      if(names) out.topDomains=names;
      if(exclude.length) out.excludedTopDomains=exclude;
      return out;
    };
    const sites=Object.entries(config.sites||{}).filter(([n])=>isSite(n));
    const families=Object.entries(config.families||{}).filter(([n])=>isSite(n));
    // One profile per name. A site's own profile wins over a domain profile
    // of the same name, as profile() does in the worker.
    const profiles=new Map();
    for(const [name,p] of [...families,...sites]) if(p?.mode) profiles.set(name,p);
    const profiled=[...profiles.keys()];
    // Off: nothing on the page is filtered. A subdomain with its own
    // profile keeps it. Both allowAllRequests (for main_frame and nested
    // frames) and a direct subresource allow rule are needed so scripts fired
    // by Chrome's preload scanner before commit are allowed on the first reload.
    for(const [name,p] of profiles) {
      if(p.mode!=='off') continue;
      const keep=below(name,profiled).filter(n=>profiles.get(n).mode!=='off');
      rules.push({priority:P.off,action:{type:'allowAllRequests'},condition:{requestDomains:[name],resourceTypes:['main_frame'],
        ...(keep.length?{excludedRequestDomains:keep}:{})}});
      rules.push({priority:P.off,action:{type:'allow'},condition:{resourceTypes:SUB,...scope([name],keep)}});
    }
    // Profiles that block more third-party types.
    const globalMode=config.mode && config.mode!=='balanced' && config.mode!=='off' ? config.mode : null;
    for(const [name,p] of [...profiles,...(globalMode?[[null,{mode:globalMode}]]:[])]) {
      const list=modeTypes(p?.mode,p);
      if(Array.isArray(list) && !list.length) continue;
      const exclude=name?below(name,profiled):profiled;
      const cond={domainType:'thirdParty',...scope(name?[name]:null,exclude)};
      if(list) cond.resourceTypes=list;
      rules.push({priority:P.mode,action:{type:'block'},condition:cond});
    }
    if(config.fonts) rules.push({priority:P.mode,action:{type:'block'},condition:{domainType:'thirdParty',resourceTypes:['font']}});
    // Saved exceptions from Fix this site: one service, by its exact host, on
    // one site. A subdomain that has its own choice for that service keeps it.
    for(const [site,p] of sites) {
      for(const [key,value] of Object.entries(p?.rules||{})) {
        const [host,type]=key.split('|');
        if(!isHost(host) || !typeMap[type] || !['allow','block'].includes(value)) continue;
        const own=below(site,sites.filter(([,s])=>s?.rules?.[key]).map(([n])=>n));
        const where=type==='main_frame'?{initiatorDomains:[site],...(own.length?{excludedInitiatorDomains:own}:{})}:scope([site],own);
        for(const only of exactly(host,type)) rules.push({priority:P.site,action:{type:value},condition:{...only,resourceTypes:[typeMap[type]],...where}});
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
        condition:{regexFilter:'^https?://.+$',requestDomains:[...malware,...scams.filter(h=>!malware.includes(h))].sort(),resourceTypes:['main_frame'],
          ...(visits.length?{excludedRequestDomains:[...visits].sort()}:{})}});
    }
    // Link cleaning. Each profile that cleans, and the global switch, gets a
    // rule that leaves out the names below it that don't clean. A name below
    // one of those that cleans again has its own rule.
    const cleanOff=[...profiles].filter(([,p])=>p.clean===false).map(([n])=>n);
    const roots=[...(config.clean?[null]:[]),...[...profiles].filter(([,p])=>p.clean===true).map(([n])=>n)];
    for(const root of roots) {
      const off=root?below(root,cleanOff):cleanOff;
      rules.push(cleanRule({...(root?{requestDomains:[root]}:{}),...(off.length?{excludedRequestDomains:off}:{})}));
    }
    if(roots.length) rules.push(...signedRules());
    return rules;
  }

  // Temporary rules for one tab: a Fix this site trial, or Continue anyway
  // on the malware warning. A trial lets one exact host through. Pop-ups need
  // no rule, because the worker closes those.
  function trial(tabId,site,key) {
    const [host,type]=key.split('|');
    if(!isHost(host) || !typeMap[type]) return [];
    const where=type!=='main_frame' && isHost(site)?{topDomains:[site]}:{};
    return exactly(host,type).map(only=>({priority:P.trial,action:{type:'allow'},
      condition:{tabIds:[tabId],...only,resourceTypes:[typeMap[type]],...where}}));
  }
  const pass=(tabId,host)=>({priority:P.pass,action:{type:'allow'},condition:{tabIds:[tabId],requestDomains:[host],resourceTypes:ALL}});

  // The lines a waking worker compiles: element hiding, $popup and $all
  // (pop-ups), and the exceptions that turn element hiding off. Network
  // rules already live in Chrome.
  const slimLine=line=>{
    const t=line.trim();
    return !t || t[0]==='!' || t[0]==='[' || /#@?[$?%]?\??#|#@?\^#/.test(t) ||
      /[$,](?:~?popup|all|generichide|specifichide|elemhide)\b/.test(t);
  };
  const slimList=body=>body.split('\n').filter(slimLine).join('\n');
  // The packaged HaGeZi list, checked when the package is built: a plain
  // split instead of validating 90,000 lines each time the worker wakes.
  function trustedDomains(text) {
    const version=text.match(/^# Version:\s*([\d.]+)/m)?.[1];
    const set=new Set();
    for(const line of text.split('\n')) {
      const t=line.trim();
      if(t && t[0]!=='#') set.add(t);
    }
    return {set,version};
  }
  const hashText=text=>{
    let h=0x811c9dc5;
    for(let i=0;i<text.length;i++) {h^=text.charCodeAt(i);h=Math.imul(h,0x01000193);}
    return (h>>>0).toString(36)+':'+text.length;
  };
  // What the worker keeps about a list instead of its text: a fingerprint,
  // its active $badfilter lines, and how much it adds to the limits that
  // cover all lists together. Regular expressions are counted generously,
  // conditions and duplicates included.
  function describe(body,syntax,filters) {
    let lines=0,regexes=0;
    for(let start=0;start<body.length;) {
      const end=body.indexOf('\n',start), stop=end<0?body.length:end;
      lines++;
      // /expression/ or /expression/$options, with or without @@.
      const c=body.charCodeAt(start)===64?start+2:start;
      if(body.charCodeAt(c)===47 && /^(?:@@)?\/.+\/(?:\$[^/]*)?$/.test(body.slice(start,stop).trim()) &&
        filters.parse(body.slice(start,stop).trim())?.compiled) regexes++;
      start=stop+1;
    }
    return {hash:hashText(body),bad:badfilters(body,syntax),lines,regexes};
  }
  // The prepared index a set of lists needs: their fingerprints, in order,
  // and the $badfilter lines of My filters.
  const indexKey=(used,bad)=>hashText(JSON.stringify([used.map(([name,f])=>[name,f.hash]),bad]));
  const slimSources=(input,bad)=>({...(bad?{Personal:bad}:{}),
    ...Object.fromEntries(Object.entries(input).map(([name,body])=>[name,slimList(body)]))});
  // Active $badfilter lines only: respects !#if / !#else / !#endif so a
  // cancellation inside an inactive branch never disables rules in another list.
  function badfilters(body,syntax) {
    if(!body.includes('badfilter')) return '';
    const branches=syntax.branches(), out=[];
    try {
      for(const line of body.split('\n')) {
        const s=line.trim();
        if(s.startsWith('!#')) branches.directive(s);
        else if(branches.active && s.includes('badfilter') && !s.startsWith('!')) out.push(s);
      }
      branches.finish();
    } catch {return '';}
    return out.join('\n');
  }
  const number=(rules,base=0)=>rules.map((r,i)=>({id:base+i+1,...r}));
  // The numbers number() gives to that many rules.
  const ids=(base,length)=>Array.from({length},(_,i)=>base+i+1);
  // How many dynamic rules a slot uses and which are unsafe (redirects).
  const unsafe=rules=>rules.filter(r=>!['block','allow','allowAllRequests'].includes(r.action.type)).length;

  return {P,SLOT,ALL,fromFilter,group,compileLists,resourceFiles,domainRule,adPaths,standIn,settings,trial,pass,number,unsafe,
    cleanRule,signedRules,trackingParams,isDomain,isHost,isSite,names,governing,entityRegex,wildcardRegex,slimLine,slimList,trustedDomains,badfilters,ids,hashText,describe,indexKey,slimSources};
})();
if(typeof module!=='undefined') module.exports=Dnr;
