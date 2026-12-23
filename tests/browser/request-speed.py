"""A list with slow network filters must not slow requests down.

One page with many pictures, whose addresses are as long as many real
ones, with and without a list, on the same machine. Each list holds one kind
of slow filter; none of them matches the page."""
import time

from kit import Fox, check, finish

GIF = ('image/gif', b'GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;')
QUERY = '&'.join(f'size{i}=value{i * 7}' for i in range(80))


def pictures(count):
    return '<!doctype html><title>news</title><body>' + ''.join(f'<img src="https://pics.shop.com/garden/photo-{i}.gif?{QUERY}">' for i in range(count))


pages = {'www.news.com/30': pictures(30), 'www.news.com/150': pictures(150), 'pics.shop.com/*': GIF}


def filters(size, line):
    """As many lines as fit in that many bytes."""
    out, total, i = [], 0, 0
    while total < size:
        i += 1
        out.append(line(i))
        total += len(out[-1]) + 1
    return '\n'.join(out)


def names(head, first, name):
    """One line of up to 1,200 characters that names many sites."""
    parts, length, i = [first], len(head) + len(first), 0
    while length < 1180:
        parts.append(name(i))
        length += len(parts[-1]) + 1
        i += 1
    return head + '|'.join(parts)


letters = 'abcdefghijklmnopqrstuvwxyz'
kinds = [
    # label, pictures, filters
    ('an address start and separators', 30, lambda: filters(300000, lambda i: f'https://*^^^^*$image,domain=~a{i}.ge')),
    ('exceptions of that kind', 30, lambda: filters(300000, lambda i: f'@@https://*^^^^*$image,domain=~a{i}.ge')),
    ('a different pattern in every line', 30, lambda: filters(300000, lambda i: f'://*^{letters[i % 26]}{letters[i // 26 % 26]}^*^^^^*$image,domain=~a{i}.ge')),
    ('one part most addresses have', 30, lambda: filters(300000, lambda i: f'.com*^^^^$image,domain=~a{i}.ge')),
    ('one server', 30, lambda: filters(300000, lambda i: f'||shop.com^*^^^^$image,domain=~a{i}.ge')),
    ('any address, for long lists of sites', 150, lambda: filters(4000000, lambda i: names('*$image,domain=', f'x{i}.ge', lambda k: letters[(i + k) % 26] + '.*'))),
]

with Fox(pages) as fox:
    driver = fox.driver
    driver.set_page_load_timeout(120)
    settings = fox.open('settings.html')
    driver.switch_to.window(driver.window_handles[0])

    def use(text):
        fox.page(settings, "await browser.runtime.sendMessage({action:'removeLink',name:'Link1'});")
        if text:
            pages['lists.test/filters.txt'] = ('text/plain', '! Title: Test list\n' + text + '\n')
            return fox.page(settings, "const r=await browser.runtime.sendMessage({action:'addLink',url:'https://lists.test/filters.txt'});return r.error||'';", 60)

    def load(count, limit=0):
        """Seconds until every picture is there. Tries again when another
        program may have been in the way."""
        best = None
        for _ in range(3):
            start = time.time()
            driver.get(f'https://www.news.com/{count}')
            took = time.time() - start
            shown = driver.execute_script('return [...document.images].filter(i=>i.naturalWidth).length')
            if shown != count:
                raise RuntimeError(f'{shown} of {count} pictures loaded')
            best = took if best is None else min(best, took)
            if limit and (best <= limit or best > limit * 2):
                break
        return best

    use(None)
    load(30)
    without = {count: load(count) for count in (30, 150)}
    for label, count, text in kinds:
        use(text())
        limit = without[count] * 4 + 1
        took = load(count, limit)
        check(took <= limit, f'Filters with {label}: {count} pictures ({took:.1f} s, without the list {without[count]:.2f})')

    # What must stay: ordinary filters in such a list, and a big ordinary list.
    pages['www.news.com/ads'] = '<!doctype html><title>news</title>' + ''.join(
        f'<script src="https://{host}"></script>' for host in ('cdn.shop.com/promo-slot/a.js', 'banners.example/b.js', 'cdn.shop.com/c.js?slot=9', 'cdn.shop.com/fine.js'))
    ordinary = '\n/promo-slot/*$script\n||banners.example^\n*/c.js?slot=$script,domain=news.com'
    for name, others in (('beside slow ones', filters(300000, lambda i: f'https://*^^^^*$image,domain=~a{i}.ge')),
                         ('after 100,000 others', '\n'.join(f'||a{i}.example^\n/banner{i}-*.gif$image' for i in range(50000)))):
        said = use(others + ordinary)
        fox.hits.clear()
        driver.get('https://www.news.com/ads')
        seen = [h for h in fox.hits if h.endswith('.js') or 'slot' in h]
        check(not said and seen == ['https://cdn.shop.com/fine.js'], f'Ordinary filters work {name} {said or ("" if len(seen) == 1 else seen)}'.rstrip())
finish()
