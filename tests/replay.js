'use strict';
// Only included in the disposable live test. Record public fixture traffic
// in memory, then replay decisions locally without issuing another request.
(() => {
  const sites = new Map();
  const sample = [];
  const send = data => fetch(replayEndpoint, {method:'POST',body:JSON.stringify(data)});

  async function compare() {
    if (!sample.length) throw Error('Empty sample');
    const {filters} = await browser.storage.local.get('filters');
    const raw = await fetch(browser.runtime.getURL('light.txt')).then(r => r.text());
    const pack = Engine.list(raw).set;
    const build = (engine, parser) => {
      const start = performance.now();
      const index = parser.compile(filters.lists);
      const compileMs = Math.round(performance.now() - start);
      const decide = engine.compile(engine.defaults, pack, index);
      const check = ({request, site}) => {
        const result = decide(request, site, 'balanced');
        return result?.cancel ? true : result?.redirectUrl || false;
      };
      // Both parsers validate CSS in Firefox against the exact same in-memory lists.
      const lists = {};
      for (const [name, counts] of Object.entries(index.stats)) {
        const {network,cosmetic,skipped,inactive,unknown,documents,networkSkipped}=counts;
        lists[name] = {active:network+cosmetic, skipped, inactive, unknown, documents, network, networkSkipped};
      }
      return {check, compileMs, lists, decisions:sample.map(check), times:[]};
    };
    Original.syntax.installSuffixes(await fetch(browser.runtime.getURL('public_suffix_list.dat')).then(r=>r.text()));
    const baseline = build(Original.engine, Original.rules);
    const current = build(Engine, Filters);
    const repetitions = Math.ceil(2000 / sample.length);
    function batch(model) {
      let blocked = 0;
      const start = performance.now();
      for (let i=0; i<repetitions; i++) {
        for (const item of sample) if (model.check(item)) blocked++;
      }
      const elapsed = performance.now() - start;
      if (blocked !== model.decisions.filter(Boolean).length * repetitions) {
        throw Error('Unstable decisions');
      }
      return Number((1000 * elapsed / (repetitions * sample.length)).toFixed(2));
    }
    for (let i=0; i<25; i++) {
      for (const model of i%2 ? [current,baseline] : [baseline,current]) {
        const time = batch(model);
        if (i>=4) model.times.push(time);
      }
    }
    function stats({compileMs,decisions,times,lists}) {
      times.sort((a,b) => a-b);
      return {compileMs, blocked:decisions.filter(v=>v===true).length,
        substituted:decisions.filter(v=>typeof v==='string').length,
        medianBatchUsPerRequest:times[10], p95BatchUsPerRequest:times[19], lists};
    }
    return {requests:sample.length, sites:new Set(sample.map(item=>item.site)).size,
      changed:current.decisions.filter((v,i)=>v!==baseline.decisions[i]).length,
      baseline:stats(baseline), current:stats(current)};
  }

  function observe(d) {
    if (d.tabId<0) return;
    if (d.type==='main_frame') {
      if (d.url===replayEndpoint) {
        browser.webRequest.onBeforeRequest.removeListener(observe);
        compare().then(send).catch(() => send({failed:true}));
        return;
      }
      const site = Engine.host(d.url);
      if (replaySites.includes(site)) sites.set(d.tabId,site);
      else sites.delete(d.tabId);
      return;
    }
    const site = sites.get(d.tabId);
    if (site && sample.length<3000) {
      const {url,type,method,thirdParty,urlClassification} = d;
      sample.push({site,request:{url,type,method,thirdParty,urlClassification}});
    }
  }
  browser.webRequest.onBeforeRequest.addListener(observe,
    {urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']});
})();
