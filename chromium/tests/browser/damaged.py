"""Saved data with a damaged part, as Settings, the popup and a page show it.

Each case is what Chrome finds in storage at the first start of a version."""
import json

from kit import Chrome, check, finish

HOSTS = {'HaGeZi Light': '4667gwyg1.com', 'EasyList': '000491b06a.com', 'EasyPrivacy': '26sgmin39.de', 'Fari List': 'luugy.com', 'My filters': 'mine.test'}
PAGE = """<!doctype html><meta charset=utf-8><title>News</title><h1>News</h1><script>
window.look=hosts=>Promise.all(Object.entries(hosts).map(([name,host])=>new Promise(done=>{
  const s=document.createElement('script');s.src='https://'+host+'/x.js?'+Math.random();
  s.onload=()=>done(name);s.onerror=()=>done('');document.head.append(s);}))).then(all=>all.filter(Boolean));</script>"""
CONFIG = {'mode': 'balanced', 'clean': False, 'cname': False, 'redirects': False, 'documents': False, 'auto': False, 'autoDefault': True, 'cosmetic': True,
          'popups': True, 'fonts': False, 'badge': True, 'malware': True, 'block': ['my-block.test'], 'allow': [], 'sites': {}, 'families': {}, 'hidden': {}}
FILTERS = {'lists': {}, 'custom': '||mine.test^', 'dates': {}, 'off': {}, 'links': {}}
# What is damaged: the saved data, and what is lost with it.
CASES = {
    'nothing': ({}, {}, []),
    'the blocked domains': ({'block': {}}, {}, []),
    'a shared profile': ({'families': {'news.test': None}}, {}, []),
    'a site profile': ({'sites': {'news.test': {'mode': 'balanced'}}}, {}, []),
    'all filters': ({}, None, ['My filters']),
    'the text of a list': ({}, {'lists': {'EasyList': 5}}, []),
    'a list link': ({}, {'links': {'Link1': None}}, []),
}


def stored(config, filters):
    return {'config': {**CONFIG, **config}, 'filters': {} if filters is None else {**FILTERS, **filters}}


# Reads Settings, changes a switch in it, and reads what it says then.
SETTINGS = """
  const $=id=>document.getElementById(id), wait=ms=>new Promise(done=>setTimeout(done,ms));
  for(let i=0;i<30 && ($('save').disabled || !document.querySelector('.list'));i++) await wait(100);
  const out={usable:!$('save').disabled,lists:[...document.querySelectorAll('.list .switch')].filter(s=>s.checked).length,
    custom:$('customRules').value,said:$('status').hidden?'':$('status').textContent};
  $('status').hidden=true;$('fonts').click();
  for(let i=0;i<20 && $('status').hidden;i++) await wait(100);
  out.after=$('status').textContent;
  out.saved=(await API.storage.local.get('config')).config?.fonts===true;
  return out;"""
POPUP = """
  const $=id=>document.getElementById(id), wait=ms=>new Promise(done=>setTimeout(done,ms));
  for(let i=0;i<20 && $('sitePanel').hidden && ($('status').hidden || $('status').textContent.endsWith('…'));i++) await wait(100);
  return $('sitePanel').hidden?$('status').textContent:$('domain').textContent;"""


def compare(name, lost, loaded, settings, popup):
    missed = [n for n in loaded if n not in lost]
    check(not missed, f'damaged {name}: every list still blocks (not blocking: {", ".join(missed) or "none"})')
    check(settings['usable'] and settings['lists'] == 3 and (settings['custom'] == '||mine.test^' or 'My filters' in lost) and not settings['said'], f'damaged {name}: Settings loads ({settings})')
    check(settings['saved'] and settings['after'] == 'Saved.', f'damaged {name}: a switch can be saved ({settings["after"]!r})')
    check(popup == 'news.test', f'damaged {name}: the popup shows the site ({popup!r})')


with Chrome({'news.test/': PAGE}) as chrome:
    def start(config, filters):
        chrome.ask('await chrome.storage.local.clear();await chrome.storage.local.set(' + json.dumps(stored(config, filters)) + ');await chrome.storage.session.clear();')
        chrome.sleep_worker()
        chrome.ready()

    page = chrome.tab('https://news.test/')
    for name, (config, filters, lost) in CASES.items():
        start({}, {})
        chrome.until(lambda: not page.evaluate('hosts=>look(hosts)', HOSTS), 10)
        start(config, filters)
        page.wait_for_timeout(800)  # Chrome's rules follow a moment later
        page.reload()
        loaded = page.evaluate('hosts=>look(hosts)', HOSTS)
        tab = chrome.open('settings.html#lists')
        settings = tab.evaluate('async()=>{' + SETTINGS.replace('API', 'chrome') + '}')
        tab.close()
        tab = chrome.popup('https://news.test/')
        popup = tab.evaluate('async()=>{' + POPUP + '}')
        tab.close()
        compare(name, lost, loaded, settings, popup)

finish()
