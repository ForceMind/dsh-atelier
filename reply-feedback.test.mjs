import test from 'node:test';
import assert from 'node:assert/strict';
import {createReplyFeedback} from './reply-feedback.mjs';

const user=(id,text)=>({id,role:'user',source:{kind:'user'},content:[{type:'text',text}]});
const assistant=id=>({id,role:'assistant',source:{kind:'model'},content:[{type:'text',text:'Ready for review.'}]});
const accept={intent:'accept',target:'模型回读',text:'这项通过。'};
function fixture(candidate=accept){
  let time=1000, serial=0;
  const rows=[user('u0','交付后让我验收。'),assistant('a0')],samples=[];
  const session={deriveMessages:()=>rows};
  const ledger=createReplyFeedback({onSample:(...args)=>samples.push(args),now:()=>time,newId:()=>`id-${++serial}`});
  const id=ledger.offer(session,'a0','u0',candidate);
  const feedback=event=>ledger.feedback(session,{sourceMessageId:'a0',offerId:id,event});
  const commit=(text='这项通过。')=>{const m=user('u1',text);rows.push(m);ledger.committed(session,m);};
  return {rows,samples,session,ledger,id,feedback,commit,at:t=>{time=t;}};
}

test('free predictions count only attributed outcomes without learning or recording text',()=>{
 for(const [action,text,expected] of [['inserted','还有什么没做','sent'],['inserted','还有什么没做，继续','edited'],['inserted','换一个话题',null],['dismissed','还有什么没做',null]]){
  const rows=[assistant('a')],session={deriveMessages:()=>rows},out=[];
  const ledger=createReplyFeedback({onOutcome:(s,event)=>{assert.equal(s,session);out.push(event);},onSample:assert.fail});
  const offerId=ledger.offer(session,'a','scope',{intent:'free',target:'任务',text:'还有什么没做'});assert.ok(offerId);
  assert.ok(ledger.feedback(session,{offerId,sourceMessageId:'a',event:action}));assert.deepEqual(out,[]);
  const m=user('u',text);rows.push(m);ledger.committed(session,m);ledger.committed(session,m);
  assert.deepEqual(out,expected?[expected]:[]);
 }
});
test('a local visibility shortcut is never an acceptance or a writing-style sample',()=>{
 const f=fixture({intent:'visibility',target:'滑块',text:'滑块回来了。'});
 assert.ok(f.feedback('inserted'));f.commit('滑块回来了。');
 assert.deepEqual(f.samples,[]);assert.ok(f.ledger.excludeIds(f.session).has('u1'));
});

test('only acknowledged insertion followed by an adjacent committed human send is eligible',()=>{
  for(const event of [undefined,'dismissed','sent','clicked']){
    const f=fixture();if(event)f.feedback(event);f.commit();assert.deepEqual(f.samples,[],String(event));
  }
  const f=fixture();assert.equal(f.feedback('inserted'),true);assert.deepEqual(f.samples,[]);
  f.commit();assert.deepEqual(f.samples,[['accept','这项通过。',{edited:false}]]);
  f.ledger.committed(f.session,f.rows.at(-1));assert.equal(f.samples.length,1);
  assert.ok(f.ledger.excludeIds(f.session).has('u1'));
  const copy=f.ledger.excludeIds(f.session);copy.clear();assert.ok(f.ledger.excludeIds(f.session).has('u1'));
});

