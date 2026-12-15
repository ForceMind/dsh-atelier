const bulkEffortLevels=['minimal','low','medium','high','xhigh','max'];

export function canAddModelEfforts(row){
  return row?.effortEligible===true&&Array.isArray(row.efforts)&&row.efforts.length===0&&typeof row.id==='string'&&!!row.id;
}

export function modelEffortDraft(models,modelIds,efforts,fallback,provider){
  const ids=new Set(modelIds);
  if(!ids.size)return {issue:'models'};
  const rows=models.filter(row=>ids.has(row.id));
  if(ids.size!==modelIds.length||rows.length!==ids.size||new Set(rows.map(row=>row.id)).size!==ids.size||!rows.every(canAddModelEfforts))return {issue:'stale'};
  const keys=Object.keys(efforts);
  if(!keys.length)return {issue:'levels'};
  for(const key of keys){
    const value=efforts[key];
    if(!bulkEffortLevels.includes(key)||typeof value!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(value)||/^(off|none|false|null|disabled|disable|0)$/i.test(value))return {issue:'mapping'};
  }
  if([provider,...modelIds].some(value=>/google|gemini|vertex/i.test(value))&&keys.some(key=>key==='max'||efforts[key]!==key))return {issue:'gemini'};
  if(fallback&&!keys.includes(fallback))return {issue:'fallback'};
  return {modelIds:rows.map(row=>row.id),efforts:{...efforts}};
}

// Never confirm a broader selection or a different wire mapping than the user reviewed.
export function modelEffortPreviewMatches(result,draft){
  if(draft.issue||!Array.isArray(result?.rows)||result.rows.length!==draft.modelIds.length)return false;
  const ids=new Set(draft.modelIds),entries=Object.entries(draft.efforts);
  return result.rows.every(row=>{
    const before=row?.before?.efforts,after=row?.after?.efforts;
    return ids.delete(row?.id)&&Array.isArray(before)&&!before.length&&after&&typeof after==='object'&&!Array.isArray(after)&&
      Object.keys(after).length===entries.length&&entries.every(([key,value])=>after[key]===value);
  });
}

export function modelReviewCurrent(review,provider,mode,sequence,now){
  return !!review&&review.provider===provider&&review.mode===mode&&review.sequence===sequence&&
    typeof review.previewId==='string'&&!!review.previewId&&now<review.expires;
}

export function modelRequestCurrent(source,generation,sequence,current){
  return !!generation&&sequence===current&&generation===source.getSnapshot();
}

export function modelPanelFocus(outcome,reviewFocused,focusElsewhere){
  if(outcome==='expired')return reviewFocused?'preview':null;
  if(focusElsewhere)return null;
  return outcome==='review'?'review':outcome==='result'?'result':null;
}

