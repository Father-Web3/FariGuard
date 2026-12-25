"""Link cleaning doesn't keep a page from opening whose site puts the tracking
parameter back."""
from pathlib import Path
import sys
import time

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from returning import PAGES, SETTINGS, judge

with Fox(PAGES, storage=SETTINGS) as fox:
    driver = fox.driver
    driver.set_page_load_timeout(5)

    def visit(address):
        try:
            driver.get(address)
        except Exception as e:
            return 'Error', str(e).splitlines()[0][:120]
        time.sleep(1)
        return driver.execute_script('return document.title'), driver.current_url

    judge(check, visit, fox.hits)
finish()
