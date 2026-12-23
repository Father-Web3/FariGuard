"""Names in a page's window and document.

What Fari Guard adds to a page keeps to the names the original scripts and the
page use, so it can't clash with the page's own."""
from kit import Chrome, check, finish

LOOK = r"""
window.found=[];window.addresses=[];
const note=(where,text)=>{const m=/\S*\bfari\b.{0,40}/i.exec(String(text));if(m) found.push(where+': '+m[0]);};
const visit=(where,args)=>{   // the scripts that call the page's own functions
  try {for(let f=args.callee.caller;f;f=f.caller) note(where,f);} catch {}
  addresses.push(...new Error('x').stack.match(/[\w-]+:\/\/[^\s)]+/g)||[]);
};
const shared=Symbol.for;Symbol.for=function(key) {note('Symbol.for',key);return shared.call(Symbol,key);};
let layer=[], tag={cmd:[function() {visit('command queue',arguments);}]}, analytics;
for(const [name,get,set] of [['dataLayer',()=>layer,v=>{layer=v;}],['googletag',()=>tag,v=>{tag=v;}],['ga',()=>analytics,v=>{analytics=v;}]])
  Object.defineProperty(window,name,{get:function() {visit('reading '+name,arguments);return get();},set:function(v) {visit('setting '+name,arguments);set(v);}});
new MutationObserver(list=>{for(const r of list) {
  if(r.type==='attributes') note('attribute',r.attributeName);
  for(const node of r.addedNodes) note('added element',node.outerHTML||node.textContent);
}}).observe(document,{subtree:true,childList:true,attributes:true});
addEventListener('error',e=>addresses.push(e.filename));
window.look=()=>{
  for(const [name,o] of Object.entries({window,document,html:document.documentElement,ga:analytics,dataLayer:layer,googletag:tag,service:tag.pubads?.()})) {
    if(!o) continue;
    for(const key of Reflect.ownKeys(o)) note('name in '+name,String(key));
    for(const key of name==='window' || name==='document'?[]:Reflect.ownKeys(o)) if(typeof o[key]==='function') note('text of '+name+'.'+String(key),o[key]);
  }
  for(const e of document.querySelectorAll('*')) for(const a of e.attributes) note('attribute on '+e.localName,a.name);
  for(const sheet of document.styleSheets) for(const rule of sheet.cssRules) note('style sheet',rule.cssText);
  addresses.push(...performance.getEntries().map(e=>e.name).filter(n=>n.includes(':')));
  return {found:[...new Set(found)],addresses:[...new Set(addresses.filter(a=>!/^(https?|blob):/.test(a)))],
    ran:[typeof analytics?.getAll,typeof layer.push,typeof tag.pubads].join()};
};
"""
TAGS = ['https://www.google-analytics.com/analytics.js', 'https://www.googletagmanager.com/gtag/js?id=G-1',
        'https://www.googletagmanager.com/gtm.js?id=GTM-1', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js']
WAYS = ['async', 'defer', 'crossorigin']
HEAD = '<!doctype html><meta charset=utf-8><title>News</title><script>' + LOOK + '</script>'
PAGES = {
    'plain.test/': HEAD + '<h1>News</h1><p>Text</p>',
    'tags.test/': HEAD + ''.join(f'<script src="{tag}"></script>' for tag in TAGS) + """<script>
      ga('create','UA-1','auto');ga('send',{hitCallback:function() {visit('hitCallback',arguments);}});
      dataLayer.push({event:'x',eventCallback:function() {visit('eventCallback',arguments);}});
      googletag.cmd.push(function() {visit('googletag.cmd',arguments);});</script>""",
    **{f'{way}.test/': f'<!doctype html><title>{way}</title><script {way} src="{TAGS[2]}"></script><script {way} src="{TAGS[2]}"></script>' for way in WAYS},
    'bare.test/': '<!doctype html><title>Bare</title>',
    # Every kind of scriptlet, and scripts that look at who calls them.
    'fixed.test/': HEAD + """<script src=/a.js></script><script>
      const told=(where,f)=>{for(;f;f=f.caller) note(where,f);addresses.push(...new Error('x').stack.match(/[\\w-]+:\\/\\/[^\\s)]+/g)||[]);};
      const tries=[()=>setTimeout(function() {told('timer',arguments.callee);},1),()=>document.addEventListener('own',function() {told('listener',arguments.callee);}),()=>document.dispatchEvent(new Event('own')),
        ()=>window.trap={get x() {told('getter',arguments.callee);return 1;}},()=>trap.x,()=>adwall.on,()=>document.createElement('i'),()=>open('about:blank','adwall'),()=>fetch('/adwall'),
        ()=>JSON.parse('{',function() {told('reviver',arguments.callee);}),()=>JSON.parse('{"a":1}',function(k,v) {told('reviver',arguments.callee);return v;}),()=>setTimeout.call(1,()=>{}),()=>new setTimeout()];
      window.stopped=0;for(const f of tries) try {f();} catch(e) {stopped++;note('error',e.stack);addresses.push(...String(e.stack).match(/[\\w-]+:\\/\\/[^\\s)]+/g)||[]);}
      for(const [name,f] of Object.entries({setTimeout,open,fetch,parse:JSON.parse,listen:document.addEventListener})) note('text of '+name,f);
      for(const name of ['adwall','trap','wall']) {const d=Object.getOwnPropertyDescriptor(window,name);note('get '+name,d?.get);note('set '+name,d?.set);}</script>""",
    'label.test/': HEAD + '<p class=label>Sponsored</p>',
}
FIXES = ['nostif, adwall', 'nano-stb, adwall', 'aeld, x, adwall', 'nowoif, adwall', 'prevent-fetch, adwall', 'no-xhr-if, adwall', 'json-prune, adwall', 'aopr, adwall',
         'acs, document.createElement, adwall', 'aost, trap.x, nothing here', 'set, wall, false', 'set-cookie, notice, no', 'set-local-storage-item, notice, no', 'rmnt, script, nothing here']
FILTERS = {'lists': {}, 'custom': 'label.test##.label:has-text(Sponsored)' + ''.join(f'\nfixed.test##+js({f})' for f in FIXES), 'dates': {}, 'off': {}, 'links': {}}
# A script loaded as a module, which gives errors its final address.
MODULE = """async tag=>{
  const stacks=[], name=tag.includes('gpt')?'googletag':tag.includes('analytics')?'GoogleAnalyticsObject':'dataLayer';
  Object.defineProperty(window,name,{configurable:true,get() {stacks.push(new Error('x').stack);},set() {}});
  await import(tag).catch(e=>stacks.push(e.stack));
  return [...new Set(stacks.join().match(/chrome-extension:[^:)]+/g))];
}"""

with Chrome(PAGES, storage={'filters': FILTERS}) as chrome:
    def look(address):
        page = chrome.tab(address)
        page.wait_for_timeout(500)
        return page.evaluate('look()')

    seen = look('https://plain.test/')
    check(seen['found'] == [] and seen['addresses'] == [], f'a page without tags or text rules has nothing added ({seen["found"]})')

    seen = look('https://tags.test/')
    check(seen['ran'] == 'function,function,function', f'the stand-ins run ({seen["ran"]})')
    check(seen['found'] == [], f'the stand-ins keep to the page’s own names ({seen["found"]})')
    check(seen['addresses'] == [], f'errors and timings give the scripts’ usual addresses ({seen["addresses"]})')

    seen = look('https://fixed.test/')
    stopped = chrome.context.pages[-1].evaluate('stopped')
    check(stopped == 6, f'scriptlets are at work ({stopped})')
    check(seen['found'] == [] and seen['addresses'] == [], f'and leave no name or address ({seen["found"]}, {seen["addresses"]})')

    page = chrome.tab('https://label.test/')
    check(chrome.until(lambda: page.evaluate("getComputedStyle(document.querySelector('.label')).display") == 'none', 5), 'a text rule hides its element')
    seen = page.evaluate('look()')
    check(seen['found'] == [], f'the mark of a text rule has a neutral name ({seen["found"]})')

    page = chrome.tab('https://plain.test/')
    chrome.ask("const [tab]=(await chrome.tabs.query({url:'https://plain.test/*'})).slice(-1);return chrome.tabs.sendMessage(tab.id,{action:'pick',words:{}})")
    added = page.evaluate('[...document.documentElement.children].slice(2).length')
    check(added >= 1, f'the tool that hides elements shows itself ({added})')
    seen = page.evaluate('look()')
    check(seen['found'] == [], f'the words of the tool that hides elements stay out of the page ({seen["found"]})')

    found = [address for tag in TAGS for address in chrome.tab('https://bare.test/').evaluate(MODULE, tag)]
    check(found == [], f'a tag loaded as a module gives no address of the extension’s files ({found})')
    # EasyPrivacy answers this address with an empty JSON file.
    answer = chrome.tab('https://bare.test/').evaluate("fetch('https://endhairfall.com/a.json').then(async r=>[r.url,await r.text()],e=>[e.message,''])")
    check(not answer[0].startswith('chrome-extension:'), f'nor does an empty answer to a request ({answer})')

finish()
