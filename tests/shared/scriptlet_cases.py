"""Scriptlets in a real page, the same in both builds. Each case has its own
site: the filter, what the page's own script does, and what `out` is at the end
with the filter and without it. The pages allow only their own scripts
(Content-Security-Policy), so nothing can rely on inline code."""
import json

CSP = {'Content-Type': 'text/html; charset=utf-8',
       'Content-Security-Policy': "default-src 'self'; script-src 'self' 'nonce-a'; require-trusted-types-for 'script'"}
CASES = {
    'cookie': ('set-cookie, cookie_consent, rejected', "out=document.cookie", 'cookie_consent=rejected', ''),
    'cookie-kept': ('set-cookie, choice, no', "out=document.cookie;document.cookie='choice=a1b2-c3d4-own-value'", None, 'choice=a1b2-c3d4-own-value'),
    'note': ('set-local-storage-item, noticeSeen, true', "out=localStorage.getItem('noticeSeen')", 'true', None),
    'session-note': ('set-session-storage-item, noticeSeen, 1', "out=sessionStorage.getItem('noticeSeen')", '1', None),
    'constant': ('set-constant, config.ads.found, false', "var config={ads:{}};config.ads.found=true;out=config.ads.found", False, True),
    'constants': ('set, late.a, 1)\nconstants.case.test##+js(set, late.b, 2', "var late={own:3};out=[late.a,late.b,late.own].join()", '1,2,3', ',,3'),
    'constant-function': ('set, blockerFound, noopFunc', "window.blockerFound=()=>'wall';out=typeof blockerFound()", 'undefined', 'string'),
    'script': ('acs, document.createElement, adWall', "/* adWall */ out='ran up to here';document.createElement('b');out='all'", 'ran up to here', 'all'),
    'script-other': ('acs, document.createElement, adWall' + 'x', "/* adWall */ document.createElement('b');out='all'", 'all', 'all'),
    'read': ('aopr, popAds.open', "var popAds={open:1};out='before';popAds.open;out='after'", 'before', 'after'),
    'write': ('aopw, detector', "out='before';window.detector=1;out='after'", 'before', 'after'),
    'caller': ('aost, document.getElementById, findWall', "out='';function findWall() {document.getElementById('x');out+='wall '}function fine() {document.getElementById('x');out+='fine'}fine();findWall()", 'fine', 'finewall '),
    'timer': ('nostif, adWall, 50', "out='';setTimeout(()=>{out+='adWall '},50);setTimeout(()=>{out+='adWall-late '},51);setTimeout(()=>{out+='other'},50)", 'otheradWall-late ', None),
    'interval': ('nosiif, adWall', "out='none';let n=setInterval(()=>{out='adWall';clearInterval(n)},20)", 'none', 'adWall'),
    'faster': ('nano-stb, countdown, 9000, 0.001', "out='waiting';setTimeout(()=>{out='countdown over'},9000)", 'countdown over', 'waiting'),
    'faster-interval': ('nano-sib, countdown, *, 0.02', "out=0;setInterval(()=>{out='countdown'},3000)", 'countdown', 0),
    'listener': ('aeld, click, popUnder', "out='';document.addEventListener('click',()=>{out+='popUnder '});document.addEventListener('click',()=>{out+='own'});document.dispatchEvent(new Event('click'))", 'own', 'popUnder own'),
    'fetch': ('prevent-fetch, pagead.test/x', "out='';fetch('https://pagead.test/x.js').then(async r=>{out=r.status+' '+(await r.text()).length+' '+r.url},()=>{out='failed'})", '200 0 https://pagead.test/x.js', 'failed'),
    'xhr-again': ('no-xhr-if, /pagead', "out='';const x=new XMLHttpRequest(), go=(u,then)=>{x.onload=()=>{out+=x.status+x.responseText+';';then()};x.onerror=()=>{out+='failed;';then()};x.open('GET',u);out+=x.readyState;x.send()};go('https://pagead.test/pagead',()=>go('/page.json',()=>{}))", '1200;1200real;', '1failed;1200real;'),
    'xhr': ('no-xhr-if, /pagead', "out='';const x=new XMLHttpRequest();x.onload=()=>{out=x.status+x.responseText};x.onerror=()=>{out='failed'};x.open('GET','https://pagead.test/pagead');x.send()", '200', 'failed'),
    'together': ('aopr, open)\ntogether.case.test##+js(nowoif, pop.test)\ntogether.case.test##+js(prevent-fetch, pagead.test/x', "out='';fetch('https://pagead.test/x.js').then(r=>{out=r.status},()=>{out='failed'})", 200, 'failed'),
    'window': ('nowoif, pop.test', "out=String(window.open('https://pop.test/'))", 'null', None),
    'prune': ('json-prune, ads.list, ads.on', "out=JSON.stringify([JSON.parse('{\"ads\":{\"on\":1,\"list\":[1]},\"a\":2}'),JSON.parse('{\"ads\":{\"list\":[1]}}')])", '[{"ads":{"on":1},"a":2},{"ads":{"list":[1]}}]', '[{"ads":{"on":1,"list":[1]},"a":2},{"ads":{"list":[1]}}]'),
    'text': ('rmnt, script, adWallScript', "out='start'</script><script nonce=a>out='adWallScript ran'", 'start', 'adWallScript ran'),
    'class': ('rc, no-scroll, body', "out=0;setTimeout(()=>{out=document.body.className},400)", 'a', 'no-scroll a'),
    'attr': ('ra, onclick|data-ad, b', "out=0;setTimeout(()=>{out=document.querySelector('b').attributes.length},400)", 0, 2),
}
UNSAFE = {
    'unsafe-token': ('set-cookie, csrf_token, 1', "out=document.cookie", '', ''),
    'unsafe-value': ('set-local-storage-item, theme, hello world', "out=localStorage.getItem('theme')", None, None),
    'unsafe-native': ('set-constant, crypto.getRandomValues, noopFunc', "out=crypto.getRandomValues(new Uint8Array(9)).some(Boolean)", True, True),
    'unsafe-post': ('prevent-fetch, own.test', "out='';fetch('https://own.test/x',{method:'POST',mode:'no-cors'}).then(r=>{out='sent '+r.type},()=>{out='refused'})", 'refused', 'refused'),
}
site = lambda name: name + '.case.test'
FILTERS = '\n'.join(f'{site(n)}##+js({c[0]})' for n, c in {**CASES, **UNSAFE}.items())
LATE = '<script src=/first.js></script>'


