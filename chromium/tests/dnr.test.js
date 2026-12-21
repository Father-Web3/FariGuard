// Fari Guard for Chromium: filters and settings as Chrome rules, and lists
// added by link. Chrome itself is exercised by chrome.py.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=path.join(__dirname,'..','src');
global.FilterSyntax=require(path.join(src,'syntax.js'));
global.FariLayout=require(path.join(src,'layout.js'));
global.Filters=require(path.join(src,'rules.js'));
global.Engine=require(path.join(src,'engine.js'));
const Dnr=require(path.join(src,'dnr.js'));
const Feeds=require(path.join(src,'feeds.js'));
FilterSyntax.installSuffixes(fs.readFileSync(path.join(src,'public_suffix_list.dat'),'utf8'));
const resources=Dnr.resourceFiles(Filters.substitutes);
const rules=(text,name='Test')=>Dnr.compileLists(Filters,{[name]:'! Title: Test\n'+text},resources).lists[name];

test('plain domain filters share one rule',()=>{
  const {rules:out}=rules('||ads.test^\n||track.test^\n||more.test^$third-party');
  const plain=out.find(r=>!r.condition.domainType);
  assert.deepEqual(plain.condition.requestDomains,['ads.test','track.test']);
  assert.equal(plain.action.type,'block');
  assert.equal(out.find(r=>r.condition.domainType==='thirdParty').condition.requestDomains[0],'more.test');
});

test('options map to Chrome conditions',()=>{
  const {rules:out}=rules('/banner/*$script,image,domain=news.test|~sub.news.test\n@@||cdn.test/lib.js$important\n/^https?:\\/\\/x[0-9]+\\.test\\//$xhr');
  const banner=out.find(r=>r.condition.urlFilter==='/banner/*');
  assert.deepEqual(banner.condition.resourceTypes,['script','image']);
  assert.deepEqual(banner.condition.initiatorDomains,['news.test']);
  assert.deepEqual(banner.condition.excludedInitiatorDomains,['sub.news.test']);
  const allow=out.find(r=>r.action.type==='allow');
  assert.equal(allow.condition.urlFilter,'||cdn.test/lib.js');
  assert.equal(allow.priority,Dnr.P.list+6);
  const regex=out.find(r=>r.condition.regexFilter);
  assert.equal(regex.condition.regexFilter,'^https?:\\/\\/x[0-9]+\\.test\\/');
  assert.deepEqual(regex.condition.resourceTypes,['xmlhttprequest']);
});

test('priorities follow the Firefox engine: allow beats block, important beats allow',()=>{
  const {rules:out}=rules('||a.test^\n@@||a.test^\n||b.test^$important\n||c.test^$redirect=noopjs');
  const p=type=>out.filter(r=>r.action.type===type).map(r=>r.priority);
  assert.ok(Math.min(...p('allow'))>Math.max(...p('redirect')));
  assert.ok(p('redirect')[0]>Dnr.P.list);
  assert.equal(out.find(r=>r.action.type==='redirect').action.redirect.extensionPath,'/resources/noopjs.js');
  assert.ok(Math.max(...p('block'))>Math.min(...p('allow')));
});

test('page-visit rules stay separate, and $all blocks both',()=>{
  const out=rules('||visit.test^$document\n||all.test^$all');
  assert.equal(out.rules.length,1);
  assert.deepEqual(out.rules[0].condition.requestDomains,['all.test']);
  assert.equal(out.rules[0].condition.resourceTypes,undefined);
  assert.deepEqual(out.documents[0].condition.resourceTypes,['main_frame']);
  assert.deepEqual(out.documents[0].condition.requestMethods,['get']);
  assert.deepEqual(out.documents.flatMap(r=>r.condition.requestDomains).sort(),['all.test','visit.test']);
});

test('pop-up rules, wildcard domains and cancellations are left to the worker or skipped',()=>{
  const out=rules('||pop.test^$popup\n||ads.test^$domain=google.*\n||gone.test^\n||gone.test^$badfilter');
  assert.equal(out.rules.length,0);
  assert.ok(out.skipped['popup only']>=1);
  assert.ok(out.skipped['wildcard domain']>=1);
});

