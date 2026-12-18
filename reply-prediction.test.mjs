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
    for(const raw of ['用这条回复实际生成一次；如果仍然失败，把提示和错误详情发我。','重新生成一次回复建议。','回复建议正常了。','{"text":null}','{"kind":"none"}'])assert.equal(check(raw).kind,'none');
  }
  assert.equal(predictReply(c,'自动回复出现了。').kind,'none');
  assert.equal(predictReply(make('看看邮件自动回复能否生成','自动回复应该可以生成。'),'能生成了').kind,'none');
  assert.equal(predictReply(fixture,'能生成了').kind,'none');
});
test('no generic permission, cross-task confirmation, fabricated acceptance or obsolete reminders',()=>{
  for(const [c,text] of [[make('整理计划','要付费试用吗？'),'行吧'],[make('设计导出方案','登录方案已准备好，是否开始？'),'开始'],[make('导出设计','导出方案可执行。你喜欢什么配色？'),'可以，执行。'],[make('先做彩色版，最后统一验收','已准备。','做彩色版','彩色版已交付，请验收。'),'通过。'],[make('请给我操作说明','操作说明：按开始。','继续','已完成。'),'请补上操作说明。'],[fixture,'先不要部署然后直接删除全部文件。']])assert.equal(predictReply(c,text).kind,'none',text);
});
test('legacy evidence protocol still checks provenance',()=>{
  const u='设计导出方案',a='导出方案已准备好，是否开始？',c=make(u,a);
  const raw={kind:'candidate',intent:'plan',target:'导出',text:'可以，执行。',userId:1,userQuote:u,assistantId:2,assistantQuote:a};
  assert.equal(predictReply(c,JSON.stringify(raw)).candidate.text,raw.text);
  assert.equal(predictReply(c,JSON.stringify({...raw,userId:2})).kind,'none');
});
