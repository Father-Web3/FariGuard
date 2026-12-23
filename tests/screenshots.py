"""Takes the pictures for the README and the stores, from the real extension on a made-up news page.

    python tests/screenshots.py            all of them
    python tests/screenshots.py readme     only the README's, in Firefox
    python tests/screenshots.py store      only the stores', in Chromium

Needs Selenium and Playwright, as the browser tests do, and builds the packages
itself. The README's go to brand/, named after the version, and the README is
pointed at them: GitHub and browsers keep showing an old picture under a name
they know. The stores', 1280x800, go to dist/store/, which Git ignores.

Look at the pictures afterwards.
"""
from pathlib import Path
import base64
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SITE, STATS, VIDEO, OFFERS = 'news.example.com', 'stats.example.org', 'video.example.net', 'offers.example.net'
# The README's text for the popup names this number.
BLOCKED = 24
NAMES = ['popup-protection', 'popup-most-likely-cause', 'settings-filter-lists']
STORIES = [('Harbor bridge reopens after two years', '#5b8a9a,#c9dfe3'), ('What the new night trains cost', '#3a4470,#a9a4d6'),
           ('A small library with a long queue', '#a4673f,#ecd2b0'), ('Why the city plants more lindens', '#4d7d4b,#cfe3b4'),
           ('The bakery that opens at four', '#b5803c,#f5e0b5'), ('Rain until Thursday, then sun', '#64748b,#d5dde6')]
PAGE = '''<!doctype html><html lang="en"><meta charset="utf-8"><title>The Example News</title><style>
body{margin:0;font:16px/1.5 Georgia,serif;color:#1c1c1c;background:#fff}
header{border-bottom:3px double #1c1c1c;padding:22px 48px 14px;display:flex;align-items:baseline;gap:32px}
header b{font-size:34px;letter-spacing:-.5px}header span{font:14px system-ui,sans-serif;color:#555}
main{padding:28px 48px;display:grid;grid-template-columns:repeat(3,1fr);gap:28px}
article i{display:block;height:170px;border-radius:4px}h2{font-size:21px;line-height:1.25;margin:12px 0 6px}p{margin:0;color:#555;font-size:15px}
</style><header><b>The Example News</b><span>City</span><span>Travel</span><span>Culture</span><span id="offers">Offers</span></header><main>''' + ''.join(
    f'<article><i style="background:linear-gradient(160deg,{colors})"></i><h2>{title}</h2><p>From our city desk. Four minutes to read.</p></article>'
    for title, colors in STORIES) + '</main>' + ''.join(
    f'<video hidden preload="auto" src="https://{VIDEO}/preroll/{n}.mp4"></video>' for n in range(3)) + f'''<script>
document.getElementById('offers').onclick=()=>window.open('https://{OFFERS}/');
// Added by a script: a script in the page itself is asked for twice when it's blocked.
for(let n=0;n<{BLOCKED - 4};n++) document.head.append(Object.assign(document.createElement('script'),{{src:'https://{STATS}/'+n+'.js'}}));
</script></html>'''
# As wide as the browser shows the popup, because the page looks different in a wide tab.
FRAME = '<!doctype html><body style="margin:0"><iframe src="popup.html" style="display:block;border:0;width:372px;height:1000px"></iframe></body>'
PAGES = {SITE + '/': PAGE}
START = f'https://{SITE}/?utm_source=newsletter'

# Off by default, and the popup counts cleaned links.
CLEAN = "document.getElementById('clean').click()"
SAVED = 'return (await (globalThis.browser||chrome).runtime.sendMessage({action:"info"})).config.clean'


def lists(name, text):
    """The made-up hosts and filter, in place of the last entries, so that every count stays as it is."""
    if name not in ('light.txt', 'easylist.txt'):
        return text
    lines = text.rstrip('\n').split('\n')
    for entry in [STATS, OFFERS] if name == 'light.txt' else ['/preroll/*$media']:
        last = max(i for i, line in enumerate(lines) if not line.startswith(('!', '#')) and line not in (STATS, OFFERS))
        lines[last] = entry
    return '\n'.join(lines) + '\n'