def html(code, late):
    """late: after a script from a file, as Chrome needs it."""
    return (200, dict(CSP), f'<!doctype html><title>case</title>{LATE if late else ""}<script nonce=a>{code}</script>'
            '<body class="no-scroll a"><b onclick="1" data-ad=1>text</b></body>')


def pages(late):
    found = {site(n) + '/': (lambda r, code=c[1]: html('var out;' + code, late)) for n, c in {**CASES, **UNSAFE}.items()}
    found[site('xhr-again') + '/page.json'] = ('application/json', 'real')
    # A page that wants to know who changed it, and one that breaks what it can.
    found['curious.case.test/'] = lambda r: html(CURIOUS, late)
    found['hostile.case.test/'] = lambda r: html(HOSTILE, late)
    found['taken.case.test/'] = lambda r: html(TAKEN, late)
    return found


CURIOUS = r"""var out=[],found=[],seen=(where,text)=>{const m=/\S*\bfari\b.{0,30}|[\w-]*-extension:.{0,30}/i.exec(String(text));if(m) found.push(where+': '+m[0]);};
const natives={setTimeout,addEventListener:EventTarget.prototype.addEventListener,open:window.open,fetch,parse:JSON.parse};
for(const [n,f] of Object.entries(natives)) {
  if(!/\{\s*\[native code\]\s*\}/.test(Function.prototype.toString.call(f)) || !/native code/.test(f+'')) found.push(n+' reads '+f);
  seen(n,f);
  for(const k of ['name','length']) if(f[k]!==({setTimeout:['setTimeout',1],addEventListener:['addEventListener',2],open:['open',0],fetch:['fetch',1],parse:['parse',2]})[n][k==='name'?0:1]) found.push(n+'.'+k+'='+f[k]);
  if('prototype' in f) found.push(n+' has a prototype');
}
try {setTimeout.call({},()=>{},1);found.push('no error for a wrong this');} catch(e) {seen('error',e.stack);}
try {JSON.parse('{');} catch(e) {seen('parse error',e.stack);}
document.addEventListener('x',function f() {seen('listener',new Error().stack);let c;try {c=f.caller;} catch {}seen('caller',c);});document.dispatchEvent(new Event('x'));
setTimeout(function g() {seen('timer',new Error().stack);out=found;},100);
for(const k of Reflect.ownKeys(window)) seen('name',String(k));
const d=Object.getOwnPropertyDescriptor(window,'adblock');seen('getter',d?.get);
window.onerror=m=>{found.push('error reported: '+m);};
document.head.append(Object.assign(document.createElement('div'),{}));"""
CURIOUS_FILTERS = ['nostif, nothingHere', 'aeld, zzz, nothingHere', 'nowoif, nothingHere', 'prevent-fetch, nothingHere', 'json-prune, nothing.here', 'set, adblock, false', 'aopr, nothingAtAll']
HOSTILE = r"""var out='';Object.freeze(window.config={});Object.defineProperty(window,'fixed',{value:1});
Object.prototype.toJSON=undefined;Array.prototype.some=()=>{throw Error('mine')};String.prototype.includes=()=>true;Array.prototype.find=()=>1;
setTimeout(()=>{out+='timer ';},1);JSON.parse('[1]');document.addEventListener('y',()=>{out+='listener ';});document.dispatchEvent(new Event('y'));
setTimeout(()=>{out+='end '+window.good;},60);"""
HOSTILE_FILTERS = ['set, config.a.b, true', 'set, fixed, false', 'aopr, fixed.x', 'set, good, true']
# A page that replaces what scripts usually rest on, after the scriptlets began:
# they go on as they were, and nothing of what they look for is handed to it.
TAKEN = r"""var out=[],told=[];(()=>{
const {apply,ownKeys,getOwnPropertyDescriptor:about,defineProperty:define}=Reflect, test=RegExp.prototype.test, text=JSON.stringify, words=/adwall|countword|constword|trapword|callword/;
let busy=false;
const look=(name,values)=>{if(busy) return;busy=true;try {const said=text(values,(k,v)=>typeof v==='function'?undefined:v);if(apply(test,words,[said])) told[told.length]=name+': '+said;} catch {}busy=false;};
const types={String,Array,RegExp,Map,WeakMap,Function,Promise,Object,Number,URL,Request,Headers,Event,Node,Document,HTMLScriptElement,ErrorEvent};
const owners=[['Reflect',Reflect],['Object.',Object],['Promise.',Promise],['Array.',Array],['iterator',Object.getPrototypeOf([][Symbol.iterator]())]], jobs=[];
for(const name in types) if(types[name]!==Object) owners.push([name+'.prototype.',types[name].prototype]);
const own=(o,more)=>Object.assign(Object.create(null),o,more);
for(const [name,owner] of owners) for(const key of ownKeys(owner)) {
  const it=about(owner,key), was=it.value||it.get, label=name+String(key);
  if(key==='constructor' || !it.configurable || typeof was!=='function') continue;
  const spy=function(...args) {look(label,[this,args]);return busy?apply(was,this,args):undefined;};
  jobs.push([owner,key,own(it,it.value?{value:spy}:{get:spy})]);
}
const natives={setTimeout,fetch,Error}, dispatch=EventTarget.prototype.dispatchEvent, click=new Event('click'), target=new EventTarget(), slot=document.createElement('p');
const xhr=new XMLHttpRequest(), parse=JSON.parse, open=window.open;
for(const key of ['not','fold','find','fixed','get','set','value','apply','method','mode','url','has']) jobs.push([Object.prototype,key,own({configurable:true,get() {look('Object.prototype.'+key,[this]);}})]);
for(const name of ['Number','URL','Response','Headers','String','Event','ProgressEvent','Promise','Array','WeakMap','Proxy']) jobs.push([window,name,own({configurable:true,writable:true,value() {throw 1;}})]);
jobs.push([Error,'prepareStackTrace',own({configurable:true,writable:true,value:()=>''})],[Error,'stackTraceLimit',own({configurable:true,writable:true,value:0})]);
const back=[];
for(let i=0;i<jobs.length;i++) back[i]=own(about(jobs[i][0],jobs[i][1])||{});
for(let i=0;i<jobs.length;i++) define(jobs[i][0],jobs[i][1],jobs[i][2]);
const say=v=>{out[out.length]=v;}, tell=(name,f)=>{let v;try {v=f();} catch {v='stopped';}say(name+' '+v);};
let caller, reply;
try {
  setTimeout(()=>{'adwall';say('wrong timer');},1);setTimeout(()=>{say('own timer');},20);setTimeout(()=>{'countword';say('countdown');},9000);
  target.addEventListener('click',()=>{'adwall';say('wrong listener');});target.addEventListener('click',()=>{say('own listener');});
  tell('open',()=>open('https://adwall.test/'));
  tell('prune',()=>{const v=parse('{"ads":[{"x":1,"y":2},{"x":3}],"a":2}');return text([v.ads[0].x===undefined,v.ads[0].y,v.a]);});
  window.late={};
  tell('constant',()=>late.constword);tell('trap',()=>late.trapword);
  tell('caller',function wallCaller() {return late.callword;});tell('own caller',function fine() {return late.callword;});
  xhr.onload=()=>{say('xhr '+xhr.responseText);};xhr.open('GET','/adwall.json');xhr.send();
  reply=fetch('/ADWALL');
} catch(e) {say('broke '+e);}
for(let i=0;i<jobs.length;i++) if(back[i].value!==undefined || back[i].get) define(jobs[i][0],jobs[i][1],back[i]); else delete jobs[i][0][jobs[i][1]];
reply?.then(async r=>{say('fetch '+await r.text());},()=>{say('fetch failed');});
target.dispatchEvent(click);
setTimeout(()=>{out=out.sort().join(', ')+(told.length?' TOLD '+told.join(' | '):'');},400);
})();"""
TAKEN_WANTED = 'constant 5, countdown, fetch {}, caller stopped, open null, own caller undefined, own listener, own timer, prune [true,2,2], trap stopped, xhr []'
TAKEN_FILTERS = ['nostif, adwall', 'nano-stb, countword, 9000, 0.001', 'aeld, click, adwall', 'nowoif, adwall', 'json-prune, ads.[].x, ads', 'set, late.constword, 5', 'aopr, late.trapword',
                 'aost, late.callword, wallCaller', 'no-xhr-if, adwall.json, emptyArr', 'prevent-fetch, /adwall$/i, emptyObj']