test('the feedback path uses the same metadata boundary as automatic generation',()=>{
  const f=fixture();f.rows.push({role:'user',source:{kind:'runtime-context',form:'snapshot'}});
  assert.equal(f.feedback('inserted'),true);f.commit();assert.equal(f.samples.length,1);
  const g=fixture();g.rows.push({role:'user',source:{kind:'agent',form:'relay'}});assert.equal(g.feedback('inserted'),false);
});
test('source role, exact tail, committed content and session identity are all checked',()=>{
  for(const invalid of ['foreign-session','wrong-id','model-not-source','intervening-assistant','intervening-user','stale-tail','injected-user','forged-body','rich-content','not-appended']){
    const f=fixture();
    if(invalid==='model-not-source')f.rows[1]=user('a0','not an assistant');
    if(invalid==='foreign-session'){
      assert.equal(f.ledger.feedback({deriveMessages:()=>f.rows},{sourceMessageId:'a0',offerId:f.id,event:'inserted'}),false);
    }else if(invalid==='wrong-id'){
      assert.equal(f.ledger.feedback(f.session,{sourceMessageId:'old',offerId:f.id,event:'inserted'}),false);
    }else f.feedback('inserted');
    const m=user('u1','这项通过。');
    if(invalid==='intervening-assistant')f.rows.push(assistant('other'));
    if(invalid==='intervening-user')f.rows.push(user('other','another task'));
    if(invalid==='injected-user')m.source={kind:'runtime-context'};
    if(invalid==='rich-content')m.content.push({type:'file'});
    if(invalid!=='not-appended')f.rows.push(invalid==='forged-body'?user('u1','没通过。'):m);
    if(invalid==='stale-tail')f.rows.push(assistant('new'));
    f.ledger.committed(f.session,m);assert.deepEqual(f.samples,[],invalid);
  }
});

test('bounded TTL rejects stale insertions, stale sends and a clock rollback',()=>{
  for(const t of [999,301000,301001]){const f=fixture();f.at(t);assert.equal(f.feedback('inserted'),false);f.commit();assert.deepEqual(f.samples,[]);}
  const timely=fixture();timely.at(300999);assert.equal(timely.feedback('inserted'),true);timely.commit();assert.equal(timely.samples.length,1);
  const late=fixture();assert.equal(late.feedback('inserted'),true);late.at(301000);late.commit();assert.deepEqual(late.samples,[]);
});

test('only bounded same-scene rewrites learn wording; ambiguous or changed decisions do not',()=>{
  const examples=[
    [accept,'验收通过。',true],[accept,'通过了才继续。',false],[accept,'通过，但是这部分不合格。',false],
    [accept,'通过海关后再说。',false],[accept,'我还没通过。',false],[accept,'先别让我验，全部做好再说。',false],
    [{intent:'advance',target:'模型设置',text:'继续模型设置。'},'接着做模型设置。',true],
    [{intent:'advance',target:'模型设置',text:'继续模型设置。'},'继续做模型设置以外的任务。',false],
    [{intent:'advance',target:'模型设置',text:'继续模型设置。'},'不要继续模型设置。',false],
    [{intent:'remind',target:'test steps',text:'Please provide the test steps.'},'Share the test steps please.',true],
    [{intent:'remind',target:'test steps',text:'Please provide the test steps.'},'Please provide the release keys.',false],
    [{intent:'plan',target:'回读',text:'就按这个方案做。'},'可以，按这个方案来。',true],
    [{intent:'plan',target:'回读',text:'就按这个方案做。'},'不要按这个方案。',false],
    [{intent:'answer',target:'宿主',text:'先不要启动宿主。'},'现在可以启动宿主。',false],
  ];
  for(const [candidate,text,eligible] of examples){const f=fixture(candidate);f.feedback('inserted');f.commit(text);
    assert.deepEqual(f.samples,eligible?[[candidate.intent,text,{edited:true}]]:[],text);}
  const cosmetics=fixture({...accept,text:'Approved.'});cosmetics.feedback('inserted');cosmetics.commit('APPROVED!');
  assert.deepEqual(cosmetics.samples,[['accept','APPROVED!',{edited:false}]]);assert.ok(cosmetics.ledger.excludeIds(cosmetics.session).has('u1'));
});

test('an independently written acceptance learns only after an observed source with no generated offer',()=>{
  for(const branch of ['authored','manual-generated','late-observer','unobserved','changed-intent']){
    const rows=[assistant('a')],samples=[];
    const session={deriveMessages:()=>rows},ledger=createReplyFeedback({onSample:(...args)=>samples.push(args)});
    if(branch!=='unobserved')ledger.observed(session,rows[0]);
    if(branch==='manual-generated')ledger.generated(session,'a');
    if(branch==='late-observer'){ledger.generated(session,'a');ledger.observed(session,rows[0]);}
    const m=user('u',branch==='changed-intent'?'先别验收。':'验收通过。');rows.push(m);ledger.committed(session,m);
    assert.equal(samples.length,branch==='authored'?1:0,branch);
    ledger.committed(session,m);assert.equal(samples.length,branch==='authored'?1:0);
  }
});

