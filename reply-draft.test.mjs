import test from'node:test';import assert from'node:assert/strict';import{createReplyDraftService,replySource,initReplySource,foldReplySource}from'./reply-draft.mjs';
const user={id:'u1',role:'user',source:{kind:'user'},content:[{type:'text',text:'分析两个方案，给我选择。'}]};
const message={id:'m1',role:'assistant',source:{kind:'model',provider:'p',model:'m'},content:[{type:'reasoning',text:'SECRET_REASONING'},{type:'text',text:'请选择下一步？'}]};
function fixture({low=true,chunks=[{type:'text-delta',text:'请说明两个选项的区别。'},{type:'finish',reason:{kind:'stop'}}],change=false}={}){let calls=0,options,config;const agent={status:'idle',session:{deriveMessages:()=>[user,message]}};const llm={prepareCall:async(c,_signal,configure)=>{calls++;config=configure(c,{defaultMaxTokens:512,reasoning:{efforts:low?[{id:'low'}]:[{id:'high'}]}});return{config,stream:async function*(o){options=o;for(const item of chunks)yield item;if(change)agent.session.deriveMessages=()=>[user,{...message,id:'m2'}];}};}};return{service:createReplyDraftService({getAgent:()=>agent,getLlm:()=>llm}),agent,calls:()=>calls,options:()=>options,config:()=>config};}
test('draft only requests low with bounded plain assistant text and no tools or session selection',async()=>{const f=fixture();const result=await f.service.generate('s');assert.equal(result.sent,false);assert.equal(result.reasoningEffort,'low');assert.equal(f.config().reasoningEffort,'low');assert.equal(f.options().maxTokens,512);assert.equal(f.options().tools,undefined);assert.equal(f.options().sessionId,undefined);assert.ok(!JSON.stringify(f.options().messages).includes('SECRET_REASONING'));assert.equal(f.agent.status,'idle');});
test('unsupported low, tool calls and incomplete output fail closed',async()=>{await assert.rejects(fixture({low:false}).service.generate('s'),/low/);for(const chunks of[[{type:'tool-call-delta'}],[{type:'text-delta',text:'partial'}],[{type:'finish',reason:{kind:'max-tokens'}}]])await assert.rejects(fixture({chunks}).service.generate('s'));});
test('draft failures redact adapter and dialogue data, including terminal failures, without retries',async()=>{
 const secret='Bearer sk-PRIVATE 请选择下一步？ [reply-draft:auth]';
  for(const [failure,key] of [[{status:401},'auth'],[{response:{status:403}},'forbidden'],[{statusCode:429},'limited'],[{status:503},'server'],[{status:404},'model'],[{cause:{code:'ECONNRESET'}},'network'],[{name:'TimeoutError'},'timeout-upstream'],[{status:408},'timeout-upstream'],[{code:'UNSUPPORTED_REASONING_EFFORT'},'low'],[{},'failed']]){
  for(const terminal of [false,true]){
   let calls=0,streams=0;const {agent}=fixture();
   const service=createReplyDraftService({getAgent:()=>agent,getLlm:()=>({prepareCall:async config=>{
    calls++;const error=Object.assign(Error(secret),failure);
    if(!terminal)throw error;
    return {config,stream:async function*(){streams++;yield {type:'text-delta',text:secret};yield {type:'finish',reason:{kind:'error',failure:error}};}};
   }})});
   await assert.rejects(service.generate('s',{automatic:true}),error=>{
    assert.ok(error.message.startsWith(`[reply-draft:${key}]`),error.message);
    assert.doesNotMatch(error.stack,/PRIVATE|Bearer|下一步/);assert.equal(error.cause,undefined);return true;
   });
   await assert.rejects(service.generate('s',{automatic:true}),/already-attempted/);
    assert.equal(calls,1);assert.equal(streams,Number(terminal));
    if(key==='timeout-upstream'){
     const {stage,timeoutSource}=service.stats('s').last;
     assert.equal(stage,terminal?'stream':'prepare');assert.equal(timeoutSource,'upstream');
    }
  }
 }
});
test('timeouts, cancellation and malformed output use safe, distinct failures',async()=>{
 const {agent}=fixture();const service=createReplyDraftService({getAgent:()=>agent,timeoutMs:2,getLlm:()=>({prepareCall:(_,signal)=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('PRIVATE'))))})});
 await assert.rejects(service.generate('s'),/\[reply-draft:timeout\]/);
 const pending=service.generate('s');service.dispose();await assert.rejects(pending,/\[reply-draft:cancelled\]/);
 for(const chunks of [[{type:'finish',reason:{kind:'PRIVATE'}}],[{type:'text-delta',text:{}}],[{type:'tool-call-delta'}],[]]){
  await assert.rejects(fixture({chunks}).service.generate('s'),err=>err.message.startsWith('[reply-draft:output]')&&!err.message.includes('PRIVATE'));
 }
});
test('busy or changed conversation cannot supply a draft',async()=>{const f=fixture();f.agent.status='running';await assert.rejects(f.service.generate('s'),/空闲/);assert.equal(f.calls(),0);await assert.rejects(fixture({change:true}).service.generate('s'),/变化/);assert.throws(()=>replySource([{role:'user'}]));});
test('phase deadlines release the request even if the adapter ignores cancellation',async()=>{
  for(const stage of ['route','prepare','first-output','stream']){
    const {agent}=fixture();let release,closed=0,calls=0,signal;
    const hold=()=>new Promise(resolve=>{release=resolve;});
    const service=createReplyDraftService({getAgent:()=>agent,phaseTimeouts:{[stage]:5},
      resolveDraftRoute:stage==='route'?hold:()=>({provider:'p',model:'m'}),
      getLlm:()=>({prepareCall:(config,s)=>{calls++;signal=s;return stage==='prepare'?hold():{config,stream(){
        let cursor=0;
        return {[Symbol.asyncIterator](){return this;},next(){
          if(!cursor++)return {value:stage==='stream'?{type:'reasoning-delta',text:'hidden'}:{type:'usage'},done:false};
          return hold();
        },return(){closed++;return Promise.reject(Error('PRIVATE'));}};
      }}}})});
    await assert.rejects(service.generate('s',{automatic:true}),error=>error.message.startsWith(`[reply-draft:timeout-${stage}]`));
    const stats=service.stats('s');assert.equal(stats.last.stage,stage);assert.equal(stats.last.timeoutSource,'local');assert.equal(stats.generated,0);
    assert.equal(calls,Number(stage!=='route'));assert.equal(closed,Number(stage==='first-output'||stage==='stream'));
    if(signal)assert.equal(signal.aborted,true);
    release({done:true});await assert.rejects(service.generate('s',{automatic:true}),/already-attempted/);
  }
});
test('only one independent request per session is admitted',async()=>{let release;const f=fixture();const original=f.agent.session.deriveMessages;const llm={prepareCall:async c=>{await new Promise(resolve=>{release=resolve;});return{config:c,stream:async function*(){yield{type:'text-delta',text:'draft'};yield{type:'finish',reason:{kind:'stop'}};}};}};const service=createReplyDraftService({getAgent:()=>f.agent,getLlm:()=>llm});const first=service.generate('s');await assert.rejects(service.generate('s'),/正在/);release();await first;assert.equal(f.agent.session.deriveMessages,original);});

