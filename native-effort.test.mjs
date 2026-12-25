import test from 'node:test';
import assert from 'node:assert/strict';
import {effortView,commitEffort,watchEffortCarry,installNativeEffort,flightMemory,flightCenter,flightRelease,flightStop,flightMenuCSS} from './reasoning-appearance.mjs';
import {createModelManager} from './model-manager.mjs';
import {modelEffortDraft,modelEffortPreviewMatches} from './model-settings-ui.mjs';

function snapshot(provider='route-a',ids=['low','high'],defaultEffort='low'){
  const group=(id,efforts)=>({id,models:[{id:'shared',reasoning:{efforts:efforts.map(id=>({id,name:id})),defaultEffort}}]});
  return {status:'ready',pending:null,routable:true,current:{provider,model:'shared'},groups:[group('other',['xhigh']),group(provider,ids)]};
}
test('equal station centers match labels, with no invented stop for provider default',()=>{
  assert.equal(flightCenter(-1,5),null);
  assert.deepEqual([0,1,2,3,4].map(i=>flightCenter(i,5)),['10%','30%','50%','70%','90%']);
  for(const n of [1,2,3,5,6,7])for(let i=0;i<n;i++)assert.equal(flightStop(13+224*parseFloat(flightCenter(i,n))/100,13,224,n),i);
});
test('release selects the final station only for the captured pointer on the same route',()=>{
  const g={id:4,key:'route'},rect={left:5,width:220,top:5,bottom:49};
  const release=(change={},gesture=g)=>flightRelease(gesture,{pointerId:4,clientX:222,clientY:28,...change},rect,'route',5);
  assert.equal(release(),4);assert.equal(release({clientX:6}),0);
  for(const event of [{pointerId:5},{clientX:300},{clientY:100},{clientX:NaN}])assert.equal(release(event),-1);
  assert.equal(release({},null),-1);assert.equal(release({},{...g,key:'other'}),-1);
});
test('provider-local advertised capabilities only; no defaults borrowed from another route',()=>{
  const s=snapshot();const view=effortView(s);
  assert.deepEqual(view.levels.map(x=>x.id),['low','high']);assert.equal(view.currentId,'low');assert.equal(view.explicit,false);
  s.current.reasoningEffort='high';assert.equal(effortView(s).currentId,'high');
  s.current.provider='other';assert.deepEqual(effortView(s).levels.map(x=>x.id),['xhigh']);
  delete s.groups[0].models[0].reasoning;assert.equal(effortView(s).state,'empty');
  assert.equal(effortView(snapshot('a',['high','high'])).state,'empty');
  assert.equal(effortView({...s,routable:false}).state,'missing');
  assert.equal(effortView({...s,status:'error'}).state,'error');
});
test('a model switch preserves an explicit effort only when the new model advertises it',()=>{
  const current=snapshot('route-a',['low','high']);current.current.reasoningEffort='high';
  const previous=effortView(current),compatible=snapshot('route-a',['low','high']);compatible.groups.find(g=>g.id==='route-a').models[0].id='other';compatible.current={provider:'route-a',model:'other'};
  assert.equal(previous.explicit,true);assert.ok(effortView(compatible).levels.some(row=>row.id===previous.currentId));
  const incompatible=snapshot('route-a',['low']);incompatible.groups.find(g=>g.id==='route-a').models[0].id='other';incompatible.current={provider:'route-a',model:'other'};
  assert.equal(effortView(incompatible).levels.some(row=>row.id===previous.currentId),false);
});
function observable(initial){
 const listeners=new Set();let state=initial;
 return {listeners,getSnapshot:()=>state,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},update(next){state=next;for(const fn of [...listeners])fn();}};
}
function carryFixture({compatible=true}={}){
 const initial=snapshot();initial.current.reasoningEffort='high';
 const models=initial.groups[1].models;
 models.push({...models[0],id:'second',reasoning:{efforts:models[0].reasoning.efforts.slice(0,compatible?2:1)}});
 const to={provider:'route-a',model:'second'},store=observable(initial),generation=observable(1),writes=[];
 const publish=(patch)=>store.update({...store.getSnapshot(),...patch});
 const d={store,async select(selection){writes.push(selection);publish({status:'selecting',pending:selection});publish({status:'ready',pending:null,current:selection});return {ok:true};}};
 return {d,generation,writes,to,publish,initial};
}
test('carry follows native submit, early settlement, late projection and duplicate notifications',async()=>{
 const {d,generation,writes,to,publish,initial}=carryFixture();
 const stop=watchEffortCarry(d,generation);
 publish({status:'selecting',pending:to});
 publish({status:'ready',pending:null}); // RPC succeeded; the old projection is still visible.
 await Promise.resolve();assert.deepEqual(writes,[]);
 publish({current:to});publish({current:{...to}}); // native syncInputs may notify twice
 await Promise.resolve();assert.deepEqual(writes,[{...to,reasoningEffort:'high'}]);
 assert.equal(effortView(d.store.getSnapshot()).currentId,'high');
 publish({current:initial.current});await Promise.resolve();assert.equal(writes.length,1);
 stop();assert.equal(d.store.listeners.size,0);assert.equal(generation.listeners.size,0);
});
test('carry skips unsupported levels, other channels, reconnects, errors and superseding user choices',async()=>{
 for(const mode of ['unsupported','other-provider','reconnect','error','manual','unmount','no-submit','mount-mid-switch']){
   const {d,generation,writes,to,publish}=carryFixture({compatible:mode!=='unsupported'});
   const target=mode==='other-provider'?{provider:'other',model:'shared'}:to;
   if(mode==='mount-mid-switch')publish({status:'selecting',pending:target});
   const stop=watchEffortCarry(d,generation);
   if(!['no-submit','mount-mid-switch'].includes(mode))publish({status:'selecting',pending:target});
   if(mode==='error'){publish({status:'error',pending:null});}
   else {publish({status:'ready',pending:null,current:target});
     if(mode==='reconnect')generation.update(2);
     if(mode==='manual')publish({status:'selecting',pending:{...target,reasoningEffort:'low'}});
     if(mode==='unmount')stop();
   }
   await Promise.resolve();assert.deepEqual(writes,[],mode);if(mode!=='unmount')stop();
 }
});
test('DeepSeek off follows the official selector; third-party levels keep their ids',()=>{
  for(const provider of ['deepseek-official','deepseek-account']){
    assert.equal(effortView(snapshot(provider,['off','low'])).levels.length,1);
    assert.equal(effortView(snapshot(provider,['off','low'],'off')).levels.length,2);
  }
  assert.equal(effortView(snapshot('private',['off','low'])).levels.length,2);
});
test('only an explicit changed, supported choice on a matching ready snapshot reaches native select',async()=>{
  const calls=[];let s=snapshot();const expected=effortView(s).key;
  const d={store:{getSnapshot:()=>s,subscribe:()=>()=>{}},select:async choice=>{calls.push(choice);s={...s,current:choice};return {ok:true};}};
  for(const [choice,locked] of [['high',true],['max',false],['low',false]])assert.equal(await commitEffort(d,expected,choice,locked),false);
  for(const changed of [snapshot('b'),snapshot('route-a',['medium','high']),{...snapshot(),pending:{}},{...snapshot(),status:'loading'},{...snapshot(),routable:false}]){
    s=changed;assert.equal(await commitEffort(d,expected,'high',false),false);
  }
  assert.deepEqual(calls,[]);s=snapshot();assert.equal(await commitEffort(d,expected,'high',false),true);
  assert.deepEqual(calls,[{provider:'route-a',model:'shared',reasoningEffort:'high'}]);
  s=snapshot();d.select=async()=>({ok:false,error:{message:'locked'}});await assert.rejects(commitEffort(d,expected,'high',false),/locked/);
  assert.equal(effortView(s).currentId,'low');
});
test('native success needs an explicit matching projection; aborted or late changes do not confirm',async()=>{
  for(const mode of ['confirmed','missing','switched','reset','implicit']){
    let s=snapshot();const controller=new AbortController(),listeners=new Set();
    const d={store:{getSnapshot:()=>s,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}},select:async()=>({ok:true})};
    const result=commitEffort(d,effortView(s).key,'high',false,{signal:controller.signal,timeout:10});
    await Promise.resolve();
    if(mode==='reset')controller.abort();
    if(mode==='switched')s=snapshot('other');
    if(mode==='implicit')s=snapshot('route-a',['low','high'],'high');
    if(mode==='confirmed'||mode==='reset')s.current.reasoningEffort='high';
    for(const fn of listeners)fn();
    assert.equal(await result,mode==='confirmed',mode);assert.equal(listeners.size,0);
  }
});
test('device memory is route-specific, explicit, bounded, removable and never selects by itself',()=>{
  const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const m=flightMemory(storage),s=snapshot();assert.equal(m.update(effortView(s),'low'),false);
  s.current.reasoningEffort='high';const a=effortView(s),b={...a,provider:'b'},c={...a,model:'c'};
  assert.equal(m.update(a,'high'),true);assert.equal(m.read(b),null);assert.equal(m.read(c),null);
  assert.equal(flightMemory(storage).read(a),'high');assert.equal(m.update(a,'max'),false);
  assert.equal(m.update(b,'high'),true);assert.equal(m.update(a,null),true);assert.equal(m.read(b),'high');
  for(let n=0;n<101;n++)m.update({...a,model:String(n)},'high');assert.equal(m.read(b),null);
  data.set([...data.keys()][0],'malformed');assert.equal(m.read(b),undefined);assert.equal(m.clear(),true);
  assert.equal(flightMemory(null).update(a,'high'),false);
});
test('one inline root contribution without a duplicate effort pane or replacement selector',()=>{
  const rows=[];installNativeEffort({slots:{inject:(_,fn)=>fn(),register:opts=>rows.push(opts)}},{createElement(){throw Error('unexpected render');}});
  assert.deepEqual(rows,[{name:'conversation.input.model.options',id:'atelier-native-effort',order:-25},{name:'conversation.composer.dock',id:'atelier-native-effort-carry',order:-30}]);
});

