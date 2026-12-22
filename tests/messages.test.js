// Every message a script of either build can throw has a translation in every
// language, wherever it is thrown.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const codes=fs.readdirSync('extension').map(f=>/^language-(.+)\.json$/.exec(f)?.[1]).filter(Boolean);
// These answer a request that no page of Fari Guard sends, or only reach the console.
const internal=new Set(['Nothing to open','Unknown setting','Invalid mode','Unknown request','No active tab','Worker failed',
  'Prepared lists in another format','Missing suffix data','Unknown substitute ']);
const text=/'((?:[^'\\\n]|\\.)*)'/g;
function thrown(dir) {
  const found=new Map();
  for(const file of fs.readdirSync(dir)) {
    // Stand-ins run in web pages, in place of a site's own script.
    if(!file.endsWith('.js') || file==='stand-ins.js') continue;
    const source=fs.readFileSync(dir+'/'+file,'utf8');
    const add=(message,at)=>{if(message && !internal.has(message)) found.set(message.replace(/\\'/g,"'"),file+':'+source.slice(0,at).split('\n').length);};
    for(const {1:inside,index} of source.matchAll(/\bError\(([^\n]*)/g)) {
      const name=/^([A-Z_]+)\)/.exec(inside)?.[1];
      if(name) add(new RegExp('\\b'+name+"='((?:[^'\\\\\\n]|\\\\.)*)'").exec(source)?.[1],index);
      // The first text, and the other one in Error(a?'one':'other').
      const [first,second]=[...inside.matchAll(text)];
      if(first && /^(?:[^'()]*\?)?$/.test(inside.slice(0,first.index))) {
        add(first[1],index);
        if(second && inside.slice(first.index+first[0].length,second.index)===':') add(second[1],index);
      }
    }
  }
  return found;
}
for(const [build,dir] of [['Firefox','extension'],['Chromium','chromium/src']]) test(build+': every message that is thrown is translated',()=>{
  const patterns=/const patterns=(\[[^\]]*\]);/.exec(fs.readFileSync(dir+'/lang.js','utf8'))[1];
  const starts=[...patterns.matchAll(text)].map(m=>m[1].split('{')[0]).filter(Boolean);
  const found=thrown(dir), missing=[];
  assert.ok(found.size>40,'the messages were found: '+found.size);
  for(const [message,where] of found) {
    if(starts.includes(message)) continue;
    const key=message.replace(/\.$/,'');
    const without=codes.filter(code=>{const words=JSON.parse(fs.readFileSync(dir+'/language-'+code+'.json','utf8'));return !(key in words || key+'.' in words);});
    if(without.length) missing.push(`${where} ${message} (${without.length} of ${codes.length} languages)`);
  }
  assert.deepEqual(missing,[]);
});
