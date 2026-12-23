"""The tool that hides elements, with a mouse and on a touch screen.

On a touch screen the first tap selects, and a bar asks what to do with it."""
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.keys import Keys

from kit import Fox, check, finish

PAGE = """<!doctype html><meta charset=utf-8><title>News</title><style>div{filter:blur(1px);transform:scale(.5)}</style>
<body style="margin:0"><section style="padding:60px;background:#eee"><p id=ad style="margin:0;height:200px;background:#fcc">Advertisement</p></section><h1>News</h1>"""
LOOK = "return [...document.querySelectorAll('section,#ad')].map(e=>getComputedStyle(e).display==='none'?'hidden':'shown').join()+' '+(document.documentElement.children.length-2)"
HOVER = "return matchMedia('(hover: none)').matches"
# What is pressed on a touch screen after the element, and what it leads to.
TOUCH = {'hide': (['Hide'], 'shown,hidden 0'), 'larger': (['Larger', 'Hide'], 'hidden,shown 0'), 'cancel': (['Cancel'], 'shown,shown 0'),
         # Nothing that can be hidden: the label stays for a moment and says so.
         'nothing': (['Hide'], 'shown,shown 1')}
PLACES = {'Hide': 0, 'Larger': 1, 'Cancel': 2}


def place(button, width, height):
    """The middle of a button in the bar: 12 px from the sides, 16 from the bottom, 8 between them."""
    each = (width - 24 - 16) / 3
    return round(12 + each / 2 + PLACES[button] * (each + 8)), round(height - 40)


def run(touch, names):
    with Fox({f'{name}.test/': PAGE for name in names}, prefs={'ui.primaryPointerCapabilities': 0} if touch else {}) as fox:
        def click(x, y):
            actions = ActionChains(fox.driver)
            actions.w3c_actions.pointer_action.move_to_location(x, y)
            actions.w3c_actions.pointer_action.click()
            actions.perform()

        def after(label, wanted):
            look = lambda: fox.driver.execute_script(LOOK)
            fox.until(lambda: look() == wanted, 3)
            check(look() == wanted, f'{label} ({look()})')

        for name in names:
            fox.driver.get(f'https://{name}.test/')
            check(fox.driver.execute_script(HOVER) == touch, f'{name}: {"a touch screen" if touch else "a mouse"}')
            fox.background("const [tab]=await browser.tabs.query({active:true});return browser.tabs.sendMessage(tab.id,{action:'pick',words:{}})")
            fox.driver.execute_script('window.got=0;addEventListener("click",()=>{got++;})')
            # Only what the person does ends it, not events the page makes.
            fox.driver.execute_script("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));dispatchEvent(new Event('pagehide'))")
            if name == 'escape':
                check(fox.driver.execute_script(LOOK) == 'shown,shown 2', 'an event the page makes leaves the tool on')
                ActionChains(fox.driver).send_keys(Keys.ESCAPE).perform()
                after('the Escape key ends it', 'shown,shown 0')
                continue
            click(200, 150 if name != 'nothing' else 450)
            if not touch:
                after('a click hides the element', 'shown,hidden 0')
                continue
            buttons, wanted = TOUCH[name]
            after(f'{name}: a tap only selects', 'shown,shown 2')
            for button in buttons:
                click(*place(button, *fox.driver.execute_script('return [innerWidth,innerHeight]')))
            if name == 'hide':  # a double tap
                click(*place('Hide', *fox.driver.execute_script('return [innerWidth,innerHeight]')))
                got = fox.driver.execute_script('return got')
                check(got == 0, f'the second tap of a double tap stays off the page ({got})')
            after(f'{name}: then {", ".join(buttons)}', wanted)


run(False, ['mouse', 'escape'])
run(True, [*TOUCH])
finish()
