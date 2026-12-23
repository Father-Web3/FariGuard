/* Fari Guard • GPL-3.0 • Report a problem: a filled-in GitHub issue. The popup
 * and Settings load this when the button is pressed. The whole text is shown
 * first, and nothing goes anywhere before Open on GitHub. The text itself is in
 * English, for the people who read it. The name of the site stays out of it
 * unless the person ticks the box, also where a blocked host or a filter has it. */
'use strict';
const Report=(()=>{
  const NEW='https://github.com/Father-Web3/FariGuard/issues/new', LIMIT=7000;
  const plain=text=>String(text).replace(/[\x00-\x20\x7f\u2028-\u202e\u2066-\u2069]+/g,' ').replaceAll('`',"'").toWellFormed().trim();
  const cut=(text,length)=>text.length>length?text.slice(0,length).toWellFormed()+'…':text;
  // Whether a text has the name of the site in it: its address, or one of the
  // names in it other than the ending. ending: what comes after the first name
  // of the domain, when the suffix list knows it.
  const common=new Set('www m co com org net gov edu ac or ne go gob gouv'.split(' '));
  function namesSite(site,family=site) {
    const bare=site.toLowerCase().replace(/^\[|\]$/g,''), marks=new Set([bare,family.toLowerCase()]), tests=[];
    if(!/^[\d.]+$|:/.test(bare)) {
      const all=bare.split('.'), own=family.toLowerCase().split('.')[0];
      const before=bare!==family && bare.endsWith('.'+family)?bare.slice(0,-family.length-1).split('.'):all.slice(0,-1);
      for(const name of [own,...before]) if(name===own && all.length<3 || !common.has(name)) marks.add(name);
    }
    for(const mark of marks) if(mark) {
      // One or two letters are in every text, so those count only as a word.
      if(mark.length>2) tests.push(text=>text.includes(mark));
      else tests.push(text=>text.split(/[^a-z\d]+/).includes(mark));
      const joined=mark.replace(/[-_.]/g,'');
      if(joined.length>4) tests.push(text=>text.replace(/[-_.]/g,'').includes(joined));
      // The same name in its own letters.
      if(mark.includes('xn--')) tests.push(text=>/[^\x00-\x7f]/.test(text));
    }
    return text=>{const lower=text.toLowerCase();return tests.some(test=>test(lower));};
  }
  // Names of lists and causes that are the same for everyone. Any other is the
  // title of a list the person added.
  const fixed=new Set(['My filters','Your blocked domains','Saved for this site','URLhaus malware list','Fari List','Fari Guard’s ad addresses',
    'Fari Guard’s ad domains','HaGeZi Light','Firefox’s tracker list','Block third-party fonts','A filter list']);
  const own=new Set(['My filters','Your blocked domains','Saved for this site']);
  function cause({kind,list='',filter='',target=''},known,hidden) {
    const out=[], name=!list?'':fixed.has(list) || known.has(list) || /^[A-Z][a-z]+ profile$/.test(list)?list:`A list added by link`;
    if(kind==='standin') out.push(`local stand-in`);
    if(kind==='substitute') out.push(`empty copy`);
    if(target) out.push(`points to ${hidden(target)?'[has this site’s name in it]':plain(target)}`);
    if(name) out.push(name);
    // The person's own filters, and those of lists only they know, stay out.
    if(filter && name && kind!=='linked' && !own.has(name) && (fixed.has(name) || known.has(name)))
      out.push(hidden(filter)?'[filter has this site’s name in it]':cut(plain(filter),200));
    return out.join(' · ');
  }
  // What the report says. about: version, build, browser, system, lists (by
  // label), links (how many), known (the labels of all lists in the catalog),
  // and page: site, family, mode, rows and address. named: with the site's name.
  function make(about,named=false) {
    const {page}=about, known=new Set(about.known||[]), hidden=page && !named?namesSite(page.site,page.family||page.site):()=>false;
    const lists=[...about.lists.map(plain),...(about.links?[`${about.links} added by link`]:[])];
    const lines=[`Fari Guard ${plain(about.version)} for ${about.build}`,`Browser: ${plain(about.browser)}, ${plain(about.system)}`,`Lists: ${lists.join(', ')||'none'}`];
    const rows=[];
    if(page) {
      if(named) lines.push(`Page: ${cut(plain(page.address),1000)}`);
      lines.push(`Profile: ${plain(page.mode)}`);
      for(const {host,type,count,by=[]} of page.rows) {
        const where=named || !hidden(host)?plain(host):host===page.site || host.endsWith('.'+(page.family||page.site)) || host===page.family?'[this site]':'[has this site’s name in it]';
        rows.push(['- '+where,plain(type),`${Number(count)||1}×`,...by.map(b=>cause(b,known,hidden)).filter(Boolean)].join(' · '));
      }
      lines.push(rows.length?`Blocked on this page, the most likely cause of trouble first:`:`Nothing was blocked on this page.`);
    }
    const title=named && page?`Problem on ${plain(page.site)}`:`Problem with a site`;
    const body=n=>[`What is wrong? Name the site here if you want to.`,'','','```text',...lines,...rows.slice(0,n),...(n<rows.length?[`- and ${rows.length-n} more`]:[]),'```'].join('\n');
    const address=n=>NEW+'?title='+encodeURIComponent(title)+'&body='+encodeURIComponent(body(n));
    // As many rows as fit into an address that every server takes.
    let n=rows.length;
    while(n && address(n).length>LIMIT) n--;
    return {title,text:body(n),url:address(n)};
  }
  const load=async()=>{
    const {version}=browser.runtime.getManifest(), {os}=await browser.runtime.getPlatformInfo();
    const info=await browser.runtime.getBrowserInfo?.(), brands=navigator.userAgentData?.brands.filter(b=>!/not/i.test(b.brand))||[];
    const brand=brands.find(b=>b.brand!==`Chromium`)||brands[0];
    const r=await browser.runtime.sendMessage({action:'filters'});
    if(r.error) throw Error(r.error);
    const labels=new Map(r.catalog.map(c=>[c.name,c.label]));
    return {version,build:info?`Firefox`:`Chrome and Edge`,browser:info?info.name+' '+info.version:brand?brand.brand+' '+brand.version:`unknown`,system:os,
      lists:[...r.enabled.filter(n=>labels.has(n)).map(n=>labels.get(n)),...(r.custom.trim()?[`My filters`]:[])],
      links:r.enabled.filter(n=>!labels.has(n)).length,known:[...labels.values()]};
  };
  // Draws the report into a box. page: what the popup knows about the tab.
  // Answers with a function that writes the words around it again, for another
  // language.
  async function show(box,page) {
    const about={...await load(),page}, t=Lang.t, add=(tag,text='',parent=box)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
    box.replaceChildren();box.className='report';
    const intro=add('p');
    let tick;
    if(page) {
      const line=add('label');line.className='check';
      tick=document.createElement('input');tick.type='checkbox';
      line.append(tick,'');
    }
    const text=add('pre'), open=add('button');
    // The words around the report. Its own text and the tick stay as they are.
    const words=()=>{
      intro.textContent=t('This text opens as a new report on GitHub. GitHub gets it when the page opens, and it is public once you submit it there.');
      if(tick) tick.nextSibling.data=t('Add the address of this page');
      open.textContent=t('Open on GitHub');
    };
    words();
    text.tabIndex=0;open.className='primary';
    const draw=()=>{const r=make(about,!!tick?.checked);text.textContent=r.title+'\n\n'+r.text;return r;};
    if(tick) tick.onchange=draw;
    draw();
    open.onclick=async()=>{await browser.tabs.create({url:draw().url});if(page) window.close();};
    box.scrollIntoView({block:'nearest'});
    return words;
  }
  return {make,show,namesSite,LIMIT};
})();
if(typeof module!=='undefined') module.exports=Report;
