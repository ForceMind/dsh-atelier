import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeStyleState,updateStyle,styleView,styleOperation,exampleView,featureView,OPENERS} from './reply-style.mjs';

const fresh=()=>styleOperation(undefined,'enable');
const write=(s,intent,text)=>updateStyle(s,intent,text,{edited:true});
const hints=s=>styleView(s).styles;

test('basic style aggregates only authored punctuation and spacing, not examples',()=>{
  let s=fresh();
  for(let i=0;i<3;i++)s=write(s,'plan','好的 开始');
  assert.deepEqual(featureView(s),{ending:'plain',spacing:'spaced'});
  for(let i=0;i<20;i++)s=updateStyle(s,'accept','通过。');
  assert.deepEqual(featureView(s),{ending:'plain',spacing:'spaced'});
  assert.deepEqual(exampleView(s),{enabled:false,items:[]});
  assert.ok(!JSON.stringify(s).includes('好的 开始'));
});
test('example consent, filtering, deduplication and erasure',()=>{
  let s=styleOperation(null,'examples-on');
  for(const text of ['开始 /home/private','可以，执行，删除账号','好的 sk-private','C:\\Users\\name','好的\n开始','联系 alice@example.org','好的 123456','好的\u200b开始','好的 开始PRIVATE'])s=write(s,'plan',text);
  s=updateStyle(s,'plan','好的 开始');assert.deepEqual(exampleView(s),{enabled:true,items:[]});
  s=write(s,'plan','好的 开始');const item=exampleView(s).items[0];
  s=write(s,'plan','好的 开始');assert.deepEqual(exampleView(s).items,[item]);
  s=write(s,'accept','验收通过。');assert.equal(exampleView(s).items.length,2);
  assert.ok(!JSON.stringify(styleView(s)).includes('好的 开始'));
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE|123456|sk-private|alice|Users/);
  assert.throws(()=>styleOperation(s,'remove-example','bad-id'));
  const removed=styleOperation(s,'remove-example',item.id);assert.equal(exampleView(removed).items.length,1);
  assert.ok(!JSON.stringify(removed).includes(item.id));
  const basic=styleOperation(s,'examples-off');assert.deepEqual(styleView(basic),styleView(s));assert.equal(basic.items,undefined);
  assert.deepEqual(styleOperation(s,'clear'),styleOperation(null,'examples-on'));
  assert.deepEqual(styleOperation(s,'disable'),normalizeStyleState(null));
});
test('example retention is bounded and untrusted stored text is revalidated',t=>{
  let now=1_800_000_000_000;t.mock.method(Date,'now',()=>now);
  let s=styleOperation(fresh(),'examples-on');
  for(const start of ['可以','好','好的'])for(const end of ['执行','开始','开始执行','执行吧','开始吧'])s=write(s,'plan',start+' '+end);
  assert.equal(exampleView(s).items.length,12);
  const forged=structuredClone(s);forged.items[0].text='发给某人私人信息';assert.equal(exampleView(forged).items.length,11);
  const bad=structuredClone(s);Object.defineProperty(bad.items,'0',{get(){throw Error('unexpected getter');}});assert.equal(exampleView(bad).items.length,11);
  now+=30*86400000;assert.deepEqual(exampleView(s).items,[]);assert.deepEqual(normalizeStyleState(s).items,[]);
});

test('style is opt-in; disable erases, clear retains the current switch, enable is idempotent',()=>{
  const off=normalizeStyleState(null);
  assert.deepEqual(off,{version:1,enabled:false,scenes:{}});
  assert.deepEqual(styleView(updateStyle(off,'accept','验收通过。',{edited:true})),{enabled:false,styles:[]});
  const learned=write(fresh(),'accept','验收通过。');
  const before=structuredClone(learned);
  assert.deepEqual(styleOperation(learned,'enable'),before);
  assert.deepEqual(styleOperation(learned,'clear'),fresh());
  assert.deepEqual(styleOperation(off,'clear'),off);
  assert.deepEqual(styleOperation(learned,'disable'),off);
  assert.deepEqual(styleOperation(styleOperation(learned,'disable'),'enable'),fresh());
  assert.deepEqual(learned,before);
  assert.throws(()=>styleOperation(learned,'export-all'),TypeError);
});

test('opted-in preferences survive a JSON round-trip but persist no original text or identifiers',()=>{
  const privateText='通过，账户标记 PrivateMarker 和 /home/testing/private，只在本地记录测试结果。';
  let s=fresh();
  for(let i=0;i<3;i++)s=write(s,'accept',privateText);
  s=write(s,'plan','SOUNDS GOOD, continue.');
  s=write(s,'plan','Sounds good!');
  const snapshot=JSON.stringify(s);
  assert.doesNotMatch(snapshot,/PrivateMarker|testing|账户|continue/i);
  assert.deepEqual(hints(JSON.parse(snapshot)),[
    {intent:'plan',brevity:'short',opener:'sounds good'},
    {intent:'accept',brevity:'medium',opener:'通过'},
  ]);
  assert.deepEqual(normalizeStyleState(JSON.parse(snapshot)),s);
  const detached=normalizeStyleState(s); detached.scenes.accept.openers['通过']=0;
  assert.equal(s.scenes.accept.openers['通过'],3);
});

