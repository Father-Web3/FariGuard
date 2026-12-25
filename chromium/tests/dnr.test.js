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
  assert.equal(out.find(r=>r.action.redirect?.extensionPath).action.redirect.extensionPath,'/resources/noopjs.js');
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
  const exceptions=out.filter(r=>r.condition.requestDomains?.[0]==='cdn.test');
  assert.deepEqual(exceptions.map(r=>r.condition.urlFilter),['|https://cdn.test^','|http://cdn.test^']);
  assert.ok(exceptions.every(r=>r.action.type==='allow' && r.priority===Dnr.P.site));
  assert.ok(out.some(r=>r.priority===Dnr.P.allow && r.condition.requestDomains[0]==='ok.test'));
  assert.ok(out.some(r=>r.priority===Dnr.P.block && r.condition.requestDomains[0]==='bad.test'));
  const warning=out.find(r=>r.priority===Dnr.P.malware);
  assert.equal(warning.action.redirect.regexSubstitution,'chrome-extension://id/blocked.html#\\0');
  assert.deepEqual(warning.condition.requestDomains,['1.2.3.4','evil.test']);
  // Scam sites from Fari List: the same page. The list's ||host^ filters block their files.
  const both=Dnr.settings(config,{warningUrl:'chrome-extension://id/blocked.html',malware:['evil.test'],scams:['fake-bank.test']}).filter(r=>r.priority===Dnr.P.malware);
  assert.deepEqual(both.map(r=>[r.action.type,r.condition.requestDomains]),[['redirect',['evil.test','fake-bank.test']]]);
  const open=Dnr.settings(config,{warningUrl:'x',malware:['evil.test'],scams:['fake-bank.test'],visits:['fake-bank.test']}).find(r=>r.priority===Dnr.P.malware);
  assert.deepEqual(open.condition.excludedRequestDomains,['fake-bank.test']);
  assert.ok(!Dnr.settings({...config,malware:false},{warningUrl:'x',scams:['fake-bank.test']}).some(r=>r.priority===Dnr.P.malware));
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

test('settings scope to the site in the address bar, never to the frame that asks',()=>{
  const config={...structuredClone(Engine.defaults),clean:true,sites:{'news.test':{mode:'maximum',rules:{'cdn.test|script':'allow'}},'off.test':{mode:'off',rules:{}}},
    families:{'shop.test':{mode:'strict'}}};
  const out=Dnr.settings(config);
  assert.ok(out.every(r=>!r.condition.initiatorDomains && !r.condition.excludedInitiatorDomains));
  assert.deepEqual([...new Set(out.flatMap(r=>r.condition.topDomains||[]))].sort(),['news.test','off.test','shop.test']);
});

test('the workflows test the oldest Chrome the manifest allows',()=>{
  const oldest=JSON.parse(fs.readFileSync(path.join(src,'manifest.json'),'utf8')).minimum_chrome_version;
  for(const name of ['chromium.yml','release.yml']) {
    const text=fs.readFileSync(path.join(src,'../../.github/workflows',name),'utf8');
    assert.equal(/CHROME_OLDEST: (\d+)\./.exec(text)?.[1],oldest,name);
  }
});

test('trials and malware passes are tab rules',()=>{
  const t=Dnr.trial(7,'news.test','cdn.test|script');
  assert.deepEqual(t[0].condition,{tabIds:[7],urlFilter:'|https://cdn.test^',requestDomains:['cdn.test'],resourceTypes:['script'],topDomains:['news.test']});
  assert.equal(t.length,2);assert.ok(t.every(r=>r.priority===Dnr.P.trial));
  assert.deepEqual(Dnr.trial(7,'news.test','live.test|websocket').map(r=>r.condition.urlFilter),['|wss://live.test^','|ws://live.test^']);
  assert.deepEqual(Dnr.trial(7,'news.test','cdn.test|popup'),[]);
  assert.equal(Dnr.pass(7,'evil.test').priority,Dnr.P.pass);
});

