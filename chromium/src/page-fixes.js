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
    // Everything needed from the browser is taken now, before the page can put
    // its own in its place. After that, nothing here uses a method, an iterator
    // or a property that the page could have changed: loops count, and what is
    // kept inherits from nothing.
    const {defineProperty,deleteProperty,getOwnPropertyDescriptor,getPrototypeOf,setPrototypeOf}=Reflect;
    const {String,Number,Object,Array,Error,ReferenceError,Promise,Response,Proxy,URL,Event,ProgressEvent,JSON}=window, later=window.setTimeout;
    const {keys,hasOwn}=Object, {isArray}=Array, {splice}=Array.prototype, {exec}=RegExp.prototype, {toUpperCase}=String.prototype, {parse}=JSON;
    const {resolve,reject}=Promise, {then}=Promise.prototype, {dispatchEvent}=EventTarget.prototype, {stopImmediatePropagation,preventDefault}=Event.prototype;
    const {get:recall,set:keep}=WeakMap.prototype, textOf=Function.prototype.toString, ObjectBase=Object.prototype, tag=Symbol.toStringTag;
    const isObject=v=>v!==null && typeof v==='object' || typeof v==='function';
    const list=()=>{const l=[];setPrototypeOf(l,null);return l;}, add=(l,v)=>{l[l.length]=v;};
    const bare=v=>{
      if(!isObject(v)) return v;
      const names=keys(v);
      setPrototypeOf(v,null);
      for(let i=0;i<names.length;i++) bare(v[names[i]]);
      return v;
    };
    bare(jobs);
    const define=(owner,name,about)=>{setPrototypeOf(about,null);return defineProperty(owner,name,about);};
    const aboutOf=(owner,name)=>{const about=getOwnPropertyDescriptor(owner,name);if(about) setPrototypeOf(about,null);return about;};
    // Reads a property the browser provides on its own objects, and nothing else.
    const reader=(type,name)=>{
      const get=window[type] && aboutOf(window[type].prototype,name)?.get;
      return get?v=>{try {return apply(get,v,[]);} catch {}}:v=>v[name];
    };
    const matches=(expression,text)=>apply(exec,expression,[text])!==null;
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
    // function, with the same name, length and errors. When a filter watches that
    // name already, it goes behind it, and both count.
    const wrap=(owner,name,work)=>{
      const held=apply(recall,places,[owner])?.[name], was=held?held.value:owner?.[name];
      if(typeof was!=='function') return;
      const about=aboutOf(owner,name);
      const value=new Proxy(was,{__proto__:null,apply:(target,self,args)=>work(args,()=>apply(target,self,args),self)});
      if(held) held.value=value;
      else define(owner,name,{configurable:true,enumerable:about?about.enumerable:true,writable:true,value});
    };
    // One of these that fails stops no other.
    const part=setup=>{try {setup();} catch {}};
    // Stops the script that is running. The error is ours, so it isn't reported.
    const word=Math.random().toString(36).slice(2,10), messageOf=reader('ErrorEvent','message');
    let listening=false;
    const stop=()=>{throw new ReferenceError(word);};
    const quiet=()=>{
      if(listening) return;
      listening=true;
      window.addEventListener('error',e=>{
        const message=messageOf(e);
        if(typeof message==='string' && at(message,word,0)>=0) {apply(stopImmediatePropagation,e,[]);apply(preventDefault,e,[]);}
      },true);
    };

    // ---------- Names on the page: a.b.c ----------
    // One watched place for each owner and name, whatever number of filters
    // look at it. An owner that isn't there yet is waited for.
    const places=new WeakMap(), again=list();
    let settled=false;
    const ownValue=(owner,name)=>{
      let holder=owner, about;
      while(holder && !(about=aboutOf(holder,name))) holder=getPrototypeOf(holder);
      return about;
    };
    // kept: a function declared in the page replaces what stands here, unless
    // this can't be replaced. Then the whole script that declares it stops.
    function place(owner,name,kept) {
      let mine=apply(recall,places,[owner]);
      if(!mine) apply(keep,places,[owner,mine={__proto__:null}]);
      if(mine[name]) return mine[name];
      const about=ownValue(owner,name), own=aboutOf(owner,name);
      if(own && !own.configurable) return;
      const it={__proto__:null,value:about && 'value' in about?about.value:undefined,fixed:undefined,reading:list(),writing:list(),changed:list()};
      const foreign=self=>self!==undefined && self!==null && self!==owner && self!==window && isObject(self);
      const there=define(owner,name,{configurable:!kept,enumerable:own?own.enumerable:owner!==ObjectBase,
        get() {
          for(let i=0;i<it.reading.length;i++) it.reading[i]();
          return about?.get?apply(about.get,this===undefined?owner:this,[]):it.fixed?it.fixed():it.value;
        },
        set(v) {
          for(let i=0;i<it.writing.length;i++) it.writing[i]();
          if(it.fixed) return;
          if(about?.set) {apply(about.set,this===undefined?owner:this,[v]);return;}
          // Set on an object that inherits from this one, it belongs there.
          if(foreign(this)) {define(this,name,{configurable:true,enumerable:true,writable:true,value:v});return;}
          it.value=v;
          for(let i=0;i<it.changed.length;i++) it.changed[i](v);
        }});
      if(!there) return;
      mine[name]=it;
      return it;
    }
    // Calls use(owner, name) for the last name, now or once its owner is there.
    function reach(owner,names,use,k=0) {
      const name=names[k];
      if(k===names.length-1) return use(owner,name);
      const next=v=>{if(isObject(v)) try {reach(v,names,use,k+1);} catch {}};
      // Another filter waits here already, for another name below it.
      const held=apply(recall,places,[owner])?.[name];
      if(held) {
        next(held.fixed?held.fixed():held.value);
        if(!settled) add(held.changed,next);
        return;
      }
      const about=ownValue(owner,name), value=about && ('value' in about?about.value:owner[name]);
      if(isObject(value)) next(value);
      // What the browser provides is never replaced.
      if(about?.get || isObject(value) && isNative(value)) return;
      const it=place(owner,name);
      if(it) add(it.changed,next);
    }
    const native=f=>matches(/\{\s*\[native code\]\s*\}\s*$/,text(f));
    const isNative=v=>{
      if(typeof v==='function') return native(v);
      if(isObject(v) && aboutOf(v,tag)) return true;
      const maker=isObject(v) && ownValue(v,'constructor')?.value;
      return typeof maker==='function' && maker!==Object && maker!==Array && native(maker);
    };
    // Runs check at every use of a name.
    const watch=(names,check)=>reach(window,names,(owner,name)=>{
      const it=place(owner,name);
      if(it) {add(it.reading,check);add(it.writing,check);}
    });

    const nothing=()=>{};
    const makers={v:v=>()=>v,o:()=>{const v={};return ()=>v;},a:()=>{const v=[];return ()=>v;},
      f:v=>{const f=v===undefined?function() {}:v?function() {return true;}:function() {return false;};return ()=>f;},
      p:()=>{const f=function() {return apply(resolve,Promise,[]);};return ()=>f;},r:()=>{const f=function() {return apply(reject,Promise,[]);};return ()=>f;}};
    const popupWindow=()=>{
      const place={href:'about:blank',assign:nothing,replace:nothing,reload:nothing};
      return {closed:false,opener:null,name:'',location:place,document:{write:nothing,writeln:nothing,open:nothing,close:nothing},
        close() {this.closed=true;},focus:nothing,blur:nothing,postMessage:nothing,moveTo:nothing,resizeTo:nothing,addEventListener:nothing,removeEventListener:nothing};
    };
    // Rules for the same browser function share one wrapper.
    const timers={setTimeout:list(),setInterval:list()}, speeds={setTimeout:list(),setInterval:list()}, listeners=list(), opens=list(), fetches=list(), requests=list(), prunes=list();
    const currentScript=reader('Document','currentScript'), sourceOf=reader('HTMLScriptElement','src'), contentOf=reader('Node','textContent');
    const baseOf=reader('Node','baseURI'), hrefOf=reader('URL','href'), addressOf=what=>hrefOf(new URL(String(what),baseOf(document)));
    const limited=!!aboutOf(Error,'stackTraceLimit'), stackOf=aboutOf(Error.prototype,'stack')?.get;

    const work={
      set(job) {
        const names=job[1], kind=job[2][0], value=job[2][1];
        const constant=makers[kind](value), root=ownValue(window,names[0]);
        if(names.length>1 && names[0]!=='document' && root && isNative('value' in root?root.value:root.get)) return;
        reach(window,names,(owner,name)=>{
          const about=ownValue(owner,name);
          // Handlers such as oncontextmenu are the browser's, and take a value.
          if(about?.set && isNative(about.set)) {
            owner[name]=null;
            const it=place(owner,name);
            if(it) it.fixed=constant;
            return;
          }
          if(about && names.length===1 && name!=='open' && isNative(about.value)) return;
          const it=place(owner,name);
          if(!it) return;
          it.fixed=constant;
          if(kind==='o' && isObject(it.value) && typeof it.value!=='function') it.fixed=()=>it.value;
        });
        add(again,()=>reach(window,names,(owner,name)=>{
          // A function declared in the page took the place.
          const about=aboutOf(owner,name);
          if(about && 'value' in about && apply(recall,places,[owner])?.[name]?.fixed) {
            if(about.configurable) define(owner,name,{configurable:true,enumerable:true,writable:true,value:constant()});
            else if(about.writable) owner[name]=constant();
          }
        }));
      },
      stopUse(job) {const how=job[1], names=job[2];
        quiet();
        reach(window,names,(owner,name)=>{
          const it=place(owner,name,!ownValue(owner,name));
          if(it) add(how==='read'?it.reading:it.writing,stop);
        });
      },
      stopScript(job) {const names=job[1], find=job[2];
        quiet();
        const own=currentScript(document), seen=new WeakMap();
        watch(names,()=>{
          const script=currentScript(document);
          if(!script || script===own || sourceOf(script)) return;
          let wanted=apply(recall,seen,[script]);
          if(wanted===undefined) apply(keep,seen,[script,wanted=!find || fits(contentOf(script),find)]);
          if(wanted) stop();
        });
      },
      stopCaller(job) {const names=job[1], find=job[2];
        quiet();
        watch(names,()=>{
          // The browser's own text, at its usual length, whatever the page set.
          const form=aboutOf(Error,'prepareStackTrace'), limit=aboutOf(Error,'stackTraceLimit'), short=limited && !(limit?.value>=10);
          if(form) define(Error,'prepareStackTrace',{value:undefined});
          if(short) define(Error,'stackTraceLimit',{configurable:true,enumerable:true,writable:true,value:10});
          const error=new Error(word), stack=String(stackOf?apply(stackOf,error,[]):error.stack);
          if(form) define(Error,'prepareStackTrace',form);
          if(short) if(limit) define(Error,'stackTraceLimit',limit); else deleteProperty(Error,'stackTraceLimit');
          // Without the first lines, which are this function's own.
          let callers='', count=0;
          for(let from=0, end;end!==-1;from=end+1) {
            end=at(stack,'\n',from);
            const line=cut(stack,from,end<0?stack.length:end);
            if(at(line,word,0)<0 && count++>1) callers+=(callers?'\n':'')+line;
          }
          if(fits(callers,find)) stop();
        });
      },
      stopTimer(job) {const which=job[1], find=job[2], ms=job[3];add(timers[which],{find,ms});},
      fastTimer(job) {const which=job[1], find=job[2], ms=job[3], rate=job[4];add(speeds[which],{find,ms,rate});},
      stopListener(job) {const types=job[1], find=job[2];add(listeners,{types,find});},
      stopWindow(job) {const find=job[1], stand=job[2];add(opens,{find,stand});},
      answer(job) {const kind=job[1], wanted=job[2], body=job[3], type=job[4];add(kind==='fetch'?fetches:requests,{wanted,body,type});},
      prune(job) {const drop=job[1], needs=job[2];add(prunes,{drop,needs});}
    };
    for(let i=0;i<jobs.length;i++) try {if(hasOwn(work,jobs[i][0])) work[jobs[i][0]](jobs[i]);} catch {}
    // Once the page's scripts have run, and at the end.
    if(again.length) document.addEventListener('readystatechange',()=>{settled=true;for(let i=0;i<again.length;i++) try {again[i]();} catch {}settled=false;},true);

    const slower=(which,args)=>{
      const time=args.length>1?args[1]:0, ms=Number(time)||0, code=text(args[0]), stopped=timers[which], fast=speeds[which];
      const delay=t=>!t || (t[0]===ms)!==t[1];
      for(let i=0;i<stopped.length;i++) if(args.length && (!stopped[i].find || fits(code,stopped[i].find)) && delay(stopped[i].ms)) {args[0]=function() {};return;}
      for(let i=0;i<fast.length;i++) if(fits(code,fast[i].find) && delay(fast[i].ms)) {if(args.length>1) args[1]=ms*fast[i].rate;return;}
    };
    const own=which=>{if(timers[which].length || speeds[which].length) part(()=>wrap(window,which,(args,run)=>{slower(which,args);return run();}));};
    own('setTimeout');own('setInterval');
    if(listeners.length) part(()=>wrap(EventTarget.prototype,'addEventListener',(args,run)=>{
      let code;
      const type=String(args[0]);
      for(let i=0;i<listeners.length;i++) {
        const {types,find}=listeners[i];
        let named=!types.length;
        for(let k=0;k<types.length;k++) if(types[k]===type) named=true;
        if(named && (!find || fits(code??=text(args[1]),find))) return;
      }
      return run();
    }));
    if(opens.length) part(()=>wrap(window,'open',(args,run)=>{
      let words='';
      for(let i=0;i<3 && i<args.length;i++) words+=(i?' ':'')+(args[i]===undefined?'':String(args[i]));
      for(let i=0;i<opens.length;i++) if(!opens[i].find || fits(words,opens[i].find)) return opens[i].stand?popupWindow():null;
      return run();
    }));
    const ruleFor=(rules,url,method,mode)=>{
      if(method==='GET' || method==='HEAD') for(let i=0;i<rules.length;i++) {
        const {wanted}=rules[i];
        if((!wanted.method || wanted.method===method) && (!wanted.mode || wanted.mode===mode) && (!wanted.url || fits(url,wanted.url))) return rules[i];
      }
    };
    if(fetches.length) part(()=>{
      const get=aboutOf(window.Request.prototype,'url').get, methodOf=reader('Request','method'), modeOf=reader('Request','mode');
      wrap(window,'fetch',(args,run)=>{
        const what=args[0], options=args.length>1?args[1]:undefined;
        let url, rule, request=false;
        // Only a request has the browser's address of one.
        if(isObject(what)) try {url=apply(get,what,[]);request=true;} catch {}
        try {
          url??=addressOf(what);
          rule=ruleFor(fetches,url,apply(toUpperCase,String(options?.method||request && methodOf(what)||'GET'),[]),options?.mode||request && modeOf(what)||'cors');
        } catch {}
        if(!rule) return run();
        const {body,type}=rule, opaque=type==='opaque';
        const reply=new Response(body,bare({status:200,statusText:'OK',headers:{'Content-Type':body?'application/json':'text/plain'}}));
        define(reply,'url',{value:opaque?'':url});
        define(reply,'type',{value:type||'basic'});
        if(opaque) {define(reply,'status',{value:0});define(reply,'ok',{value:false});}
        return apply(resolve,Promise,[reply]);
      });
    });
    if(requests.length) part(()=>{
      const kind=XMLHttpRequest.prototype, asked=new WeakMap(), formOf=reader('XMLHttpRequest','responseType');
      wrap(kind,'open',(args,run,self)=>{
        try {
          // A page may use one object for many requests. The answer to the last one goes.
          const before=apply(recall,asked,[self]);
          if(before?.given) for(let i=0;i<before.given.length;i++) deleteProperty(self,before.given[i]);
          apply(keep,asked,[self,null]);
          const url=addressOf(args[1]), rule=ruleFor(requests,url,apply(toUpperCase,String(args[0]),[]));
          if(rule && (args.length<3 || args[2]!==false)) apply(keep,asked,[self,{url,body:rule.body,given:null}]);
        } catch {}
        return run();
      });
      wrap(kind,'send',(args,run,self)=>{
        const found=isObject(self)?apply(recall,asked,[self]):null;
        if(!found) return run();
        const {url,body}=found, as=formOf(self), value=as==='json'?body?apply(parse,JSON,[body]):null:as && as!=='text'?null:body;
        const facts={readyState:4,status:200,statusText:'OK',responseURL:url,response:value,responseText:body,responseXML:null}, names=keys(facts);
        later(()=>{
          if(apply(recall,asked,[self])!==found) return;
          found.given=names;
          for(let i=0;i<names.length;i++) define(self,names[i],{configurable:true,value:facts[names[i]]});
          apply(dispatchEvent,self,[new Event('readystatechange')]);apply(dispatchEvent,self,[new ProgressEvent('load')]);apply(dispatchEvent,self,[new ProgressEvent('loadend')]);
        },1);
      });
    });
    if(prunes.length) part(()=>{
      // Everything a path leads to, as [owner, name].
      const find=(value,path,k=0,out=list())=>{
        if(!isObject(value) || out.length>2000) return out;
        const step=path[k], last=k===path.length-1;
        const names=step==='*'||step==='{}'?keys(value):step==='[]'||step==='[-]'?isArray(value)?keys(value):[]:
          hasOwn(value,step)?[step]:[];
        for(let i=0;i<names.length;i++) if(last) add(out,[value,names[i]]);
          else if(step==='[-]') {if(find(value[names[i]],path,k+1).length) add(out,[value,names[i]]);}
          else find(value[names[i]],path,k+1,out);
        return out;
      };
      const pruned=value=>{
        try {
          if(isObject(value)) for(let i=0;i<prunes.length;i++) {
            const {drop,needs}=prunes[i];
            let all=true;
            for(let k=0;k<needs.length && all;k++) all=find(value,needs[k]).length>0;
            for(let k=0;k<drop.length && all;k++) {
              const found=find(value,drop[k]);
              for(let n=found.length-1;n>=0;n--) {
                const owner=found[n][0], name=found[n][1];
                if(isArray(owner)) apply(splice,owner,[Number(name),1]); else delete owner[name];
              }
            }
          }
        } catch {}
        return value;
      };
      wrap(JSON,'parse',(args,run)=>pruned(run()));
      wrap(Response.prototype,'json',(args,run)=>apply(then,run(),[pruned]));
    });
  }
  return {site,page};
})();
if(typeof module!=='undefined') module.exports=PageFixes;
