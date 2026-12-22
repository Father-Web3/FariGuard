"""Firefox video checks. Only the loopback player seeks or simulates an ad."""
import argparse
import os
import secrets
import shutil
from queue import Queue
import subprocess
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from selenium.webdriver.common.action_chains import ActionChains
from selenium.common.exceptions import (InvalidSessionIdException, NoSuchWindowException,
                                         TimeoutException, WebDriverException)

from effectiveness import browser, Handler, package
from video_public import player_host, test_tag, DIAGNOSIS, EMBEDS, ad_outcome, playback_outcome

PLAYERS = {
    'YouTube watch': 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
    'YouTube embed': EMBEDS['YouTube embed'],
    'Vimeo': EMBEDS['Vimeo'],
    'HLS.js demo': 'https://hlsjs.video-dev.org/demo/',
    'MDN WebM': 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm',
    'HTML video': 'https://www.w3schools.com/html/html5_video.asp',
}
EXTRA_PLAYERS = {**EMBEDS, 'Vimeo standalone': EMBEDS['Vimeo'],
                 'Vimeo watch': 'https://vimeo.com/76979871'}
BUTTONS = {
    'www.youtube.com': '.ytp-large-play-button, .ytp-play-button[data-title-no-tooltip="Play"]',
}
SAMPLE = """
const videos = Array.from(document.querySelectorAll('video'));
// Players can retain a poster or standby video next to the active decoder.
const candidates = videos.filter(el => el.clientWidth >= 120 && el.clientHeight >= 60 &&
  el.checkVisibility({visibilityProperty:true,opacityProperty:true}));
function score(el) {
  return (el.readyState >= 2 && el.videoWidth ? 8 : 0) +
         (!el.paused && !el.ended ? 4 : 0) + (el.currentSrc ? 2 : 0) + (el.currentTime > 0 ? 1 : 0);
}
const v = candidates.sort((a,b)=>score(b)-score(a))[0];
const ad = !!document.querySelector('.html5-video-player.ad-showing,.html5-video-player.ad-interrupting');
if (!v) return {state:'no visible player',ad};
if (!window.__fgProbe || window.__fgProbe.video !== v) {
  const probe = window.__fgProbe = {video:v, frames:0, error:''};
  if (v.requestVideoFrameCallback) {
    const tick=()=>{probe.frames++; if (window.__fgProbe===probe) v.requestVideoFrameCallback(tick);};
    v.requestVideoFrameCallback(tick);
  }
}
const probe = window.__fgProbe;
if (arguments[0] && v.paused && !v.ended && !ad) {
  v.muted = true;
  v.play().catch(e=>{probe.error=e.name;});
}
const q = v.getVideoPlaybackQuality();
return {state:v.error?'media error':v.paused?'paused':'waiting',ad,
        seconds:v.currentTime,frames:Math.max(probe.frames,q.totalVideoFrames-q.droppedVideoFrames),
        reason:['NotAllowedError','NotSupportedError','AbortError'].includes(probe.error)?probe.error:'',
        source:!!v.currentSrc, network:v.networkState, mediaError:v.error?.code || 0,
        visible:document.visibilityState==='visible', nodes:videos.length, candidates:candidates.length,
        width:v.videoWidth, height:v.videoHeight, decoder:videos.indexOf(v),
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
              '/pagead/preroll.webm': data, '/pagead/midroll.webm': data, '/program.webm': data}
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
                    assert result == dict(ad=not addon, midroll=not addon, overlay=not addon, caption=True), result
                    ads = {'/pagead/preroll.webm', '/pagead/midroll.webm'}
                    assert server.paths & ads == (set() if addon else ads)
                    assert set(assets) - ads <= server.paths
        finally:
            server.shutdown()
    return ['## Local Firefox video checks', '',
            'The control played both ad breaks. Fari Guard stopped both before the server and hid '
            'the overlay. Both profiles passed playback, pause, seek, resume, caption visibility '
            'and four-chunk Media Source Extensions playback.']


def sample(driver, url, wrapper=None, *, retry=False):
    ad_seen = False
    try:
        driver.switch_to.window(driver.current_window_handle)
        if not retry:
            driver.get(wrapper or url)
        if wrapper:
            driver.switch_to.frame(driver.find_element('css selector', 'iframe'))
        host = urlsplit(url).hostname
        if host == 'vimeo.com':
            # The watch page may render the media directly or inside a player iframe.
            for _ in range(25):
                frames = driver.find_elements('css selector',
                    'iframe[src^="https://player.vimeo.com/video/76979871"]')
                if frames:
                    driver.switch_to.frame(frames[0])
                    host = 'player.vimeo.com'
                    break
                if driver.find_elements('css selector','video'):
                    break
                time.sleep(0.2)
        for _ in range(25):
            origin = driver.execute_script('return window.location.hostname')
            if origin:
                break
            time.sleep(0.2)
        if origin != host:
            if not origin:
                return 'empty frame', ad_seen
            if origin in ('consent.youtube.com','consent.google.com'):
                return 'consent screen', ad_seen
            if origin == 'accounts.google.com':
                return 'sign-in prompt', ad_seen
            return 'redirect', ad_seen
        vimeo = host in ('player.vimeo.com', 'vimeo.com')
        if host in BUTTONS and not vimeo:
            time.sleep(1)
            driver.execute_script("const v=document.querySelector('video'); if(v) v.muted=true;")
            for button in driver.find_elements('css selector', BUTTONS[host]):
                if button.is_displayed() and driver.execute_script(
                        "return !document.querySelector('.ad-showing') && document.querySelector('video')?.paused"):
                    try:
                        button.click()
                    except WebDriverException:
                        pass
                    break
        # A newly embedded player may still be initializing its MediaSource.
        # Only the startup window changes. Playback still requires time and frames.
        startup = 30 if vimeo else 12
        deadline = time.monotonic()+startup
        start = None
        player_attempt = time.monotonic()+4
        attempted = 0
        state = 'waiting'
        while time.monotonic() < deadline:
            if driver.execute_script('return window.location.hostname') != host:
                return 'redirect', ad_seen
            if time.monotonic() > deadline - startup + 3:
                diagnostic = driver.execute_script(DIAGNOSIS)
                if diagnostic in ('verification prompt','player configuration error','embedding restricted'):
                    return diagnostic, ad_seen
            if vimeo and time.monotonic() >= player_attempt:
                # Leave startup to Vimeo. Use its visible control only if paused.
                player_attempt = time.monotonic()+3
                if driver.execute_script("return ![...document.querySelectorAll('video')].some(v=>!v.paused)"):
                    body = driver.find_element('tag name', 'body')
                    ActionChains(driver).move_to_element(body).perform()
                    for button in driver.find_elements('css selector', 'button'):
                        if (button.is_displayed() and button.is_enabled() and
                                button.accessible_name.lower().strip() in ('play', 'play (k)', 'play video')):
                            button.click()
                            print('Vimeo Play clicked', flush=True)
                            player_attempt = deadline
                            break
                    else:
                        if driver.find_elements('css selector', 'video'):
                            body.send_keys('k')
                            print('Vimeo keyboard play requested', flush=True)
                            player_attempt = deadline
            row = driver.execute_script(SAMPLE, not vimeo and time.monotonic() >= attempted)
            if not row:
                return 'navigation changed', ad_seen
            state = row['state']
            if row['ad']:
                ad_seen = True
                start = None
                state = 'ad indicator'
            elif 'seconds' in row:
                if state == 'paused' and time.monotonic() >= attempted:
                    attempted = time.monotonic()+4
                if row['ready'] and state == 'waiting' and not row['ended']:
                    if (start is None or row['decoder'] != start['decoder'] or
                            row['seconds'] < start['seconds']):
                        start = row
                    if row['seconds']-start['seconds'] >= 2 and row['frames']-start['frames'] >= 10:
                        print('Playback confirmed', host, round(row['seconds']-start['seconds'],2),
                              'seconds', row['frames']-start['frames'], 'frames',
                              row['width'], row['height'], flush=True)
                        return 'playing', ad_seen
                else:
                    start = None
            time.sleep(0.4)
        if vimeo:
            stats = driver.execute_script("""
              const entries = performance.getEntriesByType('resource');
              const chunks = entries.filter(r=>/\\.(m4s|mp4|m3u8|mpd)([?#]|$)|\\/segment(s)?\\//i.test(r.name));
              return {status:performance.getEntriesByType("navigation")[0]?.responseStatus || 0,
                      media:Array.from(document.querySelectorAll('video')).map(v=>({
                        ready:v.readyState,paused:v.paused,width:v.videoWidth,playing:v.played.length,
                        source:v.currentSrc.split(':')[0]==='blob'?'MSE':'direct',error:v.error?.code||0})),
                      chunks:chunks.length, errors:chunks.filter(r=>r.responseStatus>=400).length,
                      buffered:Array.from(document.querySelectorAll('video')).map(v=>
                        v.buffered.length ? [v.buffered.start(0),v.buffered.end(0)] : [])};
            """)
            print('Video network', stats, flush=True)
        if 'seconds' in row and not row['ad']:
            if row['reason'] and state == 'paused':
                state = row['reason']
            elif row['mediaError']:
                state = {1:'aborted',2:'network error',3:'decode error',4:'unsupported media'}.get(
                    row['mediaError'], 'media error')
            elif not row['source']:
                state = 'no media source'
            elif row['ended']:
                state = 'ended before sample'
            elif not row['ready']:
                state = 'not ready'
            elif state == 'waiting':
                state = 'insufficient progress'
            print('Media sample', host, state, round(row['seconds'],1), row['frames'],
                  'network', row['network'], 'visible', row['visible'],
                  'nodes', row['nodes'], 'candidates', row['candidates'], flush=True)
        return driver.execute_script(DIAGNOSIS) or state, ad_seen
    except (InvalidSessionIdException, NoSuchWindowException):
        raise
    except TimeoutException:
        return 'timeout', ad_seen
    except WebDriverException:
        return 'browser error', ad_seen


def measured_ad(folder, tag, headed):
    # Only the dedicated ad probe uses the disposable request counter.
    # Public playback comparisons use the unmodified packaged build.
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as sink:
        sink.home = f'http://127.0.0.1:{sink.server_port}'
        sink.secret = '/'+secrets.token_hex(24)
        sink.hits = set()
        sink.snapshots = Queue()
        Thread(target=sink.serve_forever, daemon=True).start()
        try:
            with browser(package(folder, 'fari', sink), allow_muted=True, headed=headed) as driver:
                result = test_tag(driver, tag)
                driver.get(sink.home+'/snapshot')
                counts = sink.snapshots.get(timeout=8)
                print('VAST protected', result, counts, flush=True)
                return result, counts
        finally:
            sink.shutdown()


def profile_sample(addon, headed, interactive, name, url, wrapper):
    # Each measurement owns its window. Losing one session must not abort later sites.
    mode = 'fari' if addon else 'clean'
    print('Measuring', name, mode, flush=True)
    for attempt in range(2):
        try:
            with browser(addon, allow_muted=True, headed=headed) as driver:
                # Match the two-second installation wait in the protected profile.
                if not addon:
                    time.sleep(2)
                version = driver.capabilities['browserVersion']
                result = sample(driver, url, wrapper)
                if interactive and result[0] != 'playing' and (name in EMBEDS or name == 'YouTube watch'):
                    print(f'{name} ({mode}): {result[0]}. Leave the test window open.')
                    print('If prompted, verify manually or start playback. Do not sign in or skip ads.')
                    choice = input('Press Return to measure again, or s to keep the result: ')
                    if not choice.strip():
                        driver.switch_to.default_content()
                        state, seen = sample(driver, url, wrapper, retry=True)
                        result = state, seen or result[1]
                return result, version
        except (InvalidSessionIdException, NoSuchWindowException):
            print(name, mode, 'window lost', 'retrying' if not attempt else 'inconclusive', flush=True)
    return ('window lost', False), None


def live(xpi, headed, interactive=False, only=None, reverse=False):
    lines = ['## Public video playback', '',
             '| Player | Clean | Fari Guard | Outcome | Ad indicator (clean / Fari) |',
             '| --- | --- | --- | --- | --- |']
    usable = 0
    review = 0
    players = {only:{**PLAYERS, **EXTRA_PLAYERS}[only]} if only else PLAYERS
    versions = set()
    with player_host() as (tag, wrappers):
        for i, (name,url) in enumerate(players.items()):
            profiles = [('clean',None),('fari',xpi)]
            results = {}
            for mode, addon in profiles[::(-1 if (i+int(reverse))%2 else 1)]:
                results[mode], version = profile_sample(addon, headed, interactive, name, url, wrappers.get(name))
                if version:
                    if not versions:
                        print('Firefox',version,flush=True)
                    versions.add(version)
                    if len(versions) > 1:
                        raise RuntimeError('Firefox version changed during comparison')
            (a, ad_a), (b, ad_b) = results['clean'], results['fari']
            outcome = playback_outcome(a,b)
            review += int(outcome=='review')
            usable += int(outcome == 'pass')
            indicator = f'{ad_a} / {ad_b}' if name.startswith('YouTube') else 'unmeasured'
            lines.append(f'| {name} | {a} | {b} | {outcome} | {indicator} |')
            print(lines[-1], flush=True)
        if only:
            lines.append('Single-player retry only. Other players and ad blocking were not tested.')
            return lines, usable, review, 'not tested'
        with browser(None, allow_muted=True, headed=headed) as clean:
            control = test_tag(clean, tag)
        print('VAST clean',control,flush=True)
    with player_host() as (tag, _):
        protected, counts = measured_ad(xpi.parent, tag, headed)
    status = ad_outcome(control, protected, counts)
    lines.append(f'| Google VAST sample | {control} | {protected} | {status} | — |')
    lines.append(f'\n{usable} playback pairs passed.')
    lines.extend(['', 'A missing ad indicator does not establish ad blocking. '
                  'Review differences before attributing them to the extension.'])
    return lines, usable, review, status


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--headed', action='store_true')
    parser.add_argument('--interactive', action='store_true',
                        help='Allow one manual retry on the open YouTube or Vimeo player')
    parser.add_argument('--strict', action='store_true',
                        help='Require every public pair and a confirmed sample ad cancellation')
    parser.add_argument('--player', choices=list({**PLAYERS, **EXTRA_PLAYERS}), help='Retry one public player only')
    parser.add_argument('--reverse', action='store_true', help='Start with the protected profile')
    args = parser.parse_args()
    if args.player and (not args.live or args.strict):
        parser.error('--player requires --live and cannot satisfy --strict')
    if args.interactive and (not args.live or not args.headed or os.environ.get('CI')):
        parser.error('--interactive requires --live --headed outside CI')
    if args.strict and not args.live:
        parser.error('--strict requires --live')
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        xpi = folder/'fari.xpi'
        shutil.copyfile('dist/FariGuard-firefox.zip', xpi)
        if args.live:
            lines, usable, review, status = live(xpi, args.headed, args.interactive, args.player, args.reverse)
        else:
            lines = local(folder, xpi)
    summary = '\n'.join(lines)
    print(summary)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
            print(summary, file=out)
    if args.live:
        if review or status == 'review':
            raise RuntimeError('Playback or sample ad regression needs review')
        if not usable:
            raise RuntimeError('No usable public video controls')
        if args.strict and (usable != len(PLAYERS) or status != 'blocked'):
            raise RuntimeError('Incomplete video evidence')


if __name__ == '__main__':
    main()
