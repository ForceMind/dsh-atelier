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
  for(const branch of ['authored','manual-generated','unobserved','changed-intent']){
    const rows=[assistant('a')],samples=[];
    const session={deriveMessages:()=>rows},ledger=createReplyFeedback({onSample:(...args)=>samples.push(args)});
    if(branch!=='unobserved')ledger.observed(session,rows[0]);
    if(branch==='manual-generated')ledger.generated(session,'a');
    const m=user('u',branch==='changed-intent'?'先别验收。':'验收通过。');rows.push(m);ledger.committed(session,m);
    assert.equal(samples.length,branch==='authored'?1:0,branch);
    ledger.committed(session,m);assert.equal(samples.length,branch==='authored'?1:0);
  }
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
