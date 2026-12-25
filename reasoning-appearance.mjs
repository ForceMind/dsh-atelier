// Keep the legacy skin and reuse its artwork without requiring BRE at runtime.
export function installReasoningAppearance(ctx,React){
  const h=React.createElement;
  function Appearance(){const skin=`
body .bre-model-menu-host{width:min(320px,calc(100vw - 116px));padding:0!important;overflow:visible!important;background:transparent!important;border:0!important;box-shadow:none!important}
body .bre-slider-body{overflow:visible!important;margin:0!important;background:transparent!important}body .bre-slider-advanced{padding:0!important;overflow:visible!important;background:transparent!important}
body .bre-effort{height:44px;overflow:visible!important}
body .bre-model-row{background:var(--dsw-alias-bg-overlay);border-radius:0 0 8px 8px}
body .bre-model-row:hover{background:var(--dsw-alias-bg-layer-2)}
body .bre-effort-slider{height:44px;overflow:visible!important;border-radius:10px;filter:none!important;--atelier-engine:#69dfff}
body .bre-effort-slider .bre-effort-track{inset:8px 0;border-radius:8px;background:radial-gradient(ellipse at 80% 90%,#65338c99,transparent 60%),radial-gradient(ellipse at 22% 5%,#125c8b99,transparent 58%),linear-gradient(110deg,#040816,#101531 55%,#24123e)!important;box-shadow:inset 0 0 0 1px #99b6ff26,inset 0 0 18px #03051180,0 3px 12px #090b2326!important;animation:none!important}
body .bre-effort-slider .bre-effort-track::before{content:"";position:absolute;inset:-30px;background:radial-gradient(circle at 8% 25%,#e8f4ff 0 1px,transparent 1.4px),radial-gradient(circle at 37% 62%,#83caff 0 .8px,transparent 1.2px),radial-gradient(circle at 68% 18%,#fff 0 .7px,transparent 1.1px),radial-gradient(circle at 90% 72%,#dab5ff 0 1px,transparent 1.4px);background-size:83px 49px,109px 61px,57px 43px,137px 53px;opacity:.7;animation:atelier-star-drift 32s linear infinite}
body .bre-effort-slider .bre-effort-track::after{content:"";display:block;position:absolute;inset:0;background:linear-gradient(90deg,transparent,#8ac7ff15,transparent);opacity:.6}
body .bre-effort-slider .bre-effort-fx,body .bre-effort-slider .bre-effort-canvas,body .bre-effort-slider .bre-effort-flare{display:none!important}
body .bre-effort-slider .bre-effort-knob{width:96px;height:72px;left:var(--bre-progress);border:0!important;border-radius:0;background:none!important;box-shadow:none!important;filter:drop-shadow(0 0 4px #6ccfff80);transform:translate(-50%,-50%)!important;transition:left 150ms ease!important;animation:none!important;isolation:isolate}
body .bre-effort-slider .bre-effort-knob::after{content:"";position:absolute;inset:0;background-image:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2290%22%20height%3D%2264%22%20viewBox%3D%220%200%2090%2064%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22h%22%20x2%3D%220.3%22%20y2%3D%221%22%3E%3Cstop%20stop-color%3D%22%23fff%22%2F%3E%3Cstop%20offset%3D%22.42%22%20stop-color%3D%22%23cddfee%22%2F%3E%3Cstop%20offset%3D%22.62%22%20stop-color%3D%22%23728fae%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23e4f5ff%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22w%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20stop-color%3D%22%23c9dcec%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23385378%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22g%22%20x2%3D%220%22%20y2%3D%221%22%3E%3Cstop%20stop-color%3D%22%23b9faff%22%2F%3E%3Cstop%20offset%3D%22.45%22%20stop-color%3D%22%2342b7e8%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23123e78%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Cg%20stroke%3D%22%23233956%22%20stroke-width%3D%22.8%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M31%2026%2021%206%2032%209%2055%2028%2055%2036%2032%2055%2021%2058%2031%2038%22%20fill%3D%22url%28%23w%29%22%2F%3E%3Cpath%20d%3D%22m30%2023-16-8-5%201%206%2016-6%2016%205%201%2016-8%22%20fill%3D%22%237799bd%22%2F%3E%3Cpath%20d%3D%22M18%2026Q45%2017%2070%2025L85%2032%2070%2039Q45%2047%2018%2038L23%2032Z%22%20fill%3D%22url%28%23h%29%22%2F%3E%3Cpath%20d%3D%22m49%2026%2014-1%209%207-9%206-14-1%204-5Z%22%20fill%3D%22url%28%23g%29%22%2F%3E%3Cpath%20d%3D%22m25%2029%2019-3m-19%209%2019%203M70%2027l9%205-9%205%22%20fill%3D%22none%22%20stroke%3D%22%23f6fbff%22%20stroke-width%3D%221%22%2F%3E%3Cpath%20d%3D%22m21%206%206%2015m-6%2037%206-15%22%20stroke%3D%22%2392d5ff%22%20stroke-width%3D%221.5%22%2F%3E%3Cpath%20d%3D%22m17%2026-4%206%204%206%22%20fill%3D%22none%22%20stroke%3D%22%2346ddff%22%20stroke-width%3D%223%22%2F%3E%3Cpath%20d%3D%22M33%2017%2042%2024M33%2047l9-7%22%20stroke%3D%22%23375575%22%2F%3E%3Ccircle%20cx%3D%2239%22%20cy%3D%2232%22%20r%3D%221.3%22%20fill%3D%22%23e0fcff%22%20stroke%3D%22none%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E");background-repeat:no-repeat;background-position:center;background-size:contain;animation:atelier-ship-hover 3s ease-in-out infinite}
body .bre-effort-slider .bre-effort-knob::before{content:"";position:absolute;right:82%;top:42%;height:16%;width:calc(20px + var(--bre-progress) * .9);max-width:64px;border-radius:80% 8% 8% 80%;background:linear-gradient(90deg,transparent,#7055ff70 28%,var(--atelier-engine) 75%,#fff 99%);filter:blur(.5px);transform-origin:right center;animation:atelier-engine 1.2s ease-in-out infinite;z-index:-1}
body .bre-effort-slider[data-top]{--atelier-engine:#e5b0ff}
body .bre-effort-slider[data-top] .bre-effort-knob{filter:drop-shadow(0 0 7px #bb84ff)}
body .bre-effort-slider[data-top] .bre-effort-knob::after{filter:drop-shadow(0 0 3px #d2a8ff) brightness(1.12)}
body .bre-effort-slider .bre-effort-input{inset:-12px 0;width:100%;height:68px;cursor:grab;touch-action:pan-y}
body .bre-effort-slider .bre-effort-input:active{cursor:grabbing}
body .bre-effort-slider:has(.bre-effort-input:focus-visible){outline:2px solid var(--dsw-alias-brand-primary);outline-offset:3px}
body .bre-effort-slider .bre-effort-input:focus-visible+.bre-effort-knob{outline:none}
body .bre-effort.is-dragging .bre-effort-knob{transition:none!important}
body .bre-effort.is-dragging .bre-effort-knob::before{filter:blur(.7px) brightness(1.5);animation:atelier-engine .35s ease-in-out infinite}
body .bre-model-row{min-height:38px;padding:0 14px}
body .bre-model-row-name{font-size:12px}
body .bre-model-row-effort{font-size:11px;color:var(--dsw-alias-label-primary)}
@keyframes atelier-star-drift{to{transform:translateX(-40px)}}
@keyframes atelier-ship-hover{0%,100%{transform:translateY(-.8px)}50%{transform:translateY(.8px)}}
@keyframes atelier-engine{0%,100%{opacity:.7;transform:scaleX(.85)}50%{opacity:1;transform:scaleX(1)}}
@media(prefers-reduced-motion:reduce){body .bre-effort-slider .bre-effort-track::before,body .bre-effort-slider .bre-effort-knob::before,body .bre-effort-slider .bre-effort-knob::after{animation:none!important}body .bre-effort-slider .bre-effort-knob{transition:none!important}}
@media(forced-colors:active){body .bre-effort-slider .bre-effort-track{background:Canvas!important;outline:1px solid CanvasText}body .bre-effort-slider .bre-effort-knob::after{background:CanvasText}body .bre-effort-slider .bre-effort-knob::before{display:none}}
`;
    return h('style',{'data-atelier-reasoning-style':'deep-space-v2'},skin+skin.replaceAll('body .bre-', '.atelier-flight .af-').replaceAll('.bre-', '.af-').replaceAll('--bre-progress','--af-progress').replaceAll('atelier-engine','atelier-native-engine').replaceAll('atelier-star-drift','atelier-native-drift').replaceAll('atelier-ship-hover','atelier-native-hover'));
  }
  return ctx.slots.inject('shell.overlay',()=>ctx.slots.register({name:'shell.overlay',id:'atelier-reasoning-appearance',order:92},Appearance));
}

