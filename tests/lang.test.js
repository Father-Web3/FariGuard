// The languages of the popup, Settings and the warning page. Every text in
// both builds is translated in every language, with the same values in it and
// the plural forms the language needs.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const texts=require('./texts.js')();
const builds=['extension','chromium/src'];
const codes=['de','es','fr','ka','pl','pt-BR','ru','tr','uk','zh-CN','zh-TW'];
const words=(code,dir='extension')=>JSON.parse(fs.readFileSync(dir+'/language-'+code+'.json','utf8'));
const values=text=>[...text.matchAll(/\{\w+\}/g)].map(m=>m[0]).sort();
const forms=entry=>typeof entry==='string'?[entry]:Object.values(entry);

// lang.js in a page: a document without text, and the files of one build.
function page({saved,hint,offer,dir='extension',broken,kept,version='1.0'}={}) {
  const scripts=[];
  const later=[], fetched=[], store={...(saved?{language:saved}:{}),...(offer?{offer}:{})}, local=new Map([...(hint?[['language',hint]]:[]),...(kept?[['words',kept]]:[])]);
  const root={style:{},lang:'en'};
  const context=vm.createContext({console,Intl,setTimeout:fn=>later.push(fn),location:{reload:()=>later.push('reload')},NodeFilter:{SHOW_TEXT:4},BroadcastChannel:class {postMessage() {}},...(broken?{console:{warn() {}}}:{}),
    localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},
    document:{documentElement:root,createTreeWalker:()=>({nextNode:()=>false}),querySelectorAll:()=>[],getElementById:()=>null,createElement:tag=>({tag}),
      body:{matches:()=>true,append:e=>scripts.push(e.src)}},
    fetch:async name=>{fetched.push(name);if(broken) throw Error('unreadable');return {text:async()=>fs.readFileSync(dir+'/'+name,'utf8')};},
    browser:{runtime:{getManifest:()=>({version}),sendMessage:async()=>({})},storage:{local:{get:async()=>store,set:async v=>{Object.assign(store,v);}}}}});
  vm.runInContext(fs.readFileSync(dir+'/lang.js','utf8')+';globalThis.Lang=Lang;',context);
  return {Lang:context.Lang,fetched,store,local,root,later,scripts};
}

test('every language translates every text, with the same values in it',()=>{
  assert.ok(texts.length>350);
  for(const dir of builds) assert.deepEqual(fs.readdirSync(dir).filter(n=>n.startsWith('language-')).sort(),codes.map(c=>'language-'+c+'.json').sort());
  for(const code of codes) {
    const all=words(code);
    assert.deepEqual(Object.keys(all).filter(k=>!texts.includes(k)),[],code+' has texts that are gone');
    assert.deepEqual(texts.filter(k=>!Object.hasOwn(all,k)),[],code+' misses texts');
    for(const [text,entry] of Object.entries(all)) for(const form of forms(entry)) {
      assert.deepEqual(values(form),values(text),code+': '+text);
      assert.ok(form.trim()===form && form && !/[<>]|\s{2}/.test(form),code+': '+form);
    }
  }
});

test('the review of a settings file names request types as the popup does',()=>{
  const table=(file,name)=>vm.runInNewContext('({'+new RegExp('const '+name+'=\\{([^}]*)\\}').exec(fs.readFileSync(file,'utf8'))[1].replace('...types,','')+'})');
  const named={...table('extension/restore.js','typeNames')};
  for(const dir of builds) for(const [type,name] of [...Object.entries(table(dir+'/popup.js','types')),...Object.entries(table(dir+'/popup.js','labels'))]) assert.equal(named[type],name,dir+': '+type);
});

