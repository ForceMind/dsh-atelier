// Mouse and keyboard Tab both accept only; native Send remains the sole submit path.
export function replyDraftInputEmpty(input){return !!input&&input.draft===''&&input.phase==='plain'&&!input.claim&&!input.queue?.length&&Array.isArray(input.attachmentIds)&&input.attachmentIds.length===0&&Array.isArray(input.occurrences)&&input.occurrences.length===0;}
export function replyDraftSessionReady(session){return !!session&&session.openState==='open'&&!session.running&&!session.removed&&!session.subagent&&Array.isArray(session.pendingSubmissions)&&session.pendingSubmissions.length===0;}
export function replyDraftReady(state){return !!state.sessionId&&!!state.sourceMessageId&&replyDraftInputEmpty(state.input)&&replyDraftSessionReady(state.session)&&state.editable&&!state.composing&&typeof state.actions?.captureInsertion==='function'&&typeof state.actions?.insertText==='function';}
export function replyDraftCanApply(before,after){return replyDraftReady(after)&&before.sessionId===after.sessionId&&before.sourceMessageId===after.sourceMessageId&&before.actions===after.actions&&before.editor===after.editor&&before.touch===after.touch&&before.epoch===after.epoch&&before.input.draftRev===after.input.draftRev&&before.input.attachmentIds===after.input.attachmentIds;}
const replyNoneReasons={
 echo:['已略过复述或空泛承诺','Skipped a restatement or deferred promise'],observation:['需要你实际观察后反馈','Waiting for your own observation'],
 'no-context':['可用上下文不足','Not enough context'],abstained:['模型未建议回复','No suggestion from the model'],
 invalid:['建议格式不符合要求','Invalid suggestion format'],filtered:['未通过建议检查','Suggestion filtered out'],
 duplicate:['已略过重复建议','Duplicate suggestion skipped'],disabled:['自动生成已关闭','Automatic suggestions are off'],
 unsafe:['涉及新授权，请自行决定','New authorization requires your decision'],stale:['已被更新的决定取代','Superseded by a newer decision'],
 unsupported:['建议缺少依据','Not enough evidence for a suggestion'],'in-progress':['任务正在执行，无需催促','Work is already in progress'],
};
const replyFailureMessages={
 auth:['认证失败，请检查渠道凭据','Authentication failed. Check provider credentials.'],
 forbidden:['访问被拒绝，请检查模型权限','Access denied. Check model permissions.'],
 limited:['请求受限，请检查额度或稍后手动重试','Rate limited. Check quota or retry manually later.'],
 server:['模型服务异常，请稍后手动重试','Provider error. Retry manually later.'],
 network:['无法连接模型服务，请检查网络或代理','Cannot reach the provider. Check the network or proxy.'],
 timeout:['草稿生成超时，请稍后手动重试','Draft timed out. Retry manually later.'],cancelled:['草稿生成已取消','Draft generation cancelled.'],
 model:['草稿模型不可用，请检查渠道或重新选择模型','Draft model unavailable. Check the provider or choose another model.'],
 low:['请改用支持 low 思考档位的草稿模型','Choose a draft model that supports low reasoning effort.'],
 output:['模型输出异常或不完整，草稿已丢弃','Invalid or incomplete model output. Draft discarded.'],
 changed:['会话内容已变化，草稿已丢弃','Conversation changed. Draft discarded.'],
 failed:['草稿生成失败，请检查模型设置后手动重试','Generation failed. Check model settings and retry manually.'],
};
export function replyDraftFailureKey(error){
 const message=typeof error==='string'?error:error?.message;
 if(typeof message!=='string')return 'failed';
 const key=message.match(/\[reply-draft:([a-z-]+)\]/)?.[1];
 if(key&&Object.hasOwn(replyFailureMessages,key))return key;
 if(/Invalid (reply draft|abstention) response/.test(message))return 'output';
 if(message.includes('already-attempted'))return 'already-attempted';
 if(message.includes('已变化'))return 'changed';
 return 'failed';
}
export async function generateReplyDraft({read,call,automatic=false,claim}){
 const before=read();if(!replyDraftReady(before))return null;
 const span=before.actions.captureInsertion();if(!span||span.start!==0||span.end!==0||span.draftRev!==before.input.draftRev)return null;
 // Spend the automatic attempt only at the RPC boundary, never on an idle wake-up.
 if(automatic&&claim&&!claim(before))return null;
 const result=await call('reply-draft',{sessionId:before.sessionId,sourceMessageId:before.sourceMessageId,automatic});
 if(!replyDraftCanApply(before,read()))return null;
 if(!result||result.sourceMessageId!==before.sourceMessageId||result.sent===true)throw Error('Invalid reply draft response');
 if(result.origin==='local'||result.intent==='visibility'){
  if(result.origin!=='local'||result.intent!=='visibility'||result.kind!=='candidate'||result.sent!==false||typeof result.offerId!=='string'||!result.offerId.trim()||typeof result.text!=='string'||! /^(?:(?:滑块|滑杆|按钮|图标|工具栏|侧边栏|菜单|输入框|开关)回来了。|The (?:slider|button|icon|toolbar|sidebar) is back\.)$/u.test(result.text))return {kind:'none',reason:'invalid'};
  return {before,span,result};
 }
 if(result.reasoningEffort!=='low')throw Error('Invalid reply draft response');
 if(result.kind==='none'){
  if(result.sent!==false||result.text!=null)throw Error('Invalid abstention response');
  return {kind:'none',reason:typeof result.reason==='string'&&Object.hasOwn(replyNoneReasons,result.reason)?result.reason:'none'};
 }
 // A manual or legacy text-only result is not an automatic, evidence-checked offer.
 if(automatic&&(result.kind!=='candidate'||result.sent!==false||typeof result.offerId!=='string'||!result.offerId.trim()||!['plan','accept','advance','remind','answer'].includes(result.intent)))return {kind:'none',reason:'invalid'};
 if(typeof result.text!=='string'||!result.text.trim())throw Error('Invalid reply draft response');
 return {before,span,result};
}
export function replyDraftStatus(last,state,t){
 if(state.sourceMessageId===undefined)return t('等待同步回复来源。若一直未同步，请重新打开会话。','Waiting for the reply source. Reopen the session if it does not sync.');
 if(!state.sourceMessageId)return t('等待助手完成文字回复。','Waiting for a completed assistant reply.');
 if(!last||last.sessionId!==state.sessionId||last.sourceMessageId!==state.sourceMessageId)return '';
 const label=last.automatic?t('最近自动生成：','Last automatic attempt: '):t('最近手动生成：','Last manual attempt: ');
  const messages={...replyNoneReasons,none:['没有可用建议','No suitable suggestion'],candidate:['已生成建议','Suggestion generated'],visibility:['本地短反馈，请在看到控件后使用','Local suggestion: use only if visible'],
  discarded:['输入或编辑器已变化，建议已丢弃','Input or editor changed; suggestion discarded'],
   preparing:['输入框尚未就绪，未发起请求','Editor not ready; no request sent'],
    'already-attempted':['已尝试，可手动重试','Already attempted; retry manually'],...replyFailureMessages};
 return label+t(...(Object.hasOwn(messages,last.key)?messages[last.key]:messages.none));
}
export function applyReplyDraftOutcome(result,automatic,showCandidate,showNoCandidate){
 if(!result)return;
 if(result.kind==='none'){if(!automatic)showNoCandidate(result.reason);return;}
 showCandidate(result);
}
// Restored candidates share their result identity. Consume synchronously before
// invoking the native edit, even when it reenters the UI or refuses the CAS.
const closedReplyOffers=new WeakSet();
function noteReplyFeedback(call,candidate,event){
 const {offerId,sourceMessageId}=candidate.result;
 if(typeof call!=='function'||typeof offerId!=='string'||!offerId||sourceMessageId!==candidate.before.sourceMessageId)return;
 try{Promise.resolve(call('reply-feedback',{sessionId:candidate.before.sessionId,sourceMessageId,offerId,event})).catch(()=>{});}catch{/* An optional observation cannot change a completed UI action. */}
}
export function acceptReplyDraft(candidate,state,call){
 if(!candidate?.result||closedReplyOffers.has(candidate.result)||!replyDraftCanApply(candidate.before,state))return false;
 closedReplyOffers.add(candidate.result);
 let inserted=false;
 try{inserted=candidate.before.actions.insertText(candidate.result.text,candidate.span)===true;}catch{/* The native editor can disappear. */}
 if(inserted)noteReplyFeedback(call,candidate,'inserted');
 return inserted;
}
export function dismissReplyDraft(candidate,state,call){
 if(!candidate?.result||closedReplyOffers.has(candidate.result)||!replyDraftCanApply(candidate.before,state))return false;
 closedReplyOffers.add(candidate.result);noteReplyFeedback(call,candidate,'dismissed');return true;
}
export function restoreReplyCandidate(candidate,state){
 if(!candidate||closedReplyOffers.has(candidate.result)||candidate.before.sessionId!==state.sessionId||candidate.before.sourceMessageId!==state.sourceMessageId||candidate.before.actions!==state.actions||candidate.before.editor!==state.editor||candidate.before.epoch!==state.epoch||!replyDraftReady(state))return null;
 const span=state.actions.captureInsertion();if(!span||span.start!==0||span.end!==0||span.draftRev!==state.input.draftRev)return null;
 return {...candidate,before:state,span};
}
export function replyDraftTab(event){return event.key==='Tab'&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.isComposing&&event.keyCode!==229&&!event.defaultPrevented&&!event.repeat;}
// Effect identity: ignore unrelated history, selection, settings and projection updates.
export function replyIdleDependencies(state,enabled,delaySeconds){
 return [enabled,state.sessionId,state.actions,state.sourceMessageId,state.input?.draftRev,state.editor,state.touch,delaySeconds];
}
export function scheduleReplyDraft({ready,auto,delaySeconds,sourceMessageId,attempted,run,set=setTimeout,clear=clearTimeout}){
 if(!ready||!auto||!sourceMessageId||attempted.has(sourceMessageId)||!Number.isInteger(delaySeconds)||delaySeconds<0||delaySeconds>60)return()=>{};
 let active=true;
 const claim=before=>{
  if(!active||before.sourceMessageId!==sourceMessageId||attempted.has(sourceMessageId))return false;
  attempted.add(sourceMessageId);return true;
 };
  // A Lexical selection can settle without another input-store update. Retry
  // only the local preflight (never a dispatched call), with a bounded delay.
  let retries=0;
  function wake(){
    if(!active||attempted.has(sourceMessageId))return;
    run(claim);
    if(active&&!attempted.has(sourceMessageId)&&retries<3)timer=set(wake,[120,350,900][retries++]);
  }
  let timer=set(wake,delaySeconds*1000);
 return()=>{active=false;clear(timer);};
}
export function observeReplyDraftEditor(editor,changed,{now=Date.now,Observer=globalThis.MutationObserver}={}){
 let touch=0,composing=false,until=0,active=true,timer;
 const notify=()=>{touch++;changed();};const start=()=>{composing=true;notify();};const end=()=>{composing=false;until=now()+10;notify();clearTimeout(timer);timer=setTimeout(()=>active&&changed(),11);};
 const edits=['beforeinput','input','paste','drop','cut'],capture={capture:true};editor.addEventListener('compositionstart',start,capture);editor.addEventListener('compositionend',end,capture);for(const type of edits)editor.addEventListener(type,notify,capture);
 const observer=Observer?new Observer(notify):null;observer?.observe(editor,{attributes:true,attributeFilter:['data-composer-composing','contenteditable']});
 return{read:()=>({editor,touch,editable:active&&editor.isConnected&&editor.isContentEditable,composing:composing||now()<until||editor.hasAttribute('data-composer-composing')}),dispose(){active=false;clearTimeout(timer);observer?.disconnect();editor.removeEventListener('compositionstart',start,capture);editor.removeEventListener('compositionend',end,capture);for(const type of edits)editor.removeEventListener(type,notify,capture);}};
}
// The slot and Lexical root have independent lifetimes. Watch only the owning card,
// never the document; a missing or replaced editor cannot accept a previous offer.
export function observeReplyComposer(card,changed,keys,Observer=globalThis.MutationObserver){
 let editor=null,watch=null,active=true;
 const detach=()=>{editor?.removeEventListener('keydown',keys);watch?.dispose();watch=null;};
 const sync=()=>{
  if(!active||editor&&card.contains(editor))return;
  const next=card.querySelector('[data-composer-input]');if(next===editor)return;
  detach();editor=next;
  if(editor){watch=observeReplyDraftEditor(editor,()=>changed(false),{Observer});editor.addEventListener('keydown',keys);}
  changed(true);
 };
 const observer=Observer?new Observer(sync):null;
 observer?.observe(card,{childList:true,subtree:true});sync();
 return {read:()=>watch?.read(),dispose(){active=false;observer?.disconnect();detach();}};
}
export function loadReplyOptions({call,success,failure,set=setTimeout,clear=clearTimeout}){
 let active=true,timer,attempt=0;
 const run=async()=>{try{const value=await call('reply-options',{});if(active)success(value);}catch(error){if(!active)return;failure(error);if(attempt<3)timer=set(run,[1000,3000,8000][attempt++]);}};
 run();return()=>{active=false;clear(timer);};
}
export function replySuggestionStyles(){return `.atelier-reply-settings{max-height:min(75vh,34rem);overflow-y:auto}.atelier-reply-style{min-width:0;margin:0;padding:6px;border:1px solid var(--dsw-alias-border-l2)}.atelier-reply-style ul{margin:4px 0;padding-inline-start:1.2em;overflow-wrap:anywhere}.atelier-reply-draft{position:relative;display:inline-flex;align-items:center;gap:4px;font:inherit;color:var(--dsw-alias-label-secondary)}.atelier-reply-draft button{font:inherit;color:inherit;background:transparent;border:0;border-radius:8px;padding:5px 8px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}.atelier-reply-draft button:hover{background:var(--dsw-alias-interactive-bg-hover)}.atelier-reply-draft button:disabled{opacity:.45;cursor:default}.atelier-reply-settings{position:absolute;bottom:calc(100% + 10px);left:0;width:min(310px,75vw);box-sizing:border-box;padding:14px;z-index:25;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-specific-input-major);box-shadow:var(--dsw-elevation-soft);display:grid;gap:14px;font-size:13px}.atelier-reply-settings header,.atelier-reply-settings footer{display:flex;justify-content:space-between;align-items:center}.atelier-reply-settings label{display:flex;align-items:center;gap:8px}.atelier-reply-settings .atelier-reply-model-label{display:grid;gap:6px}.atelier-reply-settings input[type=number]{width:64px}.atelier-reply-settings select{width:100%;min-width:0;padding:7px;border-radius:6px;font:inherit;color:inherit;background:var(--dsw-specific-input-major);border:1px solid var(--dsw-alias-border-l2)}.atelier-reply-settings small{line-height:1.5;color:var(--dsw-alias-label-tertiary)}[data-composer-card]:has([data-atelier-reply-candidate]) [data-composer-placeholder]{visibility:hidden}.atelier-reply-candidate{position:absolute;top:12px;left:14px;right:8px;box-sizing:border-box;pointer-events:none;color:var(--dsw-alias-label-secondary);font:inherit;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;max-height:var(--dsh-composer-text-max-height,260px);overflow:auto;z-index:2}.atelier-reply-candidate-text{min-width:0;white-space:pre-wrap}.atelier-candidate-tab-space{display:inline-block;width:50px;height:1px}.atelier-reply-candidate>.atelier-accept-suggestion{position:absolute;right:8px;bottom:0}.atelier-accept-suggestion{pointer-events:auto;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-secondary);padding:0 5px;font:inherit;font-size:11px;line-height:22px}.atelier-accept-suggestion:hover{background:var(--dsw-alias-interactive-bg-hover)}.atelier-accept-suggestion:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}.atelier-reply-error{max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}`;}
const styleIntentNames=Object.freeze({plan:['方案确认','Plan confirmation'],accept:['验收通过','Acceptance'],advance:['推进下一步','Next step'],remind:['补交遗漏','Missing deliverable'],answer:['已有决定','Prior decision']});
export async function requestReplyStyle(call,op){
 if(!['read','enable','disable','clear'].includes(op))throw Error('Invalid reply style action');
 const value=await call('reply-style',{op});
 if(typeof value?.enabled!=='boolean'||!Array.isArray(value.styles)||value.styles.length>5||value.styles.some(s=>!s||!Object.hasOwn(styleIntentNames,s.intent)||!['short','medium'].includes(s.brevity)||(s.opener!=null&&(typeof s.opener!=='string'||s.opener.length>64))))throw Error('Invalid reply style response');
 return {enabled:value.enabled,styles:value.enabled?value.styles.map(({intent,brevity,opener})=>({intent,brevity,...(opener?{opener}:{})})):[]};
}
export function installReplyDraft(ctx,React,call){
 const h=React.createElement,views=new Map();
 function ReplyStylePreferences({t,onChanged}){
  const [value,show]=React.useState(null),[busy,setBusy]=React.useState(false),[failed,setFailed]=React.useState(false);
  const request=React.useRef(null),alive=React.useRef(false);
  async function perform(op){
   if(!alive.current||request.current)return;
   const token={};request.current=token;setBusy(true);setFailed(false);
   try{const next=await requestReplyStyle(call,op);if(alive.current&&request.current===token){show(next);if(op!=='read')onChanged();}}
   catch{if(alive.current&&request.current===token){show(null);setFailed(true);}}
   finally{if(alive.current&&request.current===token){request.current=null;setBusy(false);}}
  }
  React.useEffect(()=>{alive.current=true;void perform('read');return()=>{alive.current=false;request.current=null;};},[]);
  return h('fieldset',{className:'atelier-reply-style'},h('legend',null,t('跨会话表达偏好','Cross-session writing style')),
   !value?h('small',{role:'status'},failed?t('无法读取表达偏好。','Writing preferences unavailable.'):t('正在读取…','Loading…')):h(React.Fragment,null,
    h('label',null,h('input',{type:'checkbox',checked:value.enabled,disabled:busy,onChange:e=>void perform(e.target.checked?'enable':'disable')}),t('学习简短表达偏好','Learn compact writing preferences')),
    h('small',null,t('独立保存并立即生效；关闭会停止学习并清除已存偏好。','Changes apply immediately. Turning this off stops learning and clears saved preferences.')),
    value.enabled&&(value.styles.length?h('ul',null,value.styles.map(({intent,brevity,opener})=>h('li',{key:intent},t(...styleIntentNames[intent]),' · ',brevity==='short'?t('简短','Short'):t('适中','Medium'),opener?' · '+t('起句：','Opener: ')+opener:''))):h('small',null,t('暂无已学习偏好。','No learned preferences yet.'))),
    value.enabled&&h('button',{type:'button',disabled:busy,onClick:()=>void perform('clear')},t('清空已学偏好（保持开启）','Clear learned preferences (keep enabled)'))),
   failed&&h('button',{type:'button',disabled:busy,onClick:()=>void perform('read')},t('重新读取','Retry')));
 }
 function channel(id){if(!views.has(id))views.set(id,{text:'',accept:null,listeners:new Set()});return views.get(id);}
 function publish(id,text,accept=null,visibility=false){const view=channel(id);if(view.text===text&&view.accept===accept&&view.visibility===visibility)return;view.text=text;view.accept=accept;view.visibility=visibility;for(const fn of view.listeners)fn();}
 function Candidate(props){
  const view=channel(props.sessionId),root=React.useRef(null),token=React.useId().replace(/[^a-zA-Z0-9_-]/g,''),[geometry,setGeometry]=React.useState(null),[height,setHeight]=React.useState(0);
  const accept=React.useSyncExternalStore(fn=>{view.listeners.add(fn);return()=>view.listeners.delete(fn);},()=>view.accept);
  const text=view.text,zh=ctx.locale.getSnapshot().active.startsWith('zh');
  const hint=view.visibility?(zh?'看到后再用 · Tab 只填入':'If visible · Tab to insert'):'';
  React.useLayoutEffect(()=>{
   if(!text||!root.current){setHeight(0);return;}
   const card=root.current.closest('[data-composer-card]'),editor=card?.querySelector('[data-composer-input]');if(!editor)return;
   const measure=()=>{const c=card.getBoundingClientRect(),e=editor.getBoundingClientRect(),style=getComputedStyle(editor);const next={left:e.left-c.left,top:e.top-c.top,width:e.width,font:style.font,lineHeight:style.lineHeight,letterSpacing:style.letterSpacing,padding:style.padding,wordBreak:style.wordBreak,overflowWrap:style.overflowWrap};setGeometry(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);};
   measure();const observer=new ResizeObserver(measure);observer.observe(editor);window.addEventListener('resize',measure);return()=>{observer.disconnect();window.removeEventListener('resize',measure);};
  },[text]);
  React.useLayoutEffect(()=>{if(!text||!root.current)return;const element=root.current;const measure=()=>setHeight(Math.ceil(element.getBoundingClientRect().height));measure();const observer=new ResizeObserver(measure);observer.observe(element);return()=>observer.disconnect();},[text,geometry]);
  return text?h('div',{ref:root,'data-atelier-reply-candidate':token,className:'atelier-reply-candidate','aria-live':'polite',style:geometry?{left:geometry.left,top:geometry.top,width:geometry.width,font:geometry.font,lineHeight:geometry.lineHeight,letterSpacing:geometry.letterSpacing,padding:geometry.padding,wordBreak:geometry.wordBreak,overflowWrap:geometry.overflowWrap}:undefined},
   h('style',null,`[data-composer-card]:has([data-atelier-reply-candidate="${token}"]) :is([data-input-scroll],[data-composer-input]){min-height:${height}px}`),
   h('div',{className:'atelier-reply-candidate-text'},text,hint&&h('small',{style:{marginInlineStart:'0.6em',color:'var(--dsw-alias-label-tertiary)'}},hint),h('span',{'aria-hidden':true,className:'atelier-candidate-tab-space'})),h('button',{type:'button',className:'atelier-accept-suggestion','data-atelier-accept-suggestion':'',onClick:()=>accept?.(),'aria-label':hint||(zh?'采纳建议到输入框':'Insert suggestion'),title:hint||(zh?'点击或按Tab采纳，不发送':'Click or Tab to insert, not send')},'Tab ↹')):null;
 }
 function ReplyDraft(props){
  React.useSyncExternalStore(fn=>ctx.locale.subscribe(fn),()=>ctx.locale.getSnapshot());const zh=ctx.locale.getSnapshot().active.startsWith('zh'),t=(cn,en)=>zh?cn:en;
  const anchor=React.useRef(null),watch=React.useRef(null),live=React.useRef({}),epoch=React.useRef(0),mounted=React.useRef(false),flight=React.useRef(false),candidate=React.useRef(null),cachedCandidate=React.useRef(null),attempted=React.useRef(new Set());
  const[models,setModels]=React.useState([]),[recommended,setRecommended]=React.useState(null),[optionsError,setOptionsError]=React.useState(''),[settingsOpen,setSettingsOpen]=React.useState(false),[busy,setBusy]=React.useState(false),[options,setOptions]=React.useState(null),[form,setForm]=React.useState(null),[saving,setSaving]=React.useState(false),[message,setMessage]=React.useState(''),[tick,rerender]=React.useState(0);
  const selectInput=React.useCallback(input=>{live.current.input=input;return input;},[]),selectSession=React.useCallback(session=>{live.current.session=session;return session;},[]);
  const input=props.useInput(selectInput),session=props.useSession(selectSession),sourceMessageId=props.useProjection('atelierReplySource',s=>s?.messageId);
  const [last,setLast]=React.useState(null);
  live.current={...live.current,input,session,sourceMessageId,sessionId:props.sessionId,actions:props.inputActions};
  const suggestionView=channel(props.sessionId),suggestionText=React.useSyncExternalStore(fn=>{suggestionView.listeners.add(fn);return()=>suggestionView.listeners.delete(fn);},()=>suggestionView.text);
  const read=()=>({...live.current,...(watch.current?.read()??{editable:false,composing:true}),epoch:epoch.current});
  const hide=()=>{candidate.current=null;publish(props.sessionId,'');};
  const drop=()=>{cachedCandidate.current=null;hide();};
  function acceptCandidate(expected){const chosen=candidate.current;if(!chosen||chosen!==expected)return false;const state=read();drop();return acceptReplyDraft(chosen,state,call);}
  function displayCandidate(offer){cachedCandidate.current=offer;candidate.current=offer;publish(props.sessionId,offer.result.text,()=>acceptCandidate(offer),offer.result.intent==='visibility');}
  React.useLayoutEffect(()=>{
   mounted.current=true;epoch.current++;flight.current=false;setBusy(false);drop();setMessage('');
   const card=anchor.current?.closest('[data-composer-card]');
   const keys=event=>{
    if(event.defaultPrevented||event.isComposing||event.keyCode===229)return;
    const chosen=candidate.current;if(!chosen)return;const state=read();if(state.editor!==event.target)return;
    if(event.key==='Escape'){if(dismissReplyDraft(chosen,state,call))drop();return;}
    if(replyDraftTab(event)&&acceptCandidate(chosen)){event.preventDefault();event.stopImmediatePropagation();}
   };
   watch.current=card?observeReplyComposer(card,replaced=>{if(replaced)drop();else hide();if(mounted.current)rerender(n=>n+1);},keys):null;
   const visibility=()=>{rerender(n=>n+1);};document.addEventListener('visibilitychange',visibility);rerender(n=>n+1);
   return()=>{mounted.current=false;epoch.current++;drop();watch.current?.dispose();watch.current=null;document.removeEventListener('visibilitychange',visibility);};
  },[props.sessionId,props.inputActions]);
  React.useLayoutEffect(()=>{attempted.current=new Set();setLast(null);setOptions(null);setForm(null);},[props.sessionId]);
  React.useLayoutEffect(()=>{setMessage('');},[sourceMessageId]);
  React.useEffect(()=>loadReplyOptions({call,success:value=>{setOptions(value);setForm({auto:value.auto,delaySeconds:value.delaySeconds,provider:value.provider??'',model:value.model??''});setOptionsError('');},failure:()=>setOptionsError(t('无法读取草稿设置。','Draft settings unavailable.'))}),[props.sessionId,settingsOpen]);
  React.useEffect(()=>{if(!settingsOpen)return;let active=true;call('reply-models',{}).then(value=>{if(active){setModels(value.items);setRecommended(value.recommended);}}).catch(()=>active&&setMessage(t('无法读取草稿模型列表。','Draft model list unavailable.')));return()=>{active=false;};},[settingsOpen]);
  React.useEffect(()=>{const saved=cachedCandidate.current;if(!saved)return;const current=read();if(saved.before.sourceMessageId!==current.sourceMessageId||saved.before.sessionId!==current.sessionId||saved.before.epoch!==current.epoch||!replyDraftSessionReady(current.session)){drop();return;}const restored=restoreReplyCandidate(saved,current);if(restored)displayCandidate(restored);else hide();},[input,session,sourceMessageId,tick]);
  async function generate(automatic=false,claim){
   const before=read();
   if(!mounted.current||flight.current||!replyDraftReady(before)||(automatic&&(document.visibilityState!=='visible'||candidate.current)))return;
   const ticket={};flight.current=ticket;
   const current=()=>mounted.current&&before.epoch===epoch.current&&before.sourceMessageId===live.current.sourceMessageId&&before.sessionId===live.current.sessionId;
   const record=key=>setLast({sessionId:before.sessionId,sourceMessageId:before.sourceMessageId,automatic,key});
   let requested=false;
   try{
    const result=await generateReplyDraft({read,automatic,claim,call:(...args)=>{
     // A manual generation supersedes this reply's still-pending idle attempt.
     // In particular, don't pay again just because the manual draft was filtered.
     if(!automatic)attempted.current.add(before.sourceMessageId);
     requested=true;setBusy(true);drop();setMessage('');return call(...args);
    }});
    if(!current())return;
    if(!requested){if(automatic)record('preparing');else setMessage(t('输入状态已变化，请重试。','Input changed. Please retry.'));return;}
    record(!result?'discarded':result.kind==='none'?result.reason:result.result.intent==='visibility'?'visibility':'candidate');
    applyReplyDraftOutcome(result,automatic,displayCandidate,reason=>setMessage(Object.hasOwn(replyNoneReasons,reason)?t(...replyNoneReasons[reason]):t('没有可用建议','No suitable suggestion')));
   }
   catch(error){
    if(!current())return;
    const key=replyDraftFailureKey(error);record(key);
    if(key!=='already-attempted')setMessage(t(...replyFailureMessages[key]));
   }
   finally{if(mounted.current&&flight.current===ticket){flight.current=false;setBusy(false);}}
  }
  const state=read(),ready=replyDraftReady(state)&&document.visibilityState==='visible';
  // Unrelated Session snapshots and option re-reads must not restart idle time.
  const autoReady=ready&&!busy&&!saving&&!settingsOpen&&!suggestionText&&!optionsError&&options?.auto===true;
  React.useLayoutEffect(()=>scheduleReplyDraft({ready:autoReady,auto:true,delaySeconds:options?.delaySeconds,sourceMessageId,attempted:attempted.current,run:claim=>generate(true,claim)}),replyIdleDependencies(state,autoReady,options?.delaySeconds));
  async function save(event){
   event.preventDefault();if(saving||!form||!Number.isInteger(form.delaySeconds)||form.delaySeconds<0||form.delaySeconds>60)return;
   epoch.current++;drop();setSaving(true);
   try{
    const value=await call('reply-options',{revision:options.revision,replyOptions:form});
    if(!mounted.current||props.sessionId!==live.current.sessionId)return;
    setOptions(value);setOptionsError('');setForm({auto:value.auto,delaySeconds:value.delaySeconds,provider:value.provider??'',model:value.model??''});
    // An open settings panel intentionally suspends the idle timer. Resume on save.
    drop();setSettingsOpen(false);setMessage(t('已保存','Saved'));
   }catch{if(mounted.current&&props.sessionId===live.current.sessionId)setMessage(t('未能保存，请重新打开设置并检查模型。','Save failed. Reopen settings and check the model.'));}
   finally{if(mounted.current)setSaving(false);}
  }
     const help=t('独立low请求，默认推荐Luna，可能收费；Tab采纳，输入时隐藏，删空恢复，不自动发送。','Separate low request, preferring Luna; may incur charges. Tab accepts; typing hides; clearing restores; never sends.');
   const choice=form?JSON.stringify([form.provider,form.model]):'[]';
   const status=replyDraftStatus(last,state,t)||(!busy&&options?.auto&&ready?t(`关闭面板后空闲 ${options.delaySeconds} 秒尝试生成。`,`Close this panel and wait ${options.delaySeconds}s while idle.`):'');
   const blocked=sourceMessageId&&!ready?(!replyDraftSessionReady(session)?t('等待会话空闲。','Waiting for the session to become idle.'):!state.editable?t('等待输入框可编辑。','Waiting for an editable composer.'):t('请清空输入、附件和队列，并结束输入法组合。','Clear the draft, attachments and queue and finish composing.')):'';
   return h('span',{ref:anchor,className:'atelier-reply-draft'},
    h('style',null,replySuggestionStyles()),
    h('button',{type:'button',onClick:()=>setSettingsOpen(!settingsOpen),title:help,'aria-label':t('回复建议设置','Reply suggestion settings'),'aria-expanded':settingsOpen,'data-atelier-reply-settings':''},h('svg',{width:15,height:15,viewBox:'0 0 20 20',fill:'none','aria-hidden':true},h('path',{d:'M4 4h12v8H9l-4 4v-4H4z',stroke:'currentColor',strokeWidth:1.4,strokeLinejoin:'round'})),busy?t('生成中','Drafting'):t('回复建议','Suggestions')),
     settingsOpen&&h('form',{className:'atelier-reply-settings',onSubmit:save,onKeyDown:event=>{if(event.key==='Escape'){event.stopPropagation();setSettingsOpen(false);}}},h('header',null,h('strong',null,t('回复建议','Reply suggestions')),h('button',{type:'button','aria-label':t('关闭回复建议设置','Close suggestion settings'),onClick:()=>setSettingsOpen(false)},'×')),
     (status||blocked)&&h('small',{role:'status','data-atelier-reply-status':''},[status,blocked].filter(Boolean).join(' · ')),
     form?h(React.Fragment,null,h('label',null,h('input',{type:'checkbox',checked:form.auto,disabled:saving,onChange:event=>setForm({...form,auto:event.target.checked})}),t('空闲时自动生成','Generate automatically when idle')),
     h('label',null,t('等待时间','Idle delay'),h('input',{type:'number',min:0,max:60,step:1,value:form.delaySeconds,disabled:saving,onChange:event=>setForm({...form,delaySeconds:event.target.value===''?'':Number(event.target.value)})}),t('秒','seconds')),
     h('label',{className:'atelier-reply-model-label'},t('建议专用模型','Suggestion model'),h('select',{value:choice,disabled:saving,onChange:event=>{const[provider,model]=JSON.parse(event.target.value);setForm({...form,provider,model});}},h('option',{value:JSON.stringify(['',''])},recommended?t('默认推荐：','Recommended: ')+recommended.model:t('默认推荐Luna（未配置）','Luna recommended (not configured)')),form.model&&!models.some(item=>item.provider===form.provider&&item.model===form.model)&&h('option',{value:choice},form.provider+' / '+form.model+' '+t('（当前不可用）','(unavailable)')),models.map(item=>h('option',{key:JSON.stringify([item.provider,item.model]),value:JSON.stringify([item.provider,item.model])},item.provider+' / '+item.name)))),
     h('small',null,t('设置打开时暂停自动计时。同一回复自动尝试一次；独立 low 请求即使没有建议也可能收费。Tab 只填入，不发送。','Automatic timing pauses while settings are open. One automatic attempt per reply. A separate low-effort call may incur charges even without a suggestion. Tab inserts only.')),
     h('footer',null,h('button',{type:'button',disabled:busy||saving||!replyDraftReady(state),onClick:()=>{setSettingsOpen(false);generate(false);},'data-atelier-reply-draft-button':''},t('立即生成','Generate now')),h('button',{type:'submit',disabled:saving||!Number.isInteger(form.delaySeconds)||form.delaySeconds<0||form.delaySeconds>60},saving?t('保存中…','Saving…'):t('保存','Save')))):h('small',null,optionsError||t('读取设置…','Loading settings…')),h(ReplyStylePreferences,{t,onChanged:()=>{epoch.current++;drop();}})),
    h('span',{role:'status',className:'atelier-reply-error',title:optionsError||message},optionsError||message));
  }
  const cleanups=[ctx.slots.inject('conversation.input.left',()=>ctx.slots.register({name:'conversation.input.left',id:'atelier-reply-draft',order:40},ReplyDraft)),ctx.slots.inject('conversation.input.overlay',()=>ctx.slots.register({name:'conversation.input.overlay',id:'atelier-reply-candidate',order:40},Candidate))];return()=>{for(const dispose of cleanups)dispose();views.clear();};
}