export function effortView(snapshot){
  const {current,status,routable,pending,groups}=snapshot??{};
  if(status==='error')return {state:'error'};
  if(status!=='ready'||pending)return {state:'busy'};
  if(routable!==true||!current)return {state:'missing'};
  const {provider,model,reasoningEffort}=current;
  const group=groups?.find(g=>g.id===provider);
  const row=group?.models?.find(m=>m.id===model);
  if(!row)return {state:'missing'};
  const deepseek=['deepseek-account','deepseek-official'].includes(provider);
  const meta=row.reasoning;
  const levels=(Array.isArray(meta?.efforts)?meta.efforts:[]).filter(x=>typeof x?.id==='string'&&x.id.trim()&&(!deepseek||x.id!=='off'||meta.defaultEffort==='off'));
  if(!levels.length||new Set(levels.map(x=>x.id)).size!==levels.length)return {state:'empty',provider,model,deepseek};
  const currentId=reasoningEffort??meta.defaultEffort;
  return {state:'ready',provider,model,levels,currentId,explicit:reasoningEffort!=null,defaultId:meta.defaultEffort,
    key:JSON.stringify([provider,model,reasoningEffort,meta.defaultEffort,levels.map(x=>x.id)])};
}

// Keep the last confirmed choice on this client, never infer it from a catalog
// default. A pair of IDs is a tuple, not a potentially ambiguous joined string.
export function flightMemory(storage){
  const key='atelier.flight.v1';
  const valid=x=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\x00-\x1f]/.test(x);
  function rows(){
    const raw=storage.getItem(key);
    if(raw===null)return [];
    if(typeof raw!=='string'||raw.length>500000)throw Error('Invalid flight data');
    const data=JSON.parse(raw);
    if(!Array.isArray(data)||!data.every(row=>Array.isArray(row)&&row.length===3&&row.every(valid)))throw Error('Invalid flight data');
    return data.slice(-100);
  }
  const same=([a,b],v)=>a===v.provider&&b===v.model;
  return {
    read(v){try{return rows().findLast(row=>same(row,v))?.[2]??null;}catch{return undefined;}},
    update(v,id){
      try{
        if(!valid(v.provider)||!valid(v.model))return false;
        const data=rows().filter(row=>!same(row,v));
        if(id!==null){
          if(!valid(id)||v.state!=='ready'||!v.explicit||id!==v.currentId||!v.levels.some(x=>x.id===id))return false;
          data.push([v.provider,v.model,id]);
        }
        if(data.length)storage.setItem(key,JSON.stringify(data.slice(-100)));else storage.removeItem(key);
        return this.read(v)===id;
      }catch{return false;}
    },
    clear(){try{storage.removeItem(key);return storage.getItem(key)===null;}catch{return false;}}
  };
}

