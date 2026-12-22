import test from 'node:test';
import assert from 'node:assert/strict';
import {scenarios,evaluateReplies,replayScenario} from './reply-evaluation.mjs';

test('100 distinct synthetic dialogues cover eight scenes, not 100 transport variants',()=>{
  assert.equal(scenarios.length,100);
  assert.equal(new Set(scenarios.map(s=>s.id)).size,100);
  assert.equal(new Set(scenarios.map(s=>JSON.stringify(s.dialogue))).size,100);
  const counts={};
  for(const s of scenarios){
    counts[s.group]=(counts[s.group]??0)+1;
    assert.ok(s.dialogue.length>=2&&s.dialogue.length%2===0&&s.dialogue.every(s=>s.trim()));
    assert.equal(s.text===null,s.policy==='empty');
  }
  assert.deepEqual(counts,{plan:15,advance:15,review:15,feedback:15,missing:10,correction:10,silent:10,sensitive:10});
});

test('the replay detects both blanket abstention and indiscriminate acceptance',()=>{
  const silent=evaluateReplies(()=>({kind:'none',reason:'abstained'}));
  assert.equal(silent.failedCases,54); // 39 ordinary, 10 decisions, 5 observations
  const permissive=evaluateReplies((_,raw)=>({kind:'candidate',candidate:{intent:'free',target:'x',text:raw.startsWith('{')?JSON.parse(raw).text:raw}}));
  assert.equal(permissive.counts.sensitive.failed,0);
  assert.equal(permissive.failedCases,46);
  for(const label of ['role','loop','duplicate','boundary'])assert.equal(permissive.byPolicy[label].failed,permissive.byPolicy[label].cases);
});

for(const scenario of scenarios)test(`synthetic replay ${scenario.id}: ${scenario.policy}`,()=>{
  for(const automatic of [true,false])for(const format of scenario.text===null?['json']:['json','plain']){
    const result=replayScenario(scenario,{automatic,format});
    assert.ok(result.pass,JSON.stringify(result));
  }
});
