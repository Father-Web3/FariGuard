/* Fari Guard • GPL-3.0 • On a new install, asks once whether to use the
 * browser's own language. lang.js loads this in the popup and in Settings until
 * someone has answered or chosen a language. Nothing changes without a click. */
'use strict';
(async()=>{
  const {names}=Lang, text='Show Fari Guard in this language?';
  // Chrome has no Georgian of its own, so the language asked of websites counts too.
  const known=tag=>{
    const first=tag.split('-')[0].toLowerCase();
    const code=first==='zh'?(/-(?:hant|tw|hk|mo)\b/i.test(tag)?'zh-TW':'zh-CN'):first==='pt'?'pt-BR':first;
    return code!=='en' && Object.hasOwn(names,code)?code:'';
  };
  const code=[browser.i18n.getUILanguage(),navigator.language].map(tag=>known(tag||'')).find(Boolean);
  if(!code) return Lang.decide();
  const words=await (await fetch('language-'+code+'.json')).json();
  // Chosen in another page meanwhile.
  if((await browser.storage.local.get('language')).language!==undefined) return;
  const make=(tag,parent,label='',lang='')=>{
    const e=document.createElement(tag);e.textContent=label;if(lang) e.lang=lang;parent.append(e);return e;
  };
  const box=document.createElement('section');box.id='offer';box.className='offer';
  const said=make('div',box);make('b',said,words[text],code);make('small',said,text,'en');
  const buttons=make('span',box);
  for(const choice of [code,'en']) {
    const b=make('button',buttons,names[choice],choice);
    if(choice===code) b.className='primary';
    b.onclick=async()=>{
      for(const other of buttons.children) other.disabled=true;
      try {await Lang.use(choice);}
      catch(e) {said.textContent=Lang.said(e.message);for(const other of buttons.children) other.disabled=false;return;}
      box.remove();
      if(choice==='en') return;
      if(document.body.classList.contains('settings')) globalThis.words(); else location.reload();
    };
  }
  document.querySelector('main').prepend(box);
})().catch(e=>console.warn('language not offered',e.message));
