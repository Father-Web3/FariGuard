"""My filters with Windows line ends can be applied, changed and applied again.
Chrome 145 can keep such line ends in the text box."""
from kit import Chrome, check, finish

APPLY = '''async write=>{const box=document.getElementById('customRules'), status=document.getElementById('status'), banner=document.getElementById('banner'), wait=ms=>new Promise(done=>setTimeout(done,ms));
location.hash='#filters';await wait(100);box.focus();
if(write==='paste') {box.select();document.execCommand('insertText',false,'||one.test^\\r\\n||two.test^');} else box.value+='\\n||three.test^';
status.textContent='';document.getElementById('saveRules').click();for(let i=0;i<100 && !status.textContent && banner.hidden;i++) await wait(50);
return [banner.hidden,(await chrome.runtime.sendMessage({action:'filters'})).custom];}'''

with Chrome() as chrome:
    page = chrome.open('settings.html')
    page.wait_for_function("!document.getElementById('saveRules').disabled")
    found = page.evaluate(APPLY, 'paste')
    check(found == [True, '||one.test^\n||two.test^'], f'they are saved as plain line ends: {found}')
    found = page.evaluate(APPLY, 'more')
    check(found == [True, '||one.test^\n||two.test^\n||three.test^'], f'and the next change is saved too: {found}')
finish()