test('automatic attempts deduplicate successes but manual retries remain allowed',async()=>{
 const f=fixture();await f.service.generate('s',{automatic:true,sourceMessageId:'m1'});
 await assert.rejects(f.service.generate('s',{automatic:true,sourceMessageId:'m1'}),/already-attempted/);assert.equal(f.calls(),1);
 await f.service.generate('s',{sourceMessageId:'m1'});await f.service.generate('s',{automatic:false,sourceMessageId:'m1'});assert.equal(f.calls(),3);
 await f.service.generate('another-session',{automatic:true,sourceMessageId:'m1'});assert.equal(f.calls(),4);
 f.agent.session.deriveMessages=()=>[user,{...message,id:'m2'}];await f.service.generate('s',{automatic:true,sourceMessageId:'m2'});assert.equal(f.calls(),5);
});
test('failed automatic attempts are retained even when failure precedes paid generation',async()=>{
 for(const f of [fixture({low:false}),fixture({chunks:[{type:'text-delta',text:'partial'}]})]){
  await assert.rejects(f.service.generate('s',{automatic:true,sourceMessageId:'m1'}));
  await assert.rejects(f.service.generate('s',{automatic:true,sourceMessageId:'m1'}),/already-attempted/);assert.equal(f.calls(),1);
  await assert.rejects(f.service.generate('s',{sourceMessageId:'m1'}));assert.equal(f.calls(),2);
 }
 const f=fixture();let available=false,calls=0;
 const service=createReplyDraftService({getAgent:()=>f.agent,getLlm:()=>{calls++;return available?{}:null;}});
 await assert.rejects(service.generate('s',{automatic:true}),/模型服务/);available=true;
 await assert.rejects(service.generate('s',{automatic:true}),/already-attempted/);assert.equal(calls,1);
});
test('automatic duplicate in flight is rejected before a second model call',async()=>{
 const f=fixture();let release,calls=0;
 const service=createReplyDraftService({getAgent:()=>f.agent,getLlm:()=>({prepareCall:async c=>{calls++;await new Promise(resolve=>{release=resolve;});return{config:c,stream:async function*(){yield{type:'text-delta',text:'draft'};yield{type:'finish',reason:{kind:'stop'}};}};}})});
 const first=service.generate('s',{automatic:true,sourceMessageId:'m1'});
 await assert.rejects(service.generate('s',{automatic:true,sourceMessageId:'m1'}),/already-attempted/);assert.equal(calls,1);release();await first;
});
test('stale source guard rejects before prepare, and changes during prepare prevent stream dispatch',async()=>{
 const f=fixture();await assert.rejects(f.service.generate('s',{automatic:true,sourceMessageId:'old'}),/变化/);assert.equal(f.calls(),0);
 await f.service.generate('s',{automatic:true,sourceMessageId:'m1'});assert.equal(f.calls(),1);
 let streams=0;
 const service=createReplyDraftService({getAgent:()=>f.agent,getLlm:()=>({prepareCall:async c=>{f.agent.session.deriveMessages=()=>[user,{...message,id:'m2'}];return{config:c,stream:async function*(){streams++;}};}})});
 await assert.rejects(service.generate('s',{sourceMessageId:'m1'}),/变化/);assert.equal(streams,0);
});
test('automatic attempt history is bounded to the latest 500 distinct session and source pairs',async()=>{
 const f=fixture();for(let index=0;index<=500;index++)await f.service.generate('s'+index,{automatic:true});
 await assert.rejects(f.service.generate('s1',{automatic:true}),/already-attempted/);
 await f.service.generate('s0',{automatic:true});assert.equal(f.calls(),502);
});
test('source IDs and request control types fail closed before any LLM calls',async()=>{
 const f=fixture();for(const input of [null,[],{automatic:'true'},{sourceMessageId:''},{sourceMessageId:1}])await assert.rejects(f.service.generate('s',input));assert.equal(f.calls(),0);
 for(const id of [undefined,null,'',1,' '])assert.throws(()=>replySource([{...message,id}]));
 assert.throws(()=>replySource([{...message,content:[{type:'text',text:'before tool'},{type:'tool-call'}]}]));
 assert.throws(()=>replySource([message,{role:'tool'}]));
});
test('reply source reducer publishes only final text IDs and clears on new work',()=>{
 const initial=Object.freeze(initReplySource()),event={type:'assistant/message',data:{message}};
 const ready=foldReplySource(initial,event);assert.deepEqual(ready,{messageId:'m1'});assert.deepEqual(initial,{messageId:null});
 assert.equal(foldReplySource(ready,{type:'turn/end'}),ready);
 for(const type of ['user/message','turn/start','tool/call','tool/result'])assert.deepEqual(foldReplySource(ready,{type}),{messageId:null});
 for(const data of [
  {message:{...message,id:1}},
  {message:{...message,content:[{type:'reasoning',text:'private'}]}},
  {message:{...message,content:[{type:'text',text:' '}]}},
  {message:{...message,content:[...message.content,{type:'tool-call'}]}},
  {message,interrupted:true},
 ])assert.deepEqual(foldReplySource(ready,{type:'assistant/message',data}),{messageId:null});
 assert.equal(foldReplySource(initial,{type:'turn/start'}),initial);
});