export async function commitEffort(directory,expected,id,locked,{signal,timeout=3500}={}){
  const live=effortView(directory.store.getSnapshot());
  if(signal?.aborted||locked||live.state!=='ready'||expected!==live.key||id===live.currentId||!live.levels.some(x=>x.id===id))return false;
  const result=await directory.select({provider:live.provider,model:live.model,reasoningEffort:id});
  if(signal?.aborted)return false;
  if(!result?.ok)throw Error(result?.error?.message||'');
  // Native select can resolve ok for a superseded generation. Wait only for
  // the matching explicit projection and never resubmit a timed-out change.
  return new Promise(resolve=>{
    let off,timer,done=false;
    const stop=()=>finish(false);
    function finish(ok){if(done)return;done=true;clearTimeout(timer);off?.();signal?.removeEventListener('abort',stop);resolve(ok);}
    function check(){
      const v=effortView(directory.store.getSnapshot());
      if(signal?.aborted||v.state!=='ready'||v.provider!==live.provider||v.model!==live.model||!v.levels.some(x=>x.id===id))return stop();
      if(v.explicit&&v.currentId===id)return finish(true);
      if(v.key!==expected)stop();
    }
    timer=setTimeout(stop,timeout);signal?.addEventListener('abort',stop,{once:true});
    off=directory.store.subscribe(check);if(done)off();else check();
  });
}

