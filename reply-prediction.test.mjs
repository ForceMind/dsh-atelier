import test from 'node:test';
import assert from 'node:assert/strict';
import {replyContext} from './reply-draft-context.mjs';
import {PREDICTION_PROMPT,predictReply} from './reply-prediction.mjs';

const make=(...lines)=>replyContext(lines.map((text,i)=>({id:String(i),role:i%2?'assistant':'user',source:{kind:i%2?'model':'user'},content:[{type:'text',text}]})));
const fixture=make('分析两个方案','两种方式性能不同，主要差异在延迟和内存。');
test('simple predictions retain natural wording and do not need citations',()=>{
  assert.match(PREDICTION_PROMPT,/不是教用户/);
  for(const automatic of [false,true])for(const text of ['那延迟呢？','具体说说','What is the difference?']){
    for(const raw of [text,JSON.stringify({text})])assert.deepEqual(predictReply(fixture,raw,{automatic}).candidate,{text,intent:'free',target:text});
  }
});
test('empty, untrusted, malformed and leaked data fail closed',()=>{
  for(const raw of ['NOT JSON','',null,'{}','null','[1]','{"text":42}','{"text":"hi","private":true}','{"text":null,"reason":"PRIVATE"}','one\ntwo','secret\u200btoken','助手：我来解决。','Bearer sk-123456789','a'.repeat(241)]){
    const result=predictReply(fixture,raw);assert.equal(result.kind,'none',String(raw));assert.doesNotMatch(JSON.stringify(result),/PRIVATE|123456789/);
  }
  assert.deepEqual(predictReply(fixture,'{"text":null}'),{kind:'none',reason:'abstained'});
  assert.equal(predictReply(fixture,'{"text":null,"reason":"needs_user_input"}').reason,'observation');
});
test('generation verification requires this model output and a matching task; it is not automatic delivery or quality proof',()=>{
  const c=make('看看回复建议能否生成','回复建议模型已切换，确认候选能否生成。');
  for(const automatic of [true,false]){
    const check=raw=>predictReply(c,raw,{automatic});
    assert.equal(check('能生成了').candidate.text,'能生成了');
    for(const raw of ['用这条回复实际生成一次；如果仍然失败，把提示和错误详情发我。','重新生成一次回复建议。','{"text":null}','{"kind":"none"}'])assert.equal(check(raw).kind,'none');
    assert.equal(check('回复建议正常了。').candidate.text,'回复建议正常了。');
  }
  assert.equal(predictReply(c,'自动回复出现了。').kind,'candidate');
  assert.equal(predictReply(make('看看邮件自动回复能否生成','自动回复应该可以生成。'),'能生成了').kind,'candidate');
  assert.equal(predictReply(fixture,'能生成了').kind,'candidate');
});
test('stale tasks and duplicate reminders do not resurface',()=>{
  for(const [c,text] of [[make('设计导出方案','登录方案已准备好，是否开始？'),'开始'],[make('先做彩色版，最后统一验收','已准备。','做彩色版','彩色版已交付，请验收。'),'通过。'],[make('请给我操作说明','操作说明：按开始。','继续','已完成。'),'请补上操作说明。']])assert.equal(predictReply(c,text).kind,'none',text);
  for(const text of ['行吧','可以','同意付费测试。','好的，执行。','我已经测试通过。','还是没好'])assert.equal(predictReply(make('整理计划','要付费试用吗？'),text).candidate.text,text);
});
test('sensitive approval remains a candidate because it is never auto-sent',()=>{
 const c=make('是否部署到生产？','生产部署方案已整理，是否现在部署？');
 const result=predictReply(c,'可以，部署。');
 assert.equal(result.kind,'candidate');assert.equal(result.candidate.intent,'free');assert.equal(result.candidate.text,'可以，部署。');
});
test('bare continue is not shown without a concrete object',()=>{
   assert.match(PREDICTION_PROMPT,/在短句中点名/);
   const ambiguous=make('整理计划','方案 A 和方案 B 各有取舍，请决定下一步。');
   const specific=make('整理模型设置','模型设置方案已准备，是否继续模型设置？');
   for(const automatic of [true,false]){
     for(const text of ['继续','好的，继续。','那就继续吧','下一步','Please continue.']){
       assert.equal(predictReply(ambiguous,text,{automatic}).kind,'none',text);
       assert.equal(predictReply(specific,JSON.stringify({text}),{automatic}).kind,'none',text);
     }
     for(const text of ['继续模型设置','可以。'])assert.equal(predictReply(specific,text,{automatic}).candidate.text,text);
   }
});
test('legacy evidence protocol still checks provenance',()=>{
  const u='设计导出方案',a='导出方案已准备好，是否开始？',c=make(u,a);
  const raw={kind:'candidate',intent:'plan',target:'导出',text:'可以，执行。',userId:1,userQuote:u,assistantId:2,assistantQuote:a};
  assert.equal(predictReply(c,JSON.stringify(raw)).candidate.text,raw.text);
  assert.equal(predictReply(c,JSON.stringify({...raw,userId:2})).kind,'none');
});