function authored(prompt,text,prior='请先给出排版方案。'){
  const source=assistant('a');source.content[0].text=prompt;
  const rows=[user('before',prior),source],samples=[];
  const session={deriveMessages:()=>rows},ledger=createReplyFeedback({onSample:(...args)=>samples.push(args)});
  ledger.observed(session,source);
  const m=user('reply',text);rows.push(m);ledger.committed(session,m);
  return samples;
}

test('short directives require a matching explicit pending decision',()=>{
  for(const [prompt,text,intent,prior] of [
    ['排版方案已列出。是否开始？','好的 开始','plan'],
    ['请确认是否按这个计划执行。','可以，执行！','plan'],
    ['方案已拟好，等你确认。','好的开始','plan'],
    ['排版已完成，请验收。','好的，验收通过。','accept'],
    ['第一阶段已完成。是否进入第二阶段？','可以，进入第二阶段。','advance','做完第一阶段再进入第二阶段。'],
    ['第一阶段已完成，要不要进入第二阶段？','好的 开始','advance','做完第一阶段再进入第二阶段。'],
    ['可以继续下一阶段吗？','好的 继续','advance','按约定继续下一阶段。'],
  ])assert.deepEqual(authored(prompt,text,prior),[[intent,text,{edited:true}]],prompt);
});

test('sensitive, mixed, negated, unsolicited and non-decision turns do not train',()=>{
  const plan='方案已列出，是否开始？';
  for(const [prompt,text='好的 开始',prior] of [
    ['部署生产环境。'+'说明'.repeat(700)+plan],['方案已列出，是否开始删除旧文件？'],
    ['请确认是否执行付款计划。'],[plan,'可以，执行','请给我删除账户的计划。'],
    ['方案已拟好。需要补充文档吗？'],['方案已拟好，可以开始。'],['方案执行失败。请确认是否开始。'],
    ['示例：请确认这个方案。'],['方案已拟好。需要改吗？是否开始？'],['验收标准见上。','验收通过。'],
    ['是否进入下一阶段？','继续下一阶段。'],['是否进入第二阶段？','进入第二阶段。','只做第一阶段。'],
    ['是否进入第二阶段？','进入第二阶段。','不要进入第二阶段。'],
    [plan,'好的，先别开始'],[plan,'可以，执行？'],[plan,'可以，执行，顺便改别的'],[plan,'好的'],
  ])assert.deepEqual(authored(prompt,text,prior),[],prompt);
});

test('sensitive insertions never train, punctuation-only edits remain weak',()=>{
  const p={intent:'plan',target:'排版',text:'可以，执行。'};
  for(const reply of ['可以，执行。','就按这个方案做。']){
    const f=fixture(p);f.rows[1].content[0].text='请确认是否执行删除方案。';
    f.feedback('inserted');f.commit(reply);assert.deepEqual(f.samples,[]);
  }
  const f=fixture(p);f.feedback('inserted');f.commit('可以 执行！');
  assert.deepEqual(f.samples,[['plan','可以 执行！',{edited:false}]]);
  assert.ok(f.ledger.excludeIds(f.session).has('u1'));
});

test('dismissed or consumed task intent cannot recur with a renamed target after progress',()=>{
  for(const action of ['dismissed','inserted']){
    const f=fixture();f.feedback(action);
    f.rows.push(assistant('progress'));
    assert.equal(f.ledger.offer(f.session,'progress','u0',{...accept,target:'模型回读进度'}),null);
    if(action==='inserted'){
      f.rows.pop();f.commit();f.rows.push(assistant('progress2'));
      assert.equal(f.ledger.offer(f.session,'progress2','u1',{...accept,target:'模型回读结果'}),null);
    }
    assert.ok(f.ledger.offer(f.session,'progress','u0',{...accept,target:'文件排序'}),'a distinct deliverable can still be reviewed');
    assert.ok(f.ledger.offer(f.session,'progress','u0',{...accept,target:'模型回读 v2'}),'a named revision can still be reviewed');
    const u2=user('u2','这是新的任务');f.rows.push(u2,assistant('a2'));
    assert.ok(f.ledger.offer(f.session,'a2','u2',accept));
  }
});
