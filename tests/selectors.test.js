// A hiding rule goes into one stylesheet with thousands of others. One with a
// bracket or quote that never closes takes every rule after it along, so it must
// never get in: not when Firefox closes it by itself (it does when asked about the
// selector alone), and not when nobody can be asked, as in the worker that
// prepares the next start. tests/browser/broken-rules.py tries this in Firefox.
const test=require('node:test');
const assert=require('node:assert/strict');
global.FariLayout=require('../extension/layout.js');
global.FilterSyntax=require('../extension/syntax.js');
const Filters=require('../extension/rules.js');
const Cosmetics=require('../extension/cosmetics.js');
const open=['.a[b="c',".a[b='c",'.a[b="c]','.x:has(.y','.x:not(.y','.a[b]:not([c]','.x:nth-child(2','.a:is(.b,','.a[b="c\\]','.x:has(.y\\)','.a, .b[c','.a, .b:has(.c',
  '.a) or (display:block','.a) or selector(.b','.a[b','.a[b=c','.a(b','.a[','.a[b)','.a[b="c"','.a[b=c"d]','.a"b',".a'b",'.a[b="c"]"'];
const right=['.q\\(b','.q[data-n="c)"]','.q[data-n="a[b"]','.q[data-n=\'"\']','.q:has(> .in)','.q, .r:not(.s)','.q:not([data-n*="]"])','.md\\:flex','.q\\[2\\]','a[href^="https://x.test/?a=(1"]','.q[data-n="x" i]','#\\31 23'];

// How a browser reads a stylesheet: which rules are left. A rule ends at the
// first { } outside every bracket and quote; an open string ends with its line.
const shared=/^[.#][\w-]+(?:,[.#][\w-]+)+$/;
function rules(css) {
  const out=[], open=[], pair={'[':']','(':')','{':'}'};
  let quote='',from=0;
  for(let i=0;i<css.length;i++) {
    const c=css[i];
    if(c==='\\') i++;
    else if(quote) {if(c===quote || c==='\n') quote='';}
    else if(c==='"' || c==="'") quote=c;
    else if(pair[c]) open.push(pair[c]);
    else if(c===open.at(-1)) {
      open.pop();
      if(c==='}' && !open.length) {const s=css.slice(from,css.indexOf('{',from)).trim();out.push(...shared.test(s)?s.split(','):[s]);from=i+1;}
    }
  }
  return out;
}
const sheets=(index,site='news.test')=>Cosmetics.build({extra:index.styles(site),ads:true,hidden:['.picked'],marker:''});
const list=selector=>['##.before','##'+selector,'##.after','news.test##'+selector,'news.test##.site','news.test#$#'+selector+' { height: 0 !important; }','news.test#$#.gap { height: 0 !important; }'].join('\n');
function intact(index,selector) {
  const {generic,specific}=sheets(index);
  for(const s of ['.before','.after']) assert.ok(rules(generic).includes(s),s+' is lost after '+selector);
  for(const s of ['.site','.picked','.gap']) assert.ok(rules(specific).includes(s),s+' is lost after '+selector);
}
// supports: what Firefox answers. Undefined, as in a worker, when there is no CSS object.
function withCSS(supports,run) {
  if(supports) global.CSS={supports};
  try {run();} finally {delete global.CSS;}
}

test('a broken hiding rule never stops the rules after it, even when Firefox accepts the selector alone',()=>{
  for(const selector of open) withCSS(()=>true,()=>intact(Filters.compile({List:list(selector)}),selector));
});
test('a broken hiding rule is left out where the next start is prepared, and when it is read back',()=>{
  for(const selector of open) {
    const text=Filters.prepare({List:list(selector)});
    withCSS(text=>!open.slice(14).some(s=>text==='selector('+s+')'),()=>intact(Filters.load(text,{}),selector));
  }
});
test('selectors with brackets and quotes in their names and values still hide',()=>{
  for(const supports of [()=>true,undefined]) withCSS(supports,()=>{
    for(const selector of right) {
      const hide=[...Filters.compile({List:'##'+selector}).styles('news.test').generic];
      assert.deepEqual(hide,[selector]);
      assert.deepEqual([...Filters.load(Filters.prepare({List:'##'+selector}),{}).styles('news.test').generic],[selector]);
      assert.ok(rules(sheets(Filters.compile({List:list(selector)})).generic).includes(selector),selector);
    }
  });
});
