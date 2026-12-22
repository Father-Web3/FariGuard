// Translations that once said something else than the English text.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const codes=fs.readdirSync('extension').map(f=>/^language-(.+)\.json$/.exec(f)?.[1]).filter(Boolean);
const words=code=>JSON.parse(fs.readFileSync('extension/language-'+code+'.json','utf8'));

test('Georgian: the tabs that are closed open blocked sites, and aren’t opened by them',()=>{
  const text=words('ka')['Close new tabs that open blocked sites'];
  assert.doesNotMatch(text,/საიტებით/,'“by blocked sites”: '+text);
  assert.match(text,/საიტებს ხსნის/,'“that open sites”: '+text);
});
test('Russian and Ukrainian: the Try button is a verb, like the other buttons',()=>{
  const wrong=[['ru',/ть$/],['uk',/ти$/]].map(([code,verb])=>[code,words(code).Try,verb]).filter(([,text,verb])=>!verb.test(text));
  assert.deepEqual(wrong.map(([code,text])=>code+': '+text),[]);
});
test('every language: the name a screen reader gives the Try button starts from the button’s own text',()=>{
  for(const code of codes) {
    const {Try:button,'Try {host}, {type}':spoken}=words(code);
    assert.ok(spoken.toLowerCase().includes(button.toLowerCase()),code+': “'+spoken+'” should have “'+button+'” in it');
  }
});