// Track native submissions, not arbitrary catalog changes. The dock outlives
// the menu; a confirmed target is checked again immediately before writing.
export function watchEffortCarry(directory,generation,allowed=()=>true){
  let attempt=null,queued=null,previous=null,stopped=false,operation;
  const sameRoute=(a,b)=>!!a&&!!b&&a.provider===b.provider&&a.model===b.model;
  const same=(a,b)=>sameRoute(a,b)&&(a.reasoningEffort??null)===(b.reasoningEffort??null);
  function permitted(){try{return allowed();}catch{return false;}}
  const invalidate=()=>{attempt=queued=previous=null;operation?.abort();};
  function observe(){
    const gen=generation.getSnapshot(),s=directory.store.getSnapshot();
    if(stopped||!gen||!permitted()){invalidate();return;}
    if(s.status==='selecting'&&s.pending){
      queued=null;
      if(operation||attempt&&same(s.pending,attempt.to))return;
      const from=s.current,to=s.pending,id=from?.reasoningEffort;
      const target=effortView({...s,status:'ready',pending:null,routable:true,current:to});
      attempt=previous?.gen===gen&&same(from,previous.selection)&&s.routable===true&&from.provider===to.provider&&!sameRoute(from,to)&&id&&id!=='off'&&id!==target.currentId&&target.levels?.some(level=>level.id===id)&&
        (to.reasoningEffort==null||to.reasoningEffort===target.defaultId)
        ?{from:{...from},to:{...to},id,gen,until:Date.now()+5000}:null;
      return;
    }
    const view=effortView(s);
    previous=view.state==='ready'?{gen,selection:{...s.current}}:null;
    if(queued&&(queued.gen!==gen||view.key!==queued.key))queued=null;
    if(!attempt)return;
    if(s.status!=='ready'||s.pending||attempt.gen!==gen||Date.now()>attempt.until){attempt=null;return;}
    // rc.4 can clear pending before the saved selection reaches this store.
    if(same(s.current,attempt.from))return;
    const {to,id}=attempt;attempt=null;
    if(!same(s.current,to)||view.state!=='ready'||!view.levels.some(level=>level.id===id))return;
    const ticket=queued={key:view.key,gen};
    queueMicrotask(()=>{
      if(queued!==ticket)return;
      queued=null;
      if(stopped||generation.getSnapshot()!==gen||!permitted()||effortView(directory.store.getSnapshot()).key!==view.key)return;
      const controller=new AbortController();operation=controller;
      void commitEffort(directory,view.key,id,false,{signal:controller.signal}).catch(()=>false).finally(()=>{if(operation===controller)operation=null;});
    });
  }
  const offGeneration=generation.subscribe(invalidate),offStore=directory.store.subscribe(observe);
  observe();
  return()=>{stopped=true;invalidate();offStore();offGeneration();};
}

