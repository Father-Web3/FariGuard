"""Observe one uninterrupted public watch per disposable profile. No skipping or seeking."""
import argparse
import os
import secrets
import tempfile
import time
from http.server import ThreadingHTTPServer
from queue import Queue
from threading import Thread

from selenium.common.exceptions import ElementNotInteractableException, StaleElementReferenceException

from effectiveness import Handler, browser, package
from video_public import DIAGNOSIS

WATCH = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
READ = """
const p=document.querySelector('#movie_player'), v=p?.querySelector('video.html5-main-video');
if (!v || !v.checkVisibility({opacityProperty:true,visibilityProperty:true})) return null;
return {clock: Date.now(), ad:p.matches('.ad-showing,.ad-interrupting'), t:v.currentTime,
        frames:v.getVideoPlaybackQuality().totalVideoFrames-v.getVideoPlaybackQuality().droppedVideoFrames,
        ended:v.ended, paused:v.paused, playing:!v.paused && v.readyState>=2};
"""


def watch(driver, interactive=False):
    driver.set_page_load_timeout(30)
    driver.get(WATCH)
    deadline = time.monotonic()+660
    stalled = time.monotonic()+35
    last = None
    program = 0
    ads = []
    timeline = []
    attempted = False
    reason = 'time limit'
    prompts = 0
    button_deadline = time.monotonic()+10
    while time.monotonic() < deadline:
        if not driver.execute_script("return location.hostname==='www.youtube.com' && new URL(location.href).searchParams.get('v')==='aqz-KE-bpKQ'"):
            reason = 'navigation changed'
            break
        row = driver.execute_script(READ)
        if row and row['ended'] and not row['ad']:
            reason = 'ended'
            break
        if not attempted and not program and time.monotonic() < button_deadline and (not row or (row['paused'] and not row['ad'])):
            # A poster can hide the video tag until the native play button is clicked.
            for button in driver.find_elements('css selector', '#movie_player:not(.ad-showing):not(.ad-interrupting) .ytp-large-play-button'):
                try:
                    if button.is_displayed() and button.is_enabled():
                        button.click()
                        attempted = True
                        break
                except (ElementNotInteractableException, StaleElementReferenceException):
                    continue
        if row and not attempted and row['paused'] and not row['ad'] and time.monotonic() >= button_deadline:
            attempted = True
            driver.execute_script("const v=document.querySelector('#movie_player:not(.ad-showing):not(.ad-interrupting) video.html5-main-video'); if(v){v.muted=true;v.play().catch(()=>{});}")
        if row and last and row['playing'] and last['ad'] == row['ad']:
            dt = row['t']-last['t']
            if 0 < dt < 2 and row['frames'] > last['frames']:
                stalled = time.monotonic()+35
                if row['ad']:
                    if not ads or last['clock']-ads[-1][1] > 2000:
                        ads.append([last['clock'],row['clock'],program,0])
                    ads[-1][1] = row['clock']
                    ads[-1][3] += dt
                else:
                    program += dt
                    timeline.append((row['clock'],program))
        last = row
        if time.monotonic() >= stalled:
            error = driver.execute_script("return !!document.querySelector('#movie_player .ytp-error-content-wrap')?.getClientRects().length")
            reason = 'player error' if error else driver.execute_script(DIAGNOSIS) or 'no advancing frames'
            if interactive and prompts < 2 and reason in ('no advancing frames','verification prompt'):
                prompts += 1
                print(reason, 'in the temporary window. Do not sign in, skip ads or seek.')
                answer = input('If playback needs a click or human verification, do that and press Return. Enter s to stop this profile: ')
                if not answer.strip():
                    deadline = time.monotonic()+max(35,660-program)
                    stalled = time.monotonic()+35
                    reason = 'time limit'
                    last = None
                    continue
            break
        time.sleep(0.4)
    return reason, program, ads, timeline


def compare(control, protected, phase):
    # A nearby VAST cancellation is supporting evidence only. Auctions can differ.
    _, seconds, ads, _, requests = control
    _, other, shown, timeline, blocked = protected
    for start, end, position, duration in ads:
        if duration < 1 or (phase == 'pre' and position > 0) or (phase == 'mid' and position < 10):
            continue
        if min(seconds, other) < position + 3:
            continue
        if any(abs(pos-position) < 5 and dur >= 1 for _, _, pos, dur in shown):
            return 'ad also played'
        if not any(0 <= start-t <= 15000 and not cancel for t, cancel in requests):
            continue
        for t, cancel in blocked:
            at = max((pos for clock,pos in timeline if clock <= t), default=0)
            if cancel and abs(at-position) <= 3 and any(clock > t and pos >= at+2 for clock,pos in timeline):
                return 'matched VAST cancellation and playback'
    return 'inconclusive'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--interactive', action='store_true')
    args = parser.parse_args()
    if args.interactive and os.getenv('CI'):
        parser.error('Interactive checks are local only')
    results = []
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(('127.0.0.1',0),Handler) as sink:
        sink.home = f'http://127.0.0.1:{sink.server_port}'
        sink.hits = set()
        Thread(target=sink.serve_forever,daemon=True).start()
        try:
            for mode in ('control','fari'):
                sink.secret = '/'+secrets.token_hex(24)
                sink.snapshots = Queue()
                with browser(package(folder,mode,sink,video_probe=True),allow_muted=True,headed=True) as driver:
                    print('YouTube', mode, 'Firefox', driver.capabilities['browserVersion'], flush=True)
                    result = watch(driver, args.interactive)
                    driver.get(sink.home+'/snapshot')
                    counts = sink.snapshots.get(timeout=8) or {}
                    events = counts.get('video',[])
                    results.append((*result,events))
                    print('YouTube', mode, result[0], round(result[1],1), 'program seconds',
                          sum(a[3]>=1 for a in result[2]),'ads',len(events),'VAST requests',
                          sum(e[1] for e in events),'cancelled',flush=True)
        finally:
            sink.shutdown()
    outcomes = [compare(*results, phase) for phase in ('pre','mid')]
    print('YouTube pre-roll / mid-roll', *outcomes, sep=' | ')
    if not args.interactive and any(not s.startswith('matched') for s in outcomes):
        raise RuntimeError('Insufficient evidence for both YouTube ad positions')


if __name__ == '__main__':
    main()
