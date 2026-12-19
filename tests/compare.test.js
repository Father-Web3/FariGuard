'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.snapshotUrl = 'http://127.0.0.1:1/snapshot';
const O = require('./compare_observer.js');

function session() {
  const reports = [];
  const report = counts => reports.push(counts);
  let id = 0;
  const req = (url, type = 'script', tabId = 4, thirdParty = !/example/.test(url)) =>
    ({requestId: String(++id), url, type, tabId, thirdParty});
  return {reports, report, req};
}

test('observer counts answered, cancelled and replaced requests once per request', () => {
  const {reports, report, req} = session();
  O.start(req('https://news.example/', 'main_frame'), report);
  const ad = req('https://securepubads.g.doubleclick.net/tag/js/gpt.js');
  O.start(ad, report);
  O.redirect({...ad, redirectUrl: 'data:application/javascript,', statusCode: 0});
  const tracker = req('https://www.google-analytics.com/collect');
  O.start(tracker, report);
  O.error({...tracker, error: 'NS_ERROR_ABORT'});
  const leak = req('https://ib.adnxs.com/ut/v3');
  O.start(leak, report);
  O.redirect({...leak, redirectUrl: 'https://cdn.adnxs.com/x', statusCode: 302});
  O.start({...leak, url: 'https://cdn.adnxs.com/x'}, report);
  O.answered({...leak, url: 'https://cdn.adnxs.com/x', thirdParty: undefined});
  const page = req('https://news.example/app.js');
  O.start(page, report);
  O.answered(page);
  O.error({...req('https://news.example/broken.js'), error: 'NS_ERROR_CONNECTION_REFUSED'});
  O.start({requestId: 'bg', url: 'https://doubleclick.net/x', type: 'xmlhttprequest', tabId: -1}, report);
  O.start(req(snapshotUrl, 'main_frame'), report);
  assert.equal(reports.length, 1);
  const c = reports[0];
  assert.equal(c.attempted, 4);
  assert.equal(c.answered, 2);
  assert.equal(c.adAttempted, 2);
  assert.equal(c.adAnswered, 1);
  assert.equal(c.adReplaced, 1);
  assert.equal(c.trackerCancelled, 1);
  assert.equal(c.trackerAnswered, 0);
  assert.equal(c.failed, 1);
  assert.equal(c.thirdAttempted, 3);
  assert.equal(c.thirdAnswered, 1);
  assert.equal(c.thirdReplaced, 1);
  assert.equal(c.thirdCancelled, 1);
  assert.equal('bytes' in c, false);
  assert.doesNotMatch(JSON.stringify(c), /example|doubleclick|http/);
});

test('observer keeps tabs apart and only reports a page it saw start', () => {
  const {reports, report, req} = session();
  O.start(req('https://a.example/', 'main_frame', 7), report);
  O.start(req('https://b.example/', 'main_frame', 8), report);
  const r = req('https://www.google-analytics.com/analytics.js', 'script', 8);
  O.start(r, report);
  O.answered(r);
  O.start(req(snapshotUrl, 'main_frame', 7), report);
  O.start(req(snapshotUrl, 'main_frame', 8), report);
  O.start(req(snapshotUrl, 'main_frame', 9), report);
  assert.equal(reports[0].trackerAnswered, 0);
  assert.equal(reports[1].trackerAnswered, 1);
  assert.equal(reports[2], null);
});

test('host groups match whole labels only', () => {
  assert.equal(O.group('https://stats.g.doubleclick.net/x'), 'ad');
  assert.equal(O.group('https://notdoubleclick.net/x'), '');
  assert.equal(O.group('https://clarity.ms./tag'), 'tracker');
  assert.equal(O.group('not a url'), '');
});