test('injected draft resolver uses independent route and preserves source identity',async()=>{
 const f=fixture(),llm={prepareCall:async(c,_signal,configure)=>({config:configure(c,{reasoning:{efforts:[{id:'low'}]}}),stream:async function*(options){assert.equal(options.provider,'dedicated');assert.equal(options.model,'luna');yield{type:'text-delta',text:'draft'};yield{type:'finish',reason:{kind:'stop'}};}})};
 let source;const service=createReplyDraftService({getAgent:()=>f.agent,getLlm:()=>llm,resolveDraftRoute:async value=>{source=value;return{provider:'dedicated',model:'luna'};}});
 const result=await service.generate('s',{sourceMessageId:'m1'});assert.equal(source.id,'m1');assert.equal(source.provider,'p');assert.equal(result.provider,'dedicated');assert.equal(result.model,'luna');assert.equal(result.sourceMessageId,'m1');assert.deepEqual(message.source,{kind:'model',provider:'p',model:'m'});
});
test('resolver failures and source changes during route resolution dispatch no request',async()=>{
 const f=fixture();let calls=0;
 for(const resolveDraftRoute of [async()=>null,async()=>{throw Error('no Luna');},async()=>{f.agent.session.deriveMessages=()=>[user,{...message,id:'m2'}];return{provider:'draft',model:'luna'};}]){
  f.agent.session.deriveMessages=()=>[message];const service=createReplyDraftService({getAgent:()=>f.agent,getLlm:()=>({prepareCall:()=>{calls++;}}),resolveDraftRoute});await assert.rejects(service.generate('s',{sourceMessageId:'m1'}));
 }assert.equal(calls,0);
});

