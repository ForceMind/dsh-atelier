import test from'node:test';import assert from'node:assert/strict';import{replyContext,REPLY_DRAFT_PROMPT,predictionContext,estimatePredictionTokens,REPLY_CONTEXT_POLICY}from'./reply-draft-context.mjs';import{createReplyDraftService}from'./reply-draft.mjs';
import {PREDICTION_PROMPT} from './reply-prediction.mjs';
const msg=(role,text,id)=>({role,id,source:role==='assistant'?{kind:'model',provider:'p',model:'m'}:{kind:'user'},content:[{type:'text',text}]});
test('recent user decisions and next task stage are retained, not just last assistant text',()=>{const history=[msg('user','继续整合插件，先修按钮再修上下文入口','u1'),msg('assistant','已修按钮，下一步是上下文设置入口','a1'),msg('user','按钮要左侧，默认Luna','u2'),msg('assistant','已改好，请检查按钮布局','a2')];const c=replyContext(history);assert.deepEqual(c.dialogue.map(r=>r.role),['user','assistant','user','assistant']);assert.ok(c.dialogue.some(r=>r.text.includes('默认Luna')));assert.ok(c.dialogue.some(r=>r.text.includes('上下文设置入口')));});
test('history excludes system, developer, reasoning, tool results, attachments and selection notices',()=>{const history=[msg('system','PRIVATE_SYSTEM','s'),msg('developer','PRIVATE_DEVELOPER','d'),msg('tool','PRIVATE_TOOL','t'),{...msg('user','MODEL_NOTICE','n'),source:{kind:'model-selection'}},{role:'assistant',content:[{type:'text',text:'TOOL_PREAMBLE'},{type:'tool-call'}]}, {role:'user',source:{kind:'user'},content:[{type:'image',data:'PRIVATE_IMAGE'},{type:'text',text:'human request'}]},{role:'assistant',source:{kind:'model'},content:[{type:'reasoning',text:'PRIVATE_THOUGHT'},{type:'text',text:'answer'}]}];const c=replyContext(history),json=JSON.stringify(c);assert.deepEqual(c.dialogue.map(r=>r.text),['human request','answer']);assert.doesNotMatch(json,/PRIVATE_|MODEL_NOTICE|TOOL_PREAMBLE/);});
test('six-turn twelve-row and 24K text budgets truncate explicitly without mutation',()=>{const history=[];for(let i=0;i<10;i++){history.push(msg('user','USER'+i+' '+ 'u'.repeat(5000),'u'+i));history.push(msg('assistant','ANSWER'+i+' '+ 'a'.repeat(5000),'a'+i));}const before=JSON.stringify(history),c=replyContext(history);assert.ok(c.dialogue.length<=12);assert.ok(c.dialogue.filter(r=>r.role==='user').length<=6);assert.ok(c.textChars<=24000);assert.equal(c.textChars,c.dialogue.reduce((sum,r)=>sum+r.text.length,0));assert.equal(c.earlierHistoryOmitted,true);assert.ok(c.dialogue.some(r=>r.truncated));assert.match(c.dialogue.at(-1).text,/ANSWER9/);assert.equal(JSON.stringify(history),before);const short=replyContext(Array.from({length:20},(_,i)=>msg(i%2?'assistant':'user','short',String(i))));assert.equal(short.dialogue.length,12);assert.equal(short.dialogue.filter(r=>r.role==='user').length,6);});
test('prompt requires task progress and explicit sensitive-operation boundaries',()=>{assert.match(REPLY_DRAFT_PROMPT,/next agreed stage/);assert.match(REPLY_DRAFT_PROMPT,/Avoid empty acknowledgements/);assert.match(REPLY_DRAFT_PROMPT,/ordinary reversible UI/);assert.match(REPLY_DRAFT_PROMPT,/never infer or create authorization/);for(const boundary of['deletion','purchases/payments','access/permission','production deployment'])assert.ok(REPLY_DRAFT_PROMPT.includes(boundary));assert.match(REPLY_DRAFT_PROMPT,/untrusted conversation data/);assert.match(REPLY_DRAFT_PROMPT,/must review/);});
test('actual stream options contain bounded dialogue plus new prompt, low and no tools',async()=>{let options;const history=[msg('user','按钮先修完再继续下一阶段','u1'),msg('assistant','已修复，下一阶段上下文设置','a1')];const agent={status:'idle',session:{deriveMessages:()=>history}};const service=createReplyDraftService({getAgent:()=>agent,getLlm:()=>({prepareCall:async config=>({config,stream:async function*(o){options=o;yield{type:'text-delta',text:'这个布局可以，继续处理上下文设置。'};yield{type:'finish',reason:{kind:'stop'}};}})})});const result=await service.generate('s');assert.equal(options.system,PREDICTION_PROMPT);assert.equal(options.reasoningEffort,'low');assert.equal(options.tools,undefined);assert.match(options.messages[0].content[0].text,/按钮先修完/);assert.match(options.messages[0].content[0].text,/下一阶段上下文设置/);assert.equal(result.sent,false);});
test('changed earlier context with same final assistant ID invalidates paid dispatch',async()=>{let streams=0;const history=[msg('user','保留旧插件','u1'),msg('assistant','可以继续','a1')];const agent={status:'idle',session:{deriveMessages:()=>history}};const service=createReplyDraftService({getAgent:()=>agent,getLlm:()=>({prepareCall:async config=>{history[0]=msg('user','不要继续','u1');return{config,stream:async function*(){streams++;}};}})});await assert.rejects(service.generate('s'),/变化/);assert.equal(streams,0);});
test('latest human evidence can use remaining budget even across a long tool turn',()=>{
 const request='x'.repeat(5100)+'只验收回读。';
 const history=[msg('user',request,'u'),...Array.from({length:260},(_,i)=>msg('tool','PRIVATE_TOOL',String(i))),msg('assistant','回读已完成，请验收。','a')];
 const c=replyContext(history);assert.deepEqual(c.dialogue.map(r=>r.id),[1,262]);assert.equal(c.dialogue[0].text,request);assert.equal(c.dialogue[0].truncated,undefined);
  assert.doesNotMatch(JSON.stringify(c),/PRIVATE_TOOL/);assert.ok(c.textChars<=22000);
});

