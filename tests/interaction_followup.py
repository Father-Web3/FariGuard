"""Revisit the three unstable homepage controls without following external links."""
import os
import shutil
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

from selenium.common.exceptions import WebDriverException

from effectiveness import browser
from global_firefox import PROBE, observation, probe, verdict

HOSTS = ('nhl.com', 'stackoverflow.com', 'correiobraziliense.com.br')


def inspect_page(driver, host):
    early = probe(driver, host)
    if early.get('state') in ('timeout', 'browser-error', 'redirect'):
        return early, None
    time.sleep(5)
    try:
        before = urlsplit(driver.current_url).hostname
        sample = driver.execute_script(PROBE)
        late = observation(host, before, sample, urlsplit(driver.current_url).hostname)
        return early, late
    except WebDriverException:
        return early, {'state':'browser-error'}


def describe(row):
    if row is None:
        return 'unavailable'
    return f"{row['state']} ({row['links']})" if 'links' in row else row['state']


def main():
    lines = ['## Homepage follow-up', '', 'Counts show visible links among the first 150 anchors.', '',
             '| Site | Sample | Clean | Fari Guard | Result |', '| --- | --- | --- | --- | --- |']
    with tempfile.TemporaryDirectory() as tmp:
        xpi = Path(tmp)/'fari.xpi'
        shutil.copyfile('dist/FariGuard-firefox.zip', xpi)
        with browser(None) as clean, browser(xpi) as fari:
            assert clean.capabilities['browserVersion'] == fari.capabilities['browserVersion']
            for driver in (clean, fari):
                driver.set_page_load_timeout(30)
            for i, host in enumerate(HOSTS):
                profiles = [('clean',clean),('fari',fari)]
                rows = {k:inspect_page(d,host) for k,d in profiles[::(-1 if i%2 else 1)]}
                for label, a, b in zip(('1.5 s','6.5 s'),rows['clean'],rows['fari']):
                    state = verdict(a,b) if a and b else 'inconclusive'
                    lines.append(f'| {host} | {label} | {describe(a)} | {describe(b)} | {state} |')
                    print(lines[-1],flush=True)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
            print('\n'.join(lines),file=out)


if __name__ == '__main__':
    main()