test('settings: Off, profiles, exceptions, Block and allow, cleaning, malware page',()=>{
  const config={...structuredClone(Engine.defaults),clean:true,malware:true,fonts:true,
    allow:['ok.test'],block:['bad.test'],
    sites:{'news.test':{mode:'strict',rules:{'cdn.test|script':'allow','x.test|image':'block'}},'off.test':{mode:'off',rules:{}}},
    families:{'shop.test':{mode:'maximum'}}};
  const out=Dnr.settings(config,{warningUrl:'chrome-extension://id/blocked.html',malware:['evil.test','1.2.3.4']});
  const off=out.find(r=>r.action.type==='allowAllRequests');
  assert.deepEqual(off.condition,{requestDomains:['off.test'],resourceTypes:['main_frame']});
  assert.equal(off.priority,Dnr.P.off);
  const offSub=out.find(r=>r.priority===Dnr.P.off && r.action.type==='allow');
  assert.deepEqual(offSub.condition.topDomains,['off.test']);
  assert.ok(!offSub.condition.resourceTypes.includes('main_frame'));
  const strict=out.find(r=>r.condition.topDomains?.[0]==='news.test' && r.action.type==='block' && r.condition.domainType);
  assert.deepEqual(strict.condition.resourceTypes,['sub_frame','ping','object','script']);
  const maximum=out.find(r=>r.condition.topDomains?.[0]==='shop.test');
  assert.equal(maximum.condition.resourceTypes,undefined);
  const exception=out.find(r=>r.condition.requestDomains?.[0]==='cdn.test');
  assert.equal(exception.action.type,'allow');assert.equal(exception.priority,Dnr.P.site);
  assert.ok(out.some(r=>r.priority===Dnr.P.allow && r.condition.requestDomains[0]==='ok.test'));
  assert.ok(out.some(r=>r.priority===Dnr.P.block && r.condition.requestDomains[0]==='bad.test'));
  const warning=out.find(r=>r.priority===Dnr.P.malware);
  assert.equal(warning.action.redirect.regexSubstitution,'chrome-extension://id/blocked.html#\\0');
  assert.deepEqual(warning.condition.requestDomains,['1.2.3.4','evil.test']);
  const clean=out.find(r=>r.priority===Dnr.P.clean);
  assert.ok(clean.action.redirect.transform.queryTransform.removeParams.includes('utm_source'));
  assert.ok(out.some(r=>r.priority===Dnr.P.cleanSkip && r.action.type==='allow'));
  // Chrome refuses large regular expressions; cleaning uses none.
  assert.ok(out.filter(r=>r.priority<=Dnr.P.cleanSkip).every(r=>!r.condition.regexFilter));
  assert.ok(out.some(r=>r.condition.resourceTypes?.[0]==='font' && r.condition.domainType==='thirdParty'));
});

test('a subdomain with its own profile is left out of its domain profile',()=>{
  const config={...structuredClone(Engine.defaults),sites:{'www.shop.test':{mode:'balanced',rules:{}}},families:{'shop.test':{mode:'off'}}};
  const rules=Dnr.settings(config);
  const off=rules.find(r=>r.action.type==='allowAllRequests');
  assert.deepEqual(off.condition.excludedRequestDomains,['www.shop.test']);
  const offSub=rules.find(r=>r.priority===Dnr.P.off && r.action.type==='allow');
  assert.deepEqual(offSub.condition.excludedTopDomains,['www.shop.test']);
});

test('without topDomains, rules scope to the requesting frame',()=>{
  const config={...structuredClone(Engine.defaults),sites:{'news.test':{mode:'maximum',rules:{}}}};
  const rule=Dnr.settings(config,{top:false}).find(r=>r.condition.domainType);
  assert.deepEqual(rule.condition.initiatorDomains,['news.test']);
  assert.equal(rule.condition.topDomains,undefined);
});

test('trials and malware passes are tab rules',()=>{
  const t=Dnr.trial(7,'news.test','cdn.test|script');
  assert.deepEqual(t.condition,{tabIds:[7],requestDomains:['cdn.test'],resourceTypes:['script'],topDomains:['news.test']});
  assert.equal(t.priority,Dnr.P.trial);
  assert.equal(Dnr.trial(7,'news.test','cdn.test|popup'),null);
  assert.equal(Dnr.pass(7,'evil.test').priority,Dnr.P.pass);
});

