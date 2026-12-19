// Disposable Firefox profiles only. Retain aggregate counts, never URLs.
const measureRequest = (() => {
  const groups = {
    ad: ['doubleclick.net','googlesyndication.com','googleadservices.com','amazon-adsystem.com',
      'pubmatic.com','adnxs.com','rubiconproject.com','openx.net','criteo.com','criteo.net',
      'adsrvr.org','taboola.com','outbrain.com','casalemedia.com','ads.yahoo.com','adform.net'],
    tracker: ['google-analytics.com','scorecardresearch.com','quantserve.com','hotjar.com',
      'clarity.ms','pixel.facebook.com','analytics.tiktok.com','bat.bing.com','chartbeat.com',
      'chartbeat.net','parsely.com','segment.io','demdex.net','omtrdc.net','newrelic.com']
  };
  const tabs = new Map();
  browser.tabs.onRemoved.addListener(id => tabs.delete(id));
  return (d, result) => {
    if (d.tabId < 0) return result;
    if (d.type === 'main_frame') {
      if (d.url === snapshotUrl) {
        const counts = tabs.get(d.tabId);
        tabs.delete(d.tabId);
        fetch(reportUrl, {method:'POST', body:JSON.stringify(counts || null)}).catch(()=>{});
      } else {
        tabs.set(d.tabId, {total:0, cancelled:0, ad:0, adBlocked:0, tracker:0, trackerBlocked:0});
      }
      return result;
    }
    const counts = tabs.get(d.tabId);
    if (!counts) return result;
    counts.total++;
    if (result?.cancel) counts.cancelled++;
    const url = new URL(d.url);
    // Keep only coarse video ad request timing and decision, never URLs or IDs.
    if (typeof videoProbe !== 'undefined' && videoProbe &&
        /(^|\.)(doubleclick\.net|googlesyndication\.com)$/.test(url.hostname) &&
        ['/gampad/ads', '/pagead/ads'].includes(url.pathname) &&
        ['vast', 'xml_vast', 'xml_vast2', 'xml_vast3', 'xml_vast4'].includes(url.searchParams.get('output'))) {
      const events = counts.video || (counts.video = []);
      if (events.length < 12) events.push([Date.now(), result?.cancel ? 1 : 0]);
    }
    const host = url.hostname.toLowerCase().replace(/\.$/,'');
    for (const [name, domains] of Object.entries(groups)) {
      if (!domains.some(domain=>host===domain || host.endsWith('.'+domain))) continue;
      counts[name]++;
      if (result?.cancel) counts[name+'Blocked']++;
      break;
    }
    return result;
  };
})();
