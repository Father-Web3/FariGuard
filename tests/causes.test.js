// The filter that Fix this site shows is the one that decided, for compiled
// and prepared lists alike.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
global.FilterSyntax=require('../extension/syntax.js');
const Filters=require('../extension/rules.js');
const Causes=require('../extension/causes.js');
const text=name=>fs.readFileSync('extension/'+name,'utf8');
FilterSyntax.installSuffixes(text('public_suffix_list.dat'));

test('the filter shown decides the same request on its own',()=>{
  const lists={Personal:'||mine.test^$~third-party,important\n||nocaret.test\n||cut.test^$script,domain=news.test|other.test\n||cut.test^$script,domain=other.test,badfilter\n'+
    '/regexp-[0-9]+\\.js$/$script\n||name.*/path/\n@@||a.shared.test^\n||shared.test^',EasyList:text('easylist.txt'),EasyPrivacy:text('easyprivacy.txt')};
  const fresh=Filters.compile(lists), back=Filters.load(Filters.prepare(lists),fresh.stats);
  const hosts=['mine.test','www.nocaret.test','cut.test','name.co.uk','a.shared.test','b.shared.test','cdn.test',
    ...[...(lists.EasyList+lists.EasyPrivacy).matchAll(/^(?:@@)?\|\|([a-z0-9.-]+\.[a-z]+)[\^/$]/gm)].filter((_,i)=>i%500===0).map(m=>m[1])];
  let shown=0, plain=0;
  for(const host of hosts) for(const path of ['/x','/path/regexp-12.js','/ads/banner.gif?ad_type=1']) for(const type of ['script','image']) for(const thirdParty of [true,false]) {
    const d={url:'https://'+host+path,type,thirdParty,method:'GET'}, rule=fresh.match(d,'news.test',host), same=back.match(d,'news.test',host);
    assert.equal(!!rule,!!same);
    if(!rule) continue;
    const filter=fresh.filterOf(rule,host), label=d.url+' '+type+' '+thirdParty+' '+filter;
    assert.equal(back.filterOf(same,host),filter,label);
    const alone=Filters.compile({[rule.name]:filter}).match(d,'news.test',host);
    assert.ok(alone && alone.priority===rule.priority && alone.allow===rule.allow,label);
    shown++;if(rule.simple) plain++;
    // As written in the list. A plain filter without ^ means the same with it.
    const line='\n'+filter+'\n', body='\n'+lists[rule.name]+'\n';
    assert.ok(body.includes(line) || (rule.simple && body.includes(line.replace('^',''))) || rule.name==='Personal' && rule.simple,label);
  }
  assert.ok(shown>600 && plain>300,shown+' '+plain);
});

test('what a filter covers is read from its text',()=>{
  for(const [filter,reach] of [['||ads.test^','server'],['||ads.test','server'],['||ads.test^$third-party','server'],['||ads.test/x','part'],['||ads*.test^','part'],
    ['||ads.test^*/x','part'],['/ads.','pattern'],['*$script,domain=a.test','pattern'],['','']]) assert.equal(Causes.reach(filter),reach,filter);
});

test('what allowing lets through names the host, the type and the site',()=>{
  const row=(type,kind='ads')=>({type,host:'cdn.test',by:[{kind,list:'EasyList',filter:''}]});
  assert.equal(Causes.effect(row('script'),'news.test'),'Allowing it lets news.test load all scripts from cdn.test.');
  assert.match(Causes.effect(row('sub_frame'),'news.test'),/show frames on news\.test\. Requests inside them are still filtered\.$/);
  assert.match(Causes.effect(row('ping','server'),'news.test'),/send reports to cdn\.test\. It may track you\.$/);
  assert.match(Causes.effect(row('script','malware'),'news.test'),/known malware site\. Leave it blocked\.$/);
});