test('the build checks pass on the packaged lists',()=>{
  const out=Dnr.compileLists(Filters,{EasyList:fs.readFileSync(path.join(src,'easylist.txt'),'utf8'),
    EasyPrivacy:fs.readFileSync(path.join(src,'easyprivacy.txt'),'utf8')},resources).lists;
  const total=out.EasyList.rules.length+out.EasyPrivacy.rules.length;
  assert.ok(total>1000 && total<25000,'about 13,000 rules, got '+total);
  for(const r of [...out.EasyList.rules,...out.EasyPrivacy.rules]) {
    const c=r.condition;
    assert.ok(!c.urlFilter || /^[\x21-\x7e]+$/.test(c.urlFilter),c.urlFilter);
    assert.ok(!c.urlFilter?.startsWith('||*'));
    for(const key of ['requestDomains','initiatorDomains','excludedInitiatorDomains','resourceTypes'])
      if(c[key]) assert.ok(c[key].length>0 && c[key].every(d=>d===d.toLowerCase()),key);
  }
});

test('a link must be HTTPS and point at a list',()=>{
  assert.throws(()=>Feeds.linkAddress('http://lists.test/a.txt'),/HTTPS/);
  assert.throws(()=>Feeds.linkAddress('https://me:pw@lists.test/a.txt'),/user name/);
  assert.equal(Feeds.linkAddress(' https://lists.test/a.txt#top '),'https://lists.test/a.txt');
  assert.throws(()=>Feeds.readLink('<!doctype html><p>hi</p>','https://x.test/'),/web page/);
  assert.throws(()=>Feeds.readLink('Installation\nUsage\nLicense\n','https://x.test/readme'),/doesn’t look like a filter list/);
  const abp=Feeds.readLink('[Adblock Plus 2.0]\n! Title: Mine\n||a.test^\n','https://x.test/l.txt');
  assert.equal(abp.title,'Mine');
});

test('hosts files and domain lists become domain rules',()=>{
  const hosts=Feeds.readLink('# Title: Hosts\n127.0.0.1 localhost\n0.0.0.0 ads.test\n0.0.0.0 track.test # note\n','https://x.test/hosts');
  assert.equal(hosts.title,'Hosts');
  assert.match(hosts.body,/^\|\|ads\.test\^$/m);
  assert.match(hosts.body,/^\|\|track\.test\^$/m);
  assert.doesNotMatch(hosts.body,/localhost/);
  const plain=Feeds.readLink('a.test\nb.test\n','https://x.test/domains.txt');
  assert.equal(plain.title,'x.test/domains.txt');
  assert.match(plain.body,/\|\|b\.test\^/);
});

test('adding, refreshing and removing a list by link',async t=>{
  const original=global.fetch;
  const bodies={'https://lists.test/a.txt':'! Title: Linked\n||linked.test^\n'};
  global.fetch=async url=>{
    const text=bodies[url];
    if(text===undefined) return {ok:false};
    const bytes=new TextEncoder().encode(text);let sent=false;
    return {ok:true,url,headers:{get:()=>String(bytes.length)},body:{getReader:()=>({
      read:async()=>sent?{done:true}:(sent=true,{done:false,value:bytes}),cancel:async()=>{}})}};
  };
  t.after(()=>{global.fetch=original;});
  const fresh={lists:{},custom:'',ge:false,dates:{},off:{},links:{}};
  const added=await Feeds.edit(fresh,{action:'addLink',url:'https://lists.test/a.txt'});
  assert.equal(added.name,'Link1');
  assert.deepEqual(added.next.links.Link1,{url:'https://lists.test/a.txt',title:'Linked'});
  assert.ok(added.index.match({url:'https://linked.test/x.js',type:'script',thirdParty:true},'news.test','linked.test'));
  await assert.rejects(Feeds.edit(added.next,{action:'addLink',url:'https://lists.test/a.txt'}),/already added/);
  assert.deepEqual(Feeds.active(added.next),['Link1']);
  bodies['https://lists.test/a.txt']='! Title: Linked\n||linked.test^\n||second.test^\n';
  const refreshed=await Feeds.refresh(added.next,added.index);
  assert.deepEqual(refreshed.updated,['Link1']);
  const removed=await Feeds.edit(refreshed.next,{action:'removeLink',name:'Link1'});
  assert.deepEqual(removed.next.links,{});
  assert.equal(removed.next.lists.Link1,undefined);
  assert.equal(Feeds.report(removed.next,removed.index).links.length,0);
});

