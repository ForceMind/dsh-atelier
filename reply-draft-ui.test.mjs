import test from'node:test';import assert from'node:assert/strict';import{generateReplyDraft,acceptReplyDraft,replyDraftTab,scheduleReplyDraft,replyIdleDependencies,observeReplyDraftEditor,observeReplyComposer,replyDraftStatus,installReplyDraft,loadReplyOptions,replySuggestionStyles,restoreReplyCandidate,dismissReplyDraft,applyReplyDraftOutcome,requestReplyStyle}from'./reply-draft-ui.mjs';
function fixture(){const inserts=[],calls=[];const state={sessionId:'s1',sourceMessageId:'a1',epoch:1,touch:0,editable:true,composing:false,editor:{},input:{draft:'',attachmentIds:[],draftRev:2,phase:'plain',occurrences:[]},session:{openState:'open',running:false,removed:false,pendingSubmissions:[]},actions:{captureInsertion:()=>({start:0,end:0,draftRev:2}),insertText:(...args)=>{inserts.push(args);return true;}}};let resolve;const call=(...args)=>{calls.push(args);return new Promise(r=>{resolve=r;});};return{state,inserts,calls,start:()=>generateReplyDraft({read:()=>({...state}),call}),finish:()=>resolve({text:'先列出步骤。',sourceMessageId:'a1',reasoningEffort:'low'})};}
import {replyDraftFailureKey,requestReplyStats} from './reply-draft-ui.mjs';
test('v8 manual and automatic free suggestions require attributed IDs; only visibility can be local',async()=>{
 const {state}=fixture();
 for(const automatic of [true,false]){
  const base={kind:'candidate',origin:'model',intent:'free',text:'为什么？',sent:false,sourceMessageId:'a1',offerId:'o1',reasoningEffort:'low'};
  const get=patch=>generateReplyDraft({automatic,read:()=>state,call:async()=>({...base,...patch})});
  assert.deepEqual((await get({})).result,base);
  for(const patch of [{offerId:''},{offerId:undefined},{offerId:' x'},{intent:'invalid'},{origin:'local'},{origin:'other'},{origin:'model',intent:'advance',offerId:undefined}])assert.equal((await get(patch)).reason,'invalid');
 }
});
test('session controls send exact fields and discard extraneous text in stats',async()=>{
 const calls=[],preferences={length:'auto',tone:'direct'};
 const call=async(action,payload)=>{calls.push([action,payload]);return {attempts:3,generated:2,inserted:1,dismissed:1,sent:1,edited:0,preferences:{...preferences,raw:'PRIVATE'},last:{durationMs:123,contextEstimate:1414,origin:'model',key:'PRIVATE',text:'PRIVATE'}};};
 const stats=await requestReplyStats(call,'s1');assert.equal(stats.last.key,'none');assert.ok(!JSON.stringify(stats).includes('PRIVATE'));
 await requestReplyStats(call,'s1',{preferences:{...preferences,raw:'PRIVATE'}});await requestReplyStats(call,'s1',{reset:true});
 for(const patch of [{preferences:{length:'raw',tone:'direct'}},{reset:true,preferences},{reset:false},{send:true}])await assert.rejects(requestReplyStats(call,'s1',patch));
 assert.deepEqual(calls,[['reply-stats',{sessionId:'s1'}],['reply-stats',{sessionId:'s1',preferences}],['reply-stats',{sessionId:'s1',reset:true}]]);
});
test('example deletion sends only an identifier and disabled samples never return to the panel',async()=>{
 const calls=[],item={id:'ex1',intent:'plan',text:'好的 开始',raw:'PRIVATE'};
 const call=async(action,payload)=>{calls.push([action,payload]);return {enabled:true,styles:[],examples:{enabled:payload.op==='examples-on',items:[item]}};};
 const yes=await requestReplyStyle(call,'examples-on');assert.equal(yes.examples.items.length,1);assert.ok(!JSON.stringify(yes).includes('PRIVATE'));
 assert.deepEqual((await requestReplyStyle(call,'examples-off')).examples.items,[]);
 await requestReplyStyle(call,'remove-example','ex1');assert.deepEqual(calls.at(-1),['reply-style',{op:'remove-example',id:'ex1'}]);
 await assert.rejects(requestReplyStyle(call,'remove-example',' '));await assert.rejects(requestReplyStyle(call,'read','ex1'));assert.equal(calls.length,3);
});
test('message-only RPC errors and abstentions render distinct, localized, allowlisted statuses',async()=>{
 const {state}=fixture(),cn=new Set(),en=new Set();
  for(const key of ['auth','forbidden','limited','server','timeout','timeout-route','timeout-prepare','timeout-first-output','timeout-stream','timeout-upstream','cancelled','network','low','model','output','failed','changed','unsafe','stale','in-progress','unsupported']){
  if(['unsafe','stale','in-progress','unsupported'].includes(key)){
   const result=await generateReplyDraft({read:()=>state,call:async()=>({kind:'none',reason:key,sourceMessageId:'a1',sent:false,reasoningEffort:'low'})});
   assert.equal(result.reason,key);
  }else assert.equal(replyDraftFailureKey({message:`RPC: [reply-draft:${key}] sk-PRIVATE`}),key);
  const last={...state,key};cn.add(replyDraftStatus(last,state,zh=>zh));en.add(replyDraftStatus(last,state,(_,english)=>english));
 }
  assert.equal(cn.size,21);assert.equal(en.size,21);
 assert.equal(replyDraftFailureKey(Error('[reply-draft:constructor] sk-PRIVATE')),'failed');
 assert.equal(replyDraftFailureKey('already-attempted'),'already-attempted');
});
test('candidate inserts nothing until explicit acceptance',async()=>{const f=fixture(),promise=f.start();f.finish();const candidate=await promise;assert.deepEqual(f.calls,[['reply-draft',{sessionId:'s1',sourceMessageId:'a1',automatic:false}]]);assert.equal(f.inserts.length,0);assert.equal(acceptReplyDraft(candidate,f.state),true);assert.equal(f.inserts.length,1);});
test('typing, attachment churn, IME, session or source change discard late results',async()=>{for(const mutate of[f=>{f.state.input={...f.state.input,draft:'mine',draftRev:3};},f=>{f.state.input={...f.state.input,draftRev:4};},f=>{f.state.input={...f.state.input,attachmentIds:[]};},f=>{f.state.composing=true;},f=>{f.state.touch++;},f=>{f.state.sourceMessageId='a2';},f=>{f.state.sessionId='s2';},f=>{f.state.epoch++;}]){const f=fixture(),p=f.start();mutate(f);f.finish();assert.equal(await p,null);assert.equal(f.inserts.length,0);}});
test('candidate expires before acceptance and final CAS still decides',async()=>{const f=fixture(),p=f.start();f.finish();const candidate=await p;f.state.touch++;assert.equal(acceptReplyDraft(candidate,f.state),false);assert.equal(f.inserts.length,0);});
test('nonempty, running, composition or missing source cause no request',async()=>{for(const mutate of[f=>{f.state.input.draft=' ';},f=>{f.state.input.attachmentIds=['x'];},f=>{f.state.input.occurrences=[{}];},f=>{f.state.session.running=true;},f=>{f.state.composing=true;},f=>{f.state.sourceMessageId=null;}]){const f=fixture();mutate(f);assert.equal(await f.start(),null);assert.equal(f.calls.length,0);}});
test('only unmodified nonrepeating Tab accepts candidate',()=>{assert.equal(replyDraftTab({key:'Tab'}),true);for(const patch of[{shiftKey:true},{ctrlKey:true},{metaKey:true},{altKey:true},{repeat:true},{isComposing:true},{key:'Enter'},{key:'a'}])assert.equal(replyDraftTab({key:'Tab',...patch}),false);});
test('idle timer supports 0,5,60 and cancellation; automatic once per source',()=>{for(const delaySeconds of[0,5,60]){let callback,ms,runs=0,cleared=false;const args={ready:true,auto:true,delaySeconds,sourceMessageId:'a1',attempted:new Set(),run:claim=>{assert.ok(claim({sourceMessageId:'a1'}));runs++;},set:(fn,delay)=>{callback=fn;ms=delay;return 7;},clear:id=>{assert.equal(id,7);cleared=true;}};const cancel=scheduleReplyDraft(args);assert.equal(ms,delaySeconds*1000);callback();callback();assert.equal(runs,1);scheduleReplyDraft({...args,set:()=>{throw Error('duplicate timer');}});cancel();assert.equal(cleared,true);}for(const patch of[{auto:false},{ready:false},{sourceMessageId:null},{delaySeconds:-1},{delaySeconds:61}])scheduleReplyDraft({ready:true,auto:true,sourceMessageId:'a1',delaySeconds:5,attempted:new Set(),...patch,set:()=>{throw Error('must not schedule');}});});
test('unrelated snapshots cannot postpone a five-second idle wake; eligibility and edits reset it',()=>{
 const {state}=fixture();const initial=replyIdleDependencies(state,true,5);
 const unchanged=next=>initial.every((value,i)=>Object.is(value,next[i]));
 for(let tick=0;tick<10;tick++){
  const updated={...state,session:{...state.session,loadingOlder:tick%2===0},input:{...state.input,occurrences:[]}};
  assert.ok(unchanged(replyIdleDependencies(updated,true,5)));
 }
 for(const patch of [{touch:1},{sourceMessageId:'a2'},{input:{...state.input,draftRev:3}},{editor:{}},{actions:{}}])assert.ok(!unchanged(replyIdleDependencies({...state,...patch},true,5)));
 assert.ok(!unchanged(replyIdleDependencies(state,false,5)));assert.ok(!unchanged(replyIdleDependencies(state,true,6)));
});
test('waking during revision drift, IME, source changes or unmount does not spend the attempt; even a failed RPC spends it',async()=>{
 const {state}=fixture(),attempted=new Set();let wake,flight,calls=0;
 const schedule=()=>scheduleReplyDraft({ready:true,auto:true,delaySeconds:5,sourceMessageId:'a1',attempted,set:fn=>{wake=fn;},clear:()=>{},
  run:claim=>{flight=generateReplyDraft({read:()=>({...state}),automatic:true,claim,call:async()=>{calls++;throw Error('offline');}});}});
 const cancel=schedule();cancel();wake();assert.equal(flight,undefined);
 for(const patch of [{input:{...state.input,draftRev:1}},{composing:true},{sourceMessageId:'a2'},{session:{...state.session,subagent:{}}},{input:{...state.input,queue:[{}]}}]){
  const saved={...state};schedule();Object.assign(state,patch);wake();assert.equal(await flight,null);assert.equal(attempted.size,0);Object.assign(state,saved);
 }
 schedule();wake();await assert.rejects(flight,/offline/);assert.equal(attempted.has('a1'),true);wake();assert.equal(calls,1);
});
test('a late insertion span recovers without a snapshot update or a duplicate call',async()=>{
  const {state}=fixture(),attempted=new Set(),queue=[];let spanReady=false,calls=0,result;
  state.actions.captureInsertion=()=>spanReady?{start:0,end:0,draftRev:2}:null;
  const cancel=scheduleReplyDraft({ready:true,auto:true,delaySeconds:5,sourceMessageId:'a1',attempted,
    set:(fn,delay)=>{queue.push({fn,delay});return queue.length;},clear:()=>{},
    run:claim=>{result=generateReplyDraft({read:()=>state,automatic:true,claim,call:async()=>{calls++;return {kind:'none',reason:'abstained',sourceMessageId:'a1',sent:false,reasoningEffort:'low'};}});}});
  assert.equal(queue[0].delay,5000);queue.shift().fn();await result;assert.equal(calls,0);assert.equal(attempted.size,0);
  spanReady=true;queue.shift().fn();assert.equal((await result).reason,'abstained');assert.equal(calls,1);assert.equal(queue.length,0);cancel();
});
test('an absent editor can arrive or be replaced without leaking IME or key listeners',()=>{
 class Editor extends EventTarget{isConnected=true;isContentEditable=true;hasAttribute(){return false;}}
 let editor=null,sync,keys=0,replacements=0;
 const card={contains:node=>node===editor,querySelector:()=>editor};
 class Observer{constructor(fn){this.fn=fn;}observe(node){if(node===card)sync=this.fn;}disconnect(){}}
 const watch=observeReplyComposer(card,replaced=>{if(replaced)replacements++;},()=>keys++,Observer);
 assert.equal(watch.read(),undefined);const first=editor=new Editor();sync();sync();assert.equal(replacements,1);
 first.dispatchEvent(new Event('compositionstart'));assert.ok(watch.read().composing);
 editor=new Editor();sync();assert.equal(watch.read().editor,editor);assert.equal(watch.read().composing,false);
 first.dispatchEvent(new Event('keydown'));editor.dispatchEvent(new Event('keydown'));assert.equal(keys,1);
 watch.dispose();sync();editor.dispatchEvent(new Event('keydown'));assert.equal(keys,1);assert.equal(watch.read(),undefined);
});
test('automatic UI refuses free-form manual or old replies without validated offer metadata',async()=>{
 const {state}=fixture();
 const response={kind:'candidate',sourceMessageId:'a1',reasoningEffort:'low',sent:false,text:'这项通过。',intent:'accept',offerId:'o1'};
 const read=async patch=>generateReplyDraft({read:()=>state,automatic:true,call:async()=>({...response,...patch})});
 for(const patch of [{kind:undefined},{intent:'other'},{intent:undefined},{offerId:''},{sent:undefined}])assert.deepEqual(await read(patch),{kind:'none',reason:'invalid'});
 assert.equal((await read({})).result.text,'这项通过。');
});
test('settings only report allowlisted outcomes for this session and source; automatic none stays silent',async()=>{
 const {state}=fixture(),t=(_cn,en)=>en;
 for(const reason of ['no-context','abstained','invalid','filtered','duplicate','disabled','echo','observation','secret text',undefined]){
  const result=await generateReplyDraft({read:()=>state,automatic:true,call:async()=>({kind:'none',sourceMessageId:'a1',sent:false,reasoningEffort:'low',reason})});
  applyReplyDraftOutcome(result,true,assert.fail,assert.fail);
  const last={sessionId:'s1',sourceMessageId:'a1',automatic:true,key:result.reason};
  assert.equal(result.reason,!reason||reason==='secret text'?'none':reason);
  assert.match(replyDraftStatus(last,state,t),/^Last automatic attempt:/);assert.doesNotMatch(replyDraftStatus(last,state,t),/secret text/);
  assert.equal(replyDraftStatus(last,{...state,sourceMessageId:'other'},t),'');assert.equal(replyDraftStatus(last,{...state,sessionId:'other'},t),'');
 }
 assert.match(replyDraftStatus({...state,key:'already-attempted',automatic:true},state,t),/retry manually/);
 assert.match(replyDraftStatus(null,{sourceMessageId:undefined},t),/sync/);assert.match(replyDraftStatus(null,{sourceMessageId:null},t),/completed/);
});
test('read-only IME observation tracks input and detaches',()=>{class Editor extends EventTarget{isConnected=true;isContentEditable=true;hasAttribute(){return false;}}const editor=new Editor();let now=0;const watch=observeReplyDraftEditor(editor,()=>{},{Observer:null,now:()=>now});editor.dispatchEvent(new Event('compositionstart'));assert.equal(watch.read().composing,true);editor.dispatchEvent(new Event('compositionend'));now=20;assert.equal(watch.read().composing,false);assert.equal(watch.read().touch,2);watch.dispose();editor.dispatchEvent(new Event('input'));assert.equal(watch.read().touch,2);});
test('register toolbar and ghost in official slots without generation on install',()=>{const registered=[];const dispose=installReplyDraft({slots:{inject:(_key,fn)=>{fn();return()=>{};},register:(entry)=>{registered.push(entry);return()=>{};}}},{createElement:()=>{}},()=>{throw Error('no mount generation');});assert.deepEqual(registered.map(r=>r.name),['conversation.input.left','conversation.input.overlay']);dispose();});

