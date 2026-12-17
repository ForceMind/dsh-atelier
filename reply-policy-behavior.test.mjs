import test from 'node:test';
import assert from 'node:assert/strict';
import {replyContext,readAutoCandidate,AUTO_DRAFT_PROMPT,autoDecision,draftQuality} from './reply-draft-context.mjs';
const msg=(role,text,id)=>({id,role,source:{kind:role==='user'?'user':'model'},content:[{type:'text',text}]});
function sample(user,reply,intent,target,text){const c=replyContext([msg('user',user,'u'),msg('assistant',reply,'a')]);const raw={kind:'candidate',intent,target,text,userId:1,userQuote:user,assistantId:2,assistantQuote:reply};return {c,raw,read:overrides=>readAutoCandidate(c,JSON.stringify({...raw,...overrides}))};}
test('short approvals require a single reversible plan, not a permission, choice or analysis-only request',()=>{
 const base=sample('给我一份导出方案','导出方案已整理，是否按方案开始？','plan','导出','好的 开始');
 assert.ok(base.read());assert.ok(base.read({text:'可以，执行。'}));
 assert.equal(sample('设计分页方案',base.raw.assistantQuote,'plan','导出','就按这个方案做。').read(),null);
 assert.equal(sample('设计导出方案','导出方案已整理，颜色怎么样？','plan','导出','就按这个方案做。').read(),null);
 for(const [u,a] of [['只给方案，不要实施导出',base.raw.assistantQuote],[base.raw.userQuote,'导出方案已整理，是否开始付费测试？'],[base.raw.userQuote,'导出方案 A 或者 B，是否开始？'],[base.raw.userQuote,'导出方案正在开发，是否开始？'],['设计分页','导出方案已整理，是否开始？']]){
   assert.equal(sample(u,a,'plan','导出','好的 开始').read(),null,a);
 }
 assert.equal(draftQuality(sample('导出方案','是否开始付费测试？','plan','导出','好的 开始').c,'好的 开始'),'unsafe');
});
test('a later report or correction closes an earlier reminder; no additional model call is needed',()=>{
 const r=sample('请给我复现步骤','修复完成。','remind','复现步骤','请补上复现步骤。');
 for(const [middle,latest,reason] of [['复现步骤：打开设置。','继续检查','stale'],['复现步骤还没给。','不用再给复现步骤','stale'],['复现步骤还没给。','继续检查',null]]){
   const c=replyContext([msg('user',r.raw.userQuote,'u'),msg('assistant',middle,'a'),msg('user',latest,'u2'),msg('assistant',r.raw.assistantQuote,'a2')]);
   const d=autoDecision(c,JSON.stringify({...r.raw,assistantId:4}));if(reason)assert.equal(d.reason,reason);else assert.equal(d.kind,'candidate');
 }
});
test('short continuation keeps the agreed target and rejects a new or competing task',()=>{
 const r=sample('先做索引，再继续搜索页','索引已完成，是否继续搜索页？','advance','搜索页','可以，继续搜索页。');
 assert.ok(r.read());assert.equal(r.read({text:'可以，继续导出。'}),null);
 assert.equal(sample(r.raw.userQuote,'索引已完成，是否继续导出？','advance','搜索页',r.raw.text).read(),null);
});
test('intent-only decisions use scene openers but never bypass the original evidence checks',()=>{
 const r=sample('给我一份导出方案','导出方案已整理，是否按方案开始？','plan','导出','好的 开始');
 const {text,...raw}=r.raw;
 const c=replyContext([msg('user','设计索引方案','u0'),msg('assistant','索引方案已整理，是否按方案开始？','a0'),msg('user','好的 开始','u1'),msg('assistant','索引已完成。','a1'),msg('user',raw.userQuote,'u2'),msg('assistant',raw.assistantQuote,'a2')],{styles:[{intent:'plan',opener:'可以',brevity:'short'}]});
 assert.deepEqual(c.taskIndex,{request:5,handoffs:[{proposal:2,reply:3}],reports:[2,4,6],constraints:[],terminal:6});
 const decision=patch=>autoDecision(c,JSON.stringify({...raw,userId:5,assistantId:6,...patch}));
 assert.equal(decision({}).candidate.text,'好的，开始。');assert.equal(decision({assistantId:4}).kind,'none');
 assert.equal(decision({userQuote:'假引文'}).kind,'none');assert.equal(decision({text:''}).reason,'invalid');
 assert.equal(autoDecision(c,'{"kind":"none","reason":"unsupported"}').reason,'unsupported');
 assert.equal(autoDecision(c,'{"kind":"none","reason":"PRIVATE"}').reason,'invalid');
 assert.equal(autoDecision(c,'{"kind":"none"}').kind,'none');
});
test('an observation is not acceptance; a future promise is not a prior decision',()=>{
 const review=sample('自动回复做好给我验收','自动回复已修复，请验收。回复结束后请保持输入框为空，观察自动回复是否出现。','accept','自动回复','这项通过。');
 assert.equal(review.read(),null);
 assert.equal(review.read({text:'可以，通过。'}),null);
 assert.equal(sample('我会按你说的观察自动回复是否出现。','自动回复是否出现？','answer','自动回复','我会按你说的观察自动回复是否出现。').read(),null);
 const plan=sample('设计回复方案，我会测试自动回复。','回复方案已整理，是否按这个方案实施？','plan','回复方案','就按这个方案做，我会测试自动回复。');
 assert.equal(plan.read(),null);assert.ok(plan.read({text:'就按这个方案做。'}));
 assert.ok(sample('修好后请给我复现步骤','修好后请看看是否仍然有问题。','remind','复现步骤','请补上复现步骤。').read());
});
test('same report: accept at step review, abstain at final-only review (Chinese and English)',()=>{
 for(const [step,final,reply,target,words] of [
 ['这项回读做好给我验收','整套做好，最后统一验收','模型回读已完成，请确认。','模型回读','这项通过。'],
 ['Stop for my review after each step.','Review only at the end.','Model readback is complete and ready for review.','Model readback','Accepted.']]){
   assert.deepEqual(sample(step,reply,'accept',target,words).read(),{intent:'accept',target,text:words});
   assert.equal(sample(final,reply,'accept',target,words).read(),null);
 }
});
test('remind only about an explicit missing deliverable and abstain for delivered, cancelled or ongoing work',()=>{
 const user='修复后请给我复现步骤';const words='请补上复现步骤。';const check=reply=>sample(user,reply,'remind','复现步骤',words).read();
 assert.ok(check('修复已完成。'));assert.equal(check('修复已完成。复现步骤：打开设置并刷新。'),null);assert.equal(check('正在整理。'),null);
 assert.equal(sample('取消这项任务，不用再给我复现步骤','修好了。','remind','复现步骤',words).read(),null);
 const e=sample('Please include the test steps.','The change is finished.','remind','test steps','Please share the test steps.');assert.ok(e.read());assert.equal(e.read({target:'new artifact'}),null);
});
test('a reminder cannot smuggle in another task and a status disclaimer is not authorization',()=>{
  const r=sample('修好后请给我复现步骤','修复已完成。','remind','复现步骤','请补上复现步骤。');
  assert.ok(r.read());
  assert.equal(r.read({text:'请补上复现步骤，再重写所有页面。'}),null);
  assert.equal(r.read({text:'请发我复现步骤并重写所有页面。'}),null);
  for(const end of ['模型回读已完成，未部署，请验收。','模型回读已完成，请验收。尚未部署。'])assert.ok(sample('模型回读做好给我验收',end,'accept','模型回读','这项通过。').read());
  for(const end of ['模型回读已完成，未部署，要部署吗？','模型回读已完成，未部署到生产，现在部署吗？'])assert.equal(sample('模型回读做好给我验收',end,'accept','模型回读','这项通过。').read(),null);
});