FILTERS += ''.join(f'\ntaken.case.test##+js({f})' for f in TAKEN_FILTERS)
FILTERS += ''.join(f'\ncurious.case.test##+js({f})' for f in CURIOUS_FILTERS) + ''.join(f'\nhostile.case.test##+js({f})' for f in HOSTILE_FILTERS)


def saved(custom=FILTERS, **more):
    return {'filters': {'lists': {}, 'custom': custom, 'dates': {}, 'off': {}, 'links': {}, **more}}


def judge(check, show, wait=0.7):
    """show(name, wait) opens the site of a case and gives its `out`."""
    for name, (rule, _, wanted, without) in {**CASES, **UNSAFE}.items():
        if name == 'cookie-kept':
            show(name, 0.1)
            wanted = without
        found = show(name, wait)
        check(found == wanted, f'{name}: {rule} ({json.dumps(found)}, not {json.dumps(wanted)})' if found != wanted else f'{name}: {rule}')
    found = show('taken', 1)
    check(found == ', '.join(sorted(TAKEN_WANTED.split(', '))), f'they go on when the page replaces the functions of the browser ({str(found)[:600]})')


# ---------- When they run ----------
STATE = 'state.test##+js(set, answered, true)\nstate.test##+js(set-cookie, cookie_consent, no)\nstate.test##+js(rc, no-scroll, body)'
LOOK = "[window.answered,document.cookie.includes('cookie_consent=no'),document.body.className]"
ON, NONE = [True, True, 'a'], [None, False, 'no-scroll a']