test('unchanged sends cannot teach vocabulary and collectively cannot overpower one authored sample',()=>{
  let s=fresh();
  for(let i=0;i<3;i++)s=updateStyle(s,'advance','继续');
  assert.deepEqual(hints(s),[]);
  for(let i=0;i<500;i++)s=updateStyle(s,'advance','继续');
  assert.deepEqual(hints(s),[{intent:'advance',brevity:'short'}]);
  s=write(s,'advance','请先核对这些合成配置的有效范围，最后才进行整体复核。');
  assert.deepEqual(hints(s),[{intent:'advance',brevity:'medium'}]);
  assert.deepEqual(s.scenes.advance.openers,{});
  assert.deepEqual(hints(updateStyle(fresh(),'answer','Only ship private-branch',{edited:'true'})),[]);
});

test('Chinese and English brevity boundaries; opener recognition needs actual prefix evidence',()=>{
  for(const [line,bin] of [['字'.repeat(16),'short'],['字'.repeat(17),'medium'],['one two three four five six seven eight','short'],['one two three four five six seven eight nine','medium']]){
    assert.equal(hints(write(fresh(),'answer',line))[0].brevity,bin);
  }
  const learn=line=>hints(write(write(fresh(),'plan',line),'plan',line))[0];
  assert.equal(learn('ＯＫ，下一步').opener,'ok');
  assert.equal(learn('okayish').opener,undefined);
  assert.equal(learn('先看看是否可以').opener,undefined);
  assert.equal(learn('就按这个计划做').opener,'就按这个');
  assert.equal(hints(write(fresh(),'plan','就按这个计划做'))[0].opener,undefined);
});

test('short confirmations use only frozen scene openers and preserve v1 counters',()=>{
  const old={version:1,enabled:true,scenes:{advance:{written:{short:2},adopted:{},openers:{'接着':2}}}};
  assert.deepEqual(normalizeStyleState(old),old);
  assert.ok(Object.isFrozen(OPENERS)&&Object.values(OPENERS).every(Object.isFrozen));
  for(const [intent,text,opener] of [['plan','好的 开始','好的'],['plan','可以，执行','可以'],['advance','进入第二阶段','进入'],['advance','好的继续','好的'],['advance','可以继续','可以']]){
    const s=write(write(fresh(),intent,text),intent,text);
    assert.deepEqual(hints(s),[{intent,brevity:'short',opener}]);
    assert.ok(!JSON.stringify(s).includes(text));
  }
});

test('normalization accepts only strict schema, known dimensions and bounded own numeric data',()=>{
  const raw=JSON.parse('{"version":1,"enabled":true,"secret":"do-not-store","scenes":{"accept":{"written":{"short":100000,"medium":1234},"adopted":{"medium":-2},"openers":{"通过":500,"evil":"injected"}},"__proto__":{"bad":true},"private-intent":{}}}');
  const normalized=normalizeStyleState(raw);
  assert.deepEqual(normalized,{version:1,enabled:true,scenes:{accept:{written:{short:64},adopted:{},openers:{'通过':64}}}});
  for(const enabled of [1,'true',false])assert.deepEqual(normalizeStyleState({...raw,enabled}),normalizeStyleState(null));
  assert.deepEqual(normalizeStyleState({...raw,version:2}),normalizeStyleState(null));
  assert.deepEqual(normalizeStyleState(Object.create(raw)),normalizeStyleState(null));
  const hostile={version:1,enabled:true,get scenes(){throw Error('unexpected getter call');}};
  assert.deepEqual(normalizeStyleState(hostile),fresh());
  assert.deepEqual(hints({version:1,enabled:true,scenes:{accept:{adopted:{short:5},openers:{'通过':7}}}}),[{intent:'accept',brevity:'short'}]);
  for(const line of [null,{},'P'.repeat(2049),'a\u0000b','。！？','   '])assert.deepEqual(write(fresh(),'plan',line),fresh());
  assert.deepEqual(write(fresh(),'__proto__','ok'),fresh());
});

test('all five scenes remain bounded, update independently and retain recent evidence',()=>{
  let s=fresh();
  for(const intent of ['plan','accept','advance','remind','answer']){
    for(let i=0;i<130;i++)s=write(s,intent,'好');
    for(let i=0;i<130;i++)s=updateStyle(s,intent,'yes');
  }
  for(let i=0;i<130;i++)s=write(s,'remind','请核对这几项指标的取样范围，并把具体复现步骤也列出来。');
  assert.deepEqual(hints(s).map(h=>h.brevity),['short','short','short','medium','short']);
  for(const scene of Object.values(s.scenes)){
    for(const bag of Object.values(scene)){
      assert.ok(Object.values(bag).every(n=>Number.isSafeInteger(n)&&n>0));
      assert.ok(Object.values(bag).reduce((a,b)=>a+b,0)<=64);
    }
  }
  assert.ok(JSON.stringify(s).length<1500);
});
