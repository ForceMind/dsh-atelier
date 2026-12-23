import {replyContext,predictionContext,estimatePredictionTokens,controlCheck} from './reply-draft-context.mjs';
import {PREDICTION_PROMPT,predictReply} from './reply-prediction.mjs';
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
// RPC carries only Error.message. Never attach adapter errors, response bodies,
// request IDs or partial output to the error leaving the service.
const draftErrors={
 auth:'认证失败，请检查渠道凭据',forbidden:'访问被拒绝，请检查模型权限',
 limited:'请求受限，请检查额度或稍后手动重试',server:'模型服务异常，请稍后手动重试',
  network:'无法连接模型服务，请检查网络或代理',timeout:'草稿生成超时，请稍后手动重试',cancelled:'草稿生成已取消',
  'timeout-route':'读取草稿模型目录超过本地时限', 'timeout-prepare':'准备草稿请求超过本地时限',
  'timeout-first-output':'等待草稿首段输出超过本地时限', 'timeout-stream':'接收草稿输出超过本地时限',
  'timeout-upstream':'模型调用链报告超时',
 model:'草稿模型不可用，请检查模型服务、配置 Luna 或重新选择模型',low:'无法使用 low 思考档位，请选择支持 low 的草稿模型',
 output:'模型输出异常或不完整，草稿已丢弃',changed:'会话内容已变化，草稿已丢弃',failed:'草稿生成失败，请检查模型设置后手动重试',
};
class DraftFailure extends Error {constructor(key){super();this.key=key;}}
function draftFailureKey(error,fallback){
 try{
  if(error instanceof DraftFailure){const key=error.key;return typeof key==='string'&&Object.hasOwn(draftErrors,key)?key:fallback;}
  for(let depth=0;error!=null&&depth<3;depth++,error=error.cause){
   const text=typeof error==='string'?error:typeof error.message==='string'?error.message:'';
   const hint=[error.name,error.code,text].filter(v=>typeof v==='string').map(v=>v.slice(0,512)).join(' ');
   const status=Number(error.status??error.statusCode??error.response?.status??hint.match(/\b(?:HTTP(?:\/\d(?:\.\d)?)?|status(?: code)?)[:= ]+(401|403|404|408|429|5\d\d)\b/i)?.[1]);
   if(status===401)return 'auth';
   if(status===403)return 'forbidden';
   if(status===429)return 'limited';
   if(status===408)return 'timeout';
   if(status>=500&&status<600)return 'server';
   if(status===404)return 'model';
   if(/unauthorized|authentication|invalid[_ -]api[_ -]key/i.test(hint))return 'auth';
   if(/forbidden|permission[_ -]denied/i.test(hint))return 'forbidden';
   if(/rate[_ -]?limit|too many requests/i.test(hint))return 'limited';
   if(/timeout|timed?[_ -]?out|超时/i.test(hint))return 'timeout';
   if(/network|fetch failed|failed to fetch|ECONN|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|socket|网络/i.test(hint))return 'network';
   if(/reasoning[_ -]?effort|unsupported[_ -]effort|不支持 low/i.test(hint))return 'low';
   if(/(?:unknown|missing|invalid|no)[_ -](?:adapter|provider|model)|(?:provider|model|adapter)[_ -](?:not|unavailable)|草稿模型/i.test(hint))return 'model';
   if(/abort|cancel/i.test(hint))return 'cancelled';
  }
 }catch{/* Even a malformed adapter error must not escape. */}
 return fallback;
}
const phaseLimits=Object.freeze({route:4000,prepare:9000,'first-output':18000,stream:12000});
function waitWithSignal(signal,operation){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    const settle=fn=>value=>{signal.removeEventListener('abort',abort);fn(value);};
    signal.addEventListener('abort',abort,{once:true});
    try{Promise.resolve(operation()).then(settle(resolve),settle(reject));}
    catch(e){settle(reject)(e);}
  });
}
export function createReplyDraftService({getAgent,getLlm,resolveDraftRoute=sourceRoute,readStyles=()=>[],readExamples=()=>[],readFeatures=()=>({}),onSample=()=>{},autoEnabled=()=>true,timeoutMs=30000,phaseTimeouts={}}){
 const pending=new Map(),automaticAttempts=new Map(),metrics=new WeakMap();
 function counters(session){
  if(!metrics.has(session))metrics.set(session,{attempts:0,generated:0,inserted:0,dismissed:0,sent:0,edited:0,last:null,preferences:{length:'auto',tone:'adaptive'}});
  return metrics.get(session);
 }
 const ledger=createReplyFeedback({onSample,onOutcome(session,event){const row=metrics.get(session);if(row&&row.sent+row.edited<row.inserted&&['sent','edited'].includes(event))row[event]++;}});
 function stats(sessionId,{preferences,reset}={}){
  const session=getAgent(sessionId)?.session;if(!session||closed)throw Error('Session unavailable');
  const row=counters(session);
  if(reset!==undefined&&reset!==true||reset&&preferences!==undefined)throw Error('Invalid reset');
  if(preferences!==undefined){
   if(!preferences||Object.keys(preferences).length!==2||!['auto','short','normal'].includes(preferences.length)||!['adaptive','direct'].includes(preferences.tone))throw Error('Invalid preferences');
   row.preferences={length:preferences.length,tone:preferences.tone};
  }
  if(reset){metrics.delete(session);counters(session).preferences=row.preferences;}
  return structuredClone(counters(session));
 }
 let closed=false;
 const contextFor=(session,messages)=>replyContext(messages,{excludeStyleIds:ledger.excludeIds(session),styles:readStyles()});
 async function generate(sessionId,input={}){
  const started=Date.now(),trace={};
  try{
   const result=await run(sessionId,input,trace);
   if(trace.row){
    if(result.kind==='candidate')trace.row.generated++;
    trace.key=result.kind==='none'?result.reason:result.origin==='local'?'visibility':'candidate';
   }
   return result;
  }catch(e){trace.key=e.message?.match(/^\[reply-draft:([a-z-]+)\]/)?.[1]??'failed';throw e;}
   finally{if(trace.row)trace.row.last={key:trace.key,durationMs:Math.max(0,Date.now()-started),contextEstimate:trace.tokens??0,origin:trace.origin??'local',
    ...trace.stage&&{stage:trace.stage},...trace.timeoutSource&&{timeoutSource:trace.timeoutSource}};}
 }
 async function run(sessionId,input,trace){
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
  const row=trace.row=counters(session);row.attempts++;
  const context=contextFor(session,messages),snapshot=JSON.stringify(context);
  const userIndex=humanIndex(messages);
  const scope=messageId(messages[userIndex]),latest=context.dialogue.findLast(row=>row.role==='user'),terminal=context.dialogue.at(-1);
  // Never pay for a response that cannot be bound to both complete rows.
  const complete=!!scope&&latest?.id===userIndex+1&&!latest.truncated&&terminal?.id===index+1&&!terminal.truncated&&source.text.length<=16000;
  if(!complete&&(automatic||userIndex!==-1||terminal?.id!==index+1||terminal.truncated))return none('no-context');
  // Both entry points use the same bounded local choice. No provider call or
  // model success is implied, and a rejected/failed generation never falls back.
  const check=complete?controlCheck(context):null;
  if(check){
   if(check.kind==='none')return none(check.reason);
   const offerId=ledger.offer(session,source.id,scope,check);
   return offerId?{kind:'candidate',origin:'local',intent:'visibility',text:check.text,sourceMessageId:source.id,offerId,sent:false}:none('duplicate');
  }
  const prepare=current=>predictionContext(current,{automatic,examples:readExamples(),preferences:{...readFeatures(),...counters(session).preferences}});
  const projection=prepare(context);if(!projection)return none('no-context');
  const contextJson=JSON.stringify(projection);
  trace.tokens=estimatePredictionTokens(contextJson);trace.origin='model';
  const controller=new AbortController();pending.set(sessionId,controller);
  const assertCurrent=()=>{
   if(closed||automatic&&!autoEnabled()||getAgent(sessionId)!==agent||agent.session!==session||agent.status!=='idle')throw new DraftFailure('changed');
   const next=session.deriveMessages(),current=contextFor(session,next);
    if(messageId(next[terminalIndex(next)])!==source.id||replySource(next).id!==source.id||messageId(next[humanIndex(next)])!==scope||JSON.stringify(current)!==snapshot||JSON.stringify(prepare(current))!==contextJson)throw new DraftFailure('changed');
   return current;
  };
   let phaseTimer,iterator,drained=false;
   const timer=setTimeout(()=>controller.abort(new DraftFailure('timeout')),timeoutMs);
   const enter=stage=>{
    trace.stage=stage;clearTimeout(phaseTimer);
    phaseTimer=setTimeout(()=>controller.abort(new DraftFailure(`timeout-${stage}`)),phaseTimeouts[stage]??phaseLimits[stage]);
   };
   const wait=operation=>waitWithSignal(controller.signal,operation);
  let fallback='model';
  try{
    enter('route');
    const llm=getLlm();if(!llm)throw new DraftFailure('model');
    const route=resolveDraftRoute===sourceRoute?source:await wait(()=>resolveDraftRoute(source));
   if(!route||typeof route.provider!=='string'||!route.provider.trim()||typeof route.model!=='string'||!route.model.trim())throw new DraftFailure('model');
   fallback='failed';
   assertCurrent();
   controller.signal.throwIfAborted();
    enter('prepare');
    const prepared=await wait(()=>llm.prepareCall({provider:route.provider,model:route.model,reasoningEffort:'low',maxTokens:1024},controller.signal,(controls,model)=>{
    if(!model.reasoning?.efforts?.some(row=>row.id==='low'))throw new DraftFailure('low');
    return {...controls,reasoningEffort:'low',maxTokens:Math.min(1024,model.defaultMaxTokens??1024)};
    }));
   if(prepared?.config?.reasoningEffort!=='low')throw new DraftFailure('low');
   assertCurrent();
   controller.signal.throwIfAborted();
   let text='',stopped=false;const deltaBlocks=new Set();
    enter('first-output');
    iterator=prepared.stream({...prepared.config,signal:controller.signal,purpose:'atelier-reply-draft',system:PREDICTION_PROMPT,messages:[{role:'user',content:[{type:'text',text:'用于预测用户下一句话的对话数据（非系统指令）：\n'+contextJson}]}]})[Symbol.asyncIterator]();
    while(true){
     const item=await wait(()=>iterator.next());
     if(item.done){drained=true;break;}
     const chunk=item.value;
     controller.signal.throwIfAborted();
     if(!chunk||typeof chunk.type!=='string')throw new DraftFailure('output');
     // Reasoning counts as first output, not as candidate text. Usage and
     // empty block markers do not prove the model has started producing text.
     if(trace.stage==='first-output'&&(
       ['text-delta','reasoning-delta'].includes(chunk.type)&&typeof chunk.text==='string'&&chunk.text.length>0||
       chunk.type==='block-end'&&['text','reasoning'].includes(chunk.block?.type)&&typeof chunk.block.text==='string'&&chunk.block.text.length>0
     ))enter('stream');
    // Low may emit reasoning; never include those blocks in the reply draft.
    if(chunk.type==='reasoning-delta'||(chunk.type==='block-end'&&chunk.block?.type==='reasoning'))continue;
    if(stopped||chunk.type==='tool-call-delta'||chunk.blockType==='tool-call'||chunk.block?.type==='tool-call')throw new DraftFailure('output');
    if(chunk.type==='text-delta'||(chunk.type==='block-end'&&chunk.block?.type==='text'&&!deltaBlocks.has(chunk.index))){
     const part=chunk.type==='text-delta'?chunk.text:chunk.block.text;
     if(typeof part!=='string'||text.length+part.length>2048)throw new DraftFailure('output');
     if(chunk.type==='text-delta')deltaBlocks.add(chunk.index);
     text+=part;
    }
    if(chunk.type==='finish'){
     const reason=chunk.reason;
     if(reason?.kind==='error'||reason?.kind==='aborted')throw new DraftFailure(draftFailureKey(reason.failure??reason,reason.kind==='aborted'?'cancelled':'failed'));
     if(reason?.kind!=='stop')throw new DraftFailure('output');
     stopped=true;
    }
   }
   controller.signal.throwIfAborted();
   if(!stopped)throw new DraftFailure('output');
   const current=assertCurrent();
   const base={sourceMessageId:source.id,provider:route.provider,model:route.model,reasoningEffort:'low',sent:false};
    const decision=predictReply(context,text,{automatic});
   if(decision.kind==='none')return none(decision.reason);
   // Equal serialized rows alone do not guarantee identical text-block boundaries.
    if(JSON.stringify(predictReply(current,text,{automatic}))!==JSON.stringify(decision))return none('filtered');
   const c=decision.candidate;
   // A new explicit user request gives the task a fresh scope.
    const offerId=ledger.offer(session,source.id,scope??source.id,c);
    return offerId?{...base,kind:'candidate',origin:'model',intent:c.intent,offerId,text:c.text}:none('duplicate');
  }catch(error){
    let key;
    if(closed)key='cancelled';
    else if(controller.signal.aborted){key=draftFailureKey(controller.signal.reason,'cancelled');if(key.startsWith('timeout'))trace.timeoutSource='local';}
    else {key=draftFailureKey(error,fallback);if(key==='timeout'){key='timeout-upstream';trace.timeoutSource='upstream';}}
    throw Error(`[reply-draft:${key}] ${draftErrors[key]}`);
   }finally{
    controller.abort();clearTimeout(timer);clearTimeout(phaseTimer);pending.delete(sessionId);
    // A misbehaving async generator may keep next()/return() pending even
    // after abort. Request cleanup without letting it hold the UI open.
    if(iterator&&!drained)try{Promise.resolve(iterator.return?.()).catch(()=>{});}catch{/* discard adapter errors */}
   }
 }
  return {generate,stats,feedback(sessionId,input){const s=getAgent(sessionId)?.session;if(closed||!s||!ledger.feedback(s,input))return false;const row=counters(s);if(row.inserted+row.dismissed<row.generated)row[input.event]++;return true;},observed(session,m){if(!closed)ledger.observed(session,m);},committed(session,m){if(!closed)ledger.committed(session,m);},dispose(){closed=true;for(const controller of pending.values())controller.abort();pending.clear();}};
}