test('settings read recovers after transient unknown operation without generating',async()=>{let retry;const calls=[],values=[],errors=[];const dispose=loadReplyOptions({call:async action=>{calls.push(action);if(calls.length===1)throw Error('未知工作台操作');return{auto:true,delaySeconds:5,revision:7};},success:v=>values.push(v),failure:e=>errors.push(e.message),set:(fn,ms)=>{assert.equal(ms,1000);retry=fn;return 1;},clear:()=>{}});await new Promise(resolve=>queueMicrotask(resolve));assert.deepEqual(errors,['未知工作台操作']);await retry();assert.equal(values[0].revision,7);assert.deepEqual(calls,['reply-options','reply-options']);dispose();});
test('settings retry is bounded and cancelled on unmount',async()=>{const queue=[];let calls=0,clears=0;const dispose=loadReplyOptions({call:async()=>{calls++;throw Error('unknown');},success:()=>{throw Error('unexpected');},failure:()=>{},set:(fn,ms)=>{queue.push({fn,ms});return calls;},clear:()=>clears++});await new Promise(resolve=>queueMicrotask(resolve));for(let i=0;i<3;i++)await queue[i].fn();assert.equal(calls,4);assert.deepEqual(queue.map(q=>q.ms),[1000,3000,8000]);dispose();assert.equal(clears,1);});

