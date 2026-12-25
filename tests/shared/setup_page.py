"""What both builds check on the setup page in a real browser: it fits, in every
language and every state."""

CODES = ['en', 'de', 'es', 'fr', 'ka', 'pl', 'pt-BR', 'ru', 'tr', 'uk', 'zh-CN', 'zh-TW']

# Before FIT: letters as wide as those many systems have, wherever the test runs.
WIDE = '''view.document.head.append(Object.assign(view.document.createElement('style'),{textContent:'body{font-family:Verdana,"DejaVu Sans",sans-serif!important}'}));'''

# Needs `view`, the window of the page, `show`, the page's own function, and
# `low`, whether it must fit without scrolling. Returns what doesn't fit.
FIT = r'''const doc=view.document, root=doc.documentElement, bad=[], wait=()=>new Promise(done=>setTimeout(done,20));
const menu=doc.getElementById('language');
for(const code of %s) {
  show('form');
  menu.value=code;menu.dispatchEvent(new view.Event('change',{bubbles:true}));
  for(let i=0;i<150 && root.lang!==code;i++) await wait();
  await wait();
  if(root.lang!==code) bad.push(code+' is not shown');
  // The longest it gets: everything chosen, and nothing of it downloaded.
  for(const box of doc.querySelectorAll('.choose input')) {box.checked=true;box.closest('label').classList.add('bad');}
  for(const [state,why] of [['form'],['loading'],['error','offline'],['error','full'],['done']]) {
    show(state,why);
    for(const a of doc.getAnimations()) try {a.finish();} catch {}
    const at=`${code} ${state} ${why||''}`;
    if(root.scrollWidth>root.clientWidth) bad.push(at+' scrolls sideways');
    if(low && root.scrollHeight>root.clientHeight) bad.push(`${at} scrolls ${root.scrollHeight-root.clientHeight} px`);
    for(const e of doc.querySelectorAll('b,small,h1,h2,p,span,a,legend,button,select')) {
      if(!e.offsetParent || e.closest('.unseen,.ruler')) continue;
      const {left,right}=e.getBoundingClientRect();
      if(left<-.5 || right>root.clientWidth+.5 || view.getComputedStyle(e).display!=='inline' && e.scrollWidth>e.clientWidth+1) bad.push(`${at}: “${e.textContent.trim().slice(0,40)}”`);
    }
  }
}
show('form');
return bad;''' % CODES