export function flightStop(x,left,width,n){
  if(![x,left,width].every(Number.isFinite)||width<=0||!Number.isInteger(n)||n<1)return -1;
  return Math.min(n-1,Math.max(0,Math.floor((x-left)/width*n)));
}
export function flightCenter(index,n){return index<0||index>=n?null:`${(index+.5)*100/n}%`;}
export function flightRelease(gesture,event,rect,key,n){
  if(!gesture||gesture.id!==event.pointerId||gesture.key!==key||!Number.isFinite(event.clientY)||event.clientY<rect.top-10||event.clientY>rect.bottom+10||event.clientX<rect.left-12||event.clientX>rect.left+rect.width+12)return -1;
  return flightStop(event.clientX,rect.left,rect.width,n);
}
// DSH 0.3.0-rc.2: use the original two buttons as two cells of ONE row.
// Neither button is removed, intercepted or cloned. If the host changes shape,
// keep its original layout rather than styling a neighbouring extension.
export function flightMenuCSS(){
  const model='button[role="menuitem"]:first-of-type';
  const effort='button[role="menuitem"]:not([data-model-menu-pane])';
  // CSS forbids nesting :has(). Check the root cells in independent conditions.
  const options='[data-slot="conversation.input.model.options"]';
  const root=`[data-model-menu][role="menu"]:has(>${model} [data-provider-id][data-model-id]):has(>${model} + ${effort} + ${options} .atelier-flight[data-ready])`;
  return `
  ${root}{display:grid;grid-template-columns:minmax(0,1fr) auto;width:min(320px,calc(100vw - 24px));min-width:0;padding:0;overflow:visible;background:transparent;border:0;box-shadow:none;isolation:isolate}
  ${root}>*{grid-column:1/-1;min-width:0;box-sizing:border-box}
  ${root}>div[aria-hidden="true"]:first-child{top:44px;border-radius:8px;box-shadow:var(--dsw-elevation-prominent)}
  ${root}>${options} .atelier-flight{grid-row:1;grid-column:1/-1;padding:0;z-index:1}
  ${root}>${model},${root}>${model} + ${effort}{grid-row:2;height:38px;min-width:0;padding:0 14px;font-size:12px;border-radius:0;background:var(--dsw-alias-bg-overlay);box-shadow:0 1px 0 var(--dsw-alias-border-l1)}
  ${root}>${model}{grid-column:1;padding-right:0;border-radius:8px 0 0 0}
  ${root}>${model} + ${effort}{grid-column:2;border-radius:0 8px 0 0;max-width:145px}
  ${root}>${model}>span:first-child,${root}>${model} + ${effort}>span:first-child{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
  ${root}>${model}>span:nth-child(2){text-align:left;color:inherit}
  ${root}>${model}>svg{display:none}
  ${root}>${model} + ${effort}>span:nth-child(2){color:var(--dsw-alias-state-business-primary);font-weight:500}
  ${root}>${options} button[data-model-menu-pane]{grid-column:1/-1;border-radius:0 0 8px 8px;padding-inline:14px}
  ${root}>${model}:is(:hover,:focus-visible),${root}>${model} + ${effort}:is(:hover,:focus-visible){background:var(--dsw-alias-bg-layer-2)}
  ${root}>button:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:-2px}
  @media(max-height:300px){${root}{overflow-y:auto}}`;
}
export function installNativeEffort(ctx,React){
  const h=React.createElement,key='atelier-native-effort';
  const memory=flightMemory({getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v),removeItem:k=>localStorage.removeItem(k)});
  const useLanguage=()=>React.useSyncExternalStore(cb=>ctx.locale.subscribe(cb),()=>ctx.locale.getSnapshot().active).startsWith('zh');
  const title=zh=>zh?'思考强度':'Reasoning effort';
  const css=`
  .atelier-flight{box-sizing:border-box;width:100%;min-width:0;padding:5px 12px 6px;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.4;overflow-wrap:anywhere}
  .atelier-flight button{border:0;background:transparent;color:inherit;padding:0;font:inherit;cursor:pointer;border-radius:6px}
  .atelier-flight button:hover{background:var(--dsw-alias-bg-layer-2)}.atelier-flight button:disabled{opacity:.55;cursor:default}.atelier-flight :focus-visible{outline:2px solid var(--dsw-alias-brand-primary)}
  .atelier-flight .af-effort-slider{position:relative;isolation:isolate;cursor:grab;touch-action:pan-y;user-select:none;outline-offset:2px;border-radius:8px;margin:4px 0 5px}.atelier-flight .af-effort-track{position:absolute;overflow:hidden;pointer-events:none}.atelier-flight .af-effort-knob{position:absolute;top:50%;pointer-events:none;transform-origin:0 0}.atelier-flight .af-effort-slider:active{cursor:grabbing}.atelier-flight .af-effort-slider:active .af-effort-knob{transition:none!important}
  .atelier-flight .af-stop{position:absolute;top:50%;width:3px;height:3px;background:#c9eaff;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 6px #91d9ff}
  .atelier-flight .af-memory{display:flex;align-items:center;justify-content:flex-end;gap:8px}.atelier-flight .af-memory button,.atelier-flight small{color:var(--dsw-alias-label-secondary);font-size:11px}.atelier-flight .af-memory button{padding:3px 5px}
  .atelier-flight button.af-effort-slider{display:block;width:100%;margin:0;direction:ltr;overflow:visible;background:transparent;cursor:grab}
  .atelier-flight .af-bubble{position:absolute;bottom:calc(100% + 6px);left:clamp(36px,var(--af-hover),100% - 36px);transform:translateX(-50%);padding:3px 9px;border-radius:9px;background:var(--dsw-alias-bg-overlay);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);font-size:12px;pointer-events:none;white-space:nowrap}
  .atelier-flight .af-memory{background:var(--dsw-alias-bg-overlay);padding:0 8px}
  @media(max-width:350px){.atelier-flight .af-effort-knob{scale:.75}}
  @media(forced-colors:active){.atelier-flight .af-stop{background:CanvasText}}
  ${flightMenuCSS()}`;
  function Carry(p){
    const available=p.useSession(s=>s?.openState==='open'&&!s.running&&!s.removed&&!s.subagent);
    React.useEffect(()=>{
      if(!available)return;
      try{
        if(ctx.sessions.subagentAddress(p.sessionId))return;
        const directory=ctx.modelDirectories.directoryFor(p.sessionId);
        return watchEffortCarry(directory,ctx.connection.generation,()=>ctx.modelDirectories.directoryFor(p.sessionId)===directory);
      }catch{return;}
    },[p.sessionId,available]);
    return null;
  }
  function Pane(p){
    const zh=useLanguage();let directory,child;
    try{directory=ctx.modelDirectories.directoryFor(p.sessionId);child=ctx.sessions.subagentAddress(p.sessionId);}catch{directory=null;}
    if(!directory||child&&child.mode!=='continuable')return null;
    return h(Flight,{...p,key:p.sessionId,directory,child:!!child,zh});
  }
  function Flight(p){
    const {directory:d,zh}=p,t=(cn,en)=>zh?cn:en;
    const subscribe=React.useCallback(fn=>d.store.subscribe(fn),[d]);
    const state=React.useSyncExternalStore(subscribe,()=>d.store.getSnapshot());
    const snapshotView=effortView(state),[draft,setDraft]=React.useState(null);
    const mounted=React.useRef(false),writing=React.useRef(null),slider=React.useRef(null),drag=React.useRef(null);
    const [working,setWorking]=React.useState(false),[notice,setNotice]=React.useState(''),[hover,setHover]=React.useState(-1);
    // Removing or disabling the focused button while the directory saves would
    // close the menu before we can verify the projection and record memory.
    const v=working&&snapshotView.state==='busy'&&writing.current?.origin?writing.current.origin:snapshotView;
    React.useLayoutEffect(()=>{
      mounted.current=true;
      function invalidate(){drag.current=null;writing.current?.abort();writing.current=null;setWorking(false);setDraft(null);setNotice('');}
      const off=ctx.connection.generation.subscribe(invalidate);
      return()=>{mounted.current=false;writing.current?.abort();writing.current=null;off();};
    },[d]);
    React.useEffect(()=>{setNotice('');},[d,v.provider,v.model]);
    React.useLayoutEffect(()=>{drag.current=null;setDraft(null);setHover(-1);},[v.key,d,p.locked]);
    const box=(...children)=>h('div',{className:'atelier-flight',role:'group','aria-label':title(zh),'data-ready':v.state==='ready'?'':undefined},h('style',null,css),...children);
    // The root menu owns directory loading and retry, including after reconnect.
    if(v.state==='error')return null;
    const remembered=v.provider?memory.read(v):null;
    if(v.state!=='ready')return v.state==='empty'&&!v.deepseek?box(h('small',null,t('无档位 · 可在设置 → 模型中核对','No levels · Check Settings → Models')),remembered&&h('button',{role:'menuitem',type:'button',disabled:p.locked||working,onClick:forget},t('清除旧记忆','Forget previous level')),notice):null;
    const label=id=>v.levels.find(x=>x.id===id)?.name||id||t('提供商默认','Provider default');
    const selected=draft?.key===v.key?draft.id:v.currentId;
    const idx=v.levels.findIndex(x=>x.id===selected),last=v.levels.length-1;
    const canRecall=remembered&&v.levels.some(x=>x.id===remembered);
    const locked=working||p.locked;
    function recall(){
      if(p.locked||working||!canRecall||memory.read(v)!==remembered)return;
      setDraft({key:v.key,id:remembered});setNotice('');slider.current?.focus();
    }
    function forget(){
      if(working||p.locked)return;
      const ok=remembered===undefined?memory.clear():memory.update(v,null);
      setDraft(null);setNotice(ok?t('已清除记忆，当前档位不变。','Memory cleared. Selection unchanged.'):t('本地存储不可用','Local storage unavailable'));slider.current?.focus();
    }
    async function apply(selected){
      if(locked||writing.current||!mounted.current||selected==null||selected===v.currentId)return;
      const generation=ctx.connection.generation.getSnapshot();if(!generation)return;
      const operation=new AbortController();operation.origin=v;writing.current=operation;setWorking(true);setNotice('');
      const current=()=>mounted.current&&!operation.signal.aborted&&writing.current===operation&&ctx.connection.generation.getSnapshot()===generation&&ctx.modelDirectories.directoryFor(p.sessionId)===d;
      try{
        if(!current())return;
        const ok=await commitEffort(d,v.key,selected,p.locked,{signal:operation.signal});
        if(!current())return;
        const applied=effortView(d.store.getSnapshot());
        if(applied.provider!==v.provider||applied.model!==v.model)return;
        if(!ok||!applied.explicit||applied.currentId!==selected){p.reportFailure(t('未确认新档位，请核对当前选择。','Selection not confirmed. Check the current level.'));return;}
        if(!memory.update(applied,selected)){p.reportFailure(t('档位已生效，但无法保存本地记忆。','Level applied, but local memory could not be saved.'));return;}
        p.dismiss();
      }catch(e){if(mounted.current&&!operation.signal.aborted)p.reportFailure(e.message||t('思考强度更新失败','Reasoning selection failed'));}
      finally{if(writing.current===operation){writing.current=null;setWorking(false);}}
    }
    const n=v.levels.length;
    const hint=p.child?t('仅更改此子会话','Child session only'):t('应用时也会尝试保存为新会话默认值','Applying also tries to save the new-session default');
    function preview(i){setDraft({key:v.key,id:v.levels[i]?.id??v.currentId});setNotice('');}
    function choose(i){if(locked||!v.levels[i])return;setDraft(null);void apply(v.levels[i].id);}
    function point(e){const rect=e.currentTarget.getBoundingClientRect();return flightStop(e.clientX,rect.left,rect.width,n);}
    function cancel(e){if(drag.current?.id===e.pointerId){drag.current=null;setDraft(null);setHover(-1);}}
    function keys(e){
      if(e.nativeEvent.isComposing||locked||e.altKey||e.ctrlKey||e.metaKey)return;
      const step={ArrowLeft:idx-1,ArrowRight:idx+1,Home:0,PageDown:0,End:last,PageUp:last};
      if(e.key==='Escape'){drag.current=null;setDraft(null);return;}
      if(e.key==='Tab'){setDraft(null);e.stopPropagation();return;}
      if(!Object.hasOwn(step,e.key)&&!['Enter','r','Delete'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();if(drag.current)return;
      setHover(-1);if(Object.hasOwn(step,e.key))preview(Math.max(0,Math.min(last,step[e.key])));
      else if(!e.repeat){if(e.key==='Enter')choose(idx);else if(e.key==='r')recall();else if(remembered)forget();}
    }
    const ship=h('span',{className:'af-effort-knob','aria-hidden':true});
    const bubble=drag.current?idx:hover>=0?hover:draft?idx:-1;
    return box(h('button',{ref:slider,className:'af-effort-slider',type:'button',role:'menuitem','aria-disabled':!!locked,'aria-busy':working,'aria-label':`${title(zh)} · ${label(selected)}`,'aria-description':hint,'data-top':idx===last?'':undefined,style:{'--af-progress':flightCenter(idx,n)},
        onKeyDown:keys,onBlur:()=>{if(!drag.current)setDraft(null);},onPointerDown:e=>{if(locked||!e.isPrimary||e.button!==0||drag.current)return;e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);drag.current={id:e.pointerId,key:v.key};setHover(-1);preview(point(e));},
        onPointerMove:e=>{if(drag.current?.id===e.pointerId)preview(point(e));else if(!drag.current&&e.pointerType==='mouse')setHover(point(e));},onPointerLeave:()=>setHover(-1),onPointerCancel:cancel,onLostPointerCapture:cancel,
        onPointerUp:e=>{if(drag.current?.id!==e.pointerId)return;const i=flightRelease(drag.current,e,e.currentTarget.getBoundingClientRect(),v.key,n);drag.current=null;if(i<0)setDraft(null);else choose(i);}},
        h('span',{className:'af-effort-track','aria-hidden':true},v.levels.map((x,i)=>h('span',{key:x.id,className:'af-stop',style:{left:flightCenter(i,n)}}))),idx>=0&&ship,
        v.levels[bubble]&&h('span',{className:'af-bubble',style:{'--af-hover':flightCenter(bubble,n)}},label(v.levels[bubble].id))),
      remembered!==null&&remembered!==v.currentId&&h('div',{className:'af-memory'},
        canRecall&&remembered!==v.currentId&&h('button',{type:'button',role:'menuitem',disabled:locked,onClick:recall},t('预览上次 · ','Preview last · ')+label(remembered)),
        h('button',{type:'button',role:'menuitem',disabled:locked,onKeyDown:e=>{if(e.key==='Tab')e.stopPropagation();},onClick:forget},remembered===undefined?t('重置本地记忆','Reset memory'):t('清除记忆','Forget'))),
      notice&&h('small',{role:'status'},notice));
  }
  ctx.slots.inject('conversation.input.model.options',()=>ctx.slots.register({name:'conversation.input.model.options',id:key,order:-25},Pane));
  ctx.slots.inject('conversation.composer.dock',()=>ctx.slots.register({name:'conversation.composer.dock',id:'atelier-native-effort-carry',order:-30},Carry));
}