test('candidate presence alone hides native placeholder and reserves Tab space',()=>{const css=replySuggestionStyles();assert.ok(css.includes('[data-composer-card]:has([data-atelier-reply-candidate]) [data-composer-placeholder]{visibility:hidden}'));assert.ok(!css.includes('.atelier-reply-candidate-actions'));assert.ok(css.includes('box-sizing:border-box;pointer-events:none;')); assert.ok(css.includes('overflow:auto'));assert.ok(!css.includes('max-height:72px'));assert.ok(!css.includes('padding-right:46px'));assert.ok(!css.includes('display:none!important'));});

test('mouse and keyboard acceptance never invoke submit and retain CAS refusal',async()=>{for(const accepted of[true,false]){const f=fixture(),p=f.start();f.finish();const candidate=await p;let submitted=0;f.state.actions.submit=()=>submitted++;f.state.actions.insertText=(...args)=>{f.inserts.push(args);return accepted;};assert.equal(acceptReplyDraft(candidate,f.state),accepted);assert.equal(submitted,0);}});
test('candidate UI contains one clickable Tab and no submission path',async()=>{const {readFile}=await import('node:fs/promises');const source=await readFile(new URL('./reply-draft-ui.mjs',import.meta.url),'utf8');assert.ok(source.includes("'data-atelier-accept-suggestion'"));assert.ok(source.includes("onClick:()=>accept?.()"));assert.ok(source.includes('acceptCandidate(chosen)'));assert.ok(!source.includes('.submit('));assert.ok(!source.includes('sendReplyDraft'));assert.ok(!source.includes('atelier-send-suggestion'));});

