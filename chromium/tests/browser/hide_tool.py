"""The tool that hides elements, with a mouse and on a touch screen.

On a touch screen the first tap selects, and a bar asks what to do with it."""
from kit import Chrome, check, finish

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


def run(touch, names, args=()):
    with Chrome({f'{name}.test/': PAGE for name in names}, args=args) as chrome:
        for name in names:
            page = chrome.tab(f'https://{name}.test/')

            def after(label, wanted):
                look = lambda: page.evaluate(f'()=>{{{LOOK}}}')
                chrome.until(lambda: look() == wanted, 3)
                check(look() == wanted, f'{label} ({look()})')

            check(page.evaluate(f'()=>{{{HOVER}}}') == touch, f'{name}: {"a touch screen" if touch else "a mouse"}')
            chrome.ask(f"const [tab]=await chrome.tabs.query({{url:'https://{name}.test/*'}});return chrome.tabs.sendMessage(tab.id,{{action:'pick',words:{{}}}})")
            page.evaluate('()=>{window.got=0;addEventListener("click",()=>{got++;});}')
            # Only what the person does ends it, not events the page makes.
            page.evaluate("()=>{dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));dispatchEvent(new Event('pagehide'));}")
            if name == 'escape':
                check(page.evaluate(f'()=>{{{LOOK}}}') == 'shown,shown 2', 'an event the page makes leaves the tool on')
                page.keyboard.press('Escape')
                after('the Escape key ends it', 'shown,shown 0')
                continue
            page.mouse.click(200, 150 if name != 'nothing' else 450)
            if not touch:
                after('a click hides the element', 'shown,hidden 0')
                continue
            buttons, wanted = TOUCH[name]
            after(f'{name}: a tap only selects', 'shown,shown 2')
            for button in buttons:
                page.mouse.click(*place(button, *page.evaluate('[innerWidth,innerHeight]')))
            if name == 'hide':  # a double tap
                page.mouse.click(*place('Hide', *page.evaluate('[innerWidth,innerHeight]')))
                got = page.evaluate('got')
                check(got == 0, f'the second tap of a double tap stays off the page ({got})')
            after(f'{name}: then {", ".join(buttons)}', wanted)


run(False, ['mouse', 'escape'])
run(True, [*TOUCH], ['--blink-settings=primaryHoverType=1,availableHoverTypes=1'])
finish()