def state_pages(late):
    """state.test asks again on its server whether its cookie is there."""
    def page(request):
        body = html('window.first=window.answered', late)
        return (200, {**body[1], 'X-Method': request.method}, body[2] + f'<i>{"answered" if "again_c=1" in (request.headers.get("Cookie") or "") else "asks"}</i>')
    return {'state.test/': page, 'other.test/': lambda r: html('', late), 'again.test/': page, 'again.test/form': page}


def judge_state(check, browser):
    """browser: open(url), look() for LOOK, back(), send(message) from Settings."""
    b = browser
    b.open('https://state.test/')
    check(b.look() == ON, f'a page gets its scriptlets ({b.look()})')
    b.open('http://state.test/')
    check(b.look()[::2] == ON[::2], f'over http too ({b.look()})')
    b.clear_cookies()
    b.open('https://other.test/')
    check(b.look() == NONE, f'another site gets nothing ({b.look()})')

    def with_change(label, message, undo, wanted=NONE):
        reply = b.send(message)
        assert not (reply or {}).get('error'), reply
        b.clear_cookies()
        b.open('https://state.test/')
        check(b.look() == wanted, f'{label} ({b.look()})')
        b.send(undo)
    with_change('nothing runs with hiding switched off', {'action': 'flag', 'key': 'cosmetic', 'value': False}, {'action': 'flag', 'key': 'cosmetic', 'value': True})
    rules = lambda text: {'action': 'rules', 'custom': text}
    with_change('#@#+js() turns all of them off', rules(STATE + '\nstate.test#@#+js()'), rules(STATE))
    with_change('an exception turns one off', rules(STATE + '\nstate.test#@#+js(set-constant, answered, true)'), rules(STATE), [None, True, 'a'])
    with_change('$elemhide is about hiding and leaves them on', rules(STATE + '\n@@||state.test^$elemhide'), rules(STATE), ON)
    with_change('a changed value counts at the next load', rules(STATE.replace('answered, true', 'answered, 7')), rules(STATE), [7, True, 'a'])
    b.clear_cookies()
    b.open('https://state.test/')
    check(b.look() == ON, f'and they are back ({b.look()})')
    b.profile('off')
    b.clear_cookies()
    b.open('https://state.test/')
    check(b.look() == NONE, f'a site set to Off gets nothing ({b.look()})')
    b.profile('balanced')
    b.open('https://state.test/')
    b.open('https://other.test/')
    b.back()
    check(b.look() == ON, f'a page from the back button still has them ({b.look()})')

    # A cookie the server reads: the page loads again once, and only once.
    asked = lambda path='/': sum(h == 'https://again.test' + path for h in b.hits())
    b.send(rules('again.test##+js(set-cookie, again_c, 1, , reload, 1)'))
    b.clear_cookies()
    b.open('https://again.test/')
    b.wait(1)
    check(asked() == 2 and b.text('i') == 'answered', f'a new cookie the site reads itself loads the page again, once ({asked()}, {b.text("i")})')
    b.open('https://again.test/')
    b.wait(0.6)
    check(asked() == 3, f'not when it is there already ({asked()})')
    b.clear_cookies()
    b.open('https://again.test/')
    b.wait(0.6)
    check(asked() == 4, f'and not twice for a site in the same tab ({asked()})')
    b.new_tab()
    b.clear_cookies()
    b.open('https://other.test/')
    b.form('https://again.test/form')
    b.wait(1)
    check(asked('/form') == 1, f'a page that a form was sent to is never loaded again ({asked("/form")})')