test('none is a normal empty result: automatic is quiet, manual has one notice, stale is silent',async()=>{
 const state=fixture().state;const none={kind:'none',sourceMessageId:'a1',reasoningEffort:'low',sent:false};let notices=0;
 const show=()=>assert.fail('An abstention must never become an offer');
 for(const automatic of [true,false]){const result=await generateReplyDraft({automatic,read:()=>({...state}),call:async()=>none});applyReplyDraftOutcome(result,automatic,show,()=>notices++);assert.equal(notices,automatic?0:1);}
 const stale=await generateReplyDraft({read:()=>({...state}),call:async()=>{state.sourceMessageId='a2';return none;}});
 applyReplyDraftOutcome(stale,false,show,()=>notices++);assert.equal(notices,1);
 for(const bad of [{...none,sent:true},{...none,text:'unexpected'}])await assert.rejects(generateReplyDraft({read:()=>({...state,sourceMessageId:'a1'}),call:async()=>bad}));
});

test('local visibility feedback inserts only the short text and manual abstention forwards a safe reason',async()=>{
 const {state,inserts}=fixture(),response={kind:'candidate',origin:'local',intent:'visibility',sent:false,text:'滑块回来了。',offerId:'o1',sourceMessageId:'a1'};
 for(const automatic of [true,false]){
  const candidate=await generateReplyDraft({read:()=>state,automatic,call:async()=>({...response})});
  assert.equal(inserts.length,automatic?0:1);assert.equal(acceptReplyDraft(candidate,state),true);assert.equal(inserts.at(-1)[0],response.text);
  const invalid=await generateReplyDraft({read:()=>state,automatic,call:async()=>({...response,text:'验收通过，立即发布。'})});
  assert.deepEqual(invalid,{kind:'none',reason:'invalid'});
 }
 let reason;applyReplyDraftOutcome({kind:'none',reason:'echo'},false,assert.fail,r=>{reason=r;});assert.equal(reason,'echo');
});
test('feedback contains only offer identifiers, only after explicit insertion or dismissal, at most once',async()=>{
 for(const action of ['accept','dismiss','refused','stale','legacy']){
  const {state,inserts}=fixture(),events=[];
  const result={kind:'candidate',text:'continue',intent:'advance',sourceMessageId:'a1',offerId:'o1',reasoningEffort:'low',sent:false};if(action==='legacy')delete result.offerId;
  const chosen=await generateReplyDraft({read:()=>({...state}),call:async()=>result});
  const report=(...args)=>events.push(args);
  // Hiding while typing, then clearing/restoring, does not report anything.
  state.input={...state.input,draft:'mine'};assert.equal(restoreReplyCandidate(chosen,state),null);state.input={...state.input,draft:''};
  const restored=restoreReplyCandidate(chosen,{...state});assert.ok(restored);assert.deepEqual(events,[]);
  if(action==='refused')state.actions.insertText=()=>false;
  if(action==='stale')state.epoch++;
  if(action==='dismiss')assert.equal(dismissReplyDraft(restored,state,report),true);
  else assert.equal(acceptReplyDraft(restored,state,report),['accept','legacy'].includes(action));
  assert.equal(acceptReplyDraft(chosen,state,report),false);assert.equal(dismissReplyDraft(restored,state,report),false);
  assert.equal(restoreReplyCandidate(chosen,state),null);
  assert.equal(inserts.length,['accept','legacy'].includes(action)?1:0);
  assert.deepEqual(events,['accept','dismiss'].includes(action)?[['reply-feedback',{sessionId:'s1',sourceMessageId:'a1',offerId:'o1',event:action==='accept'?'inserted':'dismissed'}]]:[]);
 }
});

