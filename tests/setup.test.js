// The page that opens after a new install (setup.html): the cases both builds
// share, in the Firefox build, and what is in the page itself, in both.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
require('./shared/setup.js')(test,require('./profile.js'));

const builds=['extension','chromium/src'], file=(dir,name)=>fs.readFileSync(dir+'/'+name,'utf8');
const inputs=html=>[...html.matchAll(/<input\b[^>]*>/g)].map(([tag])=>Object.fromEntries([...tag.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].slice(1).map(m=>[m[1],m[2]??true])));

test('setup page: the same in both builds, but for the script Chrome’s pages start with',()=>{
  for(const name of ['setup.js','setup.css']) assert.equal(file(builds[0],name),file(builds[1],name),name);
  assert.equal(file(builds[0],'setup.html'),file(builds[1],'setup.html').replace('<script src="compat.js"></script>',''));
});
test('setup page: every choice is a list in the catalog, and every region is a choice',()=>{
  for(const dir of builds) {
    const source=file(dir,'feeds.js'), group=name=>[...source.matchAll(new RegExp("^\\s+(\\w+):list\\('"+name+"','([^']+)'",'gm'))].map(m=>[m[1],m[2].split(' · ')[0]]);
    const html=file(dir,'setup.html'), regions=group('regions').filter(([name])=>name!=='Georgian');
    const chips=[...html.matchAll(/<label class="chip"><input type="checkbox" value="(\w+)"[^>]*>.*?<span>([^<]+)<\/span><\/label>/g)].map(m=>[m[1],m[2]]);
    assert.deepEqual(chips,regions,'the same names in the same order');
    const [cookies,annoyances]=inputs(html).filter(i=>i.role==='switch');
    assert.deepEqual(cookies.value.split(' '),group('cookies').map(([name])=>name));
    const known=new Set([...group('social'),...group('annoyances')].map(([name])=>name));
    assert.ok(annoyances.value.split(' ').length>3 && annoyances.value.split(' ').every(name=>known.has(name)));
    assert.ok(!annoyances.value.includes('FanboyAnnoyances'),'that one also hides cookie notices');
    assert.ok(inputs(html).every(i=>!i.checked),'nothing is chosen for anyone');
  }
});
test('setup page: websites can’t open or frame it, and it asks for no new permission',()=>{
  const read=dir=>JSON.parse(file(dir,'manifest.json')), [firefox,chrome]=builds.map(read);
  assert.ok(!JSON.stringify([firefox.web_accessible_resources,chrome.web_accessible_resources]).includes('setup'));
  assert.match(firefox.content_security_policy,/frame-ancestors 'self'/);assert.match(chrome.content_security_policy.extension_pages,/frame-ancestors 'none'/);
  assert.deepEqual(firefox.permissions,['<all_urls>','webRequest','webRequestBlocking','storage','dns','alarms','webNavigation']);
  assert.deepEqual(chrome.permissions,['declarativeNetRequest','storage','unlimitedStorage','alarms','webNavigation','webRequest','scripting']);
});
test('setup page: nothing from outside, no text put in as HTML, no code in the page',()=>{
  for(const dir of builds) {
    const [html,js,css]=['setup.html','setup.js','setup.css'].map(name=>file(dir,name));
    for(const text of [html,js,css]) assert.doesNotMatch(text.replaceAll('http://www.w3.org/2000/svg',''),/https?:|\/\/[\w-]+\.\w|@import|data:/);
    assert.doesNotMatch(js,/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|new Function|createContextualFragment|setHTML/);
    assert.doesNotMatch(html,/\son\w+=|javascript:|<script(?![^>]*\ssrc=)/);
    for(const [,name] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.ok(fs.existsSync(dir+'/'+name),name);
  }
});
test('setup page: its styles aren’t in the popup or Settings, and both packages have its files',()=>{
  for(const dir of builds) for(const page of ['popup.html','settings.html','blocked.html']) assert.ok(!file(dir,page).includes('setup'),page);
  for(const script of ['build.py','chromium/build.js']) for(const name of ['setup.html','setup.js','setup.css']) assert.ok(fs.readFileSync(script,'utf8').includes("'"+name+"'"),script+' '+name);
});
