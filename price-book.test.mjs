import test from 'node:test';import assert from 'node:assert/strict';
import {referencePriceBook,activePriceRules} from './price-book.mjs';import {validateSettings,priceUsage} from './core.mjs';
test('Astra 6.3 Standard USD: exact ID, cache retention, whole-request tiers and overrides',()=>{
  const model='gpt-6.3-astra',usage={inputTokens:200000,cacheReadTokens:70000,cacheWriteTokens:2000,cacheWrite12hTokens:500,outputTokens:1000};
  const quote=(config,data=usage,id=model)=>priceUsage(data,'myapi-sub',id,activePriceRules(validateSettings(config)));
  for(const pricePeriod of ['peak','offpeak']){
    const short=quote({pricePeriod}),long=quote({pricePeriod},{...usage,inputTokens:200001});
    assert.equal(short.currency,'USD');assert.deepEqual(short.components,{input:1.6,output:.04,cacheRead:.028,cacheWrite:.025});
    assert.deepEqual(long.components,{input:3.200016,output:.06,cacheRead:.056,cacheWrite:.05});
  }
  assert.equal(quote({priceCurrency:'CNY'}).known,false);
  for(const other of ['gpt-6.1-astra','gpt-6.3-astra-fast','gpt-6.3-astra-preview'])assert.equal(quote({},usage,other).known,false);
  for(const provider of ['*','myapi-sub'])assert.equal(quote({prices:[{provider,model,currency:'USD',input:1,output:2}]},{inputTokens:1000,outputTokens:0}).amount,.001);
});
test('GPT-6 Standard USD snapshots match the published short and long rate cards',()=>{
  // Input, output, cached input, 30m write and 12h write, in USD per million.
  const expected=[
    ['gpt-6.3-astra',[8,40,.4,10,20],[16,60,.8,20,40]],
    ['gpt-6.2-astra',[8,40,.4,10,20],[16,60,.8,20,40]],
    ['gpt-6.2-sol',[2,10,.1,2.5,5],[4,15,.2,5,10]],
    ['gpt-6.1-terra',[1,5,.05,1.25,2.5],[2,7.5,.1,2.5,5]],
    ['gpt-6-luna',[.1,.5,.01,.125,.25],[.2,.75,.02,.25,.5]],
    ['gpt-6.1-sol',[2,10,.1,2.5,5],[4,15,.2,5,10]],
    ['gpt-6-astra',[10,50,1,12.5,25],[20,75,2,25,50]],
    ['gpt-6-sol',[2,10,.2,2.5,5],[4,15,.4,5,10]],
  ];
  const rates=row=>[row.input,row.output,row.cacheRead,row.cacheWrite,row.cacheWrite12h];
  for(const pricePeriod of ['peak','offpeak']){
    const usd=activePriceRules(validateSettings({pricePeriod}));
    const cny=activePriceRules(validateSettings({pricePeriod,priceCurrency:'CNY'}));
    for(const [model,short,long] of expected){
      const row=usd.find(entry=>entry.model===model);
      assert.equal(row.provider,'*');assert.equal(row.currency,'USD');assert.equal(row.checkedAt,'2026-12-16');
      assert.equal(row.longContext.threshold,272000);assert.equal(row.requireCacheRates,true);
      assert.deepEqual(rates(row),short,model);assert.deepEqual(rates(row.longContext),long,model);
      const usage={inputTokens:272000,cacheReadTokens:1000,cacheWriteTokens:2000,cacheWrite12hTokens:1000,inputIncludesCache:true,outputTokens:1};
      assert.match(priceUsage(usage,'proxy',model,usd).source,/standard-short/);
      assert.match(priceUsage({...usage,inputTokens:272001},'proxy',model,usd).source,/standard-long/);
      assert.equal(priceUsage(usage,'proxy',model,cny).known,false);
      assert.equal(priceUsage(usage,'proxy',`${model}-preview`,usd).known,false);
    }
  }
});
test('custom rules outrank built-ins even when broader; specificity still resolves custom ties',()=>{
  const prices=[
    {provider:'*',model:'*',currency:'CNY',input:100,output:1},
    {provider:'*',model:'gpt-*',currency:'USD',input:7,output:1},
    {provider:'*',model:'gpt-6.2-sol',currency:'USD',input:9,output:1},
    {provider:'*',model:'k*',currency:'USD',input:11,output:1},
  ];
  const rows=activePriceRules(validateSettings({prices}));
  assert.equal(rows.customCount,3);assert.equal(Object.keys(rows).includes('customCount'),false);
  const quote=model=>priceUsage({inputTokens:1000,outputTokens:0},'kimi-coding',model,rows).amount;
  assert.equal(quote('gpt-6.2-astra'),.007);assert.equal(quote('gpt-6.2-sol'),.009);
  assert.equal(quote('k3'),.011);assert.equal(quote('mimo-v2.5-pro'),.001);
});
test('pre-filled CNY/USD books are independent and period selects DeepSeek rates',()=>{const book=referencePriceBook();for(const period of ['peak','offpeak'])for(const currency of ['USD','CNY'])assert.ok(validateSettings({prices:book[period][currency]}));assert.equal(book.peak.USD.find(row=>row.model==='deepseek-v4-pro').input,1.32);assert.equal(book.offpeak.CNY.find(row=>row.model==='deepseek-v4-pro').input,4.5);assert.ok(!book.peak.CNY.some(row=>row.currency!=='CNY'));});
test('currency affects price calculation without converting or deleting custom rules',()=>{const prices=[{provider:'p',model:'m',currency:'USD',input:2,output:3},{provider:'p',model:'m',currency:'CNY',input:10,output:20}];for(const[currency,amount]of[['USD',2],['CNY',10]]){const settings=validateSettings({priceCurrency:currency,prices});const result=priceUsage({inputTokens:1000000,outputTokens:0},'p','m',activePriceRules(settings));assert.equal(result.currency,currency);assert.equal(result.amount,amount);}assert.equal(prices.length,2);});
test('matching user rule takes precedence and missing currency stays unknown',()=>{const settings=validateSettings({priceCurrency:'CNY',prices:[{provider:'*',model:'kimi-k3',currency:'CNY',input:21,output:100}]});assert.equal(priceUsage({inputTokens:1000000,outputTokens:0},'p','kimi-k3',activePriceRules(settings)).amount,21);assert.equal(priceUsage({inputTokens:1,outputTokens:1},'p','claude-opus-5-5',activePriceRules(settings)).known,false);assert.throws(()=>validateSettings({priceCurrency:'EUR'}));});

