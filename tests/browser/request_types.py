"""What Firefox reports for pictures from srcset and for the requests of workers,
and that filters read both as they are meant."""
from kit import Fox, check, finish

GIF = ('image/gif', b'GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;')
FILTERS = ['||pics.test^$image', '||maps.test^$~image', '||wide.test^', '@@||wide.test^$image', '||mine.test^']
PICTURES = {'pics.test': False, 'maps.test': True, 'wide.test': True, 'mine.test': False, 'free.test': True}
BODY = '<!doctype html><title>Page</title>' + ''.join(
    f'<img id="src-{h}" src="https://{h}/src.gif"><img id="srcset-{h}" srcset="https://{h}/srcset.gif 1x">'
    f'<picture><source srcset="https://{h}/picture.gif"><img id="picture-{h}"></picture>' for h in PICTURES)
ASKS = '''const ask=address=>fetch(address,{mode:'no-cors'}).then(()=>true,()=>false);
const all=()=>Promise.all(['https://mine.test/data','https://free.test/data'].map(ask));'''
PASSES_ON = ASKS + '''
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('fetch',e=>e.respondWith(fetch(e.request)));
self.addEventListener('message',e=>all().then(r=>e.source.postMessage(r)));'''
SHARED = ASKS + "onconnect=e=>all().then(r=>e.ports[0].postMessage(r));"
SEEN = 'return Object.fromEntries([...document.querySelectorAll("img")].map(i=>[i.id,i.naturalWidth>0]))'
START = '''const done=arguments[0];navigator.serviceWorker.register('/passes-on.js').then(()=>navigator.serviceWorker.ready).then(()=>done(true),e=>done(String(e)));'''
SERVICE = '''const done=arguments[0];navigator.serviceWorker.onmessage=e=>done(e.data);navigator.serviceWorker.controller.postMessage(1);'''
CONNECT = '''const done=arguments[0], w=new SharedWorker('/shared.js');w.port.onmessage=e=>done(e.data);'''

with Fox({'news.test/': BODY, 'worker.test/': BODY, 'worker.test/passes-on.js': ('text/javascript', PASSES_ON), 'worker.test/shared.js': ('text/javascript', SHARED),
          **{h + '/' + name + '.gif': GIF for h in PICTURES for name in ('src', 'srcset', 'picture')},
          'mine.test/data': ('text/plain', 'x'), 'free.test/data': ('text/plain', 'x')}) as fox:
    driver = fox.driver
    page = fox.open('settings.html')
    fox.page(page, 'return await browser.runtime.sendMessage({action:"rules",custom:%r})' % '\n'.join(FILTERS))

    def pictures(where):
        fox.until(lambda: driver.execute_script('return document.readyState') == 'complete')
        seen = driver.execute_script(SEEN)
        for host, loads in PICTURES.items():
            got = {kind: seen[f'{kind}-{host}'] for kind in ('src', 'srcset', 'picture')}
            check(set(got.values()) == {loads}, f'{where}: pictures from {host} {"load" if loads else "are blocked"} ({got})')

    driver.get('https://news.test/')
    pictures('a page')
    driver.get('https://worker.test/')
    check(driver.execute_async_script(START) is True, 'set up: the worker started')
    driver.get('https://worker.test/')
    check(driver.execute_script('return !!navigator.serviceWorker.controller'), 'set up: the worker answers for the page')
    pictures('a page with a worker that passes requests on')
    check(driver.execute_async_script(SERVICE) == [False, True], 'filters read what a service worker asks for')
    check(driver.execute_async_script(CONNECT) == [False, True], 'and what a shared worker asks for')
finish()
