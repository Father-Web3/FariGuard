"""Host real iframe players and request only Google's published IMA test tag."""
import os
import secrets
from contextlib import contextmanager
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

# https://developers.google.com/interactive-media-ads/docs/sdks/html5/client-side/tags
SAMPLE_TAG = ('https://pubads.g.doubleclick.net/gampad/ads?iu=/21775744923/external/single_ad_samples'
              '&sz=640x480&cust_params=sample_ct%3Dlinear&ciu_szs=300x250%2C728x90'
              '&gdfp_req=1&output=vast&unviewed_position_start=1&env=vp&correlator=')

EMBEDS = {
    'YouTube embed': 'https://www.youtube.com/embed/M7lc1UVf-VE?autoplay=1&playsinline=1',
    # Keep the complete sample URL published in https://github.com/vimeo/player.js
    'Vimeo': 'https://player.vimeo.com/video/76979871?h=8272103f6e&autoplay=1&muted=1&playsinline=1',
    'Vimeo DNT': 'https://player.vimeo.com/video/76979871?h=8272103f6e&autoplay=1&muted=1&playsinline=1&dnt=1',
    'Vimeo click': 'https://player.vimeo.com/video/76979871?h=8272103f6e&muted=1&playsinline=1',
    'Vimeo offset': 'https://player.vimeo.com/video/76979871?h=8272103f6e&autoplay=1&muted=1&playsinline=1#t=1s',
    'Vimeo reference': 'https://player.vimeo.com/video/1084537?autoplay=1&muted=1&playsinline=1',
    'Vimeo second clip': 'https://player.vimeo.com/video/19231868?autoplay=1&muted=1&playsinline=1',
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        content = self.server.pages.get(self.path)
        if content is None:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Referrer-Policy', 'strict-origin-when-cross-origin')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(content.encode())


@contextmanager
def player_host():
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        server.pages = {'/tag': '<!doctype html><title>Sample ad tag</title><video muted playsinline></video>'}
        base = f'http://127.0.0.1:{server.server_port}'
        pages = {}
        for i, (name, url) in enumerate(EMBEDS.items()):
            path = f'/embed/{i}'
            small = name == 'Vimeo' and os.getenv('FARI_COMPACT_EMBED') == '1'
            width, height = (480, 270) if small else (960, 540)
            server.pages[path] = ('<!doctype html><title>Embedded playback</title>'
                                  f'<iframe width="{width}" height="{height}" allow="autoplay; fullscreen" '
                                  f'src="{escape(url, quote=True)}"></iframe>')
            pages[name] = base + path
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield base + '/tag', pages
        finally:
            server.shutdown()


# Only return a fixed diagnostic label. Do not collect page text or request URLs.
DIAGNOSIS = """
const text = (document.body?.innerText || '').toLowerCase();
if (/confirm you.re not a bot|unusual traffic|verify you are human/.test(text)) return 'verification prompt';
if (/error 153|player configuration error/.test(text)) return 'player configuration error';
if (/sign in to|log in to/.test(text)) return 'sign-in prompt';
if (/video unavailable|this video is unavailable|not available in your country/.test(text)) return 'unavailable';
if (/privacy settings|cannot be played here/.test(text)) return 'embedding restricted';
if (/before you continue|accept all cookies/.test(text)) return 'consent screen';
if (/playback error|an error occurred|player error/.test(text)) return 'player error';
return '';
"""


def test_tag(driver, url):
    driver.get(url)
    driver.set_script_timeout(24)
    return driver.execute_async_script("""
      const [url, done] = arguments;
      const timeout = setTimeout(()=>done('timeout'), 20000);
      function finish(label) { clearTimeout(timeout); done(label); }
      (async()=>{
        const response = await fetch(url, {credentials:'omit',cache:'no-store'});
        if (!response.ok) return finish('HTTP error');
        const xml = new DOMParser().parseFromString(await response.text(),'application/xml');
        if (xml.documentElement.localName!=='VAST') return finish('invalid response');
        const media = [...xml.querySelectorAll('Linear MediaFile')].find(node =>
          node.getAttribute('type')==='video/mp4' && node.getAttribute('delivery')==='progressive');
        if (!media) return finish('no MP4 creative');
        const src = new URL(media.textContent.trim());
        if (src.protocol!=='https:' || src.port || src.username || src.password)
          return finish('invalid media origin');
        const known=['gcdn.2mdn.net','s0.2mdn.net','redirector.gvt1.com','pagead2.googlesyndication.com'];
        if (!known.includes(src.hostname) && !/(^|\\.)(googleapis\\.com|doubleclick\\.net|gstatic\\.com|googlevideo\\.com)$/.test(src.hostname))
          return finish('unapproved media host '+src.hostname);
        const v = document.querySelector('video');
        v.src = src.href;
        v.muted = true;
        try { await v.play(); } catch { return finish('creative unavailable'); }
        const t = performance.now();
        while (performance.now()-t < 6500) {
          const q = v.getVideoPlaybackQuality();
          if (v.currentTime >= 2 && v.videoWidth && q.totalVideoFrames-q.droppedVideoFrames>=10) {
            v.pause();
            return finish('sample playing');
          }
          await new Promise(resolve => setTimeout(resolve,200));
        }
        finish('creative stalled');
      })().catch(()=>finish('request failed'));
    """, SAMPLE_TAG+str(secrets.randbelow(10**12)))


def playback_outcome(control, protected):
    if control != 'playing':
        return 'inconclusive'
    return 'pass' if protected == 'playing' else 'review'


def ad_outcome(control, protected, counts):
    # Only a successfully played control and an explicit cancellation count.
    if control != 'sample playing':
        return 'inconclusive'
    if protected == 'sample playing':
        return 'review'
    if protected == 'request failed' and counts and counts['ad'] == counts['adBlocked'] == 1:
        return 'blocked'
    return 'inconclusive'