test('October 29 Kimi table preserves both currencies and missing CNY K3 cache price',()=>{
  const expected={USD:[['kimi-k2.7-code-highspeed',1.9,8,.38],['kimi-k2.7-code',.95,4,.19],['kimi-k3',3,15,.3],['kimi-k3.1-pro',2,10,.2],['kimi-k3.1-pro-highspeed',4,20,.2]],CNY:[['kimi-k2.7-code-highspeed',13.5,57,2.7],['kimi-k2.7-code',6.75,28.5,1.35],['kimi-k3',20,100,undefined],['kimi-k3.1-pro',14,70,1.4],['kimi-k3.1-pro-highspeed',28,140,1.4]]};
  for(const currency of ['USD','CNY'])for(const[model,input,output,cacheRead]of expected[currency]){const rows=activePriceRules(validateSettings({priceCurrency:currency}));const row=rows.find(item=>item.model===model&&item.provider==='*');assert.equal(row.input,input);assert.equal(row.output,output);assert.equal(row.cacheRead,cacheRead);assert.equal(Object.hasOwn(row,'cacheWrite'),false);}
  const rows=activePriceRules(validateSettings({priceCurrency:'CNY'}));assert.equal(priceUsage({inputTokens:0,outputTokens:0,cacheReadTokens:100},'kimi-coding','k3',rows).known,false);
});
test('unverified Kimi Code routes remain unpriced unless configured explicitly',()=>{
  const usage={inputTokens:1000,outputTokens:0};
  for(const currency of ['USD','CNY']){
    const defaults=activePriceRules(validateSettings({priceCurrency:currency}));
    for(const [model,usd,cny] of [['kimi-for-coding-highspeed',1.9,13.5],['k3.1-pro',2,14],['k3.1-pro-highspeed',4,28]]){
      assert.equal(priceUsage(usage,'kimi-coding',model,defaults).amount,(currency==='USD'?usd:cny)/1000);
      assert.equal(priceUsage(usage,'other',model,defaults).known,false);
    }
    for(const model of ['k3-256k','kimi-for-coding']){
      assert.equal(priceUsage(usage,'kimi-coding',model,defaults).known,false);
      const prices=[{provider:'kimi-coding',model,currency,input:4,output:5}];
      const rows=activePriceRules(validateSettings({priceCurrency:currency,prices}));
      assert.equal(priceUsage(usage,'kimi-coding',model,rows).amount,.004);
      assert.equal(priceUsage(usage,'other',model,rows).known,false);
    }
  }
});
