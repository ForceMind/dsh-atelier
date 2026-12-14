import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityPlan,createModelManager} from './model-manager.mjs';
const entry={provider:'test',settingsNs:'llm-pi-ai',settingsPath:['providers','test']};
const models=[{id:'a',contextWindow:100,maxTokens:20},{id:'b',contextWindow:200,maxTokens:30}];
const route={apiKeyEnv:'SECRET_REF',headers:{Authorization:'PRIVATE'},models:[{id:'a',name:'A',contextWindow:100,maxTokens:20},{id:'b',contextWindow:200,maxTokens:30}]};
function descriptor(user={providers:{test:structuredClone(route)}}){return {ns:'llm-pi-ai',revision:7,value:{providers:{test:structuredClone(route)}},user,secrets:[]};}
test('capacity edits only selected model limits and route defaults, not credentials',()=>{
  const result=capacityPlan({entry,descriptor:descriptor(),models,changes:{contextWindow:300}});
  assert.equal(result.ops.length,3);assert.ok(result.ops.every(op=>['contextWindow','defaultContextWindow'].includes(op.path.at(-1))));assert.equal(JSON.stringify(result).includes('PRIVATE'),false);assert.equal(result.rows[0].after.maxTokens,20);
});
test('base models materialize explicitly, catalog uses overrides and keeps other fields',()=>{
  const result=capacityPlan({entry,descriptor:descriptor({}),models,changes:{maxTokens:40}});assert.equal(result.ops[0].path.at(-1),'models');assert.equal(result.ops[0].value[0].name,'A');assert.ok(result.warnings.some(text=>text.includes('快照')));assert.ok(!JSON.stringify(result.ops).includes('PRIVATE'));
  const catalog=descriptor();delete catalog.value.providers.test.models;delete catalog.user.providers.test.models;
  const plan=capacityPlan({entry,descriptor:catalog,models,changes:{maxTokens:40}});assert.equal(plan.ops[0].path.join('/'),'providers/test/modelOverrides/a/maxTokens');
});
test('invalid capacities, changed directories and hidden secrets reject before mutation',()=>{
  for(const changes of [{},{temperature:1},{maxTokens:NaN},{contextWindow:1.2},{maxTokens:301}])assert.throws(()=>capacityPlan({entry,descriptor:descriptor(),models,changes}));
  assert.throws(()=>capacityPlan({entry,descriptor:descriptor(),models:[models[0]],changes:{maxTokens:20}}));
  const masked=descriptor({});masked.secrets=[{path:['providers','test','models','0','secret'],set:true}];assert.throws(()=>capacityPlan({entry,descriptor:masked,models,changes:{maxTokens:40}}));
});
test('manager previews before mutation and applies once using exact revision',async()=>{
  const desc=descriptor();let mutations=0,revision;
  const llm={listConfigurableProviders:()=>[entry],listModels:async()=>models.map(row=>({id:row.id,name:row.id})),resolveModelInfo:async(_provider,id)=>{const index=models.findIndex(row=>row.id===id);const row=desc.value.providers.test.models[index];return {context:{contextWindow:row.contextWindow},defaultMaxTokens:row.maxTokens};}};
  const settings={describe:()=>[desc],mutate:async(_ns,ops,expected)=>{mutations++;revision=expected;for(const op of ops){let parent=desc.value;for(const key of op.path.slice(0,-1))parent=parent[key];parent[op.path.at(-1)]=op.value;}}};
  const manager=createModelManager({get:name=>({llm,settings}[name])},{makeId:()=> 'preview'});
  const read=await manager.operate({action:'models',provider:'test'});assert.equal(read.models.length,2);assert.ok(!JSON.stringify(read).includes('PRIVATE'));
  const preview=await manager.operate({action:'model-preview',provider:'test',changes:{contextWindow:300}});assert.equal(mutations,0);assert.equal(preview.rows.length,2);
  const result=await manager.operate({action:'model-apply',previewId:preview.previewId});assert.equal(result.verified,true);assert.equal(mutations,1);assert.equal(revision,7);await assert.rejects(manager.operate({action:'model-apply',previewId:preview.previewId}));
});