def kit(folder):
    """The browser kit of one build. Both are called kit."""
    spec = importlib.util.spec_from_file_location('kit_' + folder.split('/')[0], ROOT / folder / 'browser' / 'kit.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def expect(shown, what):
    if not shown:
        raise SystemExit('No pictures: ' + what)


def readme():
    subprocess.run([sys.executable, str(ROOT / 'build.py')], check=True)
    with kit('tests').Fox(PAGES, change=lists, files={'frame.html': FRAME}, prefs={'intl.accept_languages': 'en-US', 'layout.css.prefers-color-scheme.content-override': 1}) as fox:
        def ask(page, js, what):
            expect(fox.until(lambda: fox.page(page, js), 20), what)

        def take(page, name, width, height):
            """The page as it is, twice the size, for sharp screens."""
            box = fox.page(page, f'return {{x:0,y:0,width:{width},height:{height}}}')
            here = fox.page(page, 'return (await browser.tabs.getCurrent()).id')
            fox.background(f'await browser.tabs.update({here},{{active:true}})')
            address = fox.background(f'return browser.tabs.captureTab({here},{{rect:{json.dumps(box)},scale:2}})')
            pictures[name] = base64.b64decode(address.split(',')[1])

        pictures, driver = {}, fox.driver
        driver.set_window_size(1100, 1100)
        settings = fox.open('settings.html#lists', active=False)
        ask(settings, "return document.querySelectorAll('#sources .list').length>9", 'Settings shows no lists')
        fox.page(settings, CLEAN)
        ask(settings, SAVED, 'the switch for links was not saved')
        driver.get(START)
        driver.find_element('id', 'offers').click()
        counts = lambda: fox.background(f'''const [tab]=await browser.tabs.query({{url:'https://{SITE}/*'}});
          return browser.tabs.query({{}}).then(async tabs=>[await browser.browserAction.getBadgeText({{tabId:tab.id}}),tabs.length])''')
        first = counts()[1]
        expect(fox.until(lambda: counts()[0] == str(BLOCKED), 20), f'the toolbar shows {counts()[0]} instead of {BLOCKED}')
        fox.open('frame.html', active=False)
        popup = 'popup'
        expect(fox.until(lambda: popup in fox.known, 20), 'the popup did not open')
        ask(popup, f"return document.getElementById('domain').textContent==='{SITE}'", 'the popup did not read the page')
        numbers = fox.page(popup, "return ['blocked','popups','cleaned'].map(id=>document.getElementById(id).textContent).join()")
        expect(numbers == f'{BLOCKED},1,1', f'the popup counts {numbers}')
        size = ['innerWidth', "Math.ceil(document.querySelector('main').getBoundingClientRect().bottom)"]
        take(popup, NAMES[0], *size)
        fox.page(popup, "document.getElementById('repair').click()")
        ask(popup, "return document.querySelectorAll('#rows .row').length===3&&!!document.querySelector('.likely')", 'Fix this site shows other rows')
        take(popup, NAMES[1], *size)
        take(settings, NAMES[2], 'innerWidth', 900)
    version = json.loads((ROOT / 'extension' / 'manifest.json').read_text())['version']
    page = ROOT / 'README.md'
    text = page.read_text()
    for name, data in pictures.items():
        # Only the names this script gives: the name alone, or with a version.
        for old in (ROOT / 'brand').glob(name + '*.png'):
            old.unlink()
        (ROOT / 'brand' / f'{name}-{version}.png').write_bytes(data)
        text, found = re.subn(rf'brand/{name}(-[\d.]+\d)?\.png', f'brand/{name}-{version}.png', text)
        expect(found == 1, f'the README names {name} {found} times')
        print(f'brand/{name}-{version}.png', len(data), 'bytes')
    page.write_text(text)


def store():
    target = ROOT / 'dist' / 'store'
    target.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        # Chrome's rules are made by the build, so the made-up entries go in before it.
        shutil.copytree(ROOT / 'chromium' / 'src', Path(folder) / 'src')
        shutil.copy(ROOT / 'chromium' / 'build.js', folder)
        for name in ('light.txt', 'easylist.txt'):
            file = Path(folder) / 'src' / name
            file.write_text(lists(name, file.read_text()))
        subprocess.run(['node', str(Path(folder) / 'build.js')], check=True)
        with kit('chromium/tests').Chrome(PAGES, package=Path(folder) / 'dist' / 'unpacked') as chrome:
            def look(page, width=1280, height=800):
                page.emulate_media(color_scheme='light')
                page.set_viewport_size({'width': width, 'height': height})
                return page

            def save(page, name):
                page.screenshot(path=str(target / name))
                print(f'dist/store/{name}')

            settings = look(chrome.open('settings.html#lists'))
            settings.wait_for_selector('#sources .list')
            settings.evaluate(CLEAN)
            expect(chrome.until(lambda: chrome.ask(SAVED)), 'the switch for links was not saved')
            news = look(chrome.tab(START))
            news.click('#offers')
            popup = look(chrome.popup(f'https://{SITE}/'), 372, 600)

            def numbers():
                popup.reload()
                popup.wait_for_selector('#domain:not(:empty)')
                return popup.evaluate("['blocked','popups','cleaned'].map(id=>document.getElementById(id).textContent).join()")
            expect(chrome.until(lambda: numbers() == f'{BLOCKED},1,1', 20, 0.3), f'the popup counts {numbers()}')
            for tab, name in (('#protect', '1-popup.png'), ('#repair', '2-fix-this-site.png')):
                popup.click(tab)
                # Where Chrome shows it: over the page, below its button.
                news.evaluate('''async address=>{const i=document.getElementById('shown')||document.body.appendChild(new Image());i.id='shown';
                  i.style='position:fixed;top:6px;right:18px;width:372px;border-radius:12px;box-shadow:0 0 0 1px #0002,0 10px 34px #0005';
                  i.src=address;await i.decode();}''', 'data:image/png;base64,' + base64.b64encode(popup.screenshot()).decode())
                save(news, name)
            settings.reload()
            settings.wait_for_selector('#sources .list')
            save(settings, '3-filter-lists.png')


if __name__ == '__main__':
    asked = sys.argv[1:] or ['readme', 'store']
    for name in asked:
        {'readme': readme, 'store': store}[name]()