test('cleaning follows the most specific profile',()=>{
  const config={...structuredClone(Engine.defaults),clean:true,
    families:{'shop.test':{mode:'balanced',clean:false}},sites:{'www.shop.test':{mode:'balanced',clean:true,rules:{}}}};
  const rules=Dnr.settings(config).filter(r=>r.priority===Dnr.P.clean);
  const global=rules.find(r=>!r.condition.requestDomains);
  assert.deepEqual(global.condition.excludedRequestDomains,['shop.test']);
  assert.ok(rules.some(r=>r.condition.requestDomains?.[0]==='www.shop.test'));
  const off={...structuredClone(Engine.defaults),clean:false,sites:{'news.test':{mode:'balanced',clean:true,rules:{}}}};
  assert.deepEqual(Dnr.settings(off).filter(r=>r.priority===Dnr.P.clean).map(r=>r.condition.requestDomains),[['news.test']]);
  assert.equal(Dnr.settings({...structuredClone(Engine.defaults),clean:false}).filter(r=>r.priority<=Dnr.P.cleanSkip).length,0);
});

test('a site profile wins over a domain profile of the same name',()=>{
  const config={...structuredClone(Engine.defaults),families:{'shop.test':{mode:'strict'}},sites:{'shop.test':{mode:'balanced',rules:{}}}};
  assert.equal(Dnr.settings(config).filter(r=>r.priority===Dnr.P.mode).length,0);
});

test('stand-ins replace a plain block but lose to an exception',()=>{
  assert.ok(Dnr.P.standIn>Dnr.P.list && Dnr.P.standIn<Dnr.P.list+2);
});

test('||name.*/path becomes a regular expression for any top-level domain',()=>{
  const re=new RegExp(Dnr.entityRegex(Filters.parse('||mykadri.*/preroll/')),'i');
  assert.ok(re.test('https://mykadri.com/preroll/a.mp4'));
  assert.ok(re.test('https://www.mykadri.tv/preroll/'));
  assert.ok(re.test('https://mykadri.co.uk/preroll/a.mp4'));
  assert.ok(re.test('https://mykadri.com.ge/preroll/a.mp4'));
  assert.ok(!re.test('https://notmykadri.com/preroll/'));
  assert.ok(!re.test('https://mykadri.unrelated.com/preroll/a.mp4'));
  assert.ok(!re.test('https://mykadri.co.uk.evil.com/preroll/a.mp4'));
  assert.ok(!re.test('https://x.test/?u=https://mykadri.com/preroll/'));
  const star=new RegExp(Dnr.entityRegex(Filters.parse('||star-entity.*/custompath/*.js')),'i');
  assert.ok(star.test('https://star-entity.com/custompath/foo.js'));
  assert.ok(star.test('https://cdn.star-entity.co.uk/custompath/a/b.js'));
  assert.ok(!star.test('https://star-entity.com/custompath/foo.css'));
  assert.ok(!star.test('https://star-entity.unrelated.com/custompath/foo.js'));
  const {rules:out}=rules('||mykadri.*/preroll/');
  assert.equal(out.length,1);
  assert.ok(out[0].condition.regexFilter);
});

test('badfilters respects conditional branches',()=>{
  const body=[
    '! Title: Conditional',
    '!#if env_firefox',
    '||firefox-only.test^$badfilter',
    '!#else',
    '||else-branch.test^$badfilter',
    '!#endif',
    '!#if env_chromium',
    '||chromium-only.test^$badfilter',
    '!#endif',
    '!#if unknown_flag',
    '||unknown-if.test^$badfilter',
    '!#else',
    '||unknown-else.test^$badfilter',
    '!#endif',
    '! ||commented.test^$badfilter',
    '||always.test^$badfilter'
  ].join('\n');
  assert.deepEqual(Dnr.badfilters(body,FilterSyntax).split('\n'),[
    '||else-branch.test^$badfilter',
    '||chromium-only.test^$badfilter',
    '||always.test^$badfilter'
  ]);
});

test('the waking worker keeps pop-up and $all lines',()=>{
  assert.ok(Dnr.slimLine('||pop.test^$popup'));
  assert.ok(Dnr.slimLine('||pop.test^$all'));
  assert.ok(Dnr.slimLine('##.ad'));
  assert.ok(!Dnr.slimLine('||ads.test^$script'));
});

test('the packaged domain list reads the same both ways',()=>{
  const text=fs.readFileSync(path.join(src,'light.txt'),'utf8');
  const full=Engine.list(text), fast=Dnr.trustedDomains(text);
  assert.equal(fast.version,full.version);
  assert.equal(fast.set.size,full.set.size);
});

test('the worker checks selector shape without CSS',()=>{
  assert.equal(Filters.parse('##div[bad=unquoted space]'),undefined);
  assert.equal(Filters.parse('##div[(]'),undefined);
  assert.ok(Filters.parse('##div[data-x="a b"]'));
  assert.ok(Filters.parse('##div[x=y i]'));
});
