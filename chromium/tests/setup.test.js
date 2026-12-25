// The page that opens after a new install: the cases both builds share, in the
// Chromium build, and Chrome's limit on rules.
const test=require('node:test'), assert=require('node:assert/strict');
const start=require('./profile.js'), {lists,packaged}=require('../../tests/shared/updates.js');
require('../../tests/shared/setup.js')(test,start);

test('setup: more lists than the browser has room for change nothing, and the page is told so',async()=>{
  const now=Date.now(), g=await start({now,files:packaged(now-3*86400000)}), {url,text}=lists['an AdGuard list'];
  await g.install('install');
  const send=picks=>g.say({url:g.page+'setup.html'},'setup',{lists:picks,language:'de'});
  // Filters with a path: each needs a rule of its own.
  const big=(host,language)=>text(now,host,20000).replace('German',language).replace(/-(\d+)\.test\^$/gm,'-$1.test/ad.js');
  g.serve[url]=big('german.test','German');g.serve[url.replace('6.txt','16.txt')]=big('french.test','French');
  assert.deepEqual(await send(['German','French']),{full:true});
  assert.equal(g.db.language,undefined);
  assert.deepEqual((await g.send('filters')).enabled.sort(),['EasyList','EasyPrivacy','Georgian']);assert.ok(!g.uses('german.test'));
  assert.ok((await send(['German'])).failed);
  assert.ok(g.uses('german.test'));assert.equal(g.db.language,'de');
});
