import test from 'node:test';
import assert from 'node:assert/strict';
import {canAddModelEfforts,modelEffortDraft,modelEffortPreviewMatches,modelReviewCurrent,modelRequestCurrent,modelPanelFocus} from './model-settings-ui.mjs';

const eligible=id=>({id,effortEligible:true,efforts:[]});
const models=[eligible('a'),eligible('b'),{...eligible('existing'),efforts:['high']},{...eligible('protected'),effortEligible:false}];
const mapping={low:'low',xhigh:'custom_2-a'};

test('only explicitly eligible models with an empty list can be selected',()=>{
  assert.deepEqual(models.filter(canAddModelEfforts).map(row=>row.id),['a','b']);
  for(const row of [{id:'x',efforts:[]},{id:'x',effortEligible:true},{...eligible('x'),effortEligible:1}])assert.equal(canAddModelEfforts(row),false);
  for(const id of ['missing','existing','protected','a'])assert.equal(modelEffortDraft(models,['a',id],mapping).issue,'stale');
  assert.equal(modelEffortDraft([...models,eligible('b')],['a','b'],mapping).issue,'stale');
  assert.equal(modelEffortDraft(models,[],mapping).issue,'models');
  assert.deepEqual(modelEffortDraft(models,['b','a'],mapping),{modelIds:['a','b'],efforts:mapping});
});

test('API mappings are explicit and cannot turn reasoning off or omit a channel fallback',()=>{
  const draft=efforts=>modelEffortDraft(models,['a'],efforts,'low');
  assert.equal(draft({}).issue,'levels');
  assert.equal(draft({high:'high'}).issue,'fallback');
  assert.equal(draft({low:'low',off:'high'}).issue,'mapping');
  for(const low of ['','OFF','none','False','null','disabled','disable','0','-a','a/b','a b','a'.repeat(33),false])assert.equal(draft({low}).issue,'mapping');
  const all=Object.fromEntries(['minimal','low','medium','high','xhigh','max'].map(key=>[key,key]));
  assert.deepEqual(draft(all).efforts,all);
  assert.equal(draft({low:'a'.repeat(32)}).issue,undefined);
  assert.equal(modelEffortDraft(models,['a'],mapping,null,'Vertex').issue,'gemini');
  assert.equal(modelEffortDraft([eligible('gemini')],['gemini'],all).issue,'gemini');
  assert.equal(modelEffortDraft(models,['a'],{low:'low'},null,'google').issue,undefined);
});

test('preview must exactly match selected empty models and each wire value',()=>{
  const draft=modelEffortDraft(models,['a','b'],mapping);
  const row=id=>({id,before:{efforts:[]},after:{efforts:mapping}});
  const matches=rows=>modelEffortPreviewMatches({rows},draft);
  assert.equal(matches([row('b'),row('a')]),true);
  for(const rows of [[row('a')],[row('a'),row('b'),row('c')],[row('a'),row('a')],[row('a'),row('c')],
    [row('a'),{...row('b'),before:{efforts:['high']}}],[row('a'),{...row('b'),after:{efforts:{...mapping,low:'other'}}}],
    [row('a'),{...row('b'),after:{efforts:{...mapping,medium:'medium'}}}]])assert.equal(matches(rows),false);
});

test('provider, mode, sequence and expiry independently invalidate confirmation',()=>{
  const review={previewId:'x',provider:'p',mode:'effort',sequence:3,expires:300000};
  const current=patch=>modelReviewCurrent({...review,...patch},'p','effort',3,299999);
  assert.equal(current({}),true);
  for(const patch of [{provider:'q'},{mode:'model'},{sequence:1},{expires:299999},{previewId:''}])assert.equal(current(patch),false);
  assert.equal(modelReviewCurrent(null,'p','effort',3,0),false);
});

test('connection loss and replacement reject old replies even before the next render',()=>{
  const original={clientId:'a'};let live=original;
  const source={getSnapshot:()=>live};
  assert.equal(modelRequestCurrent(source,original,1,1),true);
  assert.equal(modelRequestCurrent(source,original,1,2),false);
  live=undefined;
  assert.equal(modelRequestCurrent(source,original,1,1),false);
  assert.equal(modelRequestCurrent(source,live,1,1),false);
  live={...original};
  assert.equal(modelRequestCurrent(source,original,1,1),false);
  assert.equal(modelRequestCurrent(source,live,2,2),true);
});

test('expiry only rescues review focus; async feedback never steals focus elsewhere',()=>{
  assert.equal(modelPanelFocus('expired',true,false),'preview');
  assert.equal(modelPanelFocus('expired',false,false),null);
  for(const outcome of ['review','result']){
    assert.equal(modelPanelFocus(outcome,false,false),outcome);
    assert.equal(modelPanelFocus(outcome,false,true),null);
  }
});