test('low reasoning chunks are omitted, not mistaken for draft or an off failure',async()=>{const f=fixture({chunks:[{type:'reasoning-delta',text:'PRIVATE_THOUGHT'},{type:'block-end',block:{type:'reasoning',text:'PRIVATE_THOUGHT'}},{type:'text-delta',text:'请先说明方案。'},{type:'finish',reason:{kind:'stop'}}]});const result=await f.service.generate('s');assert.equal(result.text,'请先说明方案。');assert.equal(result.reasoningEffort,'low');assert.ok(!JSON.stringify(result).includes('PRIVATE_THOUGHT'));});

const reviewUser={...user,content:[{type:'text',text:'模型回读做好给我验收'}]};
const delivery={...message,content:[{type:'text',text:'模型回读已完成，请验收。'}]};
const approval={kind:'candidate',intent:'accept',target:'模型回读',userId:1,userQuote:reviewUser.content[0].text,assistantId:2,assistantQuote:delivery.content[0].text,text:'模型回读验收通过。'};
const automatic={automatic:true,sourceMessageId:delivery.id};
const streamText=text=>[{type:'text-delta',index:0,text},{type:'block-end',index:0,block:{type:'text',text}},{type:'finish',reason:{kind:'stop'}}];
const noOffer=reason=>({kind:'none',reason,sourceMessageId:delivery.id,reasoningEffort:'low',sent:false});

test('v8 uses one prediction contract, a real model offer, and session-only counters',async()=>{
 const prompts=[];
 for(const auto of [true,false]){
  const text='怎么区分这两种情况？';
  const f=fixture({chunks:streamText(JSON.stringify({text}))});
  const {session}=f.agent,rows=[user,message];session.deriveMessages=()=>rows;
  const prefs={tone:'direct',length:'short'};f.service.stats('s',{preferences:prefs});
  const result=await f.service.generate('s',{automatic:auto});
  assert.equal(result.origin,'model');assert.equal(result.text,text);assert.ok(result.offerId);
  prompts.push(f.options().system);
  const data=JSON.parse(f.options().messages[0].content[0].text.split('\n').slice(1).join('\n'));
  assert.equal(data.interaction.trigger,auto?'automatic':'manual');assert.equal(data.interaction.autoSend,false);
  assert.deepEqual(data.style.preferences,prefs);
  const feedback={sourceMessageId:message.id,offerId:result.offerId,event:'inserted'};
  assert.ok(f.service.feedback('s',feedback));assert.equal(f.service.feedback('s',feedback),false);
  const sent={...user,id:'next',content:[{type:'text',text}]};rows.push(sent);f.service.committed(session,sent);
  const stats=f.service.stats('s');assert.equal(stats.attempts,1);assert.equal(stats.generated,1);assert.equal(stats.inserted,1);assert.equal(stats.sent,1);
  assert.ok(stats.last.contextEstimate>0&&stats.last.contextEstimate<=8000);assert.equal(stats.last.origin,'model');
  assert.ok(!JSON.stringify(stats).includes(text));assert.equal(f.calls(),1);
  const cleared=f.service.stats('s',{reset:true});assert.equal(cleared.last,null);assert.equal(cleared.sent,0);assert.deepEqual(cleared.preferences,prefs);
 }
 assert.equal(prompts[0],prompts[1]);assert.match(prompts[0],/预测/);
});
test('screenshot role reversal cannot pass either entry point, including plain output',async()=>{
 for(const automatic of [true,false]){
  const f=fixture({chunks:streamText('用这条回复实际生成一次；如果仍然失败，把提示和错误详情发我。')});
  f.agent.session.deriveMessages=()=>[{...user,content:[{type:'text',text:'回复建议还是不能用'}]},{...message,content:[{type:'text',text:'已切换回复建议渠道。如果这条回复结束后仍然失败，下一步检查请求阶段。'}]}];
  assert.equal((await f.service.generate('s',{automatic})).kind,'none');assert.equal(f.calls(),1);assert.equal(f.service.stats('s').generated,0);
 }
});