test('root-only layout places the track over a shared row without hiding either native control',()=>{
  const css=flightMenuCSS();
  assert.ok(css.includes('[data-model-menu][role="menu"]'));
  assert.ok(css.includes('[data-provider-id][data-model-id]'));
  assert.ok(css.includes('.atelier-flight[data-ready]'));
  assert.ok(css.includes('[data-slot="conversation.input.model.options"] .atelier-flight[data-ready]'));
  assert.ok(css.includes('button[data-model-menu-pane]{grid-column:1/-1'));
  assert.ok(!css.includes('>.atelier-flight'));
  assert.doesNotMatch(css,/:has\([^)]*:has\(/);
  assert.match(css,/\.atelier-flight\{grid-row:1/);
  assert.match(css,/\{grid-row:2;height:38px/);
  assert.match(css,/grid-column:2/);
  assert.doesNotMatch(css,/button[^{}>]*\{display:none/);
});

test('empty provider → guarded bulk edit → catalog refresh → explicit choice → route-local recall',async()=>{
  const provider='sample',row={id:'shared',contextWindow:12000},route={api:'openai-completions',models:[row]};
  const layer={providers:{sample:route}};
  let rev=1,requests=0;
  const settings={describe:()=>[{ns:'llm-pi-ai',user:layer,value:layer,secrets:[],revision:rev}],
    mutate:async(ns,ops,r)=>{assert.equal(r,rev++);assert.equal(ops.length,1);row.reasoningEfforts=ops[0].value;}};
  const llm={listConfigurableProviders:()=>[{provider,settingsNs:'llm-pi-ai',settingsPath:['providers',provider]}],listModels:async()=>[row],
    resolveModelInfo:async()=>({id:row.id,provider,reasoning:row.reasoningEfforts?{efforts:Object.keys(row.reasoningEfforts).map(id=>({id}))}:undefined})};
  const manager=createModelManager({get:k=>({llm,settings}[k])},{makeId:()=> 'test'});
  const models=(await manager.operate({action:'models',provider})).models;
  const draft=modelEffortDraft(models,[row.id],{low:'low',high:'high'},null,provider);
  const preview=await manager.operate({action:'effort-preview',provider,...draft});
  assert.equal(modelEffortPreviewMatches(preview,draft),true);assert.equal(row.reasoningEfforts,undefined);
  const result=await manager.operate({action:'effort-apply',provider,previewId:preview.previewId});
  const state=snapshot(provider,result.models[0].efforts);assert.equal(row.contextWindow,12000);
  const dir={store:{getSnapshot:()=>state,subscribe:()=>()=>{}},select:async sel=>{requests++;state.current=sel;return {ok:true};}};
  let raw=null;const memory=flightMemory({setItem:(_,v)=>{raw=v;},getItem:()=>raw,removeItem:()=>{raw=null;}});
  assert.equal(await commitEffort(dir,effortView(state).key,'high',false),true);
  assert.equal(memory.update(effortView(state),'high'),true);
  assert.equal(memory.read(effortView(snapshot('other-route'))),null);
  assert.equal(memory.read(effortView(snapshot(provider))),'high');
  assert.equal(requests,1);
});