test('expired previews never mutate and conflicts require a fresh preview',async()=>{
  const desc=descriptor();let clock=0,calls=0;const llm={listConfigurableProviders:()=>[entry],listModels:async()=>models,resolveModelInfo:async(_provider,id)=>{const row=models.find(item=>item.id===id);return {context:{contextWindow:row.contextWindow},defaultMaxTokens:row.maxTokens};}};
  const settings={describe:()=>[desc],mutate:async(_ns,_ops,revision)=>{calls++;assert.equal(revision,7);throw new Error('settings/conflict');}};
  const manager=createModelManager({get:name=>({llm,settings}[name])},{now:()=>clock,makeId:()=>`preview-${clock}`});
  const expired=await manager.operate({action:'model-preview',provider:'test',changes:{contextWindow:300}});clock=300001;
  await assert.rejects(manager.operate({action:'model-apply',previewId:expired.previewId}),/过期/);assert.equal(calls,0);
  const stale=await manager.operate({action:'model-preview',provider:'test',changes:{maxTokens:40}});
  await assert.rejects(manager.operate({action:'model-apply',previewId:stale.previewId}),/conflict/);assert.equal(calls,1);
  await assert.rejects(manager.operate({action:'model-apply',previewId:stale.previewId}),/过期/);assert.equal(calls,1);assert.equal(desc.value.providers.test.models[0].maxTokens,20);
});

test('reasoning capability read separates catalog default from channel fallback without writes',async()=>{
  const desc=descriptor();desc.value.providers.test.reasoning='low';let writes=0;
  const llm={listConfigurableProviders:()=>[entry],listModels:async()=>[{id:'a',name:'A'}],resolveModelInfo:async()=>({reasoning:{efforts:[{id:'low'},{id:'high'}],defaultEffort:'high'}})};
  const settings={describe:()=>[desc],mutate:async()=>{writes++;}};
  const manager=createModelManager({get:key=>({llm,settings}[key])});const result=await manager.operate({action:'models',provider:'test'});
  assert.deepEqual(result.models[0].efforts,['low','high']);assert.equal(result.models[0].reasoningDefault,'high');assert.equal(result.channelReasoning,'low');assert.equal(writes,0);assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  desc.value.providers.test.reasoning={__jsExpr:'secret'};assert.equal((await manager.operate({action:'models',provider:'test'})).channelReasoning,null);
});

function effortFixture(){
  const desc=descriptor(),live=desc.value.providers.test,user=desc.user.providers.test;
  user.api=live.api='openai-completions';
  const state={desc,live,user,time:0,calls:[],catalog:models,capability:{}};
  const llm={
    listConfigurableProviders:()=>[entry],listModels:async()=>state.catalog,
    resolveModelInfo:async(provider,id)=>{
      const row=live.models?.find(row=>row.id===id);
      const efforts=state.capability[id]??row?.reasoningEfforts;
      return {provider,id,reasoning:efforts?{efforts:Object.keys(efforts).map(id=>({id}))}:undefined};
    }
  };
  const settings={
    describe:options=>{assert.deepEqual(options,{redactSecrets:true});return [desc];},
    mutate:async(ns,ops,revision)=>{
      state.calls.push(structuredClone({ns,ops,revision}));
      if(state.conflict)throw new Error('settings/conflict');
      for(const op of ops)for(const layer of [live,user])layer.models[Number(op.path[3])].reasoningEfforts={...op.value};
      desc.revision++;state.onSave?.();
    }
  };
  let serial=0;
  const manager=createModelManager({get:key=>({settings,llm}[key])},{now:()=>state.time,makeId:()=>String(++serial)});
  state.run=(action,args={})=>manager.operate({action,provider:'test',...args});
  state.preview=(args={})=>state.run('effort-preview',{modelIds:['a'],efforts:{low:'low',xhigh:'high'},...args});
  state.apply=({previewId},provider='test')=>state.run('effort-apply',{previewId,provider});
  return state;
}

test('effort batch previews detached values and writes only the selected exact model fields in one CAS',async()=>{
  const f=effortFixture();f.catalog=[...models].reverse();
  const modelIds=['b','a'],efforts={low:'low',xhigh:'high'};
  const read=await f.run('models');assert.deepEqual(read.models.map(row=>row.effortEligible),[true,true]);
  const preview=await f.preview({modelIds,efforts});
  assert.equal(f.calls.length,0);assert.equal(preview.expiresInSeconds,300);assert.equal(preview.provider,'test');
  assert.deepEqual(preview.rows,modelIds.map(id=>({id,before:{efforts:[]},after:{efforts}})));
  assert.doesNotMatch(JSON.stringify([read,preview]),/PRIVATE|SECRET_REF/);
  modelIds.pop();efforts.low='change';preview.rows[0].after.efforts.low='different';
  const result=await f.apply(preview);assert.equal(result.verified,true);
  assert.ok(result.models.every(row=>!row.effortEligible));
  assert.deepEqual(f.calls,[{ns:'llm-pi-ai',revision:7,ops:['1','0'].map(index=>({op:'set',path:['providers','test','models',index,'reasoningEfforts'],value:{low:'low',xhigh:'high'}}))}]);
  await assert.rejects(f.apply(preview));assert.equal(f.calls.length,1);
});

