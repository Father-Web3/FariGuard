'use strict';
// Settings and the popup load some scripts later, into the same page. A name
// that two of them declare at the top stops the later one from loading at all.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const root=path.join(__dirname,'..'), parts=['restore.js','report.js','welcome.js','causes.js'];
const names=file=>[...fs.readFileSync(file,'utf8').matchAll(/^(?:const|let|class|(?:async )?function\*?)\s+(\{[^}]*\}|[^;=(]+(?:=[^;]*;)?)/gm)]
  .flatMap(m=>m[1].startsWith('{')?m[1].match(/[\w$]+/g):[m[1].match(/[\w$]+/)[0]]);
for(const folder of ['extension','chromium/src']) test('scripts of one page share no name in '+folder,()=>{
  for(const [html,...later] of [['settings.html',...parts],['popup.html',...parts]]) {
    const dir=path.join(root,folder), own=[...fs.readFileSync(path.join(dir,html),'utf8').matchAll(/<script src="([\w-]+\.js)"/g)].map(m=>m[1]);
    const seen=new Map();
    for(const file of new Set([...own,...later].filter(f=>fs.existsSync(path.join(dir,f)) && !(html==='popup.html' && f==='restore.js')))) for(const name of new Set(names(path.join(dir,file)))) {
      assert.ok(!seen.has(name),`${name} is in ${seen.get(name)} and ${file}, both in ${html}`);seen.set(name,file);
    }
    assert.ok(seen.size>20,html);
  }
});