export function installModelSettings(ctx,React,call){
  const h=React.createElement;
  const source=ctx.connection.generation,subscribe=listener=>source.subscribe(listener),snapshot=()=>source.getSnapshot();
  function Manager({fixedProvider}){
    const generation=React.useSyncExternalStore(subscribe,snapshot);
    React.useSyncExternalStore(listener=>ctx.locale.subscribe(listener),()=>ctx.locale.getSnapshot());
    const zh=ctx.locale.getSnapshot().active.startsWith('zh'),text=(cn,en)=>zh?cn:en;
    const [providers,setProviders]=React.useState([]),[provider,setProvider]=React.useState(fixedProvider??''),[models,setModels]=React.useState([]);
    const [error,setError]=React.useState(''),[busy,setBusy]=React.useState(false),[preview,setPreview]=React.useState(null),[saved,setSaved]=React.useState(false);
    const [context,setContext]=React.useState(''),[output,setOutput]=React.useState(''),[channelReasoning,setChannelReasoning]=React.useState(null);
    const [mode,setMode]=React.useState('model'),[selected,setSelected]=React.useState([]),[efforts,setEfforts]=React.useState({});
    const request=React.useRef(0),bulk=mode==='effort';
    const reviewTitle=React.useRef(null),previewButton=React.useRef(null);
    const reviewBox=React.useRef(null),resultBox=React.useRef(null),focusPending=React.useRef(false);
    const saving=React.useRef(false),[uncertain,setUncertain]=React.useState(false);
    React.useLayoutEffect(()=>{
      if(busy||!focusPending.current)return;
      focusPending.current=false;
      const target=preview?reviewTitle.current:resultBox.current,doc=target?.ownerDocument;
      if(target&&modelPanelFocus(preview?'review':'result',false,doc.activeElement!==doc.body&&doc.activeElement!==previewButton.current))target.focus();
    },[busy,preview,error,saved,uncertain]);
    function cancelReview(){invalidate();previewButton.current?.focus();}
    const draft=modelEffortDraft(models,selected,efforts,channelReasoning,provider);
    const expired=text('预览已失效，请重新预览。','Preview expired. Preview again.');
    const mismatch=text('返回内容与当前渠道或选择不符，请刷新列表。','Response does not match the provider or selection. Refresh the list.');
    function invalidate(){request.current++;setPreview(null);setSaved(false);setError('');}
    function resetDraft(){setSelected([]);setEfforts({});setContext('');setOutput('');}
    async function run(action,input,accept){
      if(!generation||generation!==snapshot())return;
      invalidate();const sequence=request.current;
      const current=()=>modelRequestCurrent(source,generation,sequence,request.current);
      saving.current=action.endsWith('-apply');focusPending.current=action!=='models';
      setBusy(true);
      try{
        const result=await call(action,input);
        if(!current())return;
        if(result.provider!==undefined&&result.provider!==(input.provider??provider))throw new Error(mismatch);
        accept(result,sequence);
      }catch(err){if(current()){
        if(saving.current){setUncertain(true);setModels([]);resetDraft();}
        setError(err?.message||String(err));
      }}finally{if(current()){saving.current=false;setBusy(false);}}
    }
    function load(id){
      setProvider(id);resetDraft();setModels([]);setChannelReasoning(null);
      if(!id){invalidate();setBusy(false);return;}
      return run('models',{provider:id},result=>{
        if(result.provider!==id||!Array.isArray(result.models))throw new Error(mismatch);
        setModels(result.models);setChannelReasoning(result.channelReasoning??null);setUncertain(false);
      });
    }
    React.useLayoutEffect(()=>{
      const interrupted=saving.current;
      saving.current=false;
      if(interrupted)setUncertain(true);
      if(!generation||interrupted||uncertain){
        invalidate();setModels([]);resetDraft();setChannelReasoning(null);setBusy(!generation);
      }else if(fixedProvider)load(fixedProvider);
      else run('models',{},result=>setProviders(result.providers));
      return ()=>{request.current++;};
    },[fixedProvider,generation]);
    function expireReview(){
      const box=reviewBox.current;
      if(modelPanelFocus('expired',box?.contains(box.ownerDocument.activeElement)))previewButton.current?.focus();
      invalidate();setError(expired);
    }
    React.useEffect(()=>{
      if(!preview)return;
      const timer=setTimeout(()=>{
        if(request.current===preview.sequence)expireReview();
      },Math.max(0,preview.expires-Date.now()));
      return ()=>clearTimeout(timer);
    },[preview,expired]);
    function prepare(){
      if(busy||uncertain||!provider||(bulk&&draft.issue))return;
      const changes={};
      if(context.trim())changes.contextWindow=Number(context);
      if(output.trim())changes.maxTokens=Number(output);
      const start=Date.now();
      return run(bulk?'effort-preview':'model-preview',bulk?{provider,...draft}:{provider,changes},(result,sequence)=>{
        const review={...result,mode,sequence,expires:start+1000*Math.min(300,result.expiresInSeconds)};
        if(!modelReviewCurrent(review,provider,mode,sequence,Date.now())||!Array.isArray(result.warnings)||!Array.isArray(result.rows)||
          !result.rows.length||(bulk&&!modelEffortPreviewMatches(result,draft)))throw new Error(mismatch);
        setPreview(review);
      });
    }
    function apply(){
      if(busy||uncertain||!preview||preview.sequence!==request.current)return;
      if(!modelReviewCurrent(preview,provider,mode,request.current,Date.now())){expireReview();return;}
      if(bulk&&!modelEffortPreviewMatches(preview,draft)){invalidate();setError(mismatch);return;}
      const {previewId}=preview;
      return run(bulk?'effort-apply':'model-apply',bulk?{provider,previewId}:{previewId},result=>{
        if(result.verified!==true||!Array.isArray(result.models))throw new Error(text('未核验保存结果，请刷新列表。','Save could not be verified. Refresh the list.'));
        setModels(result.models);resetDraft();setSaved(true);
      });
    }
    function edit(set,value){if(!busy){invalidate();set(value);}}
    function toggleEffort(key,checked){
      const next={...efforts};if(checked)next[key]=key;else delete next[key];edit(setEfforts,next);
    }
    const number=value=>typeof value==='number'?value.toLocaleString():'—';
    const button=(label,onClick,disabled=false,props={})=>h('button',{type:'button',disabled:busy||disabled,onClick,...props},label);
    const table=(headers,rows)=>h('div',{className:'atelier-model-scroll'},h('table',null,
      h('thead',null,h('tr',null,headers.map(label=>h('th',{key:label,scope:'col'},label)))),h('tbody',null,rows)));
    const eligible=models.filter(canAddModelEfforts),modelLabel=text('模型 ID','Model ID');
    const modelTable=table([modelLabel,text('上下文','Context'),text('最大输出','Max output'),text('当前思考档位','Current efforts'),text('目录默认','Catalog default')],models.map(row=>{
      const available=canAddModelEfforts(row);
      return h('tr',{key:row.id},h('td',null,h('label',{className:'atelier-model-choice'},
        bulk&&h('input',{type:'checkbox',disabled:busy||!available,checked:available&&selected.includes(row.id),
          onChange:event=>edit(setSelected,event.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}),h('code',null,row.id)),
        bulk&&!available&&h('small',null,row.efforts?.length?text('已有档位，不覆盖','Existing levels preserved'):text('非用户层显式模型、已禁用或配置受保护','Not explicitly user-defined, disabled or protected'))),
        h('td',null,number(row.contextWindow)),h('td',null,number(row.maxTokens)),h('td',null,row.efforts?.join(' / ')||'—'),h('td',null,row.reasoningDefault??'—'));
    }));
    const hints={
      models:eligible.length?text('请勾选要补充档位的模型。','Select models to update.'):text('当前渠道没有可补充档位的模型。','No models in this provider are eligible.'),stale:mismatch,
      levels:text('请至少勾选一个思考档位。','Select at least one reasoning level.'),
      gemini:text('请取消 max 并将 API 值改为与档位同名。','Deselect max and use the level names as API values.'),
      mapping:text('API 值须为 1–32 位英文字母、数字、_ 或 -，以字母或数字开头，不能使用 off 等关闭值。','Use 1–32 letters, digits, _ or - starting with a letter or digit. Disable values such as off are not allowed.'),
      fallback:text(`所选档位必须包含渠道回退值 ${channelReasoning}。若为 off 则不能补充。`,`Include the channel fallback ${channelReasoning}. An off fallback cannot be filled.`)
    };
    const effortFields=()=>h(React.Fragment,null,
      h('p',null,text('手动勾选档位，右侧填写 API 值（默认同名）。Gemini 仅支持同名映射，不支持 max。不能添加 off。','Choose levels and edit their API values. Gemini requires the default names and excludes max. off is unavailable.')),
      h('div',{className:'atelier-model-fields'},bulkEffortLevels.map(key=>{
        const checked=Object.hasOwn(efforts,key);
        return h('div',{className:'atelier-model-actions',key},h('label',{className:'atelier-model-choice'},
          h('input',{type:'checkbox',checked,disabled:busy,onChange:event=>toggleEffort(key,event.target.checked)}),key),
          h('input',{type:'text','aria-label':`${key} ${text('API 值','API value')}`,value:checked?efforts[key]:key,disabled:busy||!checked,spellCheck:false,
            onChange:event=>edit(setEfforts,{...efforts,[key]:event.target.value})}));
      })),!busy&&!saved&&draft.issue&&h('p',{role:'status'},hints[draft.issue]),
      button(text(`预览补充 · ${selected.length} 个模型`,`Preview additions · ${selected.length} models`),prepare,!!draft.issue,{ref:previewButton}));
    const capacityField=(label,value,set)=>h('label',null,label,h('input',{type:'number',min:1,max:10000000,value,disabled:busy,onChange:event=>edit(set,event.target.value)}));
    const capacityFields=()=>h(React.Fragment,null,h('div',{className:'atelier-model-fields'},
      capacityField(text('统一上下文 tokens（留空不改）','Context tokens (blank keeps existing)'),context,setContext),
      capacityField(text('统一最大输出 tokens（留空不改）','Max output tokens (blank keeps existing)'),output,setOutput)),
      h('p',null,text('仅填写渠道真实支持的容量；改大数字不会提高模型能力。预览覆盖当前全部模型，并同时修改渠道默认值。新增模型如有自己的容量仍会优先使用自己的值。','Use capacities actually supported upstream. Larger numbers do not expand a model. Preview targets every current model plus provider defaults; future models with explicit limits still take precedence.')),
      button(text('预览覆盖全部模型','Preview all-model override'),prepare,!models.length||(!context.trim()&&!output.trim()),{ref:previewButton}));
    const review=()=>h('div',{className:'atelier-model-warning',ref:reviewBox},
      h('h4',{ref:reviewTitle,tabIndex:-1},`${text('待确认','Review')} · ${provider} · ${preview.rows.length} ${text('个模型','models')}`),
      preview.warnings.map((warning,i)=>h('p',{key:i},warning==='仅声明所选模型的推理档位，不改渠道默认值。请确认上游支持这些 API 映射；保存不会发送测试请求。'
        ?text(warning,'Only selected models receive levels. Provider defaults stay unchanged. Check API mappings with your provider; saving sends no test request.'):warning)),
      table(bulk?[modelLabel,text('原档位','Before'),text('新增档位 → API 值','Added levels → API values')]:[modelLabel,text('上下文 旧 → 新','Context old → new'),text('输出 旧 → 新','Output old → new')],
        preview.rows.map(({id,before,after})=>h('tr',{key:id},h('td',null,id),
          h('td',null,bulk?text('无','None'):`${number(before.contextWindow)} → ${number(after.contextWindow)}`),
          h('td',null,bulk?Object.entries(after.efforts).map(([key,value])=>`${key} → ${value}`).join(' / '):`${number(before.maxTokens)} → ${number(after.maxTokens)}`)))),
      h('div',{className:'atelier-model-actions'},button(bulk?text('确认补充思考档位','Confirm and add reasoning levels'):text('确认保存覆盖','Confirm and save override'),apply),button(text('取消','Cancel'),cancelReview)));
    const title=text('渠道模型与批量设置','Provider models and bulk settings');
    return h('section',{className:'atelier atelier-model-manager','aria-label':title},h('style',null,`
.atelier-model-manager{margin-top:24px;padding-top:20px;border-top:1px solid var(--dsw-alias-border-l1);font-size:13px}.atelier-model-manager h3{margin:0 0 8px;font-size:15px}.atelier-model-manager p{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}.atelier-model-manager select,.atelier-model-manager input{box-sizing:border-box;font:inherit;min-width:0;width:100%;padding:7px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}.atelier-model-manager label{display:block;font-size:12px;margin-bottom:5px}.atelier-model-manager button{font:inherit;padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer}.atelier-model-manager button:disabled{opacity:.45;cursor:default}.atelier-model-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:12px;margin:16px 0}.atelier-model-scroll{max-width:100%;max-height:24rem;overflow:auto;margin:14px 0}.atelier-model-manager table{border-collapse:collapse;width:100%;font-size:12px;text-align:left}.atelier-model-manager th,.atelier-model-manager td{border-bottom:1px solid var(--dsw-alias-border-l1);padding:8px 10px;vertical-align:top;overflow-wrap:anywhere}.atelier-model-manager code{font-size:11px}.atelier-model-warning{padding:10px 12px;background:var(--dsw-alias-bg-layer-1);border-radius:6px;margin-top:12px}.atelier-model-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.atelier-model-manager [role=alert]{color:var(--dsw-alias-state-error-primary)}.atelier-model-manager input:focus-visible,.atelier-model-manager button:focus-visible,.atelier-model-manager select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.atelier-model-manager button[aria-pressed=true]{border-color:var(--dsw-alias-brand-primary);font-weight:600}.atelier-model-manager label.atelier-model-choice{display:flex;align-items:center;gap:6px;margin:0}.atelier-model-manager input[type=checkbox]{width:auto;padding:0;margin:0;flex:none}.atelier-model-fields input[type=text]{flex:1}.atelier-model-fields input:disabled,.atelier-model-manager small{color:var(--dsw-alias-label-secondary)}.atelier-model-manager small{display:block;margin-top:4px;font-size:11px}
`),h('h3',null,title),
      !fixedProvider&&h('label',null,text('渠道','Provider'),h('select',{value:provider,disabled:busy,onChange:event=>load(event.target.value)},h('option',{value:''},text('选择一个渠道','Choose provider')),providers.map(row=>h('option',{key:row.id,value:row.id},`${row.name} · ${row.id}`)))),
      provider&&h(React.Fragment,null,h('div',{className:'atelier-model-actions'},h('strong',null,`${text('模型','Models')} · ${models.length}`),button(text('刷新列表','Refresh'),()=>load(provider)),
        button(text('批量设置容量','Set capacities'),()=>bulk&&edit(setMode,'model'),false,{'aria-pressed':!bulk}),
        button(text('补充思考档位','Add reasoning levels'),()=>!bulk&&edit(setMode,'effort'),false,{'aria-pressed':bulk})),
        bulk&&h('p',null,text('只补充所选空档位模型，不覆盖已有档位，也不会自动探测 API 能力。请先向渠道确认支持的参数，否则请求可能失败。','Only selected models without levels are updated. No existing levels are overwritten and no API capabilities are auto-detected. Confirm support with your provider to avoid failed requests.')),
        bulk&&h('div',{className:'atelier-model-actions'},button(text(`全选可补充模型 (${eligible.length})`,`Select all eligible (${eligible.length})`),()=>edit(setSelected,eligible.map(row=>row.id)),!eligible.length),button(text('清空选择','Clear selection'),()=>edit(setSelected,[]),!selected.length)),
        modelTable,h('p',null,`${text('渠道思考回退（只读）','Channel reasoning fallback (read-only)')}: ${channelReasoning??'—'}`),
        h('p',null,text('当前档位与目录默认来自宿主模型服务，不代表当前会话选择。显式请求档位可覆盖渠道回退。','Levels and catalog defaults come from the host model service, not the session selection. Explicit request efforts may override the channel fallback.')),
        bulk?effortFields():capacityFields(),preview&&review()),
      !generation?h('p',{role:'status'},text('连接中断，预览已失效。正在等待重连…','Disconnected. Previews expired. Waiting for reconnection…')):busy&&h('progress',{'aria-label':text('处理中…','Working…')}),
      (error||uncertain)&&h('div',{role:'alert',tabIndex:-1,ref:resultBox},error,uncertain&&h('p',null,text('保存结果尚未核验，请刷新列表核对后再操作。','Save outcome unknown. Refresh and check the list before continuing.'))),
      saved&&h('p',{role:'status',tabIndex:-1,ref:resultBox},bulk?text('已保存并核验所选模型的思考档位。','Saved and verified reasoning levels for the selected models.'):text('已保存并核验当前模型容量。','Saved and verified current model capacities.')));
  }
  return ctx.slots.inject('settings.models.provider-card',()=>{
    const previous=ctx.slots.entries('settings.models.provider-card').filter(entry=>entry.options.key==='llm-pi-ai').sort((a,b)=>(b.options.priority??0)-(a.options.priority??0))[0];
    function ProviderManager(props){return h(React.Fragment,null,props.renderSlot('atelier.models.previous-extra',props),props.configured?h(Manager,{key:props.provider.provider,fixedProvider:props.provider.provider}):null);}
    const disposers=[ctx.slots.register({name:'settings.models.provider-card',key:'llm-pi-ai',priority:-10,children:{'atelier.models.previous-extra':{kind:'list',scope:'root'}}},ProviderManager)];
    if(previous)disposers.push(ctx.slots.register({name:'atelier.models.previous-extra',id:'preserved-adapter-extra',...(previous.inject?{inject:previous.inject}:{}),...(previous.locale?{locale:previous.locale}:{}),...(previous.store?{store:previous.store}:{})},previous.component));
    return ()=>{for(const dispose of disposers.reverse())dispose();};
  });
}
