"""A setting that is saved while a list is refused stays: in storage, in the
browser's rules, and after the next change."""
from kit import Chrome, check, finish

BIG = '[Adblock Plus 2.0]\n! Title: Big\n' + '\n'.join(f'||s{i}.test/ad{i}/x{i}.js$script' for i in range(29000))
SAVE = '''const send=m=>chrome.runtime.sendMessage(m), wait=ms=>new Promise(done=>setTimeout(done,ms));
const saved=async()=>(await chrome.storage.local.get('config')).config?.block||[];
const add=send({action:'addLink',url:'https://lists.test/big.txt'});await wait(%d);
const {config}=await send({action:'info'}), block=[...config.block,'keep%d.test'].join('\\n');
await send({action:'domains',block,allow:'',was:{block:config.block,allow:config.allow}});
const {error}=await add, rules=await chrome.declarativeNetRequest.getDynamicRules();
await send({action:'flag',key:'badge',value:%s});
return [!!error,rules.some(r=>r.condition.requestDomains?.includes('keep%d.test')),(await saved()).includes('keep%d.test')];'''

with Chrome({'lists.test/big.txt': ('text/plain', BIG)}) as chrome:
    for i, delay in enumerate((50, 100, 200, 300)):
        found = chrome.ask(SAVE % (delay, delay, 'true' if i % 2 else 'false', delay, delay))
        check(found == [True, True, True], f'a domain blocked {delay} ms after adding a list that is too long stays blocked and saved ({found})')
finish()
