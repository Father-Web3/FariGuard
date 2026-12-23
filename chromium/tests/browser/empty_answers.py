"""What a page gets when a filter answers its request with an empty copy.

$redirect filters let a page that waits for an answer go on. fetch and
XMLHttpRequest get a successful empty answer, as a data: address, so a site whose
own policy (connect-src) allows none gets an error. Scripts, frames and images
load an empty file, also on such a site."""
from kit import Chrome, check, finish

ASK = """async()=>{
  const out={}, url='https://a.test/data';
  const get=(name,options,address=url)=>fetch(address,options).then(async r=>{out[name]=[r.status,r.ok,r.type,r.headers.get('content-type')||'',await r.text()].join('|');},e=>{out[name]=e.name;});
  await get('fetch');await get('credentials',{credentials:'include'});await get('no-cors',{mode:'no-cors'});await get('same-origin',{mode:'same-origin'});
  await get('post',{method:'POST',body:'x'});await get('head',{method:'HEAD'});await get('asks first',{headers:{'x-own':'1'}});await get('text',{},'https://b.test/data');
  await new Promise(done=>{const x=new XMLHttpRequest();x.open('GET',url);x.responseType='json';
    x.onloadend=()=>{out.xhr=[x.status,x.getResponseHeader('content-type')||'',JSON.stringify(x.response)].join('|');done();};x.send();});
  return out;
}"""
LOAD = """()=>Promise.all(Object.entries({script:'https://c.test/x.js',crossorigin:'https://c.test/y.js',frame:'https://d.test/',image:'https://e.test/x.gif'}).map(([name,src])=>new Promise(done=>{
  const e=document.createElement({frame:'iframe',image:'img'}[name]||'script');if(name==='crossorigin') e.crossOrigin='';
  e.onload=()=>done(name+' loaded');e.onerror=()=>done(name+' failed');e.src=src;document.body.append(e);}))).then(list=>list.join())"""
CUSTOM = '\n'.join(['||a.test^$redirect=noopjson', '||b.test^$xhr,redirect=nooptext', '||c.test^$script,xhr,redirect=noopjs',
                    '||d.test^$subdocument,redirect=noopframe', '||e.test^$image,redirect=1x1-transparent.gif'])
POLICY = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src https:"><title>Strict</title><body>'

with Chrome({'news.test/': '<!doctype html><title>News</title><body>', 'strict.test/': POLICY}) as chrome:
    chrome.send({'action': 'rules', 'custom': CUSTOM})
    chrome.until(lambda: chrome.ask("return (await chrome.declarativeNetRequest.getDynamicRules()).some(r=>r.condition.requestDomains?.includes('e.test'))"))
    page = chrome.tab('https://news.test/')
    seen = page.evaluate(ASK)
    check(seen['fetch'].split('|')[:2] == ['200', 'true'] and seen['fetch'].endswith('|{}'), f'fetch gets an empty answer ({seen["fetch"]})')
    check(seen['credentials'] == seen['fetch'], f'also with credentials ({seen["credentials"]})')
    check(seen['text'].startswith('200|true') and seen['text'].endswith('|'), f'or an empty text ({seen["text"]})')
    check(seen['xhr'].startswith('200|') and seen['xhr'].endswith('|{}'), f'so does XMLHttpRequest ({seen["xhr"]})')
    loaded = page.evaluate(LOAD)
    check(loaded == 'script loaded,crossorigin loaded,frame loaded,image loaded', f'scripts, frames and images load an empty file ({loaded})')
    page = chrome.tab('https://strict.test/')
    seen = page.evaluate(ASK)
    check(seen['fetch'] == 'TypeError' and seen['xhr'].startswith('0|'), f'a site whose policy allows no data: address gets an error for its data requests ({seen["fetch"]}, {seen["xhr"]})')
    loaded = page.evaluate(LOAD)
    check(loaded == 'script loaded,crossorigin loaded,frame loaded,image loaded', f'also under a strict policy ({loaded})')

    # A page that Chrome refuses to show in a frame has loaded too, as an error.
    for page in chrome.context.pages:
        for frame in page.frames[1:]:
            check(frame.url.endswith('/resources/noopframe.html') and frame.evaluate('document.documentElement.outerHTML') == '<html><head></head><body></body></html>',
                  f'the frame on {page.url} is an empty page ({frame.url})')
    # The other pages of the package still are not shown in one.
    page = next(p for p in chrome.context.pages if p.url == 'https://news.test/')
    page.evaluate('''src=>new Promise(done=>{const f=document.createElement('iframe');f.onload=done;f.src=src;document.body.append(f);})''',
                  f"chrome-extension://{chrome.ask('return chrome.runtime.dynamicId')}/blocked.html")
    check(page.frames[-1].url.startswith('chrome-error:'), f'the warning page is not shown in a frame ({page.frames[-1].url})')

finish()