test('cross-session style operations are independent of draft options and return compact preferences only',async()=>{
 let enabled=false,styles=[],calls=[];
 const call=async(action,payload)=>{assert.equal(action,'reply-style');assert.deepEqual(Object.keys(payload),['op']);calls.push(payload.op);if(payload.op==='enable')enabled=true;if(payload.op==='disable')enabled=false;if(['disable','clear'].includes(payload.op))styles=[];return{enabled,styles};};
 assert.deepEqual(await requestReplyStyle(call,'read'),{enabled:false,styles:[]});assert.equal((await requestReplyStyle(call,'enable')).enabled,true);
 styles=[{intent:'accept',brevity:'short',opener:'通过',unrelated:'do not display'}];assert.deepEqual((await requestReplyStyle(call,'read')).styles,[{intent:'accept',brevity:'short',opener:'通过'}]);
 assert.deepEqual(await requestReplyStyle(call,'clear'),{enabled:true,styles:[]});assert.deepEqual(await requestReplyStyle(call,'disable'),{enabled:false,styles:[]});
 await assert.rejects(requestReplyStyle(call,'write'));await assert.rejects(requestReplyStyle(async()=>({enabled:true,styles:[{intent:'invalid'}]}),'read'));
 assert.deepEqual(calls,['read','enable','read','clear','disable']);
});

