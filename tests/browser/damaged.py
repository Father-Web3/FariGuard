"""Saved data with a damaged part, as Settings, the popup and a page show it.

Each case is what the browser finds in storage when it starts."""
import json

from kit import Fox, check, finish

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


with Fox({'news.test/': PAGE}) as fox:
    driver = fox.driver
    for name, (config, filters, lost) in CASES.items():
        # The first start prepares lists for the next one, a while after it.
        fox.background('await browser.storage.local.clear();await browser.storage.local.set(' + json.dumps(stored(config, filters)) + ');')
        fox.restart()
        fox.background("return (await browser.runtime.getPlatformInfo()).os")
        driver.get('https://news.test/')
        loaded = driver.execute_async_script('look(arguments[0]).then(arguments[1])', HOSTS)
        settings = fox.page(fox.open('settings.html#lists'), SETTINGS.replace('API', 'browser'))
        fox.background("const [tab]=await browser.tabs.query({url:'https://news.test/*'});await browser.tabs.update(tab.id,{active:true});")
        popup = fox.page(fox.open('popup.html', active=False), POPUP)
        fox.background("for(const tab of await browser.tabs.query({})) if(tab.url?.startsWith('moz-extension:')) await browser.tabs.remove(tab.id);")
        compare(name, lost, loaded, settings, popup)

finish()
