"""On a phone 360 px wide, and on one of 320 px, no text is cut off or runs out
of its box: in Settings, the popup and the warning page, in every language. The
popup shows the profiles in two columns."""
from pathlib import Path
import json
import sys

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from settings_file import FILE

CODES = ['en', 'de', 'es', 'fr', 'ka', 'pl', 'pt-BR', 'ru', 'tr', 'uk', 'zh-CN', 'zh-TW']
# What opens only when someone uses it: the review of a settings file, and the report.
UNTIL = "for(let i=0;i<100 && !view.document.querySelector('%s');i++) await new Promise(done=>setTimeout(done,30));if(!view.document.querySelector('%s')) throw Error('%s is not there');"
MORE = {'domains': "const files=new view.DataTransfer();files.items.add(new view.File([" + json.dumps(json.dumps(FILE)) + "],'a.json'));const input=view.document.getElementById('file');"
                   "input.files=files.files;input.dispatchEvent(new view.Event('change'));" + UNTIL.replace('%s', '#bannerList li') + "view.document.querySelectorAll('#bannerList details').forEach(d=>{d.open=true;});",
        'support': "view.document.getElementById('problem').click();" + UNTIL.replace('%s', '#reportBox pre')}
PANES = ['protection', 'lists', 'malware', 'browsing', 'filters', 'domains', 'sites', 'support']
# What is cut off or runs out of its box in the window `view`. The bar with the
# sections scrolls sideways, and long lines in an editor wrap.
CUT = r'''const doc=view.document, found=new Set(), pen=doc.createElement('canvas').getContext('2d');
const style=e=>view.getComputedStyle(e), box=e=>e.getBoundingClientRect(), shown=e=>box(e).width>0 && style(e).visibility!=='hidden';
const name=text=>text.trim().replace(/\s+/g,' ').slice(0,40);
for(const e of doc.querySelectorAll('input[placeholder]')) if(shown(e)) {
  const s=style(e);pen.font=[s.fontWeight,s.fontSize,s.fontFamily].join(' ');
  const room=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight), need=pen.measureText(e.placeholder).width;
  if(need>room+1) found.add(`“${name(e.placeholder)}” needs ${Math.round(need)} px of ${Math.round(room)}`);
}
const modes=doc.getElementById('modes');
if(modes && box(modes).width && style(modes).gridTemplateColumns.split(' ').length!==2) found.add('the profiles are not in two columns');
const walk=doc.createTreeWalker(doc.body,4);
while(walk.nextNode()) {
  const node=walk.currentNode, near=node.parentElement;
  if(!node.data.trim() || !shown(near) || near.closest('script,style,select,textarea,nav')) continue;
  const range=doc.createRange();range.selectNodeContents(node);
  const text=range.getBoundingClientRect();
  if(!text.width) continue;
  for(let e=near;e;e=e.parentElement) {
    const s=style(e), edge=box(e), boxed=e===doc.documentElement || s.overflowX!=='visible' || parseFloat(s.borderRightWidth) || s.backgroundColor!=='rgba(0, 0, 0, 0)';
    if(boxed && s.display!=='inline' && (text.right>edge.right+1 || text.left<edge.left-1)) {found.add(`“${name(node.data)}” sticks out by ${Math.round(Math.max(text.right-edge.right,edge.left-text.left))} px`);break;}
  }
}
if(doc.documentElement.scrollWidth>doc.documentElement.clientWidth+1) found.add('the page scrolls sideways');
return [...found];'''

# Where the heading of each section is.
TOPS = """[...view.document.querySelectorAll('.pane')].map(p=>{view.location.hash=p.dataset.pane;view.show();
  return Math.round(p.querySelector('h1').getBoundingClientRect().top+view.scrollY);})"""


def judge(width, page, cut):
    check(not cut, f'{page} at {width} px: nothing is cut off in any language' + ''.join(f'\n     {code}: {"; ".join(what)}' for code, what in cut.items()))


storage = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'news.test': ['#a', 'body > ' + ' > '.join(f'article:nth-of-type({n})' for n in range(1, 13))]}, 'sites': {'news.test': {'mode': 'strict', 'rules': {'cdn.taboola.com|script': 'allow'}}}}}
pages = {'news.test/': '<title>News</title><script src="https://cdn.taboola.com/a.js"></script><script src="https://ads.doubleclick.net/b.js"></script>', 'fari-guard-check.adjarabet.top/': 'x'}
# Firefox's window can't be this narrow, so each page is in a frame of that width.
FRAME = '''document.getElementById('phone')?.remove();const frame=document.createElement('iframe');frame.id='phone';
frame.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;height:740px;width:%dpx';frame.src='%s';document.body.append(frame);
await new Promise(done=>{frame.onload=done;});const view=frame.contentWindow, ready=()=>%s;
for(let i=0;i<100 && !ready();i++) await new Promise(done=>setTimeout(done,50));if(!ready()) throw Error('the page is not ready');'''
VIEW = "const view=document.getElementById('phone').contentWindow;"

with Fox(pages, storage=storage, prefs={'dom.min_background_timeout_value': 10, 'dom.min_background_timeout_value_without_budget_throttling': 10}) as fox:
    fox.driver.get('http://news.test/')
    host = fox.open('settings.html', active=False)
    for width in (360, 320):
        cut = {}
        for code in CODES:
            fox.background(f"await browser.storage.local.set({{language:'{code}'}});localStorage.setItem('language','{code}')")
            def look(page, js=''):
                found = fox.page(host, 'const look=()=>{%s};%s%s return look();' % (CUT, VIEW, js), timeout=20)
                if found:
                    cut.setdefault(page, {}).setdefault(code, []).extend(x for x in found if x not in cut[page].get(code, []))
            fox.page(host, FRAME % (width, 'settings.html#lists', "view.document.querySelectorAll('#sources .list').length>5 && !view.document.getElementById('save').disabled"), timeout=20)
            if code == 'en':
                tops = fox.page(host, VIEW + 'return %s;' % TOPS)
                check(len(set(tops)) == 1, f'the sections of Settings start at the same height at {width} px ({tops})')
            for pane in PANES:
                look('Settings', 'view.location.hash="%s";view.document.querySelectorAll(\'details\').forEach(d=>{d.open=true;});await new Promise(done=>setTimeout(done,60));' % pane + MORE.get(pane, ''))
            fox.page(host, FRAME % (width, 'popup.html', "!view.document.getElementById('sitePanel').hidden"), timeout=20)
            for tab in (0, 1):
                look('the popup', "view.document.body.classList.add('mobile');view.document.querySelectorAll('.tabs button')[%d].click();" % tab + ("view.document.getElementById('report').click();" + UNTIL.replace('%s', '#reportBox pre') if tab else ''))
            fox.page(host, FRAME % (width, 'blocked.html#https://fari-guard-check.adjarabet.top/', f"view.document.documentElement.lang==='{code}'"), timeout=20)
            look('the warning page')
        for page in ('Settings', 'the popup', 'the warning page'):
            judge(width, page, cut.get(page, {}))
finish()
