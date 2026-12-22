/* Fari Guard • GPL-3.0 • Which blocked request most likely broke a page, and
 * what allowing it would let through. Fix this site asks here. It works from
 * what the popup already shows: the host, the type, how often, and what
 * blocked it. Nothing is looked up, sent or saved. */
'use strict';
const Causes=(()=>{
  // The pages load lang.js first. Alone, as in the tests, this is English.
  const say=(text,values={})=>typeof Lang==='undefined'?text.replace(/\{(\w+)\}/g,(_,name)=>values[name]):Lang.t(text,values);
  const called=label=>typeof Lang==='undefined'?label:Lang.name(label);
  const join=(a,b)=>typeof Lang==='undefined'?a+' '+b:Lang.join(a,b);
  // How much a page usually misses a request of this type.
  const types={main_frame:120,media:50,redirect:50,sub_frame:45,script:42,xmlhttprequest:40,websocket:40,stylesheet:38,
    popup:30,object:20,font:12,image:12,other:5};
  // How likely the block hit something the page needs. Profiles, the person's
  // own filters and lists that remove parts of pages stop ordinary services.
  // Lists of ad and tracker servers rarely do. other: nothing of Fari Guard's
  // seems to block it, so allowing it here wouldn't help.
  const kinds={profile:35,font:35,site:30,mine:30,annoyance:20,linked:20,alias:10,address:10,ads:0,privacy:-10,
    standin:-15,server:-20,tracker:-20,substitute:-20,other:-100,malware:-500,scam:-500};
  const publicLists=['ads','privacy','linked'];
  // Words in a host name, as in cdn.example.com or player-api.example.com.
  const words=list=>new RegExp('(?:^|[.-])(?:'+list+')\\d*(?=[.-]|$)');
  const useful=words('login|signin|auth|accounts?|sso|captcha|recaptcha|hcaptcha|challenges?|pay|payments?|checkout|players?|videos?|stream|media|cdn|static|assets?|api|maps?|comments?|chat|support|consent');
  const adverts=words('ads?|adserver|adservice|advert|banners?|pixels?|track|tracker|tracking|analytics|metrics?|telemetry|beacons?|collect|collector|stats?|logs?|pops?|clicks?|doubleclick|googlesyndication');
  // What a filter covers: a whole server, some addresses on one server, or
  // any address that looks like this.
  function reach(filter) {
    if(!filter) return '';
    if(!filter.startsWith('||')) return 'pattern';
    return /^\|\|[^/^*$]+\^?(?:\$|$)/.test(filter)?'server':'part';
  }
  // From here up, one row stands out enough to name it.
  const LIKELY=50;
  function score(row,{family='',tried=[]}={}) {
    let n=types[row.type]??0;
    // Of several causes, the one most likely to be a mistake counts.
    const by=row.by||[];
    if(by.length) n+=Math.max(...by.map(({kind,filter})=>{
      const covers=publicLists.includes(kind)?reach(filter):'';
      return (kinds[kind]??0)+(covers==='pattern'?20:covers==='part'?5:covers==='server'?-20:0);
    }));
    if(useful.test(row.host)) n+=15;
    if(adverts.test(row.host)) n-=15;
    if(own(row.host,family)) n+=20;
    // A page that keeps asking misses the answer.
    n+=Math.min(5,(row.count||1)-1);
    if(tried.includes(row.key)) n-=200;
    return n;
  }
  const own=(host,family)=>!!family && (host===family || host.endsWith('.'+family));
  // One sentence on why this row comes first.
  function why(row,{family=''}={}) {
    const by=row.by||[], has=kind=>by.find(b=>b.kind===kind);
    const profile=has('profile')||has('font');
    if(row.type==='main_frame') return say('You tried to open this address and it was stopped.');
    if(has('site')) return say('You chose to block this on this site.');
    if(has('mine')) return say('It’s blocked by a rule of your own.');
    if(profile) {
      const name=called(profile.list);
      if(profile.kind==='font') return by.length>1?say('The {name} setting blocks part of it.',{name}):say('The {name} setting blocks it. No filter list does.',{name});
      return by.length>1?say('Your {name} blocks part of it.',{name}):say('Your {name} blocks it. No filter list does.',{name});
    }
    if(has('annoyance')) return say('{list} removes extras that some pages can’t do without.',{list:called(has('annoyance').list)});
    if(own(row.host,family)) return say('It belongs to this site.');
    if(by.some(b=>reach(b.filter)==='pattern')) return say('Its filter matches any address with that text, so it can catch more than ads.');
    if(useful.test(row.host)) return say('Its name suggests something the page uses.');
    return say({media:'A player has nothing to play without it.',sub_frame:'Players, sign-in and payments often run in frames.',
      xmlhttprequest:'Pages load their content this way.',websocket:'Pages keep live content up to date this way.',
      stylesheet:'A page can lose its layout without it.',script:'Pages often stop working when a script is missing.'}[row.type]||
      'Pages often need requests like this one.');
  }
  // The rows, most likely cause first. likely marks the first one when it
  // stands out. Rows that are equal keep the order they came in.
  function rank(rows,about={}) {
    const out=rows.map(row=>({row,score:score(row,about),tried:!!about.tried?.includes(row.key)}))
      .sort((a,b)=>b.score-a.score);
    if(out[0]?.score>=LIKELY) {out[0].likely=true;out[0].why=why(out[0].row,about);}
    return out;
  }
  // What Try and Keep on site let through: one type, one exact host, this site.
  const things={script:'Allowing it lets {site} load all scripts from {host}.',image:'Allowing it lets {site} load all images from {host}.',
    media:'Allowing it lets {site} load all audio and video from {host}.',font:'Allowing it lets {site} load all fonts from {host}.',
    stylesheet:'Allowing it lets {site} load all stylesheets from {host}.',object:'Allowing it lets {site} load all plug-ins from {host}.',
    main_frame:'Allowing it lets you open {host} from {site}.',popup:'Allowing it lets {site} open pop-ups to {host}.',
    redirect:'Allowing it lets {site} send you on to {host}.',
    sub_frame:'Allowing it lets {host} show frames on {site}. Requests inside them are still filtered.',
    xmlhttprequest:'Allowing it lets {site} exchange data with {host}.',ping:'Allowing it lets {site} send reports to {host}.'};
  Object.assign(things,{websocket:things.xmlhttprequest,beacon:things.ping,csp_report:things.ping});
  function effect({type,host,by=[]},site) {
    const text=say(things[type]||'Allowing it lets {site} load all other requests from {host}.',{site,host});
    if(by.some(b=>b.kind==='malware')) return join(text,say('This is a known malware site. Leave it blocked.'));
    if(by.some(b=>b.kind==='scam')) return join(text,say('This is a known scam site. Leave it blocked.'));
    return by.some(b=>['server','tracker','privacy','alias'].includes(b.kind))?join(text,say('It may track you.')):text;
  }
  return {rank,effect,reach,LIKELY};
})();
if(typeof module!=='undefined') module.exports=Causes;
