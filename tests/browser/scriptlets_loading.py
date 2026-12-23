"""Scriptlets reach every page, also when many load at once or something is saved
while they are on their way."""
import json
import time

from kit import Fox, check, finish

SITES = 45


def page(request):
    time.sleep(1.5)
    return '<!doctype html><title>-</title><script>document.title="flag "+window.flag</script>'


FILTERS = '\n'.join(f's{n}.test##+js(set-constant, flag, true)' for n in range(SITES))
SEED = {'config': {'autoDefault': True, 'auto': False}, 'filters': {'lists': {}, 'custom': FILTERS, 'dates': {}, 'off': {}, 'links': {}}}

with Fox({f's{n}.test/': page for n in range(SITES)}, storage=SEED) as fox:
    settings = fox.open('settings.html', active=False)
    send = lambda message: fox.page(settings, f'const r=await browser.runtime.sendMessage({json.dumps(message)});return r.error||"ok"')
    shown = lambda: fox.background("return (await browser.tabs.query({})).filter(t=>/\\/\\/s\\d+\\.test/.test(t.url)).map(t=>t.title)")

    def visit(count, meanwhile=None):
        fox.background(f"for(let i=0;i<{count};i++) browser.tabs.create({{url:'https://s'+i+'.test/',active:false}})")
        if meanwhile:
            time.sleep(0.6)
            assert send(meanwhile) == 'ok'
        fox.until(lambda: len([t for t in shown() if t.startswith('flag')]) == count, 20, 0.2)
        found = shown()
        fox.background("await browser.tabs.remove((await browser.tabs.query({})).filter(t=>/\\/\\/s\\d+\\.test/.test(t.url)).map(t=>t.id))")
        return found.count('flag true'), found.count('flag undefined')

    check(visit(SITES) == (SITES, 0), f'{SITES} sites that load at once all get theirs')
    found = visit(3, {'action': 'flag', 'key': 'badge', 'value': False})
    check(found == (3, 0), f'so do pages on their way while a switch is saved: {found}')
    visit(1, {'action': 'flag', 'key': 'cosmetic', 'value': False})
    check(visit(1) == (0, 1), 'the switch for hiding counts for the next page')
    visit(1, {'action': 'flag', 'key': 'cosmetic', 'value': True})
    check(visit(1) == (1, 0), 'and so does turning it on again')
    visit(1, {'action': 'rules', 'custom': FILTERS.split('\n', 1)[1]})
    check(visit(1) == (0, 1), 'a filter that is taken out counts for the next page')
    check(visit(3) == (2, 1), 'the other sites keep theirs')
finish()
