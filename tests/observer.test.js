'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

test('video observer excludes ordinary ad requests and retains no URL or identifiers', () => {
  const source = readFileSync(__dirname + '/effectiveness.js', 'utf8');
  for (const videoProbe of [false, true]) {
    let result;
    const measure = vm.runInNewContext(source + '\nmeasureRequest', {
      URL, videoProbe, snapshotUrl: 'http://localhost/snapshot', reportUrl: 'http://localhost/report',
      browser: { tabs: { onRemoved: { addListener() {} } } },
      fetch: async (_, options) => { result = JSON.parse(options.body); }
    });
    const page = url => measure({url, tabId: 1, type: 'main_frame'}, {});
    page('https://www.youtube.com/watch?v=private');
    for (const url of ['https://ads.doubleclick.net/gampad/ads?output=html',
                       'https://notdoubleclick.net/gampad/ads?output=vast',
                       'https://ads.doubleclick.net/metrics?output=vast',
                       'https://ads.doubleclick.net/gampad/ads?output=vast&id=private']) {
      const decision = {cancel: true};
      assert.equal(measure({url, tabId: 1, type: 'xmlhttprequest'}, decision), decision);
    }
    page('http://localhost/snapshot');
    assert.equal(result.total, 4);
    assert.equal(result.video?.length ?? 0, videoProbe ? 1 : 0);
    if (videoProbe) assert.equal(result.video[0][1], 1);
    assert.doesNotMatch(JSON.stringify(result), /private|https|doubleclick/);
  }
});