test('only corner Tab intercepts pointer events, not candidate text',async()=>{const {readFile}=await import('node:fs/promises');const source=await readFile(new URL('./reply-draft-ui.mjs',import.meta.url),'utf8');const candidate=source.slice(source.indexOf(' function Candidate('),source.indexOf(' function ReplyDraft('));assert.ok(candidate.includes("h('button'"));assert.ok(!candidate.includes('candidate-actions'));assert.match(replySuggestionStyles(),/\.atelier-reply-candidate\{[^}]*pointer-events:none/);assert.ok(replySuggestionStyles().includes('.atelier-reply-candidate>.atelier-accept-suggestion{position:absolute;right:8px;bottom:0}'));assert.ok(!source.includes("suggestionText&&h('button'"));});
test('typed then cleared input restores the same candidate with a fresh insertion revision and no RPC',async()=>{const f=fixture(),p=f.start();f.finish();const cached=await p;f.state.input={...f.state.input,draft:'mine',draftRev:3};f.state.touch++;assert.equal(restoreReplyCandidate(cached,f.state),null);f.state.input={...f.state.input,draft:'',draftRev:4};f.state.actions.captureInsertion=()=>({start:0,end:0,draftRev:4});const restored=restoreReplyCandidate(cached,{...f.state});assert.equal(restored.result,cached.result);assert.equal(restored.span.draftRev,4);assert.equal(acceptReplyDraft(restored,f.state),true);assert.equal(f.calls.length,1);});
test('cached candidate never restores across source, session, lifecycle or editor changes',async()=>{for(const mutate of[f=>{f.state.sourceMessageId='new';},f=>{f.state.sessionId='other';},f=>{f.state.epoch++;},f=>{f.state.editor={};},f=>{f.state.session.running=true;},f=>{f.state.composing=true;}]){const f=fixture(),p=f.start();f.finish();const cached=await p;mutate(f);assert.equal(restoreReplyCandidate(cached,f.state),null);assert.equal(f.calls.length,1);}});