test('missing capability only: explicit false, hidden configuration and inherited or dynamic definitions are protected',async()=>{
  for(const change of [
    f=>{f.live.models[0].reasoningEfforts=false;},f=>{f.user.models[0].reasoningEfforts=false;},
    f=>{f.user.models[0].reasoningEfforts={high:'high'};},f=>{f.capability.a={high:'high'};},
    f=>{f.user.models[0].compat={supportsReasoningEffort:false};},f=>{f.live.reasoning='off';},
    f=>{delete f.user.models;},f=>{delete f.live.models;},f=>{f.user.models.reverse();},
    f=>{f.user.models[1].name={__jsExpr:'private'};},f=>{f.live.modelOverrides={a:{reasoningEfforts:false}};},
    f=>{f.desc.secrets=[{path:['providers','test','models','0','secret'],set:true}];},f=>{delete f.desc.revision;}
  ]){
    const f=effortFixture();change(f);
    assert.equal((await f.run('models')).models[0].effortEligible,false);
    await assert.rejects(f.preview());assert.equal(f.calls.length,0);
  }
  const f=effortFixture();f.user.models[1].reasoningEfforts=false;
  await assert.rejects(f.preview({modelIds:['a','b']}));await f.apply(await f.preview());
  assert.equal(f.user.models[1].reasoningEfforts,false);assert.equal(f.calls[0].ops.length,1);
});

test('exact identity, safe mappings, supported channel defaults and Gemini spellings are required',async()=>{
  const f=effortFixture();
  for(const modelIds of [[],['a','a'],['a','B'],['a '],['constructor'],['__proto__'],['a',null]])await assert.rejects(f.preview({modelIds}));
  for(const provider of ['TEST','test ','',null])await assert.rejects(f.preview({provider}));
  for(const efforts of [null,[],{},false,{off:null},{off:'off'},{custom:'low'},...[null,'Off','none','disabled','','a '.repeat(4),'a'.repeat(33),{__jsExpr:'x'}].map(low=>({low}))])await assert.rejects(f.preview({efforts}));
  f.live.reasoning='medium';await assert.rejects(f.preview(),/默认/);
  f.live.reasoning='low';f.live.api='google-generative-ai';await assert.rejects(f.preview(),/Gemini/);
  await assert.rejects(f.preview({efforts:{low:'low',max:'max'}}),/Gemini/);
  await f.preview({efforts:{low:'low',high:'high'}});assert.equal(f.calls.length,0);
});

test('effort plans cannot cross providers or capacity actions; expiry, races and conflicts require new previews',async()=>{
  const f=effortFixture(),p=await f.preview();
  await assert.rejects(f.apply(p,'TEST'));await assert.rejects(f.run('model-apply',{previewId:p.previewId}));
  const cap=await f.run('model-preview',{changes:{contextWindow:300}});await assert.rejects(f.apply(cap));
  f.time=300000;await assert.rejects(f.apply(p),/过期/);assert.equal(f.calls.length,0);
  for(const change of [g=>g.desc.revision++,g=>{g.capability.a={low:'low'};},g=>{g.user.models.reverse();g.live.models.reverse();},g=>{g.user.models[0].reasoningEfforts=false;}]){
    const g=effortFixture(),plan=await g.preview();change(g);await assert.rejects(g.apply(plan));await assert.rejects(g.apply(plan));assert.equal(g.calls.length,0);
  }
  const conflict=await f.preview();f.conflict=true;await assert.rejects(f.apply(conflict),/conflict/);await assert.rejects(f.apply(conflict));assert.equal(f.calls.length,1);
});

test('post-save verification checks effective capabilities and both raw wire maps independently',async()=>{
  const broken=effortFixture();broken.onSave=()=>{broken.catalog=[{id:'a',provider:'wrong'}];};
  await assert.rejects(broken.apply(await broken.preview()),/可能已保存/);
  for(const damage of [f=>{f.capability.a={low:'low'};},f=>{f.live.models[0].reasoningEfforts.low='other';},f=>{f.user.models[0].reasoningEfforts.low='other';}]){
    const f=effortFixture(),plan=await f.preview();f.onSave=()=>damage(f);
    await assert.rejects(f.apply(plan),/核验/);await assert.rejects(f.apply(plan));assert.equal(f.calls.length,1);
  }
});
