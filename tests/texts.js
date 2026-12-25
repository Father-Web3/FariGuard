'use strict';
// Every English text people can read in the popup, Settings, the setup page, the
// warning page and the tool that hides elements, found in the source of both builds. Each
// language-<code>.json must translate exactly these. Used by lang.test.js.
const fs=require('node:fs');
const builds=['extension','chromium/src'];
const pages=['popup','settings','setup','blocked'];
// Each entity once, in one pass, so what one gives is never read as another.
const entities={'&amp;':'&','&lt;':'<','&gt;':'>','&#10;':'\n'};
const decode=text=>text.replace(/&(?:amp|lt|gt|#10);/g,entity=>entities[entity]);
// Names, addresses and samples that are the same in every language.
const same=new Set(['Fari Guard','GitHub','…','EasyList','EasyPrivacy','Fari List','https://example.org/list.txt',
  '||ads.example.org^$script,third-party\nexample.org##.sponsor-box','ads.example.org','video.example.org',
  'WebSockets','WebTransport','HaGeZi Light','AdGuard Mobile Ads']);
// The pages have no scripts of their own in them, only links to files.
function html(file) {
  const found=[], text=fs.readFileSync(file,'utf8');
  for(const [,run] of text.matchAll(/>([^<>]+)</g)) found.push(decode(run).trim());
  for(const [,run] of text.matchAll(/\s(?:title|aria-label|placeholder)="([^"]+)"/g)) found.push(decode(run));
  return found;
}
const literal=/'((?:[^'\\\n]|\\.)*)'/g;
const plain=text=>text.replace(/\\'/g,"'");
// A literal that starts like a sentence or with a value, and isn't code.
const sentence=/^(?:[A-Z][a-z’]*(?:[ ,.:-]|$)|InPrivate|API|\{\w+\}[ :]|is on |ended |until |this tab)/;
const code=/^(?:Escape|Enter|Arrow\w+|Unavailable|Personal|Link\d*|Georgian)$/;
function script(file) {
  const source=fs.readFileSync(file,'utf8').replace(/^\s*\/\/.*$/gm,'').replace(/\/\*[\s\S]*?\*\//g,'');
  return [...source.matchAll(literal)].map(m=>plain(m[1])).filter(text=>sentence.test(text) && !code.test(text) && !/^FariGuard/.test(text));
}
// Messages that never reach a person: they answer what no page asks, or only
// reach the console. Every other one, in any script, needs a translation.
const internal=new Set(['Nothing to open','Unknown setting','Invalid mode','Unknown request','No active tab',
  'Prepared lists in another format','Worker failed','Missing suffix data','Invalid prepared suffixes']);
function messages(dir) {
  const found=[];
  for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.js') && f!=='stand-ins.js').map(f=>f.slice(0,-3))) {
    const source=fs.readFileSync(dir+'/'+file+'.js','utf8');
    for(const [,text] of source.matchAll(/Error\('((?:[^'\\\n]|\\.)*)'\)/g)) if(!internal.has(text)) found.push(plain(text).replace(/\.$/,''));
    for(const [,text] of source.matchAll(/(?:\bUNREADABLE=|\bfailed\(e,|e\.name==='TimeoutError'\?)'([^']*)'/g)) found.push(text.replace(/\.$/,''));
    for(const [,text] of source.matchAll(/Error\(least>1\?'([^']*)'/g)) found.push(text);
    for(const [,text] of source.matchAll(/errors\[name\]='([^']*)'/g)) found.push(text);
    // What blocked a request, and the names of lists.
    for(const [,text] of source.matchAll(/(?:list:|label:|\|\||own\?)'([A-Z][^']* [^']*)'/g)) found.push(text);
    if(file==='feeds') for(const [,text] of source.matchAll(/list\('regions','([^']*) · /g)) found.push(text);
  }
  const {patterns}=/const patterns=(?<patterns>\[[^\]]*\]);/.exec(fs.readFileSync(dir+'/lang.js','utf8')).groups;
  found.push(...[...patterns.matchAll(literal)].map(m=>m[1]));
  found.push('Fari Guard found no rules it can use in this list');
  if(dir!=='extension') found.push('Filter list, or another extension');
  for(const mode of ['Balanced','Streaming','Strict','Maximum','Custom']) found.push(mode+' profile');
  return found;
}
module.exports=()=>{
  const all=new Set();
  for(const dir of builds) for(const text of [
    ...pages.flatMap(p=>html(dir+'/'+p+'.html')),...['popup','settings','restore','report','setup','blocked','causes'].flatMap(f=>script(dir+'/'+f+'.js')),...messages(dir)]) all.add(text);
  // Singular forms: each language keeps its forms under the plural text.
  for(const text of ['',...same,...internal,'{n} domain','{n} rule','{n} browser rule','Updated {n} list.','{n} hidden item']) all.delete(text);
  for(const text of all) if(text.endsWith('.')) all.delete(text.slice(0,-1));
  return [...all];
};
module.exports.same=same;
if(require.main===module) console.log(JSON.stringify(module.exports(),null,0).replace(/","/g,'",\n"'));
