import test from 'node:test';
import assert from 'node:assert/strict';
import {effortView,commitEffort,installNativeEffort} from './reasoning-appearance.mjs';

function snapshot(provider='route-a',ids=['low','high'],defaultEffort='low'){
  const group=(id,efforts)=>({id,models:[{id:'shared',reasoning:{efforts:efforts.map(id=>({id,name:id})),defaultEffort}}]});
  return {status:'ready',pending:null,routable:true,current:{provider,model:'shared'},groups:[group('other',['xhigh']),group(provider,ids)]};
}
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
test('DeepSeek off follows the official selector; third-party levels keep their ids',()=>{
  for(const provider of ['deepseek-official','deepseek-account']){
    assert.equal(effortView(snapshot(provider,['off','low'])).levels.length,1);
    assert.equal(effortView(snapshot(provider,['off','low'],'off')).levels.length,2);
  }
  assert.equal(effortView(snapshot('private',['off','low'])).levels.length,2);
});
test('only an explicit changed, supported choice on a matching ready snapshot reaches native select',async()=>{
  const calls=[];let s=snapshot();const expected=effortView(s).key;
  const d={store:{getSnapshot:()=>s},select:async choice=>{calls.push(choice);return {ok:true};}};
  for(const [choice,locked] of [['high',true],['max',false],['low',false]])assert.equal(await commitEffort(d,expected,choice,locked),false);
  for(const changed of [snapshot('b'),snapshot('route-a',['medium','high']),{...snapshot(),pending:{}},{...snapshot(),status:'loading'},{...snapshot(),routable:false}]){
    s=changed;assert.equal(await commitEffort(d,expected,'high',false),false);
  }
  assert.deepEqual(calls,[]);s=snapshot();assert.equal(await commitEffort(d,expected,'high',false),true);
  assert.deepEqual(calls,[{provider:'route-a',model:'shared',reasoningEffort:'high'}]);
  d.select=async()=>({ok:false,error:{message:'locked'}});await assert.rejects(commitEffort(d,expected,'high',false),/locked/);
  assert.equal(effortView(s).currentId,'low');
});
test('only two additive menu slots; registration does not select or open a model',()=>{
  const rows=[];installNativeEffort({slots:{inject:(_,fn)=>fn(),register:opts=>rows.push(opts)}},{createElement(){throw Error('unexpected render');}});
  assert.equal(rows[0].name,'conversation.input.model.options');assert.equal(rows[1].name,'conversation.input.model.pane');assert.equal(rows[0].id,rows[1].key);
});