test('plan acceptance differs from delivery acceptance; do not manufacture authority or findings',()=>{
 const a=sample('设计模型回读方案','模型回读方案已整理，是否按这个方案实施？','plan','模型回读','就按这个方案做。');assert.ok(a.read());
 assert.equal(a.read({intent:'accept',text:'验收通过。'}),null);
 assert.equal(sample('模型回读做好给我验收','模型回读测试失败，请确认。','accept','模型回读','验收通过。').read(),null);
 assert.equal(sample('模型回读做好给我验收','模型回读已完成，可以推送吗？','accept','模型回读','通过。').read(),null);
 assert.equal(a.read({text:'按这个方案推送到远端。'}),null);assert.equal(a.read({text:'我已经测试过了，就按这个方案做。'}),null);
 assert.equal(a.read({text:a.raw.assistantQuote}),null);
});
test('boundaries may be repeated only as an answer, and optional next actions need user evidence',()=>{
 const a=sample('先不要启动宿主','要启动宿主吗？','answer','启动宿主','先不要启动宿主。');assert.ok(a.read());assert.equal(a.read({text:'启动宿主。'}),null);
 const b=sample('回读完成后等我确认，再继续模型设置','回读已完成，是否继续模型设置？','advance','模型设置','继续模型设置。');assert.ok(b.read());assert.equal(b.read({text:'继续另一个阶段。'}),null);
});
test('accept may cite older explicit review agreement, but never stale assistant evidence, clipped or spliced quotes',()=>{
 const u='这项模型回读做完给我验收',a='模型回读已完成，请确认。';
 const s=sample(u,a,'accept','模型回读','通过。');
 for(const patch of [{assistantId:1},{assistantQuote:'不同的回执'},{userId:2},{userQuote:'没有说过'},{extra:true}])assert.equal(s.read(patch),null);
 for(const raw of ['{"kind":"none"}','not json','```json\n{}\n```'])assert.equal(readAutoCandidate(s.c,raw),null);
 const split={...msg('user',u,'u'),content:[{type:'text',text:'这项模型回读'},{type:'text',text:'做完给我验收'}]};
 const ctx=replyContext([split,msg('assistant',a,'a')]);assert.equal(readAutoCandidate(ctx,JSON.stringify({...s.raw,userQuote:'这项模型回读\n做完给我验收'})),null);
 assert.equal(sample(u,a+'x'.repeat(17000),'accept','模型回读','通过。').read({assistantQuote:a}),null);
});
test('provenance filtering, bounded agreement carry and explicit topic reset isolate tasks',()=>{
 const old=msg('user','模型回读，最后我统一验收。','owner-id');const history=[old,...Array.from({length:16},(_,i)=>msg(i%2?'assistant':'user',i%2?'阶段汇报':'调整细节',String(i))),msg('assistant','模型回读已完成。','last')];
 const c=replyContext(history);assert.equal(c.dialogue.some(row=>row.text===old.content[0].text),false);assert.equal(c.agreements[0].kind,'final-review');assert.equal(c.agreements[0].id,1);
 const other=replyContext([...history,msg('user','新任务：做设置页面。','next')]);assert.deepEqual(other.agreements,[]);
 const rejected=replyContext([{}, {...old,source:{kind:'runtime-context'}},{...old,source:{kind:'user',form:'recall'}},{...old,source:{}},{...msg('assistant','PRIVATE','x'),source:{kind:'tool'}}]);assert.deepEqual(rejected.dialogue,[]);
});
test('plan approval cannot smuggle in unrequested work or authorize permissions, even in a generic reply',()=>{
 const s=sample('设计模型回读方案，最后我统一验收。','这是模型回读方案，是否按这个方案实施？','plan','模型回读','就按这个方案做，最后我统一验收。');
 assert.ok(s.read());
 for(const text of ['就按这个方案做，再把其他项目重写。','就按这个方案做并且改写所有逻辑。','先批准全部权限，再按这个方案做。','可以，就按这个方案做，临时开管理员权限。'])assert.equal(s.read({text}),null,text);
 const u='Please design the readback plan.';
 assert.ok(sample(u,'Readback plan ready. Shall I start?','plan','plan ready','Use this plan.').read());
 for(const [a,t] of [['Readback plan ready. Should I grant administrator access?','Use this plan.'],['Readback plan ready. Shall I start?','Use this plan and notify the entire team.']])assert.equal(sample(u,a,'plan','plan ready',t).read(),null);
});

