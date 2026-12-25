"""Sites that put a tracking parameter back into their own address, for
returning_links.py of both builds."""

SETTINGS = {'config': {'autoDefault': True, 'auto': False, 'clean': True}}


def server(request):
    """Sends every visit without the parameter to the address with it."""
    if 'utm_source' in request.url:
        return '<title>Open</title>open'
    return 302, {'Location': request.url.split('?')[0] + '?utm_source=site'}, ''


SCRIPT = "<title>Waiting</title><script>if(location.search.includes('utm_source')) document.title='Open';else setTimeout(()=>location.replace('?utm_source=site'),30)</script>"
PAGES = {'server.test/*': server, 'script.test/*': SCRIPT, 'plain.test/*': '<title>Plain</title>plain',
         'away.test/': lambda request: (302, {'Location': 'https://plain.test/b?utm_source=away&n=1'}, '')}


def judge(check, visit, hits):
    """visit(address) opens it in one and the same tab, waits until the page is
    calm, and returns its title and address."""
    found = visit('https://plain.test/a?utm_source=letter&n=1')
    check(found == ('Plain', 'https://plain.test/a?n=1'), f'a link is cleaned ({found})')
    for site in ('server', 'script'):
        hits.clear()
        found = visit(f'https://{site}.test/{site}?utm_source=letter')
        asked = sum(f'{site}.test/{site}' in hit for hit in hits)
        check(found == ('Open', f'https://{site}.test/{site}?utm_source=site') and asked < 12, f'a page whose {site} puts the parameter back opens ({found}, asked for {asked} times)')
        found = visit(f'https://{site}.test/other?utm_source=letter')
        check(found[0] == 'Open', f'and so does the next page of that site ({found})')
    found = visit('https://plain.test/a?utm_source=again&n=2')
    check(found == ('Plain', 'https://plain.test/a?n=2'), f'links to other sites are still cleaned in that tab ({found})')
    found = visit('https://away.test/')
    check(found == ('Plain', 'https://plain.test/b?n=1'), f'also after another site’s redirect ({found})')
    for n in range(2):
        found = visit('https://plain.test/a?utm_source=twice&n=3')
        check(found == ('Plain', 'https://plain.test/a?n=3'), f'and when the same link is opened {("once", "twice")[n]} ({found})')
