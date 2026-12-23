/* Fari Guard • GPL-3.0 • The functions a scriptlet filter can name.
 *
 * Original code, written from the public description of what each one does.
 * scriptlets.js checks the values, the background picks the filters for a site
 * and starts one or both functions below in its top page:
 *
 *   site   beside the page, where its scripts can't reach: cookies, notes in
 *          the site's storage, and the text of inline scripts
 *   page   among the page's scripts: constants, timers, events, requests
 *
 * Each body is serialized with Function.prototype.toString, so it must be
 * self-contained. It leaves no name behind, keeps the values to itself, and one
 * function that fails stops neither the others nor the page.
 */
'use strict';
const PageFixes=(()=>{
  function site(host,jobs) {
    'use strict';
    if(location.hostname!==host) return;
    // Whether a text holds what a filter looks for (needle in scriptlets.js), in
    // its first million characters. Each search starts where the one before it
    // ended, so a long text is read about once, whatever is in it.
    const {apply}=Reflect, {indexOf,slice,toLowerCase}=String.prototype, MOST=1000000;
    const at=(text,piece,from)=>apply(indexOf,text,[piece,from]), cut=(text,from,to)=>apply(slice,text,[from,to]), lower=text=>apply(toLowerCase,text,[]);
    const fits=(text,find)=>{
      const whole=text.length<=MOST;
      if(!whole) text=cut(text,0,MOST);
      if(find.fold) text=lower(text);
      let left=5000;
      // one: [start, end, pieces, gaps]. Looks for its pieces from k on, between
      // two places in the text.
      const from=(one,k,i,stop)=>{
        const piece=find.fold?lower(one[2][k]):one[2][k], size=piece.length, last=k===one[2].length-1;
        if(last && one[1]) {
          const place=text.length-size;
          return whole && stop===text.length && place>=i && !(one[0] && !k && place) && cut(text,place)===piece;
        }
        const part=stop<text.length?cut(text,0,stop):text;
        for(i=at(part,piece,i);i>=0 && left-->0;i=at(part,piece,i)) {
          if(one[0] && !k && i) return false;
          if(last) return true;
          // .* stays in its line.
          const line=one[3][k]?-1:at(text,'\n',i+size), end=line<0?text.length:line;
          if(from(one,k+1,i+size,end)) return true;
          // A later start has only less of the same text after it.
          if(end===text.length) return false;
          i=end+1;
        }
        return false;
      };
      let found=false;
      for(let n=0;n<find.any.length && !found;n++) found=from(find.any[n],0,0,text.length);
      return found!==!!find.not;
    };
    // An answer from the same fixed words the filters may use. What a site has
    // saved stays, unless it is such a word itself.
    const plain=/^(?:[a-z]{0,12}|-?\d{1,8}|\{\}|\[\])$/i;
    const cookie=(name,value,{domain,reload})=>{
      const now=()=>document.cookie.split('; ').filter(c=>c.startsWith(name+'=')).map(c=>c.slice(name.length+1));
      const before=now();
      if(before.includes(value) || !before.every(v=>plain.test(v))) return;
      if(domain && host!==domain && !host.endsWith('.'+domain)) return;
      // Without an end date it goes when the browser closes.
      document.cookie=name+'='+value+'; path=/'+(domain?'; domain='+domain:'')+'; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');
      // The background decides whether the page loads again: once, at most.
      if(reload && now().includes(value)) (globalThis.browser||chrome).runtime.sendMessage({action:'again'}).catch(()=>{});
    };
    const note=(where,name,value)=>{
      const store=where==='local'?localStorage:sessionStorage, before=store.getItem(name);
      if(before===value || before!==null && !plain.test(before)) return;
      store.setItem(name,value);
    };
    const texts=[];
    for(const [kind,...values] of jobs) try {
      if(kind==='cookie') cookie(...values);
      else if(kind==='note') note(...values);
      else if(kind==='clearText') texts.push(values);
    } catch {}
    if(!texts.length) return;
    const look=node=>{
      const name=node.nodeName.toLowerCase();
      for(const [wanted,find] of texts) if(name===wanted && fits(node.textContent,find)) {
        if(node.nodeType===3) node.data='';
        else for(const part of node.childNodes) if(part.nodeType===3) part.data='';
      }
    };
    const inner=texts.some(([name])=>name==='#text');
    const each=root=>{
      if(root.nodeType!==1 && root.nodeType!==3) return;
      try {look(root);} catch {}
      if(root.nodeType!==1 || !root.firstChild) return;
      const walk=document.createTreeWalker(root,inner?5:1);
      while(walk.nextNode()) try {look(walk.currentNode);} catch {}
    };
    new MutationObserver(list=>{for(const {addedNodes} of list) for(const node of addedNodes) each(node);})
      .observe(document,{childList:true,subtree:true});
    if(document.documentElement) each(document.documentElement);
  }

  function page(host,jobs) {
    'use strict';
    if(location.hostname!==host) return;
    // Taken now, before the page can put its own in their place.
    const {get:getOf,defineProperty,getOwnPropertyDescriptor,getPrototypeOf}=Reflect;
    const textOf=Function.prototype.toString, {String,Error,ReferenceError,Promise,Response,Proxy,Map,WeakMap,JSON}=window, parse=JSON.parse;
    const isObject=v=>v!==null && typeof v==='object' || typeof v==='function';
    const text=f=>{
      try {return typeof f==='function'?apply(textOf,f,[]):typeof f==='string'?f:f && typeof f.handleEvent==='function'?apply(textOf,f.handleEvent,[]):'';}
      catch {return '';}
    };
    // Whether a text holds what a filter looks for (needle in scriptlets.js), in
    // its first million characters. Each search starts where the one before it
    // ended, so a long text is read about once, whatever is in it.
    const {apply}=Reflect, {indexOf,slice,toLowerCase}=String.prototype, MOST=1000000;
    const at=(text,piece,from)=>apply(indexOf,text,[piece,from]), cut=(text,from,to)=>apply(slice,text,[from,to]), lower=text=>apply(toLowerCase,text,[]);
    const fits=(text,find)=>{
      const whole=text.length<=MOST;
      if(!whole) text=cut(text,0,MOST);
      if(find.fold) text=lower(text);
      let left=5000;
      // one: [start, end, pieces, gaps]. Looks for its pieces from k on, between
      // two places in the text.
      const from=(one,k,i,stop)=>{
        const piece=find.fold?lower(one[2][k]):one[2][k], size=piece.length, last=k===one[2].length-1;
        if(last && one[1]) {
          const place=text.length-size;
          return whole && stop===text.length && place>=i && !(one[0] && !k && place) && cut(text,place)===piece;
        }
        const part=stop<text.length?cut(text,0,stop):text;
        for(i=at(part,piece,i);i>=0 && left-->0;i=at(part,piece,i)) {
          if(one[0] && !k && i) return false;
          if(last) return true;
          // .* stays in its line.
          const line=one[3][k]?-1:at(text,'\n',i+size), end=line<0?text.length:line;
          if(from(one,k+1,i+size,end)) return true;
          // A later start has only less of the same text after it.
          if(end===text.length) return false;
          i=end+1;
        }
        return false;
      };
      let found=false;
      for(let n=0;n<find.any.length && !found;n++) found=from(find.any[n],0,0,text.length);
      return found!==!!find.not;
    };
    // A native function with something in front. The page sees a native
    // function, with the same name, length and errors.
    const wrap=(owner,name,work)=>{
      const was=owner?.[name];
      if(typeof was!=='function') return;
      const about=getOwnPropertyDescriptor(owner,name);
      const value=new Proxy(was,{apply:(target,self,args)=>work(args,(list=args)=>apply(target,self,list),self)});
      defineProperty(owner,name,{configurable:true,enumerable:about?about.enumerable:true,writable:true,value});
    };
    // Stops the script that is running. The error is ours, so it isn't reported.
    const word=Math.random().toString(36).slice(2,10);
    let listening=false;
    const stop=()=>{throw new ReferenceError(word);};
    const quiet=()=>{
      if(listening) return;
      listening=true;
      window.addEventListener('error',e=>{
        if(typeof e.message==='string' && e.message.includes(word)) {e.stopImmediatePropagation();e.preventDefault();}
      },true);
    };

    // ---------- Names on the page: a.b.c ----------
    // One watched place for each owner and name, whatever number of filters
    // look at it. An owner that isn't there yet is waited for.
    const places=new WeakMap(), again=[];
    let settled=false;
    const ownValue=(owner,name)=>{
      let holder=owner, about;
      while(holder && !(about=getOwnPropertyDescriptor(holder,name))) holder=getPrototypeOf(holder);
      return about;
    };
    // kept: a function declared in the page replaces what stands here, unless
    // this can't be replaced. Then the whole script that declares it stops.
    function place(owner,name,kept) {
      if(!places.has(owner)) places.set(owner,new Map());
      const mine=places.get(owner);
      if(mine.has(name)) return mine.get(name);
      const about=ownValue(owner,name), own=getOwnPropertyDescriptor(owner,name);
      if(own && !own.configurable) return;
      const it={value:about && 'value' in about?about.value:undefined, there:!!about, reading:[], writing:[], changed:[]};
      const foreign=self=>self!==undefined && self!==null && self!==owner && self!==window && isObject(self);
      const there=defineProperty(owner,name,{configurable:!kept,enumerable:own?own.enumerable:owner!==Object.prototype,
        get() {
          for(const f of it.reading) f();
          return about?.get?apply(about.get,this===undefined?owner:this,[]):it.fixed?it.fixed():it.value;
        },
        set(v) {
          for(const f of it.writing) f();
          if(it.fixed) return;
          if(about?.set) {apply(about.set,this===undefined?owner:this,[v]);return;}
          // Set on an object that inherits from this one, it belongs there.
          if(foreign(this)) {defineProperty(this,name,{configurable:true,enumerable:true,writable:true,value:v});return;}
          it.value=v;
          for(const f of it.changed) f(v);
        }});
      if(!there) return;
      mine.set(name,it);
      return it;
    }
    // Calls use(owner, name) for the last name, now or once its owner is there.
    function reach(owner,names,use) {
      const [name,...rest]=names;
      if(!rest.length) return use(owner,name);
      const next=v=>{if(isObject(v)) try {reach(v,rest,use);} catch {}};
      // Another filter waits here already, for another name below it.
      const held=places.get(owner)?.get(name);
      if(held) {
        next(held.fixed?held.fixed():held.value);
        if(!settled) held.changed.push(next);
        return;
      }
      const about=ownValue(owner,name), value=about && ('value' in about?about.value:owner[name]);
      if(isObject(value)) next(value);
      // What the browser provides is never replaced.
      if(about?.get || isObject(value) && isNative(value)) return;
      place(owner,name)?.changed.push(next);
    }
    const isNative=v=>{
      if(typeof v==='function') return /\{\s*\[native code\]\s*\}\s*$/.test(text(v));
      if(isObject(v) && getOwnPropertyDescriptor(v,Symbol.toStringTag)) return true;
      const maker=isObject(v) && ownValue(v,'constructor')?.value;
      return typeof maker==='function' && maker!==Object && maker!==Array && /\{\s*\[native code\]\s*\}\s*$/.test(text(maker));
    };

    const nothing=()=>{};
    const makers={v:v=>()=>v,o:()=>{const v={};return ()=>v;},a:()=>{const v=[];return ()=>v;},
      f:v=>{const f=v===undefined?function() {}:v?function() {return true;}:function() {return false;};return ()=>f;},
      p:()=>{const f=function() {return Promise.resolve();};return ()=>f;},r:()=>{const f=function() {return Promise.reject();};return ()=>f;}};
    const popupWindow=()=>{
      const place={href:'about:blank',assign:nothing,replace:nothing,reload:nothing};
      return {closed:false,opener:null,name:'',location:place,document:{write:nothing,writeln:nothing,open:nothing,close:nothing},
        close() {this.closed=true;},focus:nothing,blur:nothing,postMessage:nothing,moveTo:nothing,resizeTo:nothing,addEventListener:nothing,removeEventListener:nothing};
    };
    // Rules for the same browser function share one wrapper.
    const timers={setTimeout:[],setInterval:[]}, speeds={setTimeout:[],setInterval:[]}, listeners=[], opens=[], fetches=[], requests=[], prunes=[];

    const work={
      set(names,[kind,value]) {
        const constant=makers[kind](value), root=ownValue(window,names[0]);
        if(names.length>1 && names[0]!=='document' && root && isNative('value' in root?root.value:root.get)) return;
        const put=()=>reach(window,names,(owner,name)=>{
          const about=ownValue(owner,name);
          // Handlers such as oncontextmenu are the browser's, and take a value.
          if(about?.set && isNative(about.set)) {
            owner[name]=null;
            const it=place(owner,name);
            if(it) it.fixed=constant;
            return;
          }
          if(about && names.length===1 && !['open'].includes(name) && isNative(about.value)) return;
          const it=place(owner,name);
          if(!it) return;
          it.fixed=constant;
          if(kind==='o' && isObject(it.value) && typeof it.value!=='function') it.fixed=()=>it.value;
        });
        put();
        again.push(()=>reach(window,names,(owner,name)=>{
          // A function declared in the page took the place.
          const about=getOwnPropertyDescriptor(owner,name);
          if(about && 'value' in about && about.configurable!==undefined && places.get(owner)?.get(name)?.fixed) {
            if(about.configurable) defineProperty(owner,name,{configurable:true,enumerable:true,writable:true,value:constant()});
            else if(about.writable) owner[name]=constant();
          }
        }));
      },
      stopUse(how,names) {
        quiet();
        reach(window,names,(owner,name)=>{
          const it=place(owner,name,!ownValue(owner,name));
          it?.[how==='read'?'reading':'writing'].push(stop);
        });
      },
      stopScript(names,find) {
        quiet();
        const own=document.currentScript, seen=new WeakMap();
        const check=()=>{
          const script=document.currentScript;
          if(!script || script===own || script.src) return;
          if(!seen.has(script)) seen.set(script,!find || fits(script.textContent,find));
          if(seen.get(script)) stop();
        };
        reach(window,names,(owner,name)=>{const it=place(owner,name);it?.reading.push(check);it?.writing.push(check);});
      },
      stopCaller(names,find) {
        quiet();
        const check=()=>{
          // Without the first lines, which are this function's own.
          const lines=String(new Error(word).stack).split('\n').filter(l=>!l.includes(word));
          if(fits(lines.slice(2).join('\n'),find)) stop();
        };
        reach(window,names,(owner,name)=>{const it=place(owner,name);it?.reading.push(check);it?.writing.push(check);});
      },
      stopTimer(which,find,ms) {timers[which].push({find,ms});},
      fastTimer(which,find,ms,rate) {speeds[which].push({find,ms,rate});},
      stopListener(types,find) {listeners.push({types,find});},
      stopWindow(find,stand) {opens.push({find,stand});},
      answer(kind,wanted,body,type) {(kind==='fetch'?fetches:requests).push({wanted,body,type});},
      prune(drop,needs) {prunes.push({drop,needs});}
    };
    for(const [kind,...values] of jobs) try {work[kind]?.(...values);} catch {}
    // Once the page's scripts have run, and at the end.
    if(again.length) {
      const all=()=>{settled=true;for(const f of again) try {f();} catch {}settled=false;};
      document.addEventListener('readystatechange',all,true);
    }

    for(const which of ['setTimeout','setInterval']) if(timers[which].length || speeds[which].length) wrap(window,which,(args,run)=>{
      const [f,time]=args, ms=Number(time)||0, code=text(f);
      const delay=t=>!t || (t[0]===ms)!==t[1];
      if(timers[which].some(r=>(!r.find || fits(code,r.find)) && delay(r.ms))) return run([function() {},...Array.prototype.slice.call(args,1)]);
      const fast=speeds[which].find(r=>fits(code,r.find) && delay(r.ms));
      return fast?run([f,ms*fast.rate,...Array.prototype.slice.call(args,2)]):run();
    });
    if(listeners.length) wrap(EventTarget.prototype,'addEventListener',(args,run)=>{
      let code;
      const type=String(args[0]);
      if(listeners.some(r=>(!r.types.length || r.types.includes(type)) && (!r.find || fits(code??=text(args[1]),r.find)))) return;
      return run();
    });
    if(opens.length) wrap(window,'open',(args,run)=>{
      const rule=opens.find(r=>!r.find || fits(args.slice(0,3).map(a=>a===undefined?'':String(a)).join(' '),r.find));
      return rule?rule.stand?popupWindow():null:run();
    });
    const wanted=(rules,url,method,mode)=>['GET','HEAD'].includes(method)?rules.find(({wanted:w})=>
      (!w.method || w.method===method) && (!w.mode || w.mode===mode) && (!w.url || fits(url,w.url))):undefined;
    if(fetches.length) {
      const {Request,Headers}=window, urlOf=getOwnPropertyDescriptor(Request.prototype,'url').get;
      wrap(window,'fetch',(args,run)=>{
        const [what,options]=args, request=what instanceof Request?what:undefined;
        let url, rule;
        try {
          url=request?apply(urlOf,request,[]):new URL(String(what),document.baseURI).href;
          rule=wanted(fetches,url,String(options?.method||request?.method||'GET').toUpperCase(),options?.mode||request?.mode||'cors');
        } catch {}
        if(!rule) return run();
        const reply=new Response(rule.body,{status:200,statusText:'OK',headers:new Headers({'Content-Type':rule.body?'application/json':'text/plain'})});
        defineProperty(reply,'url',{value:rule.type==='opaque'?'':url});
        defineProperty(reply,'type',{value:rule.type||'basic'});
        if(rule.type==='opaque') {defineProperty(reply,'status',{value:0});defineProperty(reply,'ok',{value:false});}
        return Promise.resolve(reply);
      });
    }
    if(requests.length) {
      const kind=XMLHttpRequest.prototype, asked=new WeakMap();
      wrap(kind,'open',(args,run,self)=>{
        try {
          const url=new URL(String(args[1]),document.baseURI).href, rule=wanted(requests,url,String(args[0]).toUpperCase());
          if(rule && args[2]!==false) asked.set(self,{url,rule}); else asked.delete(self);
        } catch {}
        return run();
      });
      wrap(kind,'send',(args,run,self)=>{
        const found=asked.get(self);
        if(!found) return run();
        const {url,rule:{body}}=found, as=self.responseType, value=as==='json'?body?parse(body):null:as && as!=='text'?null:body;
        const facts={readyState:4,status:200,statusText:'OK',responseURL:url,response:value,responseText:body,responseXML:null};
        setTimeout(()=>{
          for(const name in facts) defineProperty(self,name,{configurable:true,value:facts[name]});
          for(const name of ['readystatechange','load','loadend']) self.dispatchEvent(name==='readystatechange'?new Event(name):new ProgressEvent(name));
        },1);
      });
    }
    if(prunes.length) {
      // Everything a path leads to, as [owner, name].
      const find=(value,path,k=0,out=[])=>{
        if(!isObject(value) || out.length>2000) return out;
        const step=path[k], last=k===path.length-1;
        const names=step==='*'||step==='{}'?Object.keys(value):step==='[]'||step==='[-]'?Array.isArray(value)?Object.keys(value):[]:
          Object.hasOwn(value,step)?[step]:[];
        for(const name of names) if(last) out.push([value,name]);
          else if(step==='[-]') {if(find(value[name],path,k+1).length) out.push([value,name]);}
          else find(value[name],path,k+1,out);
        return out;
      };
      const pruned=value=>{
        try {
          if(isObject(value)) for(const {drop,needs} of prunes) if(needs.every(p=>find(value,p).length))
            for(const path of drop) for(const [owner,name] of find(value,path).reverse())
              if(Array.isArray(owner)) owner.splice(Number(name),1); else delete owner[name];
        } catch {}
        return value;
      };
      wrap(JSON,'parse',(args,run)=>pruned(run()));
      wrap(Response.prototype,'json',(args,run)=>run().then(pruned));
    }
  }
  return {site,page};
})();
if(typeof module!=='undefined') module.exports=PageFixes;