test('a tracker below a site is blocked on that site too',()=>{
  const made=Dnr.trackerRules(['tracker.test','metrics.shop.test','Stats.shop.co.uk','shop.co.uk','ads.github.io','x.ads.github.io']);
  assert.deepEqual(made.map(r=>[r.condition.domainType,r.condition.requestDomains]),
    [['thirdParty',['ads.github.io','shop.co.uk','tracker.test']],[undefined,['metrics.shop.test','stats.shop.co.uk','x.ads.github.io']]]);
  assert.ok(made.every(r=>r.priority===Dnr.P.list && r.action.type==='block'));
  const does=(url,site)=>outcome(winner(made,{url,type:'image',site}),url);
  assert.equal(does('https://metrics.shop.test/p.gif','www.shop.test'),'block');
  assert.equal(does('https://metrics.shop.test/p.gif','news.test'),'block');
  assert.equal(does('https://cdn.tracker.test/p.gif','www.tracker.test'),'allow');
  assert.equal(does('https://cdn.tracker.test/p.gif','news.test'),'block');
  // The packaged list keeps every domain, in one rule or the other.
  const all=Dnr.trustedDomains(fs.readFileSync(path.join(src,'light.txt'),'utf8')).set, packaged=Dnr.trackerRules(all);
  assert.equal(packaged.reduce((n,r)=>n+r.condition.requestDomains.length,0),all.size);
  assert.equal(packaged.length,2);
});

