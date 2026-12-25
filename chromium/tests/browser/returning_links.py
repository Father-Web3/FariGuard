"""Link cleaning doesn't keep a page from opening whose site puts the tracking
parameter back. Chrome cleans by itself, so the worker has to notice."""
from pathlib import Path
import sys

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from returning import PAGES, SETTINGS, judge

with Chrome(PAGES, storage=SETTINGS) as chrome:
    page = chrome.context.new_page()

    def visit(address):
        try:
            page.goto(address, timeout=5000)
        except Exception:
            pass  # Chrome's error page; Fari Guard opens the page again
        page.wait_for_timeout(1500)
        return page.title(), page.url

    judge(check, visit, chrome.hits)
    # The same while the worker sleeps.
    chrome.sleep_worker()
    page = chrome.context.new_page()
    found = visit('https://server.test/asleep?utm_source=letter')
    check(found[0] == 'Open', f'and while the worker was stopped ({found})')
finish()
