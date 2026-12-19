/* Fari Guard • local user-origin stylesheet generation */
'use strict';
const Cosmetics=(()=>{
  const adSelectors=[
    'ins.adsbygoogle','[data-ad-slot]','[data-ad-client]','[data-google-query-id]',
    '[id^="div-gpt-ad"]','[id^="google_ads_iframe"]','iframe[src*="doubleclick.net/"]',
    '.ad-banner','.advertisement','.advertisement-container','.ad-container','.ad-wrapper',
    '.ad-unit','.ad-slot','.ad-leaderboard','.ad-placeholder','aside[aria-label="Advertisement"]',
    'ytd-ad-slot-renderer','ytd-display-ad-renderer','ytd-promoted-sparkles-web-renderer'
  ];
  // Common effects use this table. Other declarations pass through the
  // same restricted layout parser here and in the background.
  const styles=new Map([
    ['invisible','visibility:hidden'],['clearBackground','background:none'],
    ['clearImage','background-image:none'],['resetMargin','margin-top:0'],
    ['resetPadding','padding-top:0'],['clearBottom','margin-bottom:0'],
    ['clearPaddingBottom','padding-bottom:0'],['clearPadding','padding:0'],
    ['autoMargin','margin-top:auto'],['zeroHeight','height:0'],
    ['autoHeight','height:auto'],['pixelHeight','height:1px'],
    ['clearMinHeight','min-height:0'],['autoMinHeight','min-height:auto'],
    ['transparent','background:transparent']
  ]);
  function build(p) {
    const lines=[];
    const applyStyles=(selectors,declaration='display:none!important')=>{
      for(const s of selectors) lines.push(s+'{'+declaration+'}');
    };
    const exceptions=new Set(p.extra.show);
    const selectors=new Set([...adSelectors.filter(s=>!p.extra.skipGeneric && !exceptions.has(s)),...p.extra.hide]);
    applyStyles([...(p.ads?selectors:[]),...p.hidden]);
    if(p.ads) {
      for(const group of p.extra.adjustments||[]) {
        if(group.effect.startsWith('css:')) {
          const css=FariLayout.parse(group.effect.slice(4));
          if(css) applyStyles(group.selectors,css);
          continue;
        }
        const declaration=styles.get(group.effect);
        if(declaration) applyStyles(group.selectors,declaration+'!important');
      }
    }
    if(p.marker) applyStyles(['['+p.marker+']']);
    return lines.join('\n');
  }
  return {build};
})();
