'use strict';
// Run with node --expose-gc. No internet access unless --live is requested.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {performance} = require('node:perf_hooks');
const Feeds = require('../extension/feeds.js');
global.Filters = require('../extension/rules.js');
const report = data => console.log('QUALITY ' + JSON.stringify(data));
const rounded = n => Math.round(n * 100) / 100;

async function inputs(args) {
  if (args[0] !== '--live') {
    return Object.fromEntries(args.map(file => [path.basename(file), fs.readFileSync(file,'utf8')]));
  }
  const empty = {custom:'', ge:false, lists:{}, dates:{}};
  const lists = {};
  for (const name of Feeds.report(empty, {stats:{}}).available) {
    const {next} = await Feeds.edit(empty, {action:'fetchList', name});
    lists[name] = next.lists[name];
  }
  return lists;
}

function workload(lists) {
  // Fixed traffic plus evenly sampled domain rules, including negative near misses.
  const domains = Object.values(lists).flatMap(body =>
    [...body.matchAll(/^\|\|([a-z0-9.-]+\.[a-z]+)\^\s*$/gmi)].map(m => m[1]));
  return Array.from({length:1000}, (_, i) => {
    const host = domains[Math.floor(i * domains.length / 1000)] || 'ads.example';
    const [target, type] = [
      ['news.example/article/' + i,'xmlhttprequest'],
      ['cdn.example/assets/main.js?v=' + i,'script'],
      ['images.example/photos/' + i + '.jpg','image'],
      [host + '/banner.js','script'],
      [host + '.invalid/assets/app.js','script'],
      ['static.example/fonts/ui.woff2','font'],
      ['ad.doubleclick.net/tag/' + i,'sub_frame'],
      ['media.example/stream.m3u8?part=' + i,'media'],
      ['cdn.example/ads/banner.gif','image'],
      ['metrics.example/collect?path=https%3A%2F%2Fnews.example%2F' + i,'ping']
    ][i % 10];
    return {url:'https://' + target, type, thirdParty:i % 10 !== 0};
  });
}

// Assign one approximate family per skipped line. Never print URLs,
// filter strings, or publisher-controlled field names.
function family(s,eligible) {
  if (!eligible) return s.length>1200 ? 'length' : 'conditional';
  if (/#@?%#|#@?#\+js\(/.test(s)) return 'scriptlet';
  if (/#@?\$\??#/.test(s)) return 'cssDeclaration';
  if (/#@?\?#|#@?#.*:(?:has-text|contains|matches-|xpath|remove|style)\(/.test(s)) return 'extendedCss';
  if (/#@?#/.test(s)) return 'selectorOrScope';
  if (s.includes('$$')) return 'html';
  if (/^(?:@@)?\/.*\/(?:\$|$)/.test(s)) return 'regex';
  if (s.includes('$')) {
    for (const option of s.slice(s.indexOf('$')+1).toLowerCase().split(',')) {
      const key=option.split('=')[0];
      if (['redirect','redirect-rule','removeparam','replace','csp','cookie','rewrite',
           'document','doc','all','generichide','elemhide','specifichide','genericblock',
           'denyallow','urlblock','jsinject','permissions'].includes(key)) return key;
    }
  }
  if (s.includes('.*') || /^\|{2}[^/]*\*/.test(s)) return 'wildcards';
  return 'other';
}

function measure(label, directory, lists, requests) {
  const Engine = require(path.resolve(directory, 'engine.js'));
  const Filters = require(path.resolve(directory, 'rules.js'));
  const pack = Engine.list(fs.readFileSync('extension/light.txt','utf8')).set;
  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  const start = performance.now();
  const syntax = require(path.resolve(directory, 'syntax.js'));
  syntax.installSuffixes?.(fs.readFileSync(path.resolve(directory,'public_suffix_list.dat'),'utf8'));
  const index = Filters.compile(lists);
  const compileMs = rounded(performance.now() - start);
  global.gc?.();
  // An empty or tiny workload can release more temporary data than the
  // index retains. Treat that as below measurement resolution.
  const delta = process.memoryUsage().heapUsed - before;
  const heapMiB = global.gc && delta > 0 && Object.keys(lists).length ? rounded(delta/1048576) : null;
  for (const [name, {examples, ...counts}] of Object.entries(index.stats)) {
    report({label, name, ...counts});
  }
  const decide = Engine.compile(Engine.defaults, pack, index);
  function batch() {
    let blocked = 0;
    for (const request of requests) {
      if (decide(request, 'news.example', 'balanced')?.cancel) blocked++;
    }
    return blocked;
  }
  const decisions = requests.map(request =>
    decide(request, 'news.example', 'balanced')?.cancel ? '1' : '0').join('');
  const fingerprint = createHash('sha256').update(decisions).digest('hex');
  const blocked = batch();
  for (let i=0; i<8; i++) batch();
  const times = [];
  for (let i=0; i<41; i++) {
    const t = performance.now();
    if (batch() !== blocked) throw Error('Inconsistent decisions');
    times.push((performance.now()-t)*1000/requests.length);
  }
  times.sort((a,b) => a-b);
  report({label, compileMs, heapMiB, requests:requests.length, blocked, fingerprint,
    medianBatchUsPerRequest:rounded(times[20]), p95BatchUsPerRequest:rounded(times[38])});
}

async function main() {
  const lists = await inputs(process.argv.slice(2));
  report({node:process.version, platform:process.platform, arch:process.arch});
  for (const [name, body] of Object.entries(lists)) {
    report({name, sha256:createHash('sha256').update(body).digest('hex')});
  }
  const requests = workload(lists);
  if (process.env.BASELINE_DIR) measure('baseline', process.env.BASELINE_DIR, lists, requests);
  measure('current', 'extension', lists, requests);
  // Outside the timed section so diagnostics don't tax the candidate.
  const gaps = new Map();
  const {stats} = Filters.compile(lists, (name, line, eligible) => {
    if (!gaps.has(name)) gaps.set(name, {});
    const counts = gaps.get(name);
    const key = family(line, eligible);
    counts[key] = (counts[key] || 0) + 1;
  });
  for (const [name, skipped] of gaps) {
    const sum = Object.values(skipped).reduce((a,b) => a+b, 0);
    if (sum !== stats[name].skipped) throw Error('Unaccounted skips');
    report({name, skipped});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
