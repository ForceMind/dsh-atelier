import {PRICE_CATALOG,USER_PRICE_GROUPS} from './price-catalog.mjs';
const group=id=>USER_PRICE_GROUPS.find(row=>row.id===id)?.entries??[];
export function referencePriceBook(){
  const book={};
  for(const period of ['peak','offpeak']){
    const off=period==='offpeak'?'off':'peak';
    book[period]={USD:[...PRICE_CATALOG.entries,...group('user-usd'),...group(`user-deepseek-usd-${off}`)].map(row=>({...row})),CNY:[...group('user-cn'),...group(`user-deepseek-${off}`)].map(row=>({...row}))};
    for(const currency of ['USD','CNY']){
      const rows=book[period][currency];
      for(const [alias,canonical] of [['k3','kimi-k3'],['kimi-for-coding-highspeed','kimi-k2.7-code-highspeed'],['k3.1-pro','kimi-k3.1-pro'],['k3.1-pro-highspeed','kimi-k3.1-pro-highspeed']]){
        const base=rows.find(row=>row.model===canonical);
        if(base)rows.push({...base,provider:'kimi-coding',model:alias,label:`${base.label}; exact kimi-coding route reference; not subscription deduction`});
      }
    }
  }
  return book;
}
export function activePriceRules(settings){
  const currency=settings.priceCurrency??'USD',period=settings.pricePeriod??'peak';
  const custom=settings.prices.filter(row=>row.currency===currency);
  const rows=[...custom,...referencePriceBook()[period][currency]];
  // Runtime-only boundary: user globs must outrank even exact reference IDs.
  Object.defineProperty(rows,'customCount',{value:custom.length});
  return rows;
}
