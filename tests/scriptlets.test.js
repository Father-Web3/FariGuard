'use strict';
// Scriptlets in both builds: which filters are read, and what each function
// does. tests/browser/scriptlets.py has them on real pages.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const root=folder=>require('node:path').join(__dirname,'..',folder)+'/';
const folders=['extension','chromium/src'], file=(folder,name)=>fs.readFileSync(root(folder)+name,'utf8');

test('both builds have the same functions and read the same filters',()=>{
  for(const name of ['scriptlets.js','page-fixes.js']) assert.equal(file(folders[0],name),file(folders[1],name));
  assert.ok(!/\beval\b\s*\(|new Function|\bimport\(|new RegExp|insertAdjacent|innerHTML|document\.write\(/.test(file(folders[0],'page-fixes.js')),'nothing in it runs text');
  assert.ok(!/new RegExp|\beval\(|new Function/.test(file(folders[0],'scriptlets.js')));
});

for(const folder of folders) {
  const load=name=>require(root(folder)+name);
  global.FilterSyntax=load('syntax.js');global.FariLayout=load('layout.js');
  FilterSyntax.installSuffixes(file(folder,'public_suffix_list.dat'));
  const Filters=load('rules.js'), Scriptlets=load('scriptlets.js');
  const read=text=>Scriptlets.parse('+js('+text+')',{valid:s=>!/[{}]/.test(s)});
  const of=(lists,site='news.test')=>Filters.compile(typeof lists==='string'?{Personal:lists}:lists).scripts(site);

  test(folder+': values that fit',()=>{
    for(const [text,job] of [
      ['set-cookie, cookie_consent, rejected',['cookie','cookie_consent','rejected',{}]],
      ['set-cookie.js, a, 1, , reload, 1',['cookie','a','1',{reload:true}]],
      ['set-cookie, a, 1, /, .news.test',['cookie','a','1',{domain:'news.test'}]],
      ['set-cookie, page_language, 1',['cookie','page_language','1',{}]],['set-cookie, cookie_terms_accepted, 1',['cookie','cookie_terms_accepted','1',{}]],
      ['set-cookie-reload, a, true, /',['cookie','a','true',{reload:true}]],
      ['set-cookie, cookies_confirmed_18, 4',['cookie','cookies_confirmed_18','4',{}]],['set-cookie, popup-418, 0',['cookie','popup-418','0',{}]],
      ['set, page.original, true',['set',['page','original'],['v',true]]],['set, featureFlagEnabled, true',['set',['featureFlagEnabled'],['v',true]]],
      ['set-local-storage-item, a:b, emptyObj',['note','local','a:b','{}']],
      ['set-local-storage-item, a,',['note','local','a','']],
      ['set-session-storage-item, a, 12',['note','session','a','12']],
      ['set, window.a.b, noopFunc',['set',['a','b'],['f']]],
      ["set-constant, a, ''",['set',['a'],['v','']]],
      ['acis, $, adblock',['stopScript',['$'],{any:[[false,false,['adblock'],[]]]}]],
      ['aopr, Object.prototype.adv',['stopUse','read',['Object','prototype','adv']]],
      ['nostif, , 3000',['stopTimer','setTimeout',null,[3000,false]]],
      ['nostif, !own, !100',['stopTimer','setTimeout',{not:true,any:[[false,false,['own'],[]]]},[100,true]]],
      ['nano-sib, tick, *, 0.02',['fastTimer','setInterval',{any:[[false,false,['tick'],[]]]},null,0.02]],
      ['aeld, /^(?:click|copy)$/',['stopListener',['click','copy'],null]],
      ['aeld, , a\\,b',['stopListener',[],{any:[[false,false,['a,b'],[]]]}]],
      ['prevent-fetch, ads.test method:HEAD mode:no-cors, , opaque',['answer','fetch',{url:{any:[[false,false,['ads.test'],[]]]},method:'HEAD',mode:'no-cors'},'','opaque']],
      ['no-xhr-if, /^https:\\/\\/a\\.test.*x|two$/i',['answer','xhr',{url:{fold:true,any:[[true,false,['https://a.test','x'],[false]],[false,true,['two'],[]]]}},'','']],
      ['nowoif',['stopWindow',null,false]],['nowoif, !own, 10',['stopWindow',{not:true,any:[[false,false,['own'],[]]]},true]],
      ['json-prune, ads.[].url *.x, ads',['prune',[['ads','[]','url'],['*','x']],[['ads']]]],
      ['rmnt, script, adblock',['clearText','script',{any:[[false,false,['adblock'],[]]]}]]
    ]) assert.deepEqual(read(text)?.job,job,text);
    assert.deepEqual(read('rc, a|b, body, stay').task,{mutation:'class',key:'a|b',selector:'body'});
    assert.deepEqual(read('ra, onclick').task,{mutation:'attr',key:'onclick',selector:'[onclick]'});
  });

  test(folder+': everything else is refused',()=>{
    for(const text of ['','eval, alert(1)','trusted-set-cookie, a, b','constructor, a','noeval','href-sanitizer, a, ?url','set-attr, a, href, x',
      'set-cookie','set-cookie, a','set-cookie, a, hello','set-cookie, a, 12345','set-cookie, a, x; domain=b','set-cookie, a b, 1','set-cookie, a=b, 1','set-cookie, a;b, 1',
      'set-cookie, a, 1, none','set-cookie-reload, a, 1, none, reload, 1',
      // A person's age, and terms.
      'set, isAdult, true','set, ageGate.passed, true','set, user.ageVerified, true','set, acceptTerms, trueFunc','set, isOver18, true','set, is_18_plus, true','set, mature.ok, true',
      'set-cookie, 18plus, 1','set-cookie, .18OK, true','set-cookie, mature_ok, yes','set-cookie, majorConfirmed, 1','set-cookie, underage, false','set-cookie, can_see_nsfw, 1','set-cookie, is_legal, yes','set-cookie, tosChangedAccepted, 1','set-local-storage-item, tosAccepted, true',
      // Where well-known sites keep a sign-in, and checks of origin and markup.
      ...['li_at','c_user','xs','ct0','twid','SAPISID','HSID','SSID','LSID','OSID','SIDCC','connect.sid','remember_me','rememberMe','wordpress_logged_in_ab12','user_id','at-main','x-main','myacinfo','NID_AUT'].map(n=>'set-cookie, '+n+', 1'),
      'set, checkOrigin, trueFunc','set, isAllowedOrigin, trueFunc','set, app.originCheck.on, false','set, xssFilter, noopFunc','set, safeHtml, noopFunc',
      'set-cookie, session_id, 1','set-cookie, XSRF-TOKEN, 1','set-cookie, __Host-a, 1','set-cookie, sid, 1','set-cookie, over18, 1','set-cookie, ageVerified, true','set-cookie, age_gate, 1','set-cookie, _ageVerified, 1','set-local-storage-item, isAnAdult, true','set-cookie, terms-accepted, 1','set-local-storage-item, c_tos, 1','set-cookie, a, 1, /own','set-cookie, a, 1, , domain, b/c','set-cookie, a, 1, , reload','set-cookie, a, 1, , other, 1',
      'set-local-storage-item, a, $remove$','set-local-storage-item, authToken, true','set-local-storage-item, /a/, true','set-local-storage-item, a, <b>','set-local-storage-item, a, 1, x',
      'set, a, hello','set, a','set, a.__proto__.b, true','set, a.constructor, true','set, Object.prototype.a, true','set, navigator.webdriver, false','set, document.cookie, true','set, document.domain, 1','set, location, 1',
      'set, crypto.subtle, undefined','set, fetch, noopFunc','set, DOMPurify.isSupported, false','set, app.csrfToken, 1','set, a[0], 1','set, a(), 1','set, a, 1, 2','set, trustedTypes, undefined',
      'acs, a b, x','acs, document.write','acs, a, /(b/','acs, a, /[ab]{3}cde/','acs, a, x, y, z','aopr','aopr, a, b','aopr, crypto.subtle','aost, a','nostif','nostif, a, b','nostif, , ','nano-stb, , 100','nano-stb, tick, *, 50','nano-stb, tick, *, 0',
      'aeld','aeld, a b','prevent-fetch','prevent-fetch, a','prevent-fetch, *','prevent-fetch, /.*/','prevent-fetch, method:POST','prevent-fetch, ads.test, <script>','prevent-fetch, body:x','no-xhr-if, ads.test, , other',
      'nowoif, 0','nowoif, a, https://b.test','nowoif, own, 10, blank','json-prune','json-prune, *','json-prune, $.a[?(@.b)]','rmnt, script','rmnt, div, abc','rmnt, script, ab',
      'ra, integrity, script','ra, sandbox, iframe','ra, nonce','ra, action, form','ra, value, input','rc','rc, a b','rc, a, div{}','ra, onclick, a, x']) assert.equal(read(text),undefined,text);
    assert.equal(Scriptlets.parse('+js(set-cookie, a, 1) x'),undefined);
    assert.equal(Scriptlets.parse('+js()'),undefined);
  });

  test(folder+': only for named sites, and never from a list added by link',()=>{
    const line='##+js(set-cookie, a, 1)';
    assert.equal(of(line),null);assert.equal(of('~other.test'+line),null);assert.equal(of('test'+line),null);
    assert.deepEqual(of('news.test'+line),{site:[['cookie','a','1',{}]],page:[],tasks:[]});
    assert.ok(of('news.test'+line,'www.news.test'));assert.equal(of('www.news.test'+line),null);
    assert.ok(of('news.test,~old.news.test'+line));assert.equal(of('news.test,~old.news.test'+line,'old.news.test'),null);
    assert.ok(of('news.*'+line,'news.com'));assert.equal(of('news.*'+line,'news.unknown'),null);
    assert.ok(of({AdGuardCookies:'news.test'+line}));assert.equal(of({Link1:'news.test'+line}),null);
    const {stats}=Filters.compile({Link1:'news.test'+line,Personal:'news.test'+line+'\nnews.test##+js(other, 1)\n'+line});
    assert.equal(stats.Link1.skipped,1);assert.equal(stats.Personal.cosmetic,1);assert.equal(stats.Personal.skipped,2);assert.equal(stats.Personal.network,0);assert.equal(stats.Personal.networkSkipped,0);
    // It is neither a hiding filter nor a request filter.
    const index=Filters.compile({Personal:'news.test'+line});
    assert.deepEqual(index.styles('news.test').hide,[]);assert.equal(index.styles('news.test').tasks,undefined);
  });

  test(folder+': exceptions',()=>{
    const two='news.test##+js(set-cookie, a, 1)\nnews.test##+js(acs, $, adblock)\nnews.test##+js(rc, x, body)\n';
    const left=(more,site)=>{const s=of(two+more,site);return s && [s.site.length,s.page.length,s.tasks.length].join('');};
    assert.equal(left(''),'111');
    assert.equal(left('news.test#@#+js(set-cookie, a, 1)'),'011');
    assert.equal(left('news.test#@#+js(set-cookie.js,a,1)'),'011','spaces and .js make no difference');
    assert.equal(left('news.test#@#+js(abort-current-inline-script, $, adblock)'),'101','another name of the same function');
    assert.equal(left('news.test#@#+js(set-cookie, a, 0)'),'111');
    assert.equal(left('news.test#@#+js()'),null);assert.equal(left('#@#+js()'),null);assert.equal(left('#@#+js(rc, x, body)'),'110');
    assert.equal(left('www.news.test#@#+js()'),'111');assert.equal(left('www.news.test#@#+js()','www.news.test'),null);
    assert.equal(left('@@||news.test^$generichide\n#@#+js()'),null);
    // These are about hiding.
    for(const kind of ['elemhide','specifichide','generichide']) assert.equal(left('@@||news.test^$'+kind),'111',kind);
    assert.equal(of({AdGuardBase:two,Link1:'news.test#@#+js()'}),null);
  });

  test(folder+': limits for one site, in one list and in all',()=>{
    const many=n=>Array.from({length:n},(_,i)=>'news.test##+js(set-cookie, a'+i+'x, 1)').join('\n');
    assert.equal(of(many(100)).site.length,40);
    const {stats}=Filters.compile({Personal:many(100)});
    assert.equal(stats.Personal.limited,60);
    assert.equal(of({A:many(40),B:many(80).split('\n').slice(40).join('\n')}).site.length,60);
    assert.ok(Filters.compile({Personal:many(100)+'\nnews.test##.ad'}).styles('news.test').hide.includes('.ad'),'hiding filters have their own limit');
  });

  test(folder+': the prepared lists give the same',()=>{
    const lists={Personal:'news.test##+js(set-cookie, a, 1)\nnews.*#@#+js(acs, $, adblock)',AdGuardBase:'news.test,b.test##+js(acs, $, adblock)\nb.test##+js(rc, x)'};
    const now=Filters.compile(lists), then=Filters.load(Filters.prepare(lists),now.stats);
    for(const site of ['news.test','b.test','c.test']) assert.deepEqual(then.scripts(site),now.scripts(site));
    assert.deepEqual(then.styles('b.test'),now.styles('b.test'));
  });
}

// What the functions do that a page can't show easily.
const PageFixes=require('../extension/page-fixes.js');
function world(extra={}) {
  const cookies=new Map(), context=vm.createContext({console,URL,Event,EventTarget,setTimeout,clearTimeout,setInterval,clearInterval,Response,Request,Headers,...extra});
  vm.runInContext(`globalThis.window=globalThis;globalThis.location={hostname:'news.test',protocol:'https:'};
    globalThis.addEventListener=()=>{};globalThis.document={currentScript:null,addEventListener() {}};`,context);
  Object.defineProperty(context.document,'cookie',{get:()=>[...cookies].map(([k,v])=>k+'='+v).join('; '),set:v=>{const [,k,x]=/^([^=]+)=([^;]*)/.exec(v);cookies.set(k,x);context.last=v;}});
  const run=(part,...jobs)=>vm.runInContext('('+PageFixes[part]+')',context)('news.test',jobs);
  return {context,cookies,run,js:code=>vm.runInContext(code,context)};
}

test('a cookie is an answer for this browser session, and never replaces what the site saved',()=>{
  const {context,cookies,run}=world();
  run('site',['cookie','a','1',{}]);assert.equal(context.last,'a=1; path=/; SameSite=Lax; Secure');
  cookies.set('b','true');run('site',['cookie','b','false',{}]);assert.equal(cookies.get('b'),'false');
  cookies.set('c','eyJhbGciOi.own.value');run('site',['cookie','c','1',{}]);assert.equal(cookies.get('c'),'eyJhbGciOi.own.value');
  run('site',['cookie','d','1',{domain:'other.test'}]);assert.ok(!cookies.has('d'));
});
test('a page is loaded again only for a cookie that is new and was taken',()=>{
  const sent=[], {cookies,run}=world({chrome:{runtime:{sendMessage:async m=>{sent.push(m.action);}}}});
  run('site',['cookie','a','1',{reload:true}]);assert.deepEqual(sent,['again']);
  run('site',['cookie','a','1',{reload:true}]);assert.equal(sent.length,1);
  cookies.set=()=>{};run('site',['cookie','b','1',{reload:true}]);assert.equal(sent.length,1);
});
test('a note in the site’s storage replaces only another such word',()=>{
  const kept=new Map([['long','{"theme":"dark"}'],['word','unset']]);
  const {run}=world({localStorage:{getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v)}});
  for(const name of ['long','word','new']) run('site',['note','local',name,'true']);
  assert.deepEqual([...kept],[['long','{"theme":"dark"}'],['word','true'],['new','true']]);
});
test('nothing happens on another site, and one function that fails stops no other',()=>{
  const {run,js,context}=world();
  js("location.hostname='other.test'");run('page',['set',['a'],['v',1]]);assert.equal(js('typeof a'),'undefined');
  js("location.hostname='news.test'");
  run('page',['unknown',1],['set',null,null],['stopUse','read',[]],['set',['a'],['v',1]]);assert.equal(js('a'),1);assert.ok(context);
});
test('constants wait for their owner and stay',()=>{
  const {run,js}=world();
  run('page',['set',['app','ads','on'],['v',false]],['set',['app','user'],['v',null]],['set',['wall'],['f',false]],['set',['list'],['a']]);
  assert.equal(js('app={ads:{on:true,other:1}};[app.ads.on,app.ads.other,app.user].join()'),'false,1,');
  assert.equal(js('app.ads.on=true;app.ads={on:true};app.ads.on'),false);
  assert.equal(js('wall=()=>1;wall()'),false);assert.equal(js('list===list && Array.isArray(list)'),true);
  // What the browser provides stays.
  run('page',['set',['Math'],['v',null]],['set',['encodeURI'],['f']],['set',['Promise','prototype','then'],['f']]);assert.equal(js('Math.max(1,2)+encodeURI("a")+typeof Promise.resolve().then(()=>1)'),'2aobject');
});
test('several filters for one object that isn’t there yet all count',()=>{
  const {run,js}=world();
  run('page',['set',['late','a'],['v',1]],['set',['late','deep','b'],['v',2]],['set',['late','deep','c'],['v',3]],['stopUse','read',['late','d']]);
  js('late={a:0,deep:{b:0,c:0,own:4}}');
  assert.equal(js('[late.a,late.deep.b,late.deep.c,late.deep.own].join()'),'1,2,3,4');assert.throws(()=>js('late.d'));
  js('late.deep={}');assert.equal(js('[late.deep.b,late.deep.c].join()'),'2,3');
});
test('a stopped script stops where it uses the name, and others go on',()=>{
  const {run,js,context}=world();
  run('page',['stopScript',['spy'],{any:[[false,false,['adwall'],[]]]}],['stopUse','read',['trap','x']]);
  context.document.currentScript={textContent:'has adwall inside'};assert.throws(()=>js('spy'),/ReferenceError|Error/);
  context.document.currentScript={textContent:'fine'};assert.equal(js('spy=3;spy'),3);
  assert.throws(()=>js('trap={x:1};trap.x'));assert.equal(js('trap.y=2;trap.y'),2);
});
test('text conditions: order, line ends, start, end, case and not',()=>{
  const Scriptlets=require('../extension/scriptlets.js');
  const stops=(text,source)=>{
    const seen=[], w=world({setTimeout:f=>{seen.push(String(f));return 1;}});
    w.run('page',Scriptlets.parse('+js(nostif, '+text+')').job);
    w.context.source=source;w.js('setTimeout({toString:()=>1} && source)');
    return seen[0]!==source;
  };
  assert.ok(stops('ab','xaby'));assert.ok(!stops('ab','xaBy'));assert.ok(stops('/AB/i','xaby'));
  assert.ok(stops('/a.*b/','a--b'));assert.ok(!stops('/a.*b/','a\nb'));assert.ok(stops('/a[\\s\\S]*b/','a\nb'));assert.ok(stops('/a.*b/','a\na-b'));
  assert.ok(!stops('/a.*b/','b-a'));assert.ok(stops('/^ab/','abc'));assert.ok(!stops('/^bc/','abc'));assert.ok(stops('/bc$/','abcbc'));assert.ok(!stops('/ab$/','abc'));
  assert.ok(stops('!zz','ab'));assert.ok(!stops('!ab','ab'));
});
test('text conditions give what a regular expression would, in a time that grows with the text only',()=>{
  const Scriptlets=require('../extension/scriptlets.js');
  const source=PageFixes.page.toString(), body=source.slice(source.indexOf('const fits='),source.indexOf('\n    };\n',source.indexOf('const fits='))+7);
  assert.ok(PageFixes.site.toString().includes(body),'both functions have the same copy');
  const fits=vm.runInThisContext('(()=>{const {apply}=Reflect,{indexOf,slice,toLowerCase}=String.prototype,MOST=1000000;const at=(text,piece,from)=>apply(indexOf,text,[piece,from]), cut=(text,from,to)=>apply(slice,text,[from,to]), lower=text=>apply(toLowerCase,text,[]);'+body+'return fits;})()');
  const parse=text=>Scriptlets.parse('+js(aeld, , '+text+')')?.job[2];
  let random=7;
  const pick=list=>list[(random=random*48271%2147483647)%list.length];
  let tried=0;
  for(let i=0;i<20000;i++) {
    const one=()=>pick(['','','^'])+pick(['a','b','ab','ba'])+pick(['','.*b','.*ab','[\\s\\S]*a','[\\s\\S]*ab','.*a[\\s\\S]*b','[\\s\\S]*a.*b','.*a.*b'])+pick(['','','$']);
    const pattern=one()+pick(['','|'+one()]), flag=pick(['','i']), find=parse('/'+pattern+'/'+flag);
    if(!find) continue;
    const text=Array.from({length:pick([0,1,3,6,12])},()=>pick(['a','b','A','c','\n'])).join('');
    tried++;assert.equal(fits(text,find),new RegExp(pattern,flag).test(text),JSON.stringify([pattern,flag,text]));
  }
  assert.ok(tried>5000);
  const many=parse('/'+Array.from({length:12},(_,i)=>'e[\\s\\S]*zq'+'abcdefghijkl'[i]+'#').join('|')+'/'), line=parse('/e.*zqa#/');
  for(const [find,text] of [[many,'e '.repeat(500000)],[line,'e '.repeat(500000)],[line,'e \n'.repeat(300000)],[many,'e '.repeat(3000000)]]) {
    const start=performance.now();
    assert.equal(fits(text,find),false);
    const took=performance.now()-start;
    assert.ok(took<400,took+' ms');
  }
});
test('nothing the page replaces later is used, and nothing is handed to it',()=>{
  const adwall={any:[[false,false,['adwallword'],[]]]}, {run,js,context}=world({ProgressEvent:Event,Headers:class {},Response:class {constructor(body) {this.body=body;}json() {}}});
  js(`class XMLHttpRequest extends EventTarget {open() {} send() {this.sent=true;}}globalThis.XMLHttpRequest=XMLHttpRequest;globalThis.open=()=>'opened';globalThis.fetch=async()=>'asked';`);
  js('document.baseURI="https://news.test/"');
  run('page',['stopTimer','setTimeout',adwall,null],['fastTimer','setTimeout',{any:[[false,false,['countword'],[]]]},[9000,false],0.001],['stopListener',['click'],adwall],['stopWindow',adwall,false],
    ['answer','fetch',{url:{fold:true,any:[[true,false,['https://','adwallword'],[true]]]},method:'GET'},'{}',''],['answer','xhr',{url:adwall},'[1]',''],['prune',[['ads','[]','x'],['gone']],[['ads']]],
    ['set',['late','constword'],['v',5]],['stopUse','read',['late','trapword']],['stopScript',['late','scriptword'],adwall],['stopCaller',['late','callword'],{any:[[false,false,['wallCaller'],[]]]}]);
  const seen=js(`(()=>{
    const seen=[], words=/adwallword|countword|constword|trapword|scriptword|callword|wallCaller/, {apply,ownKeys,getOwnPropertyDescriptor:about,defineProperty:define}=Reflect, test=RegExp.prototype.test, text=JSON.stringify;
    let busy=false;
    const look=(name,values)=>{if(busy) return;busy=true;try {const said=text(values,(k,v)=>typeof v==='function'||typeof v==='symbol'?undefined:v);if(apply(test,words,[said])) seen[seen.length]=name+': '+said;} catch {}busy=false;};
    const kinds={String,Array,RegExp,Map,WeakMap,Function,Promise,Object,Number,Error};
    const owners=[['Reflect',Reflect],['Object.',Object],['Promise.',Promise],['Array.',Array],['Iterator',Object.getPrototypeOf([][Symbol.iterator]())]];
    for(const name in kinds) if(kinds[name]!==Object) owners.push([name,kinds[name].prototype]);
    // Replaced only when all of them are known: this script needs them itself until then.
    const jobs=[];
    for(const [name,owner] of owners) for(const key of ownKeys(owner)) {
      const it=about(owner,key), was=it.value||it.get, label=name+String(key), spy=function(...args) {look(label,[this,args]);return busy?apply(was,this,args):undefined;};
      if(key==='constructor' || key==='addEventListener' || !it.configurable || typeof was!=='function') continue;
      // Everything the page gives back is wrong, as in one that wants to stop the filters.
      jobs.push([owner,key,Object.assign(Object.create(null),it,it.value?{value:spy}:{get:spy})]);
    }
    for(const key of ['not','fold','find','fixed','apply','method','mode','url'])
      jobs.push([Object.prototype,key,Object.assign(Object.create(null),{configurable:true,get() {look('Object.prototype.'+key,[this]);}})]);
    for(const name of ['Number','URL','Response','Headers','String','Event','ProgressEvent','Promise','Array'])
      jobs.push([globalThis,name,Object.assign(Object.create(null),{configurable:true,writable:true,enumerable:false,value() {throw 1;}})]);
    Error.prepareStackTrace=()=>'';Error.stackTraceLimit=0;
    for(let i=0;i<jobs.length;i++) define(jobs[i][0],jobs[i][1],jobs[i][2]);
    return seen;
  })()`);
  const result=js(`(()=>{
    const out={}, tell=(name,f)=>{try {out[name]=f();} catch(e) {out[name]='stopped';}};
    out.late=[];const push=v=>{out.late[out.late.length]=v;};
    setTimeout(()=>{'adwallword';push('adwall');},1);setTimeout(()=>{push('own');},1);setTimeout(()=>{'countword';push('count');},9000);
    const target=new EventTarget();
    target.addEventListener('click',()=>{'adwallword';push('listener');});target.addEventListener('click',()=>{push('own listener');});
    out.target=target;
    tell('open',()=>open('https://adwallword.test/'));tell('open own',()=>open('https://own.test/'));
    tell('prune',()=>{const v=JSON.parse('{"ads":[{"x":1,"y":2},{"x":3}],"gone":1,"a":2}');return [v.ads[0].x,v.ads[0].y,v.ads[1].x,v.gone,v.a];});
    late={};
    tell('constant',()=>late.constword);tell('trap',()=>late.trapword);
    document.currentScript={textContent:'has adwallword'};tell('script',()=>late.scriptword);
    document.currentScript={textContent:'fine'};tell('script own',()=>late.scriptword);
    tell('caller',function wallCaller() {return late.callword;});tell('caller own',function fine() {return late.callword;});
    const x=new XMLHttpRequest();x.open('GET','https://adwallword.test/');x.send();out.xhr=x;
    out.fetch=fetch('https://ADWALLWORD.test/');
    return out;
  })()`);
  const {target,xhr,late,fetch:reply,...rest}=result;
  assert.deepEqual(JSON.parse(JSON.stringify(rest,(k,v)=>v===undefined?null:v)),{open:null,'open own':'opened',prune:[null,2,null,null,2],constant:5,trap:'stopped',script:'stopped','script own':null,caller:'stopped','caller own':null});
  return new Promise(done=>setTimeout(done,60)).then(()=>{
    EventTarget.prototype.dispatchEvent.call(target,new Event('click'));
    assert.deepEqual([...Object.values(late)].sort(),['count','own','own listener']);
    assert.equal(Object.getOwnPropertyDescriptor(xhr,'responseText')?.value,'[1]');assert.ok(!xhr.sent);
    // Not by its own then(), which is replaced too.
    return new Promise(done=>Promise.prototype.then.call(reply,done));
  }).then(reply=>{
    assert.equal(reply.body,'{}');
    assert.deepEqual([...Object.values(seen)],[]);
    assert.ok(context);
  });
});
const web=`class XMLHttpRequest extends EventTarget {
    open(method,url) {this.asked=url;this.state=1;} send() {this.state=4;this.sent=(this.sent||0)+1;queueMicrotask(()=>this.dispatchEvent(new Event('load')));}
    get readyState() {return this.state;} get status() {return 201;} get responseText() {return 'real '+this.asked;} get response() {return this.responseText;}
  }globalThis.XMLHttpRequest=XMLHttpRequest;globalThis.open=()=>'opened';globalThis.fetch=async()=>'asked';document.baseURI='https://news.test/';`;
test('a request object that got an answer is as before for its next request',async()=>{
  const {run,js}=world({ProgressEvent:Event,queueMicrotask});
  js(web);run('page',['answer','xhr',{url:{any:[[false,false,['ads'],[]]]}},'','']);
  const said=await js(`(async()=>{
    const x=new XMLHttpRequest(), said=[], go=url=>new Promise(done=>{x.onload=done;x.addEventListener('load',done,{once:true});x.open('GET',url);said.push(x.readyState);x.send();}).then(()=>said.push(x.status+' '+x.responseText));
    await go('/ads.json');await go('/real.json');await go('/ads.json');await go('/more.json');
    // Used again before the answer came.
    x.open('GET','/ads.json');x.send();await go('/last.json');await new Promise(done=>setTimeout(done,20));said.push(x.responseText);
    return said.join();
  })()`);
  assert.equal(said,'1,200 ,1,201 real /real.json,1,200 ,1,201 real /more.json,1,201 real /last.json,real /last.json');
});
test('filters for one browser function all count, and one that stops scripts there keeps no other from starting',async()=>{
  const ads={any:[[false,false,['adwall'],[]]]}, {run,js,context}=world({ProgressEvent:Event,queueMicrotask});
  js(web);
  run('page',['stopUse','read',['open']],['stopUse','read',['Request']],['stopScript',['setTimeout'],ads],['stopTimer','setTimeout',{any:[[false,false,['slowad'],[]]]},null],['stopWindow',ads,false],['stopListener',['click'],null],
    ['answer','fetch',{url:ads},'{}',''],['answer','xhr',{url:ads},'[1]',''],['prune',[['ads']],[]]);
  assert.throws(()=>js('open("https://own.test/")'));assert.equal(js('JSON.parse(\'{"ads":1,"b":2}\').ads'),undefined);
  assert.equal(await js(`new Promise(done=>{const x=new XMLHttpRequest();x.addEventListener('load',()=>done(x.responseText));x.open('GET','/adwall');x.send();})`),'[1]');
  assert.deepEqual(await js(`new Promise(done=>{const seen=[];setTimeout(()=>{'slowad';seen.push('ad');},1);setTimeout(()=>{seen.push('own');},1);setTimeout(()=>done(seen.join()),20);})`),'own');
  context.document.currentScript={textContent:'has adwall'};assert.throws(()=>js('setTimeout(()=>{},1)'));
});