test('missing control followed by a repair and a visual check offers local feedback without a model',async()=>{
 const question='好像更新了一下 DSH 我们的思考强度滑块又没了';
 const report='已经修复，**工作台已在本机重新加载并生效。**\n| 飞船思考滑块 | 消失 | ✅ 已重新注册 |\n**现在重新打开右下角模型菜单，飞船滑块应该已经回来了。** 我还没有直接验证屏幕上的视觉效果。';
 for(const auto of [false,true]){
   const f=fixture(),rows=[{...user,content:[{type:'text',text:question}]},{...delivery,content:[{type:'text',text:report}]}];
   f.agent.session.deriveMessages=()=>rows;
   const result=await f.service.generate('s',{automatic:auto,sourceMessageId:delivery.id});
   assert.equal(result.kind,'candidate');assert.equal(result.intent,'visibility');assert.equal(result.origin,'local');
   assert.equal(result.text,'滑块回来了。');assert.equal(result.sent,false);assert.ok(result.offerId);assert.equal(result.provider,undefined);
   assert.ok(f.service.feedback('s',{offerId:result.offerId,sourceMessageId:delivery.id,event:'dismissed'}));
   assert.deepEqual(await f.service.generate('s'),noOffer('duplicate'));assert.equal(f.calls(),0);
 }
});

test('failed or unrelated repair cannot produce a positive local answer or fall through to a model',async()=>{
 for(const prefix of ['按钮已修复。','滑块修复失败。','滑块已修复，但尚未应用。','滑块已修复，重开后仍没回来。','滑块已修复。是否授权部署？','滑块已修复。要发布吗？']){
   const f=fixture();f.agent.session.deriveMessages=()=>[{...user,content:[{type:'text',text:'滑块不见了'}]},{...delivery,content:[{type:'text',text:prefix+'重新打开菜单，看看滑块是否出现。'}]}];
   assert.deepEqual(await f.service.generate('s',automatic),noOffer('observation'),prefix);assert.equal(f.calls(),0);
 }
});

test('both paths allow editable results but reject a role reversal; no automatic send',async()=>{
 const prompt='等我这条回复结束后，保持输入框为空，看看自动回复能否恢复。如果仍然报错，下一步就需要进一步定位具体的 API 错误。';
 const report={...delivery,content:[{type:'text',text:prompt}]};
 const request={...user,content:[{type:'text',text:'自动回复还没好'}]};
 const pledge='我会按你说的在回复结束后保持输入框为空，观察自动回复是否出现；如果仍然没有，我会把「回复建议」里的最新状态提示发给你，继续定位具体的 API 错误。';
 for(const auto of [true,false])for(const [text,reason] of [[pledge,'echo'],['我先试试，稍后再反馈。','echo'],['这项通过。','observation'],['自动回复出现了。','observation'],['仍然没出现。','observation']]){
   const raw=auto?JSON.stringify({text}):text;
   const f=fixture({chunks:streamText(raw)});f.agent.session.deriveMessages=()=>[request,report];
   const result=await f.service.generate('s',{automatic:auto});
   if(reason==='echo')assert.deepEqual(result,noOffer(reason));else {assert.equal(result.kind,'candidate');assert.equal(result.text,text);assert.equal(result.sent,false);}
   assert.equal(f.calls(),1);assert.equal(f.service.stats('s').sent,0);
 }
});

test('manual generation can abstain, but an independent task request and concise approval survive',async()=>{
 for(const [text,reason] of [['{"kind":"none"}','abstained'],['{"kind":"none","reason":"unsafe"}','unsafe'],['{"kind":"none","reason":"PRIVATE"}','invalid'],['{"kind":"candidate","text":"PRIVATE"}','invalid'],["I'll check and report back.",'echo'],['收到。','echo'],['请补上复现步骤。',null],['通过。',null]]){
   const f=fixture({chunks:streamText(text)});f.agent.session.deriveMessages=()=>[reviewUser,delivery];
   const result=await f.service.generate('s');
   if(reason)assert.deepEqual(result,noOffer(reason));else assert.equal(result.text,text);
   assert.equal(f.calls(),1);
 }
});

