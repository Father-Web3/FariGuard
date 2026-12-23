"""Settings shows right numbers: how many rules are in use, also when it opens
together with the browser, and what each list holds after an update."""
from kit import Chrome, check, finish
import time

LIST = '! Title: Mine\n! Version: 202612200000\n' + ''.join(f'||ad{i}.test^\n' for i in range(500))
OLD = {'network': 0, 'cosmetic': 0, 'duplicates': 0, 'skipped': 7, 'examples': ['||old.test^']}
SEED = {'config': {'autoDefault': True, 'auto': False},
        'filters': {'custom': '||mine.test^\n||other.test^', 'off': {}, 'lists': {'Link1': LIST}, 'dates': {'Link1': 1766000000000},
                    'links': {'Link1': {'url': 'https://lists.test/a.txt', 'title': 'Mine'}}},
        'listStats': {'Link1': OLD, 'Personal': OLD}}
# Reading the browser's rules takes a while with big lists.
SLOW = 'const readRules=chrome.declarativeNetRequest.getDynamicRules.bind(chrome.declarativeNetRequest);' \
       'chrome.declarativeNetRequest.getDynamicRules=async()=>{await new Promise(done=>setTimeout(done,2500));return readRules();};'


def slow(name, text):
    return SLOW + text if name == 'background.js' else text


with Chrome(storage=SEED, change=slow) as chrome:
    stats = chrome.send({'action': 'filters'})['stats']
    check(stats['Link1']['network'] == 500 and stats['Personal']['network'] == 2 and not stats['Personal']['skipped'],
          f"after an update every list is counted again (list {stats['Link1']['network']}, My filters {stats['Personal']['network']})")
    used = chrome.send({'action': 'info'})['rules']['used']
    chrome.stop()
    wait, Chrome.ready = Chrome.ready, lambda self: None
    chrome.start()
    Chrome.ready = wait
    text = lambda: chrome.asking.evaluate("document.getElementById('budget').textContent")
    early = chrome.until(text)
    print('     at first:', early)
    chrome.until(lambda: f' {used:,} of' in text(), 8)
    check(used > 0 and f' {used:,} of' in text(), 'Settings that opened with the browser shows the rules in use: ' + text())
finish()
