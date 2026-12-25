// What a person may write in the Block and Allow boxes, for both builds.
exports.good=[['ads.test','ads.test'],['  ADS.Test. ','ads.test'],['*.ads.test','ads.test'],['https://www.ads.test/a/b?c=d#e','www.ads.test'],['http://ads.test:8080','ads.test'],
  ['ads.test/banner','ads.test'],['თბილისი.გე','xn--modleaak4c.xn--node'],['https://მაგალითი.გე/გვერდი','xn--lodafveble.xn--node'],['*.пример.рф','xn--e1afmkfd.xn--p1ai'],['1.2.3.4','1.2.3.4']];
exports.bad=['ads','127','two words.test','a.test, b.test','a.test,b.test','||ads.test^','*','*.*.ads.test','ads.*','me@ads.test','ftp://ads.test/a','javascript:alert(1)','about:config','-ads.test','0.0.0.0 ads.test'];
exports.judge=async(assert,send)=>{
  const box=(block,allow='')=>send('domains',{block,allow});
  for(const [text,host] of exports.good) {
    const r=await box(text);
    assert.ok(!r.error,text+': '+r.error);assert.deepEqual([...r.config.block],[host],text);
  }
  const both=await box('# mine\n\n'+exports.good[6][0]+'\n'+exports.good[6][1]+'\nads.test','*.ok.test\nhttps://ok.test/');
  assert.deepEqual([...both.config.block],['xn--modleaak4c.xn--node','ads.test']);assert.deepEqual([...both.config.allow],['ok.test']);
  for(const text of exports.bad) {
    assert.equal((await box('# mine\n\nads.test\n'+text)).error,'Line 4: “'+text+'” isn’t a domain',text);
    assert.equal((await box('ads.test',text)).error,'Line 1: “'+text+'” isn’t a domain',text);
  }
  assert.equal((await box('x'.repeat(500))).error,'Line 1: “'+'x'.repeat(60)+'…” isn’t a domain');
  const now=(await send('info')).config;
  assert.deepEqual([[...now.block],[...now.allow]],[[...both.config.block],[...both.config.allow]],'a wrong line changes nothing');
};
