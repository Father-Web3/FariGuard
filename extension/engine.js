/* Fari Guard • pure policy functions */
'use strict';
const Engine = (() => {
  const defaults = {mode:'balanced', clean:false, cname:false, redirects:false, documents:false, auto:false, cosmetic:true, popups:true, fonts:false, badge:true,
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
  function domain(s) {
    const h=s.trim().toLowerCase().replace(/\.$/,'');
    if(h.length>253 || !h.includes('.') || !h.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))) return '';
    return h;
  }
  function list(text, requireHeader=true) {
    const lines=text.split(/\r?\n/);
    const count=Number(text.match(/^# Number of entries:\s*(\d+)/m)?.[1]);
    const version=text.match(/^# Version:\s*([\d.]+)/m)?.[1];
    if(requireHeader && (!text.startsWith("# Title: HaGeZi's Multi LIGHT") || !version || !(count>=20000 && count<=300000)))
      throw Error('Unrecognized list header');
    const set=new Set();
    for (let line of lines) {
      line=line.trim();
      if(!line || line.startsWith('#')) continue;
      const h=domain(line);
      if(!h) throw Error('Invalid domain in list');
      set.add(h);
    }
    if(requireHeader && set.size!==count) throw Error('Incomplete list');
    return {set,version};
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
  // Original local stand-ins. Only exact, already blocked HTTPS script endpoints qualify.
  const replacements=new Map([
    ['www.google-analytics.com/analytics.js', `(()=>{
      const name=window.GoogleAnalyticsObject||'ga';
      if(name!=='ga')return;
      const queue=window[name]?.q||[];
      const ga=(...args)=>{
        const last=args[args.length-1];
        const cb=typeof args[0]==='function'?args[0]:last?.hitCallback||
          (args[1]==='hitCallback'?last:null);
        if(typeof cb==='function')setTimeout(()=>cb(),0);
      };
      ga.loaded=true;ga.getAll=()=>[];ga.getByName=()=>undefined;
      window[name]=ga;
      if(Array.isArray(queue))for(const entry of queue)ga(...entry);
    })();`],
    ['www.googletagmanager.com/gtm.js', `(()=>{
      const layer=window.dataLayer=window.dataLayer||[];
      if(!Array.isArray(layer))return;
      const notify=item=>{if(typeof item?.eventCallback==='function')setTimeout(()=>item.eventCallback(),0);};
      layer.forEach(notify);
      const push=layer.push.bind(layer);
      layer.push=(...items)=>{items.forEach(notify);return push(...items);};
    })();`],
    ['securepubads.g.doubleclick.net/tag/js/gpt.js', `(()=>{
      const tag=window.googletag=window.googletag||{};
      const queue=tag.cmd||[];
      const run=fn=>{if(typeof fn==='function')setTimeout(fn,0);return 1;};
      const slot={addService(){return this},setTargeting(){return this},setCollapseEmptyDiv(){return this}};
      const service={...slot,refresh(){},enableSingleRequest(){},getSlots(){return []},addEventListener(){}};
      Object.assign(tag,{cmd:{push:run},display(){},enableServices(){},destroySlots:()=>true,
        pubads:()=>service,defineSlot:()=>slot,defineOutOfPageSlot:()=>slot});
      if(Array.isArray(queue))queue.forEach(run);
    })();`]
  ].map(([key,body])=>[key,'data:application/javascript,'+encodeURIComponent(body)]));
  const replacementHosts=new Set([...replacements.keys()].map(path=>path.split('/')[0]));
  function compile(config,pack,extra,profile=site=>config.sites[site]) {
    const allow=new Set(config.allow), block=new Set(config.block);
    function permits(h,type,site) {
      const exception=config.sites[site]?.rules?.[h+'|'+type];
      return exception==='allow' || (exception!=='block' && !!suffix(h,allow));
    }
    function alias(original,target,type,site) {
      if(!target || target===original || target===site || permits(original,type,site) || suffix(target,allow)) return false;
      return !!(suffix(target,pack)||suffix(target,builtin)||suffix(target,block));
    }
    function decide(d,site,mode,h=host(d.url)) {
      if(!h || !site || mode==='off') return null;
      if(d.type==='main_frame') {
        // Only an explicit document filter can stop a page request. The
        // user must enable this independently of popup and redirect checks.
        if(config.documents && d.method==='GET' && !permits(h,d.type,site)) {
          const rule=extra?.match(d,site,h);
          if((rule?.all || rule?.yes?.includes('main_frame')) && !rule.allow) {
            return {cancel:true,reason:rule.name+' · document filter'};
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
      const deny=reason=>({cancel:true,reason});
      if(exception==='block') return deny('Site rule');
      if(suffix(h,allow)) return null;
      if(suffix(h,block)) return deny('Your blocklist');
      // A redirect is a navigation, never an ordinary subresource.
      const matched=d.type==='redirect'?null:extra?.match(d,site,h);
      if(matched?.substitute && !matched.allow && d.method==='GET' &&
         !['websocket','popup','redirect'].includes(d.type)) {
        return {redirectUrl:matched.substitute,reason:matched.name+' · local substitute'};
      }
      const listBlock=matched && !matched.allow;
      if(!listBlock && h===site && !d.thirdParty && !/\/(?:pagead|gampad|adsbygoogle|prebid)/i.test(d.url)) return null;
      if(!matched?.allow) {
        const reason=listBlock?matched.name+' · filter':suffix(h,builtin)?'Ad or tracker domain':suffix(h,pack)?'HaGeZi Light':'';
        if(reason) {
          if(d.type==='script' && d.method==='GET' && replacementHosts.has(h) && d.url.startsWith('https://'+h+'/')) {
            const redirectUrl=replacements.get(h+new URL(d.url).pathname);
            if(redirectUrl) return {redirectUrl,reason:'Local compatibility script'};
          }
          return deny(reason);
        }
      }
      if(d.type==='popup' || d.type==='redirect') return null;
      if(!matched?.allow && /^(?:https?:\/\/[^/]+)\/(?:pagead\/|gampad\/ads(?:\?|$)|adsbygoogle\.js\b|prebid(?:\.min)?\.js\b)/i.test(d.url))
        return deny('Ad resource');
      if(d.thirdParty) {
        const flags=d.urlClassification?.thirdParty || [];
        if(flags.some(x=>trackers.has(x))) return deny('Firefox tracker match');
        if(config.fonts && d.type==='font') return deny('External font');
        if(mode==='maximum') return deny('Maximum · third party');
        if(mode==='streaming' && ['ping','beacon','object'].includes(d.type)) return deny('Streaming · third party');
        if(mode==='custom' && profile(site)?.types?.includes(d.type)) return deny('Custom · third party');
        if(mode==='strict') {
          if(flags.includes('any_strict_tracking')) return deny('Strict tracker match');
          if(['sub_frame','beacon','ping','object','script'].includes(d.type)) return deny('Strict · third party');
        }
      }
      return null;
    }
    return Object.assign(decide,{alias,permits});
  }
  return {defaults,modes,host,domain,list,suffix,clean,compile};
})();
if(typeof module!=='undefined') module.exports=Engine;
