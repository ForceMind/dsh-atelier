import {AUTO_DRAFT_PROMPT,REPLY_DRAFT_PROMPT,autoDecision,replyContext,draftQuality,controlCheck} from './reply-draft-context.mjs';
import {createReplyFeedback,replyMetadata as metadata} from './reply-feedback.mjs';
const messageId = message => typeof message?.id === 'string' && message.id.trim() ? message.id : null;
const hasReplyText = message => Array.isArray(message?.content)
 && message.content.some(block=>block?.type==='text'&&typeof block.text==='string'&&block.text.trim())
 && !message.content.some(block=>block?.type==='tool-call');
// DSH also projects context injections as user-role messages. Ignore only
// metadata, never step over a human, relay, unrecognized input or tool result.
const terminalIndex = messages => messages.findLastIndex(message=>!metadata(message));
const humanIndex = messages => messages.findLastIndex(m=>m?.role==='user'&&m.source?.kind==='user'&&m.source.form===undefined);
const finalAssistant = m=>m?.role==='assistant'&&m.source?.kind==='model'&&m.source.form===undefined&&!m.interrupted&&hasReplyText(m);
/** ID-only Client projection; no assistant text or reasoning leaves this reducer. */
export function initReplySource(){return {messageId:null};}
export function foldReplySource(state,event){
 let id=state.messageId;
 if(event.type==='user/message'&&!metadata(event.data)||['turn/start','tool/call','tool/result'].includes(event.type))id=null;
 else if(event.type==='turn/end'&&event.data?.reason&&event.data.reason.kind!=='completed')id=null;
 else if(event.type==='assistant/message')id=!event.data?.interrupted&&finalAssistant(event.data?.message)?messageId(event.data.message):null;
 return id===state.messageId?state:{messageId:id};
}
function sourceOf(last){
 if(!finalAssistant(last))throw Error('请等待助手完成文字回复后再生成草稿');
 const text=last.content.filter(block=>block?.type==='text'&&typeof block.text==='string').map(block=>block.text).join('\n').trim();
 if(!messageId(last)||!last.source?.provider||!last.source?.model)throw Error('最近助手消息没有可用的文字或模型来源');
 return {id:last.id,text,provider:last.source.provider,model:last.source.model};
}
export function replySource(messages){
 const source=sourceOf(messages[terminalIndex(messages)]);
 if(source.text.length>16000)throw Error('最近回复过长，暂不生成草稿');
 return source;
}
const sourceRoute=source=>source;
export function createReplyDraftService({getAgent,getLlm,resolveDraftRoute=sourceRoute,readStyles=()=>[],onSample=()=>{},autoEnabled=()=>true,timeoutMs=30000}){
 const pending=new Map(),automaticAttempts=new Map(),ledger=createReplyFeedback({onSample});
 let closed=false;
 const contextFor=(session,messages)=>replyContext(messages,{excludeStyleIds:ledger.excludeIds(session),styles:readStyles()});
 async function generate(sessionId,input={}){
  if(typeof sessionId!=='string'||!sessionId)throw Error('缺少会话ID');
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('草稿参数必须是对象');
  if(input.automatic!==undefined&&typeof input.automatic!=='boolean')throw Error('automatic must be boolean');
  if(input.sourceMessageId!==undefined&&(typeof input.sourceMessageId!=='string'||!input.sourceMessageId.trim()))throw Error('sourceMessageId must be a nonblank string');
  const agent=getAgent(sessionId);if(!agent||agent.status!=='idle')throw Error('请等待当前会话空闲后再生成草稿');
  const session=agent.session,automatic=input.automatic===true;
  if(closed||session.header?.parentSession||session.header?.origin==='subagent')throw Error('普通会话草稿不可用');
  const messages=session.deriveMessages(),index=terminalIndex(messages),source=automatic?sourceOf(messages[index]):replySource(messages);
  const none=reason=>({kind:'none',reason,sourceMessageId:source.id,reasoningEffort:'low',sent:false});
  if(input.sourceMessageId!==undefined&&input.sourceMessageId!==source.id)throw Error('最近助手消息已变化，草稿请求已拒绝');
  if(automatic&&!autoEnabled())return none('disabled');
  const attemptKey=JSON.stringify([sessionId,source.id]);
  if(input.automatic===true&&automaticAttempts.has(attemptKey))throw Error('此助手消息已尝试自动生成草稿（already-attempted），请手动重试');
  if(pending.has(sessionId))throw Error('本会话正在生成草稿');
  if(pending.size>=4)throw Error('草稿生成繁忙，请稍后重试');
  // Retain successes AND failures across UI refreshes; claim synchronously before any LLM call.
  if(input.automatic===true){automaticAttempts.set(attemptKey,true);if(automaticAttempts.size>500)automaticAttempts.delete(automaticAttempts.keys().next().value);}
  const context=contextFor(session,messages),contextJson=JSON.stringify(context);
  const userIndex=humanIndex(messages);
  const scope=messageId(messages[userIndex]),latest=context.dialogue.findLast(row=>row.role==='user'),terminal=context.dialogue.at(-1);
  // Never pay for a response that cannot be bound to both complete rows.
  const complete=!!scope&&latest?.id===userIndex+1&&!latest.truncated&&terminal?.id===index+1&&!terminal.truncated&&source.text.length<=16000;
  if(automatic&&!complete)return none('no-context');
  // Both entry points use the same bounded local choice. No provider call or
  // model success is implied, and a rejected/failed generation never falls back.
  const check=complete?controlCheck(context):null;
  if(check){
   if(check.kind==='none')return none(check.reason);
   const offerId=ledger.offer(session,source.id,scope,check);
   return offerId?{kind:'candidate',origin:'local',intent:'visibility',text:check.text,sourceMessageId:source.id,offerId,sent:false}:none('duplicate');
  }
  const controller=new AbortController();pending.set(sessionId,controller);
  const assertCurrent=()=>{
   if(closed||automatic&&!autoEnabled()||getAgent(sessionId)!==agent||agent.session!==session||agent.status!=='idle')throw Error('会话内容已变化，草稿已丢弃');
   const next=session.deriveMessages(),current=contextFor(session,next);
   if(replySource(next).id!==source.id||messageId(next[humanIndex(next)])!==scope||JSON.stringify(current)!==contextJson)throw Error('会话内容已变化，草稿已丢弃');
   return current;
  };
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const llm=getLlm();if(!llm)throw Error('模型服务不可用');
   const route=resolveDraftRoute===sourceRoute?source:await resolveDraftRoute(source);
   if(!route||typeof route.provider!=='string'||!route.provider.trim()||typeof route.model!=='string'||!route.model.trim())throw Error('没有可用的草稿模型，请配置 Luna 或选择其他草稿模型');
   assertCurrent();
   if(controller.signal.aborted)throw Error('草稿生成已取消或超时');
   const prepared=await llm.prepareCall({provider:route.provider,model:route.model,reasoningEffort:'low',maxTokens:1024},controller.signal,(controls,model)=>{
    if(!model.reasoning?.efforts?.some(row=>row.id==='low'))throw Error('此模型未声明支持 low 思考档位，无法生成 low 草稿');
    return {...controls,reasoningEffort:'low',maxTokens:Math.min(1024,model.defaultMaxTokens??1024)};
   });
   if(prepared.config.reasoningEffort!=='low')throw Error('未能确认本次请求使用 low 思考档位');
   assertCurrent();
   if(controller.signal.aborted)throw Error('草稿生成已取消或超时');
   let text='',stopped=false;const deltaBlocks=new Set();
   for await(const chunk of prepared.stream({...prepared.config,signal:controller.signal,purpose:'atelier-reply-draft',system:automatic?AUTO_DRAFT_PROMPT:REPLY_DRAFT_PROMPT,messages:[{role:'user',content:[{type:'text',text:'Recent dialogue for drafting the next USER message (JSON data):\n'+contextJson}]}]})){
    if(controller.signal.aborted)throw Error('草稿生成已取消或超时');
    // Low may emit reasoning; never include those blocks in the reply draft.
    if(chunk.type==='reasoning-delta'||(chunk.type==='block-end'&&chunk.block?.type==='reasoning'))continue;
    if(stopped)throw Error('草稿结束后仍有输出');
    if(chunk.type==='tool-call-delta'||chunk.blockType==='tool-call'||chunk.block?.type==='tool-call')throw Error('草稿请求意外返回工具调用');
    if(chunk.type==='text-delta'){deltaBlocks.add(chunk.index);text+=chunk.text;}
    else if(chunk.type==='block-end'&&chunk.block?.type==='text'&&!deltaBlocks.has(chunk.index))text+=chunk.block.text;
    if(text.length>2048)throw Error('草稿超出长度限制');
    if(chunk.type==='finish'){if(chunk.reason.kind!=='stop')throw Error('草稿请求未正常完成：'+chunk.reason.kind);stopped=true;}
   }
   controller.signal.throwIfAborted();
   if(!stopped)throw Error('模型未返回完整回复草稿');
   const current=assertCurrent();
   const base={sourceMessageId:source.id,provider:route.provider,model:route.model,reasoningEffort:'low',sent:false};
   if(!automatic){
    const words=text.trim();
    if(!words)return none('invalid');
    if(/^\{\s*"kind"\s*:\s*"none"\s*\}$/u.test(words))return none('abstained');
    if(/^(?:\{|```)/u.test(words))return none('invalid');
    const reason=draftQuality(current,words);if(reason)return none(reason);
    ledger.generated(session,source.id);return {...base,kind:'candidate',text:words};
   }
   const decision=autoDecision(context,text);
   if(decision.kind==='none')return none(decision.reason);
   // Equal serialized rows alone do not guarantee identical text-block boundaries.
   if(autoDecision(current,text).kind!=='candidate')return none('filtered');
   const c=decision.candidate;
   // A new explicit user request gives the task a fresh scope.
   const offerId=ledger.offer(session,source.id,scope,c);
   return offerId?{...base,kind:'candidate',intent:c.intent,offerId,text:c.text}:none('duplicate');
  }finally{controller.abort();clearTimeout(timer);pending.delete(sessionId);}
 }
 return {generate,feedback(sessionId,input){const s=getAgent(sessionId)?.session;return !closed&&!!s&&ledger.feedback(s,input);},observed(session,m){if(!closed)ledger.observed(session,m);},committed(session,m){if(!closed)ledger.committed(session,m);},dispose(){closed=true;for(const controller of pending.values())controller.abort();pending.clear();}};
}
