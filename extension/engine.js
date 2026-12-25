/* Fari Guard • pure policy functions */
'use strict';
const Engine = (() => {
  const defaults = {mode:'balanced', clean:false, cname:false, redirects:false, documents:false, auto:true, cosmetic:true, popups:true, fonts:false, badge:true, malware:true,
    allow:[], block:[], sites:Object.create(null), families:Object.create(null), hidden:Object.create(null)};
  const modes = ['balanced','streaming','strict','maximum','custom','off'];
  const builtin = new Set(('doubleclick.net googleadservices.com googlesyndication.com googletagservices.com '+
    'google-analytics.com adservice.google.com adsystem.com amazon-adsystem.com ads.twitter.com '+
    'ads.linkedin.com scorecardresearch.com adsrvr.org openx.net adnxs.com adform.net pubmatic.com '+
    'rubiconproject.com casaleMedia.com taboola.com outbrain.com hotjar.com clarity.ms criteo.com '+
    'criteo.net quantserve.com connect.facebook.net pixel.facebook.com popads.net popcash.net '+
    'propellerads.com adsterra.com exoclick.com trafficjunky.net adcolony.com adroll.com '+
    'ads.yahoo.com static.ads-twitter.com analytics.tiktok.com bat.bing.com').toLowerCase().split(' '));
  const trackers = new Set(['tracking_ad','tracking_social','tracking_analytics','fingerprinting',
    'cryptomining','emailtracking','any_basic_tracking']);
  const trackingKey = /^(?:utm_[a-z\d_]+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|igshid|igsh|ttclid|twclid|yclid|li_fat_id|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|srsltid|vero_id|ref_src|epik|gad_source|gad_campaignid|_gl|_ga)$/i;
  const sensitive = /^(?:x-amz-.+|x-goog-.+|sig(?:nature)?|token|auth|access_token|id_token|key-pair-id|policy|expires|hmac|state|code|redirect_uri|oauth_.+|jwt|samlrequest|samlresponse|client_secret)$/i;
  function host(url) {
    if(!url) return '';
    try {
      const u = new URL(url);
      return /^(https?|wss?):$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.$/,'') : '';
    } catch { return ''; }
  }
  // Two or more dot-separated labels: letters, digits and inner hyphens, 1-63 long.
  const domainPattern=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
  function domain(s) {
    const h=s.trim().toLowerCase().replace(/\.$/,'');
    if(h.length>253 || !domainPattern.test(h)) return '';
    return h;
  }
  // The domains a person typed or pasted, one per line. A line can also be a
  // link, *.name for a name and its subdomains, or a name in another script.
  function typed(text) {
    const set=new Set();
    for(const [i,entry] of text.split(/\r?\n/).entries()) {
      const line=entry.trim();
      if(!line || line.startsWith('#')) continue;
      const h=domain(line) || domain(address(line.replace(/^\*\./,'')));
      if(!h) throw Error(`Line ${i+1}: “${line.length>60?line.slice(0,60)+'…':line}” isn’t a domain`);
      set.add(h);
    }
    return [...set];
  }
  function address(text) {
    try {
      const u=new URL(/^\w+:\/\//.test(text)?text:'https://'+text), h=u.hostname;
      // A lone number is an address to the browser: 127 is 0.0.0.127.
      return /^https?:$/.test(u.protocol) && !u.username && (/[a-z]/.test(h) || text.includes(h))?h:'';
    } catch { return ''; }
  }
  function list(text) {
    const lines=text.split(/\r?\n/);
    const count=Number(text.match(/^# Number of entries:\s*(\d+)/m)?.[1]);
    const version=text.match(/^# Version:\s*([\d.]+)/m)?.[1];
    if(!text.startsWith("# Title: HaGeZi's Multi LIGHT") || !version || !(count>=20000 && count<=300000))
      throw Error('Unrecognized list header');
    const set=new Set();
    for (let line of lines) {
      line=line.trim();
      if(!line || line.startsWith('#')) continue;
      const h=domain(line);
      if(!h) throw Error('Invalid domain in list');
      set.add(h);
    }
    if(set.size!==count) throw Error('Incomplete list');
    return {set,version};
  }
  // A list that was checked in full before: the packaged copy by the tests,
  // a download before it was saved. Splitting it is three times faster.
  function checked(text) {
    const count=Number(text.match(/^# Number of entries:\s*(\d+)/m)?.[1]);
    const version=text.match(/^# Version:\s*([\d.]+)/m)?.[1];
    const set=new Set();
    for(const line of text.split('\n')) {
      const h=line.trim();
      if(h && h[0]!=='#') set.add(h);
    }
    if(!version || set.size!==count) throw Error('Incomplete list');
    return {set,version};
  }
  // Saved settings as they were read. A part that is damaged falls back to its
  // default, and everything else stays in use.
  const plain=x=>!!x && typeof x==='object' && !Array.isArray(x);
  function tidy(saved) {
    if(saved===undefined) return {};
    const c=plain(saved)?{...saved}:{};
    const strings=(list,fits=x=>x)=>Array.isArray(list)?list.filter(x=>typeof x==='string' && fits(x)):[];
    const each=(map,fix)=>Object.fromEntries(Object.entries(plain(map)?map:{}).map(([site,x])=>[site,fix(x)]).filter(([,x])=>x));
    const profile=x=>{
      if(!plain(x)) return;
      const p={...x};
      if(!modes.includes(p.mode)) delete p.mode;
      if('types' in p) p.types=strings(p.types);
      if(typeof p.clean!=='boolean') delete p.clean;
      return p;
    };
    // Up to 0.7.0, an exception for pictures from srcset had Firefox's own name.
    const images=rules=>{
      for(const key of Object.keys(rules)) if(key.endsWith('|imageset')) {rules[key.slice(0,-3)]??=rules[key];delete rules[key];}
      return rules;
    };
    const fixes={
      block:list=>strings(list,h=>domain(h)===h),allow:list=>strings(list,h=>domain(h)===h),
      sites:map=>each(map,x=>profile(x) && {...profile(x),rules:images(each(x.rules,v=>['allow','block'].includes(v) && v))}),
      families:map=>each(map,x=>{const p=profile(x);return p?.mode && p;}),
      hidden:map=>each(map,x=>{const list=strings(x);return list.length && list;}),
      mode:x=>modes.includes(x)?x:defaults.mode
    };
    for(const [key,usual] of Object.entries(defaults)) if(Object.hasOwn(c,key))
      c[key]=fixes[key]?fixes[key](c[key]):typeof c[key]===typeof usual?c[key]:usual;
    if(Object.hasOwn(c,'autoDefault') && typeof c.autoDefault!=='boolean') c.autoDefault=true;
    return c;
  }
  function suffix(h,set) {
    if (!set?.size) return '';
    while(h) {
      if(set.has(h)) return h;
      const i=h.indexOf('.');
      if(i<0) break;
      h=h.slice(i+1);
    }
    return '';
  }
  function clean(url) {
    const [base,hash='']=url.split(/#(.*)/s);
    const i=base.indexOf('?');
    if(i<0 || !/^https?:\/\//i.test(url)) return url;
    const parts=base.slice(i+1).split('&'), keep=[];
    for (const part of parts) {
      let key;
      try {key=decodeURIComponent(part.split('=',1)[0]);} catch {return url;}
      if(sensitive.test(key)) return url;
      if(!trackingKey.test(key)) keep.push(part);
    }
    if(keep.length===parts.length) return url;
    return base.slice(0,i)+(keep.length?'?'+keep.join('&'):'')+(url.includes('#')?'#'+hash:'');
  }
  // Hosts that My filters lets through although a scam or malware list names
  // them. @@||host^$document opens the site, and @@||host^ loads its files on
  // other pages. Chrome's rules for those lists can only leave out whole
  // hosts, so an exception with more conditions than that doesn't count.
  function exceptions(custom) {
    const visits=new Set(), files=new Set();
    if(custom.includes('@@||')) for(const [,h,options='all files'] of custom.matchAll(/^@@\|\|([a-z\d-]+(?:\.[a-z\d-]+)+)\^(?:\$(\S+))?[ \t]*\r?$/gim)) {
      if(/^(?:document|doc|all)$/i.test(options)) visits.add(h.toLowerCase());
      else if(options==='all files') files.add(h.toLowerCase());
    }
    return {visits,files};
  }
  // Local stand-ins for already blocked tag scripts live in stand-ins.js.
  // Base protection keeps working if that file is missing.
  const standIns=typeof module!=='undefined'?require('./stand-ins.js'):
    typeof StandIns!=='undefined'?StandIns:null;
  const ipv4=/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
  // Known malware hosts: a domain also covers its subdomains, an IP address
  // matches only itself. scams: the scam sites named by Fari List.
  // mine: what exceptions() found in My filters.
  function compile(config,pack,extra,profile=site=>config.sites[site],danger,scams=[],mine) {
    const allow=new Set(config.allow), block=new Set(config.block);
    const fake=new Set(scams);
    // The reason and kind of danger, or null.
    const spared=(h,visit)=>!!mine && !!(suffix(h,mine.visits) || !visit && suffix(h,mine.files));
    const risky=(h,visit)=>!config.malware || spared(h,visit)?null:danger?.size && (ipv4.test(h) ? danger.has(h) : suffix(h,danger))?['Malware site · URLhaus','malware']:
      fake.size && suffix(h,fake)?['Scam site · Fari List','scam']:null;
    function permits(h,type,site) {
      const exception=config.sites[site]?.rules?.[h+'|'+type];
      return exception==='allow' || (exception!=='block' && !!suffix(h,allow));
    }
    function alias(original,target,type,site) {
      if(!target || target===original || target===site || permits(original,type,site) || suffix(target,allow)) return false;
      return !!(suffix(target,pack)||suffix(target,builtin)||suffix(target,block));
    }
    // passed: the person chose Continue anyway for this host in this tab.
    // That skips only the malware decision; every other protection runs.
    // A decision carries its kind and, from a filter list, the filter itself,
    // so Fix this site can name what blocked something.
    function decide(d,site,mode,h=host(d.url),passed=false) {
      if(!h || !site || mode==='off') return null;
      if(d.type==='main_frame') {
        // A known malware or scam site gets a warning page instead of loading.
        const risk=passed?null:risky(h,true);
        if(risk && !suffix(h,allow) && config.sites[site]?.rules?.[h+'|main_frame']!=='allow')
          return {cancel:true,warn:true,danger:true,reason:risk[0],kind:risk[1]};
        // Only an explicit document filter can stop a page request. The
        // user must enable this independently of popup and redirect checks.
        if(config.documents && d.method==='GET' && !permits(h,d.type,site)) {
          const rule=extra?.match(d,site,h);
          if((rule?.all || rule?.yes?.includes('main_frame')) && !rule.allow) {
            return {cancel:true,reason:rule.name+' · document filter',kind:'list',rule};
          }
        }
        if((profile(site)?.clean ?? config.clean) && d.method==='GET') {
          const url=clean(d.url);
          if(url!==d.url) return {redirectUrl:url,reason:'Tracking parameters'};
        }
        return null;
      }
      // A site exception is exact. Global rules also cover subdomains.
      const prefs=config.sites[site];
      const exception=prefs?.rules?.[h+'|'+d.type];
      if(exception==='allow') return null;
      const deny=(reason,kind,rule)=>({cancel:true,reason,kind,rule});
      if(exception==='block') return deny('Site rule','site');
      if(suffix(h,allow)) return null;
      if(suffix(h,block)) return deny('Your blocklist','mine');
      const visit=d.type==='popup' || d.type==='redirect', risk=passed?null:risky(h,visit);
      // A redirect is a navigation, never an ordinary subresource.
      const matched=d.type==='redirect'?null:extra?.match(d,site,h);
      // Fari List names a scam site twice: ||host^$document is about visits, and
      // ||host^ is what blocks its files.
      if(risk && (visit || risk[1]==='malware' || matched && !matched.allow)) return {...deny(...risk),danger:true};
      if(matched?.substitute && !matched.allow && d.method==='GET' &&
         !['websocket','popup','redirect'].includes(d.type)) {
        return {redirectUrl:matched.substitute,reason:matched.name+' · local substitute',kind:'substitute',rule:matched};
      }
      const listBlock=matched && !matched.allow;
      if(!listBlock && h===site && !d.thirdParty && !/\/(?:pagead|gampad|adsbygoogle|prebid)/i.test(d.url)) return null;
      if(!matched?.allow) {
        const reason=listBlock?matched.name+' · filter':suffix(h,builtin)?'Ad or tracker domain':suffix(h,pack)?'HaGeZi Light':'';
        if(reason) {
          const rule=listBlock?matched:undefined;
          if(d.type==='script' && d.method==='GET' && standIns) {
            const redirectUrl=standIns.find(h,d.url);
            if(redirectUrl) return {redirectUrl,reason:'Local compatibility script',kind:'standin',rule};
          }
          return deny(reason,rule?'list':'server',rule);
        }
      }
      if(d.type==='popup' || d.type==='redirect') return null;
      if(!matched?.allow && /^(?:https?:\/\/[^/]+)\/(?:pagead\/|gampad\/ads(?:\?|$)|adsbygoogle\.js\b|prebid(?:\.min)?\.js\b)/i.test(d.url))
        return deny('Ad resource','address');
      if(d.thirdParty) {
        const flags=d.urlClassification?.thirdParty || [];
        if(flags.some(x=>trackers.has(x))) return deny('Firefox tracker match','tracker');
        if(config.fonts && d.type==='font') return deny('External font','font');
        if(mode==='maximum') return deny('Maximum · third party','profile');
        if(mode==='streaming' && ['ping','beacon','object'].includes(d.type)) return deny('Streaming · third party','profile');
        if(mode==='custom' && profile(site)?.types?.includes(d.type)) return deny('Custom · third party','profile');
        if(mode==='strict') {
          if(flags.includes('any_strict_tracking')) return deny('Strict tracker match','profile');
          if(['sub_frame','beacon','ping','object','script'].includes(d.type)) return deny('Strict · third party','profile');
        }
      }
      return null;
    }
    return Object.assign(decide,{alias,permits});
  }
  return {exceptions,tidy,plain,defaults,modes,builtin,host,domain,typed,list,checked,suffix,clean,compile};
})();
if(typeof module!=='undefined') module.exports=Engine;
