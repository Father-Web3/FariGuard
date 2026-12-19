// Stage 4 observer. Disposable Firefox profiles only.
// It only listens: it never cancels, redirects or changes a request, so it
// measures every blocker the same way. Counts are aggregated per tab by a
// coarse host group. URLs, page text and identifiers are never stored.
'use strict';
const CompareObserver = (() => {
  // Same host groups as tests/effectiveness.js.
  const groups = {
    ad: ['doubleclick.net','googlesyndication.com','googleadservices.com','amazon-adsystem.com',
      'pubmatic.com','adnxs.com','rubiconproject.com','openx.net','criteo.com','criteo.net',
      'adsrvr.org','taboola.com','outbrain.com','casalemedia.com','ads.yahoo.com','adform.net'],
    tracker: ['google-analytics.com','scorecardresearch.com','quantserve.com','hotjar.com',
      'clarity.ms','pixel.facebook.com','analytics.tiktok.com','bat.bing.com','chartbeat.com',
      'chartbeat.net','parsely.com','segment.io','demdex.net','omtrdc.net','newrelic.com']
  };
  const kinds = ['attempted', 'answered', 'cancelled', 'replaced'];
  // "third" counts any request Firefox marks as third-party to the page,
  // whatever its host. It overlaps the ad and tracker groups.
  const labels = [...Object.keys(groups), 'third'];
  const fresh = () => {
    const c = {failed: 0};
    for (const kind of kinds) {
      c[kind] = 0;
      for (const name of labels) c[name + kind[0].toUpperCase() + kind.slice(1)] = 0;
    }
    return c;
  };
  // Per tab: public counts, request ids so a redirect chain counts once, and
  // which requests Firefox reported as third-party when they started.
  const tabs = new Map();
  function group(url) {
    let host;
    try {host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');} catch {return '';}
    for (const [name, domains] of Object.entries(groups)) {
      if (domains.some(d => host === d || host.endsWith('.' + d))) return name;
    }
    return '';
  }
  function entry(d) {
    return d.tabId >= 0 && d.type !== 'main_frame' ? tabs.get(d.tabId) : undefined;
  }
  function add(state, d, kind) {
    const ids = state.ids[kind];
    if (ids.has(d.requestId)) return;
    ids.add(d.requestId);
    const suffix = kind[0].toUpperCase() + kind.slice(1);
    state.counts[kind]++;
    const name = group(d.url);
    if (name) state.counts[name + suffix]++;
    if (d.thirdParty === true || state.third.has(d.requestId)) state.counts['third' + suffix]++;
  }
  function start(d, report) {
    if (d.tabId < 0) return;
    if (d.type === 'main_frame') {
      if (d.url === snapshotUrl) {
        const state = tabs.get(d.tabId);
        tabs.delete(d.tabId);
        report(state ? state.counts : null);
      } else {
        tabs.set(d.tabId, {counts: fresh(), third: new Set(), ids: Object.fromEntries(kinds.map(k => [k, new Set()]))});
      }
      return;
    }
    const state = entry(d);
    if (!state) return;
    if (d.thirdParty === true) state.third.add(d.requestId);
    add(state, d, 'attempted');
  }
  // A response, or a redirect sent by the server, means the request reached it.
  function answered(d) {
    const state = entry(d);
    if (state) add(state, d, 'answered');
  }
  function redirect(d) {
    const state = entry(d);
    if (!state) return;
    if (/^(?:data|moz-extension):/i.test(d.redirectUrl || '')) add(state, d, 'replaced');
    else if (d.statusCode > 0) add(state, d, 'answered');
  }
  function error(d) {
    const state = entry(d);
    if (!state) return;
    if (/NS_ERROR_ABORT/.test(d.error || '')) add(state, d, 'cancelled');
    else state.counts.failed++;
  }
  return {start, answered, redirect, error, group, groups, forget: id => tabs.delete(id)};
})();

if (typeof browser !== 'undefined') {
  const filter = {urls: ['<all_urls>']};
  const report = counts => fetch(reportUrl, {method: 'POST', body: JSON.stringify(counts)}).catch(() => {});
  browser.webRequest.onBeforeRequest.addListener(d => CompareObserver.start(d, report), filter);
  browser.webRequest.onResponseStarted.addListener(CompareObserver.answered, filter);
  browser.webRequest.onBeforeRedirect.addListener(CompareObserver.redirect, filter);
  browser.webRequest.onErrorOccurred.addListener(CompareObserver.error, filter);
  browser.tabs.onRemoved.addListener(CompareObserver.forget);
}
if (typeof module !== 'undefined') module.exports = CompareObserver;
