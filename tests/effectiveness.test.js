'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function instrument() {
  const snapshots = [];
  const snapshotUrl = 'http://localhost/snapshot';
  let close;
  const measure = vm.runInNewContext(fs.readFileSync('tests/effectiveness.js','utf8')+'\nmeasureRequest', {
    URL, snapshotUrl, reportUrl:'http://localhost/report',
    browser:{tabs:{onRemoved:{addListener(fn){close=fn;}}}},
    fetch:async (_, {body})=>snapshots.push(JSON.parse(body))
  });
  function visit(host, type='script', result={}, tabId=1) {
    const url = host ? 'https://'+host+'/private?token=secret' : snapshotUrl;
    assert.equal(measure({tabId,type,url},result), result);
  }
  return {visit, snapshots, close};
}

test('observer keeps cancellation decisions unchanged and labels exact hostname boundaries',()=>{
  const {visit,snapshots} = instrument();
  visit('news.test','main_frame');
  visit('ads.doubleclick.net','script',{cancel:true});
  visit('google-analytics.com','image',{cancel:true});
  visit('chartbeat.net','script');
  visit('exampledoubleclick.net');
  visit('doubleclick.net.fake.test','image',{cancel:true});
  visit('ads.yahoo.com','script',{redirectUrl:'data:,'});
  visit(null,'main_frame');
  assert.deepEqual(snapshots,[{total:6,cancelled:3,ad:2,adBlocked:1,tracker:2,trackerBlocked:1}]);
});

test('navigation resets counts and closing one tab cannot contaminate another',()=>{
  const {visit,snapshots,close} = instrument();
  visit('first.test','main_frame');
  visit('doubleclick.net');
  visit('other.test','main_frame',{},2);
  visit('second.test','main_frame');
  visit('hotjar.com','script',{},2);
  close(2);
  visit(null,'main_frame',{},2);
  visit(null,'main_frame');
  assert.deepEqual(snapshots,[null,{total:0,cancelled:0,ad:0,adBlocked:0,tracker:0,trackerBlocked:0}]);
});
