"""Changed copies of the packaged lists, as their publishers would serve them,
for the browser tests of both builds. Each copy blocks one more host, so a page
that asks for it tells which copy is in use."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
import zipfile

LISTS = {
    'Georgian': ('georgian.txt', 'raw.githubusercontent.com/Father-Web3/fari-list/main/fari-list.txt'),
    'EasyList': ('easylist.txt', 'easylist.to/easylist/easylist.txt'),
    'EasyPrivacy': ('easyprivacy.txt', 'easylist.to/easylist/easyprivacy.txt'),
    'HaGeZi': ('light.txt', 'raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt'),
    'malware': ('malware.txt', 'malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt'),
}
NAMES = list(LISTS)
FILTERS = NAMES[:3]
NOW = datetime.now(timezone.utc)
LATER = datetime(2062, 12, 22, 4, tzinfo=timezone.utc)


def packaged(package, name):
    """The list inside a package: a ZIP or an unpacked folder."""
    package, file = Path(package), LISTS[name][0]
    return (package / file).read_text() if package.is_dir() else zipfile.ZipFile(package).read(file).decode()


def host(name, copy):
    return f'{copy}-{name.lower()}.test'


def copy(package, name, label, when=NOW, extra=0):
    """The packaged list with another date, `extra` more filters, and a filter
    for the host that belongs to this copy."""
    text = packaged(package, name).rstrip('\n')
    if name == 'malware':
        return re.sub(r'(?m)^# Updated: .*$', '# Updated: ' + when.strftime('%Y-%m-%dT%H:%M:%SZ'), text) + f'\n{host(name, label)}\n'
    if name == 'HaGeZi':
        text = re.sub(r'(?m)^# Version: .*$', '# Version: ' + when.strftime('%Y.%m%d.%H%M.%S'), text)
        return re.sub(r'(?m)^(# Number of entries: )(\d+)$', lambda m: m[1] + str(int(m[2]) + 1), text) + f'\n{host(name, label)}\n'
    version = when.strftime('%Y.%m.%d.9' if name == 'Georgian' else '%Y%m%d%H%M')
    text = re.sub(r'(?m)^! Version: .*$', '! Version: ' + version, text, count=1)
    return text + f'\n||{host(name, label)}^\n' + ''.join(f'||{label}-{i}-more.test^\n' for i in range(extra))


def page(labels):
    """A page that asks for a picture from every copy's host."""
    return '<h1>News</h1>' + ''.join(f'<img src="http://{host(name, label)}/x.png" width="5" height="5">' for name in NAMES for label in labels)


def stored(package, label, when, extra=0, days=0):
    """What Fari Guard's storage holds with these copies in use, the filter
    lists saved `days` days before the date in the packaged ones."""
    saved = {}
    for name in FILTERS:
        issued = re.search(r'(?m)^! Version: (\d{4})\.?(\d\d)\.?(\d\d)', packaged(package, name))
        saved[name] = datetime(*map(int, issued.groups()), tzinfo=timezone.utc) - timedelta(days=days)
    return {'list': copy(package, 'HaGeZi', label, when), 'malware': copy(package, 'malware', label, when),
            'filters': {'custom': '', 'off': {}, 'links': {}, 'lists': {n: copy(package, n, label, when, extra) for n in FILTERS},
                        'dates': {n: int(t.timestamp() * 1000) for n, t in saved.items()}}}