test('Host projection and source agree on DSH metadata; only genuine dialogue enters the auto request',async()=>{
 const metadata=[
  {role:'system',source:{kind:'system-prompt'}},{role:'developer',source:{kind:'tools'}},
  {role:'user',source:{kind:'model-selection',form:'notice'}},{role:'user',source:{kind:'runtime-context',form:'snapshot'}},
 ].map((m,i)=>({...m,id:'notice'+i,content:[{type:'text',text:'PRIVATE_NOTICE'}]}));
 const history=[reviewUser,metadata[0],delivery,...metadata.slice(1)];
 let state=initReplySource();for(const m of history)state=foldReplySource(state,{type:m.role+'/message',data:m.role==='user'?m:{message:m}});
 assert.equal(state.messageId,delivery.id);assert.equal(replySource(history).id,delivery.id);
 for(const kind of ['max-tokens','aborted','interrupted','error'])assert.equal(foldReplySource(state,{type:'turn/end',data:{reason:{kind}}}).messageId,null);
 for(const after of [user,{...user,source:{kind:'unknown'}},{...user,source:{kind:'agent',form:'relay'}},{...user,source:{kind:'user',form:'recall'}}]){
  assert.throws(()=>replySource([...history,after]));assert.equal(foldReplySource(state,{type:'user/message',data:after}).messageId,null);
 }
 const f=fixture({chunks:streamText(JSON.stringify({...approval,assistantId:3}))});f.agent.session.deriveMessages=()=>history;
 const result=await f.service.generate('s',automatic);assert.equal(result.kind,'candidate');assert.equal(result.text,approval.text);assert.equal(result.sent,false);
 assert.doesNotMatch(JSON.stringify(f.options().messages),/PRIVATE_NOTICE/);assert.equal(f.calls(),1);
});

test('no-context and disabled never invoke the LLM or use a previous request as evidence',async()=>{
 const f=fixture(),oversize={type:'text',text:'x'.repeat(22001)};
 for(const [i,history] of [[delivery],[reviewUser,{...delivery,content:[oversize]}],[reviewUser,{...user,id:'u2',content:[oversize]},delivery],[reviewUser,{...user,id:'u2',content:[{type:'image'}]},delivery],[{...reviewUser,id:null},delivery]].entries()){
  f.agent.session.deriveMessages=()=>history;assert.deepEqual(await f.service.generate('s'+i,automatic),noOffer('no-context'));
 }
 assert.equal(f.calls(),0);
 const disabled=createReplyDraftService({getAgent:()=>f.agent,getLlm:()=>assert.fail('disabled'),autoEnabled:()=>false});
 assert.deepEqual(await disabled.generate('s',automatic),noOffer('disabled'));
});

test('no-output reasons distinguish explicit abstention, bad schema and filtered evidence without quoting the model',async()=>{
 for(const [text,reason] of [['{"kind":"none"}','abstained'],['','invalid'],['NOT JSON','invalid'],['{"kind":"none","text":"PRIVATE"}','invalid'],[JSON.stringify({...approval,userQuote:'PRIVATE'}),'filtered'],[JSON.stringify({...approval,text:'同意部署。'}),'unsafe']]){
  const f=fixture({chunks:streamText(text)});f.agent.session.deriveMessages=()=>[reviewUser,delivery];
  assert.deepEqual(await f.service.generate('s',automatic),noOffer(reason));assert.equal(f.calls(),1);
 }
});

test('a dismissed offer from a new assistant source is duplicate, not another candidate',async()=>{
 const f=fixture({chunks:streamText(JSON.stringify(approval))});f.agent.session.deriveMessages=()=>[reviewUser,delivery];
 const first=await f.service.generate('s',automatic);assert.equal(first.kind,'candidate');
 assert.equal(f.service.feedback('s',{offerId:first.offerId,sourceMessageId:first.sourceMessageId,event:'dismissed'}),true);
 f.agent.session.deriveMessages=()=>[reviewUser,{...delivery,id:'m2'}];
 assert.deepEqual(await f.service.generate('s',{automatic:true,sourceMessageId:'m2'}),{...noOffer('duplicate'),sourceMessageId:'m2'});
});
