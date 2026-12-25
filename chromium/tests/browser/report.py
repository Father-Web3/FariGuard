"""Report a problem shows the whole text first, sends nothing before a click and
doesn't name the site unless the person says so."""
from pathlib import Path
import sys

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from report_text import PAGE, STORAGE, WEB, judge

with Chrome(dict(WEB), storage=STORAGE) as chrome:
    settings = chrome.open('settings.html#support')
    chrome.tab(PAGE)
    popup = chrome.popup(PAGE)
    popup.wait_for_selector('#sitePanel:not([hidden])')
    popup.wait_for_timeout(500)
    run = lambda page: lambda js: page.evaluate('async()=>{%s}' % js)
    brands = popup.evaluate('(navigator.userAgentData?.brands||[]).map(b=>b.brand)')
    name = next((n for n in ('Microsoft Edge', 'Google Chrome') if n in brands), 'Chrom')
    judge(check, 'for Chrome and Edge\nBrowser: ' + name, run(popup), run(settings), lambda: chrome.ask('return await chrome.storage.local.get()'), chrome.hits, chrome.until)
finish()
