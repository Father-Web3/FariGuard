"""What Chrome's own rules do with a tracker below a site, a tracker company's
own site, and a malware file that a filter list has an exception for."""
from pathlib import Path

from kit import EXT, Chrome, check, finish

MALWARE = next(line for line in (EXT / 'malware.txt').read_text().splitlines() if line and line[0].isalpha() and '.' in line)
ASKED = {
    'www.apple.com': ['metrics.apple.com', 'store.apple.com'],
    'www.amazon.com': ['analytics.amazon.com'],
    'www.adsterra.com': ['cdn.adsterra.com'],
    'news.test': ['metrics.apple.com', 'cdn.adsterra.com', MALWARE],
}
PAGES = {f'{site}/': '<h1>Page</h1>' + ''.join(f'<img src="https://{host}/p.gif"><script src="https://{host}/player.js"></script>' for host in hosts)
         for site, hosts in ASKED.items()}


def loads(chrome, site, host):
    """Which of this host's two files the page on site gets."""
    chrome.hits.clear()
    page = chrome.tab(f'https://{site}/')
    page.wait_for_load_state()
    page.close()
    return sorted(url.rsplit('/', 1)[1] for url in chrome.hits if url.startswith(f'https://{host}/'))


BOTH = ['p.gif', 'player.js']
with Chrome(PAGES) as chrome:
    for site, host, expect in (('www.apple.com', 'metrics.apple.com', []), ('www.amazon.com', 'analytics.amazon.com', []),
                               ('www.apple.com', 'store.apple.com', BOTH), ('news.test', 'metrics.apple.com', []),
                               ('www.adsterra.com', 'cdn.adsterra.com', BOTH), ('news.test', 'cdn.adsterra.com', [])):
        got = loads(chrome, site, host)
        check(got == expect, f'{host} on {site}: {"loads" if expect else "blocked"} ({got})')
    check(loads(chrome, 'news.test', MALWARE) == [], 'a malware host’s files are blocked')
    chrome.send({'action': 'rules', 'custom': '@@/player.js$script\n@@/p.gif$image,domain=news.test'})
    check(loads(chrome, 'news.test', MALWARE) == [], 'also when a list has an exception for their address')
finish()