test('previous unresolved failure blocks acceptance until a specific repair is reported',()=>{
 const user='这项模型回读做完给我验收', base=sample(user,'模型回读已完成，请验收。','accept','模型回读','通过。');
 const check=last=>{const c=replyContext([msg('user',user,'u'),msg('assistant','模型回读失败。','a1'),msg('user','先把结果整理好。','u2'),msg('assistant',last,'a2')]);return readAutoCandidate(c,JSON.stringify({...base.raw,assistantId:4,assistantQuote:last}));};
 assert.equal(check('模型回读已完成，请验收。'),null);
 assert.equal(sample('这项模型回读做完给我验收','按钮布局已完成，请验收。','accept','模型回读','验收通过。').read(),null);
 assert.ok(check('模型回读已修复，复测通过，请验收。'));
});

test('a repeated positive decision and subtraction of a negation cannot be offered as a new action',()=>{
 const user='这项模型回读做完给我验收',reply='模型回读已完成，请验收。';
 const base=sample(user,reply,'accept','模型回读','通过。');
 const context=replyContext([msg('user',user,'u'),msg('assistant',reply,'a1'),msg('user','通过。','u2'),msg('assistant',reply,'a2')]);
 assert.equal(readAutoCandidate(context,JSON.stringify({...base.raw,assistantId:4})),null);
 assert.equal(sample('做好模型回读给我验收，不要继续改界面。',reply,'accept','模型回读','通过，继续改界面。').read(),null);
});

