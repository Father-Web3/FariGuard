/* Fari Guard • GPL-3.0 • Bounded, data-only filter syntax. */
'use strict';
const FilterSyntax = (() => {
  // Product flags identify the named product, even when it runs on Chromium.
  const flags = new Map([
    ['env_firefox',false], ['env_chromium',true], ['env_mobile',false],
    ['ext_ublock',false], ['adguard',false], ['adguard_ext_firefox',false],
    ['adguard_ext_chromium',false], ['adguard_ext_safari',false],
    ['adguard_ext_android_cb',false], ['adguard_app_ios',false],
    ['adguard_app_android',false], ['adguard_app_windows',false],
    ['adguard_app_mac',false], ['adguard_app_cli',false],
    ['ext_safari',false], ['adguard_ext_chromium_mv3',false],
    ['adguard_ext_opera',false], ['adguard_ext_edge',false]
  ]);
  // A condition containing an unknown name or invalid token selects neither
  // branch. Always parse both operands, even if the first determines the result.
  function condition(text) {
    if (text.length>512) return;
    const parts=text.match(/[A-Za-z_][A-Za-z_0-9]*|&&|\|\||\S/g) || [];
    if (!parts.length || parts.length>128) return;
    let i=0, valid=true;
    function take(token) {
      if (parts[i]!==token) return false;
      i++;
      return true;
    }
    function unary(depth) {
      if (depth>16) { valid=false; return false; }
      if (take('!')) return !unary(depth+1);
      if (take('(')) {
        const value=or(depth+1);
        if (!take(')')) valid=false;
        return value;
      }
      const name=parts[i++];
      if (!flags.has(name)) valid=false;
      return flags.get(name);
    }
    function and(depth) {
      let value=unary(depth);
      while (take('&&')) value=unary(depth) && value;
      return value;
    }
    function or(depth) {
      let value=and(depth);
      while (take('||')) value=and(depth) || value;
      return value;
    }
    const result=or(0);
    if (valid && i===parts.length) return result;
  }

  function branches() {
    const stack=[];
    let active=true, unknown=false;
    return {
      get active() { return active; },
      get unknown() { return unknown; },
      directive(line) {
        if (/^!#if\b/.test(line)) {
          if (stack.length>=16) throw Error('Too many !#if lines inside one another');
          const value=condition(line.slice(4));
          stack.push({parent:active,unknown,value,alternate:false});
          unknown=unknown || (active && value===undefined);
          active=active && value===true;
        } else if (/^!#else\b/.test(line)) {
          const frame=stack.at(-1);
          if (line!=='!#else' || !frame || frame.alternate) throw Error('An !#else line is in the wrong place. It goes between !#if and !#endif');
          frame.alternate=true;
          active=frame.parent && frame.value===false;
        } else if (/^!#endif\b/.test(line)) {
          if (line!=='!#endif' || !stack.length) throw Error('An !#endif line has no !#if before it');
          const frame=stack.pop();
          active=frame.parent;
          unknown=frame.unknown;
        } else if (/^!#(?:elif|elseif)\b/.test(line)) throw Error('Fari Guard can’t read !#elif lines. Use !#else and another !#if');
      },
      finish() {
        if (stack.length) throw Error('An !#if line has no !#endif after it');
      }
    };
  }

  // Match a sequence of up to 30 ASCII atoms with a bit-parallel finite
  // automaton. Bit i means the next character may match atom i. Never
  // construct a JavaScript RegExp from list data or backtrack over the URL.
  function pattern(source,matchCase) {
    if (source.length>192 || /[^\x21-\x7e]/.test(source)) return;
    const anchored=source.startsWith('^');
    let i=anchored?1:0, end=false, count=0, repeat=0, optional=0;
    let run='', literal='';
    const table=new Uint32Array(128);
    while (i<source.length) {
      const c=source[i++];
      if (c==='$' && i===source.length) { end=true; break; }
      if (count>=30) return;
      const bit=1<<count++;
      let fixed='';
      function add(code) {
        table[code]|=bit;
        if (!matchCase && ((code>=65 && code<=90) || (code>=97 && code<=122))) {
          table[code^32]|=bit;
        }
      }
      if (c==='[') {
        const close=source.indexOf(']',i);
        if (close<=i || source[i]==='^') return;
        while (i<close) {
          const first=source[i++];
          if (first==='\\' || first==='[') return;
          let last=first;
          if (source[i]==='-' && i+1<close) {
            i++;
            last=source[i++];
            if (last<first || last==='\\' || last==='[') return;
          }
          for(let n=first.charCodeAt(0);n<=last.charCodeAt(0);n++) add(n);
        }
        i++;
      } else if (c==='.') {
        for(let n=0;n<128;n++) if(n!==10 && n!==13) add(n);
      } else if (c==='\\') {
        const escaped=source[i++];
        if (escaped==='d' || escaped==='w') {
          for(let n=48;n<=57;n++) add(n);
          if(escaped==='w') {
            add(95);
            for(let n=65;n<=90;n++) { add(n); add(n+32); }
          }
        } else if (escaped && '/.\\^$?+*()[]{}|-'.includes(escaped)) fixed=escaped;
        else return;
      } else {
        if ('^$*+?()|{}]/'.includes(c)) return;
        fixed=c;
      }
      if (fixed) add(fixed.charCodeAt(0));
      const op=source[i];
      if (op==='?' || op==='*' || op==='+') {
        i++;
        if (op!=='?') repeat|=bit;
        if (op!=='+') optional|=bit;
        run='';
      } else {
        run=fixed ? run+fixed : '';
        if (run.length>literal.length) literal=run;
      }
    }
    // Every match contains the indexed string, including when '?' or '*'
    // can omit a neighboring atom. Avoid general scheme-only hot buckets.
    if (literal.length<3 || /^https?:?\/{0,2}$/i.test(literal)) return;
    const done=1<<count;
    function closure(bits) {
      let next=bits;
      do {
        bits=next;
        next=bits | ((bits & optional)<<1);
      } while (next!==bits);
      return bits;
    }
    const initial=closure(1);
    function test(url) {
      if (url.length>8192 || /[^\x00-\x7f]/.test(url)) return false;
      let active=initial;
      for(let j=0;j<url.length;j++) {
        const matched=active & table[url.charCodeAt(j)];
        active=closure((matched<<1) | (matched & repeat));
        if ((active & done) && (!end || j===url.length-1)) return true;
        if (!anchored) active|=initial;
        else if (!active) return false;
      }
      return false;
    }
    return {literal:literal.toLowerCase(),test};
  }
  // The packaged suffix data includes private hosting services. Require a
  // known suffix, even though the PSL algorithm normally defaults to '*'.
  // A typo or unknown TLD must never widen a wildcard.
  let suffixRules;
  function installSuffixes(body) {
    const rules=new Set();
    for(let line of body.split('\n')) {
      line=line.trim();
      if(!line || line.startsWith('//')) continue;
      const prefix=line.startsWith('!')?'!':line.startsWith('*.')?'*.':'';
      let host=line.slice(prefix.length);
      if(/[^\x00-\x7f]/.test(host)) host=new URL('https://'+host).hostname;
      rules.add(prefix+host);
    }
    if(!rules.has('com') || !rules.has('co.uk') || !rules.has('github.io')) throw Error('Missing suffix data');
    suffixRules=rules;
  }
  // The same rules as installSuffixes made them, one per line, written when
  // the package is built. Reading them back skips the checks.
  function installPrepared(body) {
    const rules=new Set(body.split('\n'));
    if(!rules.has('com') || !rules.has('co.uk') || !rules.has('github.io')) throw Error('Missing suffix data');
    suffixRules=rules;
  }
  const prepared=()=>[...suffixRules].join('\n');
  function entity(host) {
    if(!suffixRules || !host || /[:]|^\d+(?:\.\d+)*$/.test(host)) return '';
    let start=0,previous=-1;
    while(start<host.length) {
      const tail=host.slice(start);
      if(suffixRules.has('!'+tail)) return host.slice(0,host.indexOf('.',start))+'.*';
      const wildcard=previous>=0 && suffixRules.has('*.'+tail);
      if(wildcard || suffixRules.has(tail)) {
        const end=wildcard?previous:start;
        return end>0 ? host.slice(0,end-1)+'.*' : '';
      }
      previous=start;
      const dot=host.indexOf('.',start);
      if(dot===-1) break;
      start=dot+1;
    }
    return '';
  }
  function registrable(host) {
    const key=entity(host);
    if(!key) return host;
    const label=key.slice(0,-2);
    return host.slice(label.lastIndexOf('.')+1);
  }
  // Whether a name is itself a public suffix, such as com or co.uk.
  const known=host=>!!suffixRules?.has(host);
  return {branches,condition,pattern,installSuffixes,installPrepared,prepared,entity,registrable,known,get ready(){return !!suffixRules;}};
})();
if (typeof module!=='undefined') module.exports=FilterSyntax;
