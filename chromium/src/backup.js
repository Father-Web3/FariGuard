/* Fari Guard • GPL-3.0 • Reads a settings file. Anyone can write one, so only
 * values that Fari Guard could have saved itself come through, each made anew.
 * Settings and the background script both work with what read() returns. */
'use strict';
const Backup=(()=>{
  // MOST: sites, and exceptions on them. Far more than anyone makes by hand. Tens
  // of thousands would keep Chrome busy for minutes.
  const FORMAT=2, MOST=5000;
  const {plain}=Engine;
  // Every type a blocked request can have, in either build.
  const types=new Set(('script sub_frame image media font xmlhttprequest websocket beacon ping object main_frame popup redirect '+
    'stylesheet csp_report webtransport webbundle imageset web_manifest speculative object_subrequest xslt xml_dtd json other').split(' '));
  const custom=['script','sub_frame','image','media','font','xmlhttprequest','websocket','beacon','ping','object'];
  const isHost=h=>h.length<=253 && /^(?:[a-z\d._-]+|\[[\da-f:.]+\])$/.test(h) && !Object.hasOwn(Object.prototype,h) && Engine.host('http://'+h+'/')===h;
  // A profile for a whole ending, such as com or co.uk, would reach every site
  // under it.
  const isEnding=h=>FilterSyntax.known(h) || FilterSyntax.known('*.'+h.slice(h.indexOf('.')+1)) && !FilterSyntax.known('!'+h);
  const isSite=h=>isHost(h) && !isEnding(h);
  const isFamily=h=>!!Engine.domain(h) && isSite(h) && !/^\d+(?:\.\d+)*$/.test(h) && FilterSyntax.registrable(h)===h;
  // What Hide an element makes: a path of tags with their places.
  const step='[a-z][a-z\\d-]*:nth-of-type\\(\\d{1,6}\\)', path=new RegExp('^(?:#[a-z][\\w-]{0,80}|body > '+step+')(?: > '+step+')*$','i');
  const isItem=s=>typeof s==='string' && s.length<=800 && path.test(s);
  // The parts of a file, without what can't be used. dropped: how much that was.
  // A part that isn't in the file isn't in the answer either.
  function read(data) {
    const out={dropped:0}, bad=()=>{throw Error('Invalid settings file');};
    if(!plain(data)) bad();
    if(data.format!==undefined && !Number.isInteger(data.format)) bad();
    if(data.format>FORMAT) throw Error('This file is from a newer Fari Guard. Update Fari Guard first');
    const has=(key,fits)=>data[key]!==undefined && (fits(data[key]) || bad());
    const drop=()=>{out.dropped++;};
    const few=all=>{if(all.length>MOST) throw Error('File too large');};
    const each=(map,fits,make)=>{
      const made=Object.create(null), all=Object.entries(map);
      few(all);
      for(const [name,x] of all) {
        const value=fits(name)?make(x):undefined;
        if(value===undefined) drop();
        else if(value) made[name]=value;
      }
      return made;
    };
    const profile=x=>!Engine.modes.includes(x.mode)?undefined:{mode:x.mode,types:Array.isArray(x.types)?custom.filter(t=>x.types.includes(t)):[],
      ...(typeof x.clean==='boolean'?{clean:x.clean}:{})};
    if(has('sites',plain)) out.sites=each(data.sites,isSite,x=>{
      if(!plain(x) || x.rules!==undefined && !plain(x.rules)) return;
      const rules={};
      for(const [key,value] of Object.entries(x.rules||{})) {
        const [host,type,more]=key.split('|');
        if(more===undefined && isHost(host) && types.has(type) && ['allow','block'].includes(value)) rules[key]=value; else drop();
      }
      // Firefox's name for a picture from srcset, in a file from 0.7.0.
      for(const key of Object.keys(rules)) if(key.endsWith('|imageset')) {rules[key.slice(0,-3)]??=rules[key];delete rules[key];}
      const own=x.mode===undefined?{}:profile(x);
      // Without a profile and exceptions there is nothing to save.
      return own && (own.mode || Object.keys(rules).length?{...own,rules}:null);
    });
    if(out.sites) few(Object.values(out.sites).flatMap(p=>Object.keys(p.rules)));
    if(has('families',plain)) out.families=each(data.families,isFamily,x=>plain(x)?profile(x):undefined);
    if(has('hidden',plain)) out.hidden=each(data.hidden,isSite,x=>{
      if(!Array.isArray(x)) return;
      const items=[...new Set(x.filter(isItem))].slice(0,100);
      out.dropped+=x.length-items.length;
      return items.length?items:null;
    });
    if(has('filters',x=>typeof x==='string')) {
      // Line ends as the text box in Settings has them. It compares the two.
      out.custom=data.filters.replace(/\r\n?/g,'\n');
      if(out.custom.length>200000) throw Error('Personal filters exceed 200,000 characters');
    }
    if(has('lists',Array.isArray)) {
      out.lists=Feeds.names.filter(name=>data.lists.includes(name));
      out.dropped+=data.lists.length-out.lists.length;
    }
    if(has('links',Array.isArray)) {
      out.links=[];
      for(const l of data.links) try {
        const url=Feeds.linkAddress(plain(l) && typeof l.url==='string'?l.url:'');
        if(out.links.length>=Feeds.MAX_LINKS || Feeds.inCatalog(url) || out.links.some(o=>o.url===url)) throw Error();
        const title=typeof l.title==='string'?l.title.replace(/[\x00-\x1f]/g,'').trim().slice(0,80):'';
        out.links.push({url,title:title||url.replace('https://','').slice(0,80)});
      } catch {drop();}
    }
    if(has('language',x=>typeof x==='string')) {
      if(/^[a-z]{2}(?:-[A-Z]{2})?$/.test(data.language)) out.language=data.language; else drop();
    }
    return out;
  }
  // The settings with the file's saved sites in place of those there were.
  const merge=(config,file)=>({...config,...Object.fromEntries(['sites','families','hidden'].filter(k=>file[k]).map(k=>[k,file[k]]))});
  // Hosts that open without a warning, whatever the lists say: exceptions, and
  // sites where protection is off.
  function open({allow=[],sites,families},custom) {
    const out=new Set([...allow,...Engine.exceptions(custom).visits]);
    for(const [site,p] of Object.entries(sites)) {
      if(p.mode==='off') out.add(site);
      for(const [key,value] of Object.entries(p.rules||{})) if(value==='allow' && key.endsWith('|main_frame')) out.add(key.split('|')[0]);
    }
    for(const [name,p] of Object.entries(families)) if(p.mode==='off') out.add(name);
    return out;
  }
  return {FORMAT,read,merge,open};
})();
if(typeof module!=='undefined') module.exports=Backup;