test('French keeps its punctuation marks with the word before them',()=>{
  // An ordinary space would let a line break put the mark on a line of its own.
  // In !#if and the like, the ! belongs to a filter.
  for(const [text,entry] of Object.entries(words('fr'))) for(const form of forms(entry)) assert.doesNotMatch(form,/ (?:[:;?»]|!(?!#))|« /,text);
});

test('both builds have the same translations, and the menu lists every language by its own name',()=>{
  for(const code of codes) assert.ok(fs.readFileSync('extension/language-'+code+'.json').equals(fs.readFileSync('chromium/src/language-'+code+'.json')),code);
  assert.equal(fs.readFileSync('extension/lang.js','utf8'),fs.readFileSync('chromium/src/lang.js','utf8'));
  const {names}=page().Lang;
  assert.equal(Object.keys(names)[0],'en');
  assert.deepEqual(Object.keys(names).slice(1).sort(),[...codes].sort());
  assert.match(fs.readFileSync('build.py','utf8'),/language-\*\.json/);
});

test('texts with a number have the plural forms of the language',()=>{
  for(const code of codes) {
    const rules=new Intl.PluralRules(code);
    for(const [text,entry] of Object.entries(words(code))) if(typeof entry==='object') {
      assert.ok(entry.other,code+': '+text);
      for(let n=0;n<=125;n++) assert.ok(entry[rules.select(n)],code+' has no form for '+n+': '+text);
    }
  }
});

test('a text that names a button or section uses its translation',()=>{
  const mentions={'Go back':['These sites show'],'Continue anyway':['These sites show','Continue anyway applies'],'Block and allow':['Off by default. Can interrupt'],
    'Apply filters':['Review your text'],Reset:['Sites with their own profile'],Off:['Nothing here stands out'],Balanced:['Balanced plus','Balanced profile'],
    Streaming:['Streaming profile'],Strict:['Strict profile'],Maximum:['Maximum profile'],Custom:['Custom profile']};
  for(const code of codes) {
    const all=words(code);
    for(const [name,starts] of Object.entries(mentions)) for(const start of starts) {
      const text=texts.find(t=>t.startsWith(start) && t!==name);
      assert.ok(all[text].toLowerCase().includes(all[name].toLowerCase()),code+': “'+all[text]+'” should name “'+all[name]+'”');
    }
  }
});

test('English is the default and reads no file',async()=>{
  const {Lang,fetched,root}=page();
  await Lang.ready;
  assert.equal(Lang.code,'en');assert.deepEqual(fetched,[]);assert.ok(!root.style.visibility);
  assert.equal(Lang.t('Apply to {domain} and subdomains',{domain:'a.test'}),'Apply to a.test and subdomains');
  assert.equal(Lang.count(1,'{n} rule','{n} rules'),'1 rule');assert.equal(Lang.count(2,'{n} rule','{n} rules'),'2 rules');
  assert.equal(Lang.said('List download failed'),'List download failed.');
  assert.equal(Lang.why('The copy in use is newer. Kept it.'),'The copy in use is newer. Kept it');
  assert.equal(Lang.name('Turkish · AdGuard'),'Turkish · AdGuard');
});

test('a wrong line in Block or Allow is named in each language',async()=>{
  for(const code of codes) {
    const {Lang}=page({saved:code,hint:code});
    await Lang.ready;
    const text=Lang.said('Line 12: “two $& words.” isn’t a domain');
    assert.ok(text.includes('12') && text.includes('two $& words.') && !text.includes('isn’t') && !/[{}]/.test(text),code+': '+text);
  }
});

test('a chosen language is saved, used by the next page and can be changed back',async()=>{
  const first=page();
  await first.Lang.ready;await first.Lang.use('ru');
  assert.equal(first.store.language,'ru');assert.equal(first.root.lang,'ru');assert.equal(first.local.get('language'),'ru');
  const {Lang,root,fetched}=page({saved:'ru',hint:'ru'});
  assert.equal(root.style.visibility,'hidden','the page waits for its language');
  await Lang.ready;
  assert.equal(root.style.visibility,'');assert.deepEqual(fetched,['language-ru.json']);
  const plain=text=>text.replace(/\s/g,' ');
  assert.deepEqual([1,3,5,21,83434].map(n=>plain(Lang.count(n,'{n} rule','{n} rules'))),['1 правило','3 правила','5 правил','21 правило','83 434 правила']);
  assert.equal(Lang.name('Turkish · AdGuard'),'Турецкий · AdGuard');
  // Messages from the background script, with a name or a number in them.
  assert.equal(Lang.said('Unexpected list format for Turkish'),'Неожиданный формат списка: Турецкий.');
  assert.equal(Lang.said('Up to 10 lists can be added by link. Remove one first'),'По ссылке можно добавить не больше 10 списков. Сначала удалите один.');
  assert.match(Lang.said('Downloaded lists, My filters and saved sites need 31,000 rules, and the browser has room for 28,500. Turn off a list first.'),/31,000.*28,500/);
  // The browser's own words come after a sentence of ours.
  assert.equal(Lang.said('Something only the browser says'),'Что-то пошло не так: Something only the browser says.');
  assert.equal(Lang.said('The browser couldn’t save this: IO error: disk full'),'Браузер не смог это сохранить: IO error: disk full.');
  await Lang.use('en');
  assert.equal(Lang.t('Remove'),'Remove');
});

test('the page’s own note of the language is only a shortcut: the saved choice wins',async()=>{
  const {Lang,later,local}=page({saved:'de',hint:'ru'});
  await Lang.ready;assert.equal(Lang.code,'ru');
  await later[0]();await new Promise(done=>setTimeout(done,5));
  assert.equal(Lang.code,'de');assert.equal(local.get('language'),'de');assert.equal(later[1],'reload');
  // The same choice, or a change made in this page meanwhile: nothing to do.
  const same=page({saved:'de',hint:'de'});
  await same.Lang.ready;await same.later[0]();assert.equal(same.later.length,1);
  const changed=page({saved:'ru',hint:'ru'});
  await changed.Lang.ready;await changed.Lang.use('fr');await changed.later[0]();assert.equal(changed.later.length,1);assert.equal(changed.Lang.code,'fr');
});

test('the next page has the texts of the language at once, without its file',async()=>{
  const first=page({saved:'ka',hint:'ka'});
  await first.Lang.ready;
  const kept=first.local.get('words'), remove=words('ka').Remove;
  const next=page({saved:'ka',hint:'ka',kept,broken:true});
  assert.equal(next.Lang.t('Remove'),remove,'before anything is awaited');assert.ok(!next.root.style.visibility);
  await next.Lang.ready;assert.deepEqual(next.fetched,[]);
  // Another version, another language, or damaged: the file is read, and kept.
  for(const other of [kept.replace('1.0','0.9'),kept.replace(' ka',' de'),kept.slice(0,300),'1.0 ka\nnull','{']) {
    const p=page({saved:'ka',hint:'ka',kept:other});
    assert.equal(p.root.style.visibility,'hidden');
    await p.Lang.ready;
    assert.equal(p.Lang.t('Remove'),remove);assert.deepEqual(p.fetched,['language-ka.json']);assert.equal(p.local.get('words'),kept);
  }
  // Same version, other texts, as in an unpacked copy: the page after that has them.
  const old=page({saved:'ka',hint:'ka',kept:kept.replace(remove,'x')});
  await old.Lang.ready;assert.equal(old.Lang.t('Remove'),'x');
  await old.later[1]();assert.equal(old.local.get('words'),kept);
  // English keeps none.
  await next.Lang.use('en');assert.equal(next.local.has('words'),false);
});

test('a language that is gone, or can’t be read, leaves English',async()=>{
  for(const saved of ['xx','__proto__']) {
    const {Lang,root}=page({saved});
    await Lang.ready;assert.equal(Lang.code,'en');assert.ok(!root.style.visibility);
  }
  const {Lang,root}=page({saved:'ka',hint:'ka',broken:true});
  await Lang.ready;
  assert.equal(Lang.code,'en');assert.equal(Lang.t('Remove'),'Remove');assert.equal(root.style.visibility,'','the page still shows');
});

test('only a new install where nobody chose a language is asked for one, until there is an answer',async()=>{
  const asked=async options=>{const p=page(options);await p.Lang.ready;await new Promise(done=>setTimeout(done,2));return p;};
  for(const options of [{},{saved:'de',offer:true},{saved:'en',offer:true},{hint:'en',offer:true},{offer:'yes'}]) assert.deepEqual((await asked(options)).scripts,[],JSON.stringify(options));
  const p=await asked({offer:true});
  assert.deepEqual(p.scripts,['welcome.js']);assert.equal(p.Lang.code,'en','nothing switches by itself');
  assert.equal(p.local.get('language'),undefined,'the next page asks again');
  await p.Lang.use('en');
  assert.equal(p.store.language,'en');assert.equal(p.local.get('language'),'en');
  // No language to offer: the question is settled.
  const q=await asked({offer:true});
  q.Lang.decide();assert.equal(q.local.get('language'),'en');assert.equal(q.store.language,undefined);
  // A page that opens before the background has saved the question looks again.
  for(const offer of [true,undefined]) {
    const early=await asked({});
    assert.equal(early.local.get('language'),undefined);
    if(offer) early.store.offer=offer;
    for(const look of early.later.splice(0)) await look();
    await new Promise(done=>setTimeout(done,2));
    assert.deepEqual([early.scripts,early.local.get('language')],offer?[['welcome.js'],undefined]:[[],'en']);
  }
  // What another page chose meanwhile stays.
  const late=await asked({});
  late.store.language='de';late.local.set('language','de');
  for(const look of late.later.splice(0)) await look();
  await new Promise(done=>setTimeout(done,2));
  assert.deepEqual([late.scripts,late.local.get('language')],[[],'de']);
});
