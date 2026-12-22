"""Report a problem shows the whole text first, sends nothing before a click and
doesn't name the site unless the person says so."""
from pathlib import Path
import sys

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from report_text import PAGE, STORAGE, WEB, judge

with Fox(dict(WEB), storage=STORAGE) as fox:
    settings = fox.open('settings.html#support', active=False)
    fox.driver.get(PAGE)
    popup = fox.open('popup.html', active=False)
    fox.until(lambda: fox.page(popup, "return !document.getElementById('sitePanel').hidden"))
    keep = "const {prepared,...rest}=await browser.storage.local.get();return rest"
    judge(check, 'Browser: Firefox ' + fox.version, lambda js: fox.page(popup, js), lambda js: fox.page(settings, js), lambda: fox.background(keep), fox.hits, fox.until)
finish()
