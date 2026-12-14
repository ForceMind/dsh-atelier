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

export async function commitEffort(directory,expected,id,locked){
  const live=effortView(directory.store.getSnapshot());
  if(locked||live.state!=='ready'||expected!==live.key||id===live.currentId||!live.levels.some(x=>x.id===id))return false;
  const result=await directory.select({provider:live.provider,model:live.model,reasoningEffort:id});
  if(!result?.ok)throw Error(result?.error?.message||'');
  return true;
}

export function installNativeEffort(ctx,React){
  const h=React.createElement,key='atelier-native-effort';
  const useLanguage=()=>React.useSyncExternalStore(cb=>ctx.locale.subscribe(cb),()=>ctx.locale.getSnapshot().active).startsWith('zh');
  const title=zh=>zh?'飞船 · 思考强度':'Reasoning · Flight';
  const css=`.atelier-effort-row,.atelier-flight button{background:transparent;color:var(--dsw-alias-label-primary);border:0;border-radius:6px;width:100%;font:inherit;cursor:pointer;padding:7px 10px}
  .atelier-effort-row{display:flex;justify-content:space-between;align-items:center}.atelier-effort-row:hover,.atelier-flight button:hover{background:var(--dsw-alias-bg-layer-2)}
  .atelier-flight{display:grid;gap:8px;padding:10px;color:var(--dsw-alias-label-primary);font-size:13px;overflow-wrap:anywhere;min-width:0}.atelier-flight small{color:var(--dsw-alias-label-secondary);line-height:1.45}
  .atelier-flight .af-effort-slider{position:relative;margin:12px 26px;isolation:isolate}.atelier-flight .af-effort-track{position:absolute;overflow:hidden}.atelier-flight .af-effort-knob{position:absolute;top:50%;pointer-events:none;scale:.65;transform-origin:0 0}.atelier-flight .af-effort-input{position:absolute;opacity:0;margin:0;z-index:2}
  .atelier-flight button{background:var(--dsw-alias-bg-layer-2)}.atelier-flight button:disabled{opacity:.55;cursor:default}.atelier-flight [role=status]{line-height:1.4}`;
  function Entry(p){
    const label=title(useLanguage());
    return h(React.Fragment,null,h('style',null,css),h('button',{type:'button',className:'atelier-effort-row',role:'menuitem','data-model-menu-pane':key,disabled:p.locked,onClick:()=>p.openPane({key,title:label})},label,h('span',{'aria-hidden':true},'›')));
  }
  function Pane(p){
    const zh=useLanguage();let directory,child;
    try{directory=ctx.modelDirectories.directoryFor(p.sessionId);child=ctx.sessions.subagentAddress(p.sessionId);}catch{directory=null;}
    if(!directory||child&&child.mode!=='continuable')return h('div',{role:'status'},zh?'当前会话暂不可切换模型':'Model selection unavailable for this session');
    return h(Flight,{...p,key:p.sessionId,directory,child:!!child,zh});
  }
  function Flight(p){
    const {directory:d,zh}=p,t=(cn,en)=>zh?cn:en;
    const subscribe=React.useCallback(fn=>d.store.subscribe(fn),[d]);
    const state=React.useSyncExternalStore(subscribe,()=>d.store.getSnapshot());
    const v=effortView(state),[draft,setDraft]=React.useState(null),[failed,setFailed]=React.useState(false);
    const mounted=React.useRef(false),writing=React.useRef(false);
    React.useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[d]);
    React.useEffect(()=>{if(d.store.getSnapshot().status==='idle')d.load().catch(()=>{if(mounted.current)setFailed(true);});},[d]);
    React.useLayoutEffect(()=>{setDraft(null);},[v.key,d]);
    const box=(...children)=>h('div',{className:'atelier-flight'},h('style',null,css),...children);
    if(v.state==='error'||failed)return box(h('span',{role:'status'},t('模型目录读取或选择失败','Directory or selection failed')),h('button',{autoFocus:true,type:'button',disabled:p.locked,onClick:async()=>{try{await d.load();if(mounted.current)setFailed(false);}catch{if(mounted.current)p.reportFailure(t('无法读取目录','Could not load models'));}}},t('重试','Retry')));
    if(v.state!=='ready')return box(h('span',{role:'status'},v.state==='busy'?t('正在同步…','Syncing…'):v.state==='missing'?t('请先选择可用模型','Select an available model first'):t('该模型没有可选思考档位','No selectable reasoning levels')),v.state==='empty'&&h('small',null,`${v.provider} / ${v.model} · `,v.deepseek?t('由适配器提供可用档位。','Levels come from the adapter.'):t('设置 → 模型 → 对应渠道 → 补充思考档位。不能批量修改时，编辑提供商并展开模型的「推理等级」。只声明上游支持的档位。','Settings → Models → provider → Add reasoning levels. For single edits, expand the model in the provider editor. Declare only supported levels.')));
    const label=id=>v.levels.find(x=>x.id===id)?.name||id||t('提供商默认','Provider default');
    const selected=draft?.key===v.key?draft.id:v.currentId;
    const idx=v.levels.findIndex(x=>x.id===selected),last=v.levels.length-1;
    const unknown=!v.levels.some(x=>x.id===v.currentId);
    const disabled=p.locked||idx<0||selected===v.currentId;
    const count=last+Number(unknown),position=count?(idx+Number(unknown))/count:0.5;
    async function apply(){
      if(disabled||writing.current||!mounted.current)return;
      writing.current=true;
      try{
        if(ctx.modelDirectories.directoryFor(p.sessionId)!==d)return;
        const ok=await commitEffort(d,v.key,selected,p.locked);
        if(mounted.current&&ok)p.dismiss();
      }catch(e){if(mounted.current)p.reportFailure(e.message||t('思考强度更新失败','Reasoning selection failed'));}
      finally{writing.current=false;}
    }
    const changed=idx>=0&&selected!==v.currentId;
    return box(h('strong',null,title(zh)),h('small',null,`${v.provider} / ${v.model}`),
      h('div',null,t('当前：','Current: '),label(v.currentId),!v.explicit&&v.defaultId?t('（目录默认）',' (catalog default)'):null),
      h('div',{className:'af-effort-slider','data-top':idx===last?'':undefined,style:{'--af-progress':`${position*100}%`}},
        h('div',{className:'af-effort-track'}),
        h('input',{type:'range',className:'af-effort-input',autoFocus:true,disabled:p.locked,min:unknown?-1:0,max:last,step:1,value:idx,'aria-label':title(zh),'aria-valuetext':label(selected),
          onChange:e=>setDraft({key:v.key,id:v.levels[Number(e.currentTarget.value)]?.id??v.currentId}),
          onKeyDown:e=>{if(e.nativeEvent.isComposing)return;if(e.key.startsWith('Arrow'))e.stopPropagation();if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)void apply();}}}),
        h('div',{className:'af-effort-knob','aria-hidden':true})),
      h('div',{role:'status'},changed?t('预览：','Preview: ')+label(selected):t('方向键调整，回车应用','Arrows to adjust · Enter to apply')),
      h('small',null,v.levels.map(x=>x.name||x.id).join(' · ')),
      h('small',null,p.child?t('仅更改此子会话的后续请求。','Future requests in this child session only.'):t('下次请求生效。DSH 也会尝试保存为新会话默认值。','Applies next request. DSH also tries to save this as the default for new sessions.')),
      h('button',{type:'button',disabled,onClick:apply},t('应用','Apply')));
  }
  ctx.slots.inject('conversation.input.model.options',()=>ctx.slots.register({name:'conversation.input.model.options',id:key,order:25},Entry));
  ctx.slots.inject('conversation.input.model.pane',()=>ctx.slots.register({name:'conversation.input.model.pane',key},Pane));
}
