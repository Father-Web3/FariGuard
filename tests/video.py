"""Firefox video checks. Only the loopback player seeks or simulates an ad."""
import argparse
import os
import shutil
import subprocess
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from selenium.common.exceptions import TimeoutException, WebDriverException

from effectiveness import browser

PLAYERS = {
    'YouTube watch': 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
    'YouTube embed': 'https://www.youtube.com/embed/M7lc1UVf-VE',
    'Vimeo': 'https://player.vimeo.com/video/76979871',
    'HLS.js demo': 'https://hlsjs.video-dev.org/demo/',
    'Video.js demo': 'https://videojs.com/',
    'HTML video': 'https://www.w3schools.com/html/html5_video.asp',
}
SAMPLE = """
const videos = Array.from(document.querySelectorAll('video'));
const v = videos.find(el => el.getClientRects().length && el.clientWidth >= 120);
const ad = !!document.querySelector('.html5-video-player.ad-showing,.html5-video-player.ad-interrupting');
if (!v) return {state:'no visible player',ad};
if (arguments[0] && v.paused && !v.ended && !ad) {
  v.muted = true;
  v.play().catch(()=>{});
}
const q = v.getVideoPlaybackQuality();
return {state:v.error?'media error':v.paused?'paused':'waiting',ad,
        seconds:v.currentTime,frames:q.totalVideoFrames-q.droppedVideoFrames,
        ready:v.readyState>=2 && v.videoWidth>0, ended:v.ended};
"""


class VideoHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.server.paths.add(self.path)
        if self.path not in self.server.assets:
            self.send_error(404)
            return
        data = self.server.assets[self.path]
        kind = 'text/html' if self.path == '/' else 'video/webm'
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


def local(folder, xpi):
    clip = folder / 'test.webm'
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24',
                    '-t','6','-c:v','libvpx','-g','24','-cluster_time_limit','500',str(clip)], check=True)
    data = clip.read_bytes()
    assets = {'/': Path(__file__).with_name('video_fixture.html').read_bytes(),
              '/pagead/preroll.webm': data, '/program.webm': data}
    for i in range(4):
        assets[f'/part/{i}'] = data[len(data)*i//4:len(data)*(i+1)//4]
    with ThreadingHTTPServer(('127.0.0.1',0), VideoHandler) as server:
        server.assets = assets
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for addon in (None, xpi):
                server.paths = set()
                with browser(addon, allow_muted=True) as driver:
                    driver.set_script_timeout(35)
                    driver.get(f'http://127.0.0.1:{server.server_port}/')
                    driver.find_element('id', 'start').click()
                    result = driver.execute_async_script("""
                      const done=arguments[0];
                      window.fixtureResult.then(done);
                    """)
                    print('VIDEO', driver.capabilities['browserVersion'], bool(addon), result,
                          sorted(server.paths), flush=True)
                    assert result == dict(ad=not addon, overlay=not addon, caption=True), result
                    assert ('/pagead/preroll.webm' in server.paths) == (not addon)
                    assert set(assets) - {'/pagead/preroll.webm'} <= server.paths
        finally:
            server.shutdown()
    return ['## Local Firefox video checks', '',
            'The control played the pre-roll. Fari Guard stopped it before the server and hid '
            'the overlay. Both profiles passed playback, pause, seek, resume, caption visibility '
            'and four-chunk Media Source Extensions playback.']


def sample(driver, url):
    ad_seen = False
    try:
        driver.get(url)
        deadline = time.monotonic()+14
        start = None
        attempted = False
        state = 'waiting'
        while time.monotonic() < deadline:
            if urlsplit(driver.current_url).hostname != urlsplit(url).hostname:
                return 'redirect', ad_seen
            row = driver.execute_script(SAMPLE, not attempted)
            if not row:
                return 'navigation changed', ad_seen
            state = row['state']
            if row['ad']:
                ad_seen = True
                start = None
                state = 'ad indicator'
            elif 'seconds' in row:
                attempted = True
                if row['ready'] and state == 'waiting' and not row['ended']:
                    if start is None or row['seconds'] < start['seconds']:
                        start = row
                    if row['seconds']-start['seconds'] >= 2 and row['frames']-start['frames'] >= 10:
                        return 'playing', ad_seen
                else:
                    start = None
            time.sleep(0.4)
        return state, ad_seen
    except TimeoutException:
        return 'timeout', ad_seen
    except WebDriverException:
        return 'browser error', ad_seen


def live(xpi):
    lines = ['## Public video playback', '',
             '| Player | Clean | Fari Guard | Outcome | Ad indicator (clean / Fari) |',
             '| --- | --- | --- | --- | --- |']
    with browser(None, allow_muted=True) as clean, browser(xpi, allow_muted=True) as fari:
        assert clean.capabilities['browserVersion'] == fari.capabilities['browserVersion']
        print('Firefox', clean.capabilities['browserVersion'], flush=True)
        for i, (name,url) in enumerate(PLAYERS.items()):
            profiles = [('clean',clean),('fari',fari)]
            results = {}
            for mode, driver in profiles[::(-1 if i%2 else 1)]:
                results[mode] = sample(driver, url)
                driver.get('about:blank')
            (a, ad_a), (b, ad_b) = results['clean'], results['fari']
            outcome = 'inconclusive' if a != 'playing' else 'pass' if b == 'playing' else 'review'
            indicator = f'{ad_a} / {ad_b}' if name.startswith('YouTube') else 'unmeasured'
            lines.append(f'| {name} | {a} | {b} | {outcome} | {indicator} |')
            print(lines[-1], flush=True)
    lines.extend(['', 'A missing ad indicator does not establish ad blocking. '
                  'Review differences before attributing them to the extension.'])
    return lines


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--live', action='store_true')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        xpi = folder/'fari.xpi'
        shutil.copyfile('dist/FariGuard.zip', xpi)
        lines = live(xpi) if args.live else local(folder, xpi)
    summary = '\n'.join(lines)
    print(summary)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
            print(summary, file=out)


if __name__ == '__main__':
    main()