test('no filter list can let a malware file through',()=>{
  const list=rules('@@||evil.test^$script\n@@/player.js$script\n@@||evil.test^$important').rules;
  const url='https://evil.test/player.js';
  assert.equal(outcome(winner([Dnr.domainRule(['evil.test'],Dnr.P.malware),...list],{url,type:'script',site:'shop.test'}),url),'block');
  assert.match(fs.readFileSync(path.join(src,'background.js'),'utf8'),/name==='Malware'\) return \{rules:\[Dnr\.domainRule\([^\n]*Dnr\.P\.malware/);
  assert.match(fs.readFileSync(path.join(src,'..','build.js'),'utf8'),/malware:\[Dnr\.domainRule\(malware,Dnr\.P\.malware\)\]/);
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
  // A list on the person's own network is theirs to add.
  assert.equal(Feeds.linkAddress('https://192.168.1.8/a.txt'),'https://192.168.1.8/a.txt');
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
  const fresh={lists:{},custom:'',dates:{},off:{},links:{}};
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
  assert.equal(Feeds.report(removed.next,removed.index,Feeds.facts(removed.next,()=>({}))).links.length,0);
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

test('a filter with a * in its host goes to Chrome as it is written',()=>{
  for(const [line,urlFilter=line] of [['||mykadri.*/preroll/'],['||site.test*/sp.js|'],['||ad*.site.test^'],['||name.'],['||*.site.test^','*.site.test^']]) {
    const {rules:out}=rules(line);
    assert.equal(out.length,1,line);
    assert.equal(out[0].condition.urlFilter,urlFilter);assert.equal(out[0].condition.regexFilter,undefined);
  }
  for(const url of ['https://mykadri.com/preroll/a.mp4','https://www.mykadri.co.uk/v/preroll/','https://mykadri.other.com/preroll/a.mp4']) assert.equal(acts('||mykadri.*/preroll/',{url}),'block',url);
  for(const url of ['https://notmykadri.com/preroll/','https://x.test/?u=https://mykadri.com/preroll/']) assert.equal(acts('||mykadri.*/preroll/',{url}),undefined,url);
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

// How Chrome reads a rule, enough to compare it with the filter it came from.
const {matches:chromeMatches,winner,outcome}=require('./model.js');
const acts=(text,request)=>{
  const out=rules(text);
  return winner([...out.rules,...out.documents],{site:'news.test',type:'script',...request})?.action.type;
};

test('a filter that only excludes types never stops a page visit',()=>{
  for(const line of ['-ad-manager/$~stylesheet','-ad-manager/$~image,~script','-ad-manager/$~popup,~font']) {
    assert.equal(acts(line,{url:'https://site.test/local-ad-manager/',type:'main_frame'}),undefined,line);
    assert.equal(acts(line,{url:'https://site.test/local-ad-manager/x',type:'xmlhttprequest'}),'block',line);
  }
  assert.equal(acts('-ad-manager/$~stylesheet',{url:'https://site.test/local-ad-manager/x.css',type:'stylesheet'}),undefined);
  assert.equal(acts('/promo/$script',{url:'https://site.test/promo/',type:'main_frame'}),undefined);
  assert.equal(acts('/promo/',{url:'https://site.test/promo/',type:'main_frame'}),undefined);
  // An exception with excluded types doesn't reach page visits either.
  assert.equal(acts('||site.test/promo/$document\n@@||site.test/promo/$~script',{url:'https://site.test/promo/',type:'main_frame'}),'block');
  // The packaged lists: no ordinary rule can match a visit.
  const lists=Dnr.compileLists(Filters,{EasyList:fs.readFileSync(path.join(src,'easylist.txt'),'utf8'),
    EasyPrivacy:fs.readFileSync(path.join(src,'easyprivacy.txt'),'utf8'),Georgian:fs.readFileSync(path.join(src,'georgian.txt'),'utf8')},resources).lists;
  let negated=0;
  for(const list of Object.values(lists)) for(const {condition:c} of list.rules) {
    assert.ok(!c.resourceTypes?.includes('main_frame'),JSON.stringify(c));
    if(c.excludedResourceTypes) {negated++;assert.ok(c.excludedResourceTypes.includes('main_frame'),JSON.stringify(c));}
  }
  assert.ok(negated>100);
});

test('case-sensitive regular expressions stay case-sensitive',()=>{
  const line='/\\/Promo[0-9]+\\.js/$script,match-case';
  assert.equal(acts(line,{url:'https://site.test/Promo7.js'}),'block');
  assert.equal(acts(line,{url:'https://site.test/promo7.js'}),undefined);
  assert.equal(acts(line.replace(',match-case',''),{url:'https://site.test/promo7.js'}),'block');
});

test('a wildcard in a host label stands for anything after a name in the host',()=>{
  for(const [line,yes,no] of [
    ['||ads*.cdn.test^',['https://ads.cdn.test/x','https://ads7.cdn.test/','https://a.ads7.cdn.test:8443/x','https://ads.one.cdn.test/x','https://ads.other.test/x.cdn.test/'],
      ['https://bads.cdn.test/x','https://img.cdn.test/ads.cdn.test/','https://img.cdn.test/x']],
    ['||collector-*.cdn.test/js/*.js',['https://collector-eu.cdn.test/js/a.js'],['https://collector-eu.cdn.test/css/a.js','https://x.test/collector-eu.cdn.test/js/a.js']]
  ]) {
    for(const url of yes) assert.equal(acts(line,{url}),'block',line+' '+url);
    for(const url of no) assert.equal(acts(line,{url}),undefined,line+' '+url);
  }
});

test('an exclusion Chrome can’t express skips the filter instead of widening it',()=>{
  const out=rules('/promo.js$domain=~google.*\n/promo2.js$domain=~news.test');
  assert.equal(out.rules.length,1);assert.equal(out.skipped['wildcard domain'],1);
  assert.deepEqual(out.rules[0].condition.excludedInitiatorDomains,['news.test']);
});

test('built-in ad paths stop at the end of the file name',()=>{
  const path=new RegExp(Dnr.adPaths.condition.regexFilter,'i');
  for(const yes of ['prebid.js','prebid.min.js?v=2','adsbygoogle.js','pagead/x','gampad/ads?x','gampad/ads']) assert.ok(path.test('https://a.test/'+yes),yes);
  for(const no of ['prebid.json','adsbygoogle.json','ok.js','x/prebid.js','gampad/adsense']) assert.ok(!path.test('https://a.test/'+no),no);
});

test('an exception for one service covers that exact host',()=>{
  const config={...structuredClone(Engine.defaults),sites:{'news.test':{rules:{'cdn.test|script':'allow','live.test|websocket':'allow'}},
    'sub.news.test':{rules:{'cdn.test|script':'block'}}}};
  const all=Dnr.settings(config).filter(r=>r.priority===Dnr.P.site);
  const hit=(url,type='script')=>all.filter(r=>chromeMatches({condition:{...r.condition,topDomains:undefined}},{url,type,site:'news.test'})).map(r=>r.action.type);
  assert.deepEqual(hit('https://cdn.test/x.js'),['allow','block']);
  assert.deepEqual(hit('http://cdn.test:8080/x.js'),['allow','block']);
  assert.deepEqual(hit('https://evil.cdn.test/x.js'),[]);
  assert.deepEqual(hit('https://evil.cdn.test/?u=https://cdn.test/'),[]);
  assert.deepEqual(hit('wss://live.test/s','websocket'),['allow']);
  // The subdomain's own choice for that service is left to its own rule.
  const parent=all.find(r=>r.action.type==='allow' && r.condition.resourceTypes[0]==='script');
  assert.deepEqual(parent.condition.excludedTopDomains,['sub.news.test']);
});

test('comments don’t change what a line in a linked list means',()=>{
  const plain='ads.example.test\ntrack.example.test\n';
  const read=text=>Feeds.readLink(text,'https://x.test/l.txt').body;
  for(const head of ['','# Title: Mine\n','! Title: Mine\n','! Title: Mine\n! Expires: 1 day\n']) {
    const body=read(head+plain);
    assert.match(body,/^\|\|ads\.example\.test\^$/m,JSON.stringify(head));
    assert.doesNotMatch(body,/^ads\.example/m,JSON.stringify(head));
    assert.equal(acts(body,{url:'https://ads.example.test/x.js'}),'block');
    assert.equal(acts(body,{url:'https://cdn.test/ads.example.test/x.js'}),undefined);
  }
  // Filters among the host names still count, and stray words don't.
  const mixed=read('! Title: Mine\n'+plain.repeat(20)+'||more.test^$script\n@@||good.test^\nstray words\n0.0.0.0 localhost\n');
  assert.match(mixed,/^\|\|more\.test\^\$script$/m);assert.match(mixed,/^@@\|\|good\.test\^$/m);
  assert.doesNotMatch(mixed,/stray|localhost/);
  // A list that declares Adblock syntax is read as written.
  assert.match(read('[Adblock Plus 2.0]\n! Title: Mine\nads.example.test\n'),/^ads\.example\.test$/m);
});

test('list links redirect only once downloads are limited to HTTPS',async t=>{
  const original=global.fetch, seen=[];
  global.fetch=async(url,options)=>{seen.push(options.redirect);return {ok:false};};
  t.after(()=>{global.fetch=original;Feeds.followRedirects(false);});
  const add=()=>assert.rejects(Feeds.edit({lists:{},custom:'',dates:{},off:{},links:{}},{action:'addLink',url:'https://lists.test/a.txt'}),/download failed/);
  await add();Feeds.followRedirects(true);await add();
  assert.deepEqual(seen,['error','follow']);
});

test('a list from the internet can’t redirect to this computer or the own network',async t=>{
  const original=global.fetch;let to;
  global.fetch=async()=>({ok:true,url:to,body:null});
  t.after(()=>{global.fetch=original;Feeds.followRedirects(false);});
  Feeds.followRedirects(true);
  const add=url=>Feeds.edit({lists:{},custom:'',dates:{},off:{},links:{}},{action:'addLink',url});
  for(const host of ['127.0.0.1','127.1','2130706433','localhost','localhost.','nas','nas.local','a.localhost','x.internal','router.home.arpa','10.0.0.1','172.16.0.1','192.168.1.8',
    '169.254.169.254','100.64.0.1','0.0.0.0','[::1]','[::]','[::ffff:127.0.0.1]','[::ffff:192.168.1.8]','[64:ff9b::10.0.0.1]','[fe80::1]','[febf::1]','[fd00::1]']) {
    to=new URL('https://'+host+'/a.txt').href;
    await assert.rejects(add('https://lists.test/a.txt'),/private or local address/,host);
    // The person's own network, when they typed it.
    await assert.rejects(add('https://192.168.1.2/a.txt'),/List download failed/,host);
  }
  for(const host of ['cdn.lists.test','8.8.8.8','172.32.0.1','100.128.0.1','[2606:4700::1111]','[::ffff:8.8.8.8]','fdroid.org','local.test']) {
    to=new URL('https://'+host+'/a.txt').href;
    await assert.rejects(add('https://lists.test/a.txt'),/List download failed/,host);
  }
});

test('the Georgian list never hides age, consent, security or payment notices',()=>{
  const notice=/(?<![a-z])(?:age|adult|18|consent|cookies?|gdpr|warning|security|captcha|login|payment|checkout)(?![a-z])|გაფრთხილება|ასაკ/i;
  const hiding=fs.readFileSync(path.join(src,'georgian.txt'),'utf8').split('\n').filter(l=>!l.startsWith('!') && /#@?[$?%]?\??#/.test(l));
  assert.ok(hiding.length>10);
  for(const line of hiding) assert.doesNotMatch(line.slice(line.indexOf('#')),notice,line);
});

test('the prepared index acts like a compile, alone and behind My filters',()=>{
  const read=name=>fs.readFileSync(path.join(src,name),'utf8');
  const mine='||mine.test^\n##.adsbygoogle\n#@#.ad-banner\nnews.test##.promo\n||doubleclick.net^\n@@||adnxs.com^$popup\n||all.test^$all\nnews.test##.foo:has-text(Ad)';
  const lists={Georgian:read('georgian.txt'),EasyList:Dnr.slimList(read('easylist.txt')),EasyPrivacy:Dnr.slimList(read('easyprivacy.txt'))};
  const joint=Filters.compile({Personal:mine,...lists}), alone=Filters.compile(lists), back=Filters.load(Filters.prepare(lists));
  const joined=Filters.join(Filters.compile({Personal:mine}),back);
  const show=r=>r&&[r.name,r.priority,r.allow,!!r.all,...(r.yes||[])];
  const hosts=['mine.test','all.test','adnxs.com','doubleclick.net',...[...lists.EasyList.matchAll(/^\|\|([a-z0-9.-]+)\^\$(?:popup|all)/gm)].filter((_,i)=>i%9===0).map(m=>m[1])];
  assert.ok(hosts.length>100);
  for(const host of hosts) for(const type of ['popup','script','main_frame']) {
    const d={url:'https://'+host+'/x',type,thirdParty:true};
    assert.deepEqual(show(joined.match(d,'news.test',host)),show(joint.match(d,'news.test',host)),host);
    assert.deepEqual(show(back.match(d,'news.test',host)),show(alone.match(d,'news.test',host)),host);
  }
  const sites=['news.test','unknown.test','www.google.de',...[...lists.EasyList.matchAll(/^([a-z0-9-]+\.[a-z]+)##/gm)].filter((_,i)=>i%25===0).map(m=>m[1])];
  for(const site of sites) {assert.deepEqual(joined.styles(site),joint.styles(site),site);assert.deepEqual(back.styles(site),alone.styles(site),site);}
  assert.throws(()=>Filters.load('{"format":0}'),/another format/);
});

test('a list’s description finds what the worker needs without its text',()=>{
  const d=Dnr.describe('! x\n/ads/banner\n/re[0-9]x\\.js$/$script\n@@/ok[0-9]+\\.gif/\n||a.test^$badfilter\n!#if env_firefox\n||b.test^$badfilter\n!#endif\n',FilterSyntax,Filters);
  assert.equal(d.bad,'||a.test^$badfilter');assert.equal(d.regexes,2);assert.equal(d.lines,8);
  assert.notEqual(Dnr.hashText('a'),Dnr.hashText('b'));
  assert.notEqual(Dnr.indexKey([['EasyList',d]],''),Dnr.indexKey([['EasyList',d]],'||c.test^$badfilter'));
});

test('a filter for one site in a linked list never blocks the site',()=>{
  const read=body=>Feeds.readLink(body,'https://lists.test/l.txt').body;
  const lines=['news.test##.ad','news.test#@#.promo','news.test#?#.x:has-text(Ad)','news.test#$#.y { height: 0 !important; }','news.test,shop.test##.z','||ads.test^'];
  assert.equal(read('! Title: My list\n'+lines.join('\n')),'! Title: My list\n'+lines.join('\n'));
  const out=read('ads.test # comment\ntrack.test#comment\n0.0.0.0 more.test # x\nplain.test\nnews.test##.ad\n'+Array.from({length:9},(_,i)=>'h'+i+'.test').join('\n'));
  for(const h of ['ads.test','track.test','more.test','plain.test']) assert.ok(out.includes('||'+h+'^\n'),h);
  assert.ok(out.includes('\nnews.test##.ad\n') && !out.includes('||news.test^'));
});

test('a request for data gets an empty copy itself, everything else gets the file',()=>{
  const rules=text=>Dnr.compileLists(Filters,{A:text},resources).lists.A.rules.filter(r=>r.action.type==='redirect')
    .map(({action:{redirect:{url,extensionPath}},condition:{resourceTypes,excludedResourceTypes}})=>[url||extensionPath,resourceTypes,excludedResourceTypes]);
  assert.deepEqual(rules('||a.test/x$xhr,redirect=noopjson'),[['data:application/json,%7B%7D',['xmlhttprequest'],undefined]]);
  assert.deepEqual(rules('||a.test/x$script,redirect=noopjs'),[['/resources/noopjs.js',['script'],undefined]]);
  assert.deepEqual(rules('||a.test/x$script,xhr,redirect=noopjs'),[['data:application/javascript,%2F%2A%20%2A%2F',['xmlhttprequest'],undefined],['/resources/noopjs.js',['script'],undefined]]);
  assert.deepEqual(rules('||a.test/x$~image,redirect=nooptext'),[['data:text/plain,',['xmlhttprequest'],undefined],['/resources/nooptext.txt',undefined,['main_frame','image','xmlhttprequest']]]);
  assert.deepEqual(rules('||a.test/x$~xhr,redirect=nooptext'),[['/resources/nooptext.txt',undefined,['main_frame','xmlhttprequest']]]);
});