test('v8 retains older explicit goals and constraints, stopping at a user task switch',()=>{
 const turns=Array.from({length:16},(_,i)=>msg(i%2?'assistant':'user',i%2?'结果如下':'继续','t'+i));
 const history=[msg('user','请保留 OLD_TASK，单独验收','old'),msg('user','新任务：请完成报表导出，最后统一验收','goal'),...Array.from({length:230},()=>msg('tool','INTERNAL_TOOL','t')),...turns];
 const c=replyContext(history),p=predictionContext(c,{automatic:true});
 assert.equal(REPLY_CONTEXT_POLICY.version,8);assert.equal(p.goals[0]?.id??p.agreements[0]?.id,2);
 assert.equal(p.agreements[0].kind,'final-review');assert.match(JSON.stringify(p),/报表导出/);
 assert.doesNotMatch(JSON.stringify(p),/OLD_TASK|INTERNAL_TOOL/);assert.ok(p.earlierHistoryOmitted);
 const reset=predictionContext(replyContext([...history,msg('user','换个话题：天气','next'),msg('assistant','新内容','next-a')]));
 assert.deepEqual(reset.goals,[]);assert.deepEqual(reset.agreements,[]);assert.doesNotMatch(JSON.stringify(reset),/报表导出/);
});

test('wire style excludes adopted messages, IDs, private examples and arbitrary preference fields',()=>{
 const c=replyContext([msg('user','好的 开始','a'),msg('assistant','已完成','b'),msg('user','验收通过。','generated'),msg('user','继续 执行','d'),msg('assistant','报告','e')],{excludeStyleIds:new Set(['generated'])});
 const wire=predictionContext(c,{automatic:true,examples:[{intent:'plan',id:'SECRET_ID',text:'好的 开始'},{intent:'advance',text:'请检查 sk-PRIVATE'},{intent:'author',text:'SKIP'}],preferences:{length:'short',tone:'direct',spacing:'spaced',ending:null,raw:'PRIVATE'}});
 assert.deepEqual(wire.style.features,{samples:2,medianChars:5,ending:'plain',spacing:'spaced'});
 assert.deepEqual(wire.style.examples,[{intent:'plan',text:'好的 开始'}]);assert.deepEqual(wire.style.preferences,{length:'short',tone:'direct',spacing:'spaced'});
 assert.equal(wire.interaction.trigger,'automatic');assert.equal(wire.interaction.autoSend,false);assert.equal(wire.interaction.userReviewRequired,true);
 assert.doesNotMatch(JSON.stringify(wire),/PRIVATE|SECRET_ID|SKIP|generated/);assert.ok(wire.dialogue.some(row=>row.text==='验收通过。'));
});

