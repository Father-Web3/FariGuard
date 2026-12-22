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
    'xhr': ('no-xhr-if, /pagead', "out='';const x=new XMLHttpRequest();x.onload=()=>{out=x.status+x.responseText};x.onerror=()=>{out='failed'};x.open('GET','https://pagead.test/pagead');x.send()", '200', 'failed'),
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
    # A page that wants to know who changed it, and one that breaks what it can.
    found['curious.case.test/'] = lambda r: html(CURIOUS, late)
    found['hostile.case.test/'] = lambda r: html(HOSTILE, late)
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
