/* Fari Guard • GPL-3.0 • What the popup and Settings ask when they open. The
 * page loads this first, so the answers are on their way while it reads the
 * rest. */
'use strict';
const opening=(()=>{
  // The background page runs in the same process, so calling it is faster than
  // a message. A private window can't, and sends one.
  const ask=async m=>{
    const answer=browser.extension.getBackgroundPage()?.answer;
    return answer?structuredClone(await answer(m)):browser.runtime.sendMessage(m);
  };
  // An answer that fails is reported by who waits for it.
  const early=answer=>{answer.catch(()=>{});return answer;};
  if(location.pathname==='/settings.html') {
    // A change that is announced before settings.js listens makes them old.
    const answers={info:early(ask({action:'info'})),filters:early(ask({action:'filters'}))};
    const hear=m=>{if(m?.changed) for(const key in answers) delete answers[key];};
    browser.runtime.onMessage.addListener(hear);
    return {answers,listening:()=>browser.runtime.onMessage.removeListener(hear)};
  }
  // The popup acts on the page in its own window. On Firefox for Android it is
  // a full screen sheet, and the active tab can be the popup itself: only there,
  // use the web page the person was on, private or not like the popup.
  const web=t=>/^https?:/.test(t?.url||'');
  const android=Promise.resolve(browser.runtime.getPlatformInfo?.()).then(info=>info?.os==='android').catch(()=>false);
  async function pageTab() {
    const [tab]=await browser.tabs.query({active:true,currentWindow:true});
    if(web(tab) || !await android) return tab;
    const others=(await browser.tabs.query({active:true})).filter(web);
    return others.find(t=>!!t.incognito===!!tab?.incognito)||others[0]||tab;
  }
  // The tab, and what the background knows about its page. It gets the tab with
  // the question, so it doesn't have to look for it again.
  const page=async()=>{
    const tab=await pageTab();
    if(!web(tab)) return {};
    const {id,url,incognito}=tab;
    return {tab,data:await ask({action:'read',id,tab:{url,incognito}})};
  };
  return {android,page:early(page())};
})();