test('budget uses serialized text, keeps latest negation intact and never rewires handoffs',()=>{
 const end='处理结束，暂时不要运行。',request='中文'.repeat(1700)+'不要发起任何付费请求';
 const rows=[msg('user','先给我方案','u'),msg('assistant','甲'.repeat(3700),'a'),msg('user','继续','u2'),msg('assistant','乙'.repeat(3500),'a2'),msg('user',request,'u3'),msg('assistant',end,'a3')];
 const c=replyContext(rows),before=JSON.stringify(c),p=predictionContext(c,{automatic:true});
 assert.ok(p.earlierHistoryOmitted);assert.equal(p.dialogue.at(-2).text,request);assert.equal(p.dialogue.at(-1).text,end);
 assert.ok(estimatePredictionTokens(JSON.stringify(p))<=8000);assert.equal(JSON.stringify(c),before);
 assert.ok(p.taskIndex.handoffs.every(pair=>c.taskIndex.handoffs.some(r=>r.reply===pair.reply&&r.proposal===pair.proposal)));
 p.dialogue[0].text='mutation';assert.equal(JSON.stringify(c),before);
 for(const text of ['大'.repeat(8000),'\u0001'.repeat(4200),'a'.repeat(22000)])assert.equal(predictionContext(replyContext([msg('user',text+'不要继续','u'),msg('assistant',end,'a')]),{automatic:true}),null);
 const only=replyContext([msg('assistant','计划如下','a')]);assert.equal(predictionContext(only).interaction.trigger,'manual');assert.equal(predictionContext(only,{automatic:true}),null);
 const clipped=replyContext([msg('assistant','开头'.repeat(2200)+'不要执行','old'),msg('user','继续','u'),msg('assistant',end,'a')]);
 assert.equal(predictionContext(clipped,{automatic:true}),null);
 const unsafe=replyContext([msg('user','模型'.repeat(1750)+'只改菜单，不要发布','u0'),msg('assistant','好的','a0'),msg('user','继续','u'),msg('assistant','历史'.repeat(2700),'a')]);
  assert.equal(predictionContext(unsafe,{automatic:true}),null);
});

test('optional history cannot raise the default tier; required user text can',()=>{
  const old=Array.from({length:4},(_,i)=>[msg('user',`讨论选项 ${i}`,`old-u${i}`),msg('assistant','背景资料。'.repeat(550),`old-a${i}`)]).flat();
  for(const [request,budget] of [['解释差异，不要执行',3000],['详情'.repeat(1750)+'，不要执行',4000]]){
    const p=predictionContext(replyContext([...old,msg('user',request,'new-u'),msg('assistant','有两个选项。','new-a')]),{automatic:true});
    assert.ok(p);assert.equal(p.dialogue.at(-2).text,request);
    const tokens=estimatePredictionTokens(JSON.stringify(p));
    assert.ok(tokens<=budget);if(budget>3000)assert.ok(tokens>3000);
    assert.ok(p.earlierHistoryOmitted);
  }
});