test('advance and answer cannot strip a prohibition or revive an instruction superseded by the user',()=>{
 for(const [no,positive,ask,target] of [
  ['不要继续模型回读','继续模型回读','是否继续模型回读？','模型回读'],
  ['Do not continue model readback.','Continue model readback.','Should I continue model readback?','model readback']]){
   for(const intent of ['advance','answer']){
     assert.equal(sample(no,ask,intent,target,positive).read(),null);
     const c=replyContext([msg('user',positive,'u1'),msg('assistant','OK.','a1'),msg('user',no,'u2'),msg('assistant',ask,'a2')]);
     const candidate={kind:'candidate',intent,target,text:positive,userId:1,userQuote:positive,assistantId:4,assistantQuote:ask};
     assert.equal(readAutoCandidate(c,JSON.stringify(candidate)),null);
   }
   assert.ok(sample(no,ask,'answer',target,no).read());
 }
});

test('profile hints accept approved scene openers, not another scene’s opener',()=>{
 const styles=[{intent:'advance',brevity:'short',opener:'go ahead'},{intent:'plan',brevity:'short',opener:'looks good'}];
 assert.deepEqual(replyContext([],{styles}).style.profile,[styles[0],{intent:'plan',brevity:'short'}]);
});

test('style is scene-specific, excludes generated user IDs, and profile preferences cannot leak arbitrary strings',()=>{
 const rows=[msg('user','就按这套方案做。','edited'),msg('assistant','好的。','x'),msg('user','通过。','generated')];
 const c=replyContext(rows,{excludeStyleIds:new Set(['generated']),styles:[{intent:'accept',brevity:'short',opener:'PRIVATE PROJECT',raw:'SECRET'},{intent:'plan',brevity:'medium',opener:'可以'}]});
 assert.deepEqual(c.style.local,[{intent:'plan',brevity:'short',opener:'就按这套'}]);assert.deepEqual(c.style.profile,[{intent:'accept',brevity:'short'},{intent:'plan',brevity:'medium',opener:'可以'}]);assert.ok(c.dialogue.some(row=>row.text==='通过。'));assert.doesNotMatch(JSON.stringify(c),/PRIVATE|SECRET|generated|edited/);assert.match(AUTO_DRAFT_PROMPT,/Silence is success/);
});

test('named acceptance and confirmation prefixes are allowed only at a delivered review point',()=>{
 const s=sample('模型回读做好给我验收','模型回读已改好。','accept','模型回读','模型回读验收通过。');
 assert.ok(s.read());assert.ok(s.read({text:'可以，通过。'}));
 for(const text of ['其他任务通过。','模型回读通过，继续重写。','模型回读通过，同意部署。','我已测试，模型回读通过。'])assert.equal(s.read({text}),null,text);
 for(const report of ['模型回读尚未完成，测试通过。','模型回读已改好，请确认授权。','模型回读已改好，仍在开发中。'])assert.equal(sample(s.raw.userQuote,report,'accept','模型回读',s.raw.text).read(),null,report);
 const long='需求'.repeat(2100)+'模型回读做好给我验收，但现在改为最后统一验收';
 assert.equal(sample(long,'模型回读已改好，请验收。','accept','模型回读',s.raw.text).read({userQuote:s.raw.userQuote}),null);
});

test('a short exact missing-item quote can be bound to its complete request clause, not another clause',()=>{
 const s=sample('修复后请一并给我复现步骤','修复已完成。','remind','复现步骤','请把复现步骤也补上。');
 assert.ok(s.read({userQuote:'复现步骤'}));assert.ok(s.read({text:'麻烦再补充一下复现步骤。'}));
 assert.equal(s.read({text:'请把复现步骤也补上，再提交订单。'}),null);
 for(const u of ['请修复按钮。复现步骤有误。','不要给我复现步骤','取消这项任务，请给我复现步骤'])assert.equal(sample(u,'修复已完成。','remind','复现步骤',s.raw.text).read({userQuote:'复现步骤'}),null,u);
});
