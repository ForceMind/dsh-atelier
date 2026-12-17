// Shared compact labels; full values remain in accessible titles in the UI.
export function compactNumber(value) {
  if(typeof value!=='number')return '—';
  const number=value;
  if(!Number.isFinite(number)||number<0)return '—';
  if(number<1000)return String(Math.floor(number));
  let scale=number>=1e9?1e9:number>=1e6?1e6:1e3;
  let suffix=scale===1e9?'B':scale===1e6?'M':'K';
  let rounded=Number((number/scale).toFixed(1));
  if(rounded>=1000&&scale<1e9){scale*=1000;suffix=scale===1e6?'M':'B';rounded=Number((number/scale).toFixed(1));}
  return `${rounded}${suffix}`;
}
export function compactDuration(value) {
  const number=Number(value);
  if(value===null||value===undefined||!Number.isFinite(number)||number<0)return '—';
  if(number<1000)return `${Math.round(number)}ms`;
  const seconds=Math.floor(number/1000);
  if(seconds<60)return `${(number/1000).toFixed(number<10000?1:0)}s`;
  const minutes=Math.floor(seconds/60),rest=seconds%60;
  if(minutes<60)return `${minutes}m${String(rest).padStart(2,'0')}s`;
  return `${Math.floor(minutes/60)}h${String(minutes%60).padStart(2,'0')}m`;
}
export function compactMoney(value,currency='USD') {
  const number=Number(value);
  if(value===null||value===undefined||!Number.isFinite(number)||number<0)return '—';
  const prefix=currency==='USD'?'$':currency==='CNY'?'¥':`${currency} `;
  const digits=number===0?0:number<0.01?5:number<1?4:2;
  return `${prefix}${number.toFixed(digits)}`;
}
// Legacy conversation records may omit purpose, but auxiliary requests never
// stand in for normal conversation timing. Prefer completion time for ties/races.
export function conversationRequest(record,finished){
  if(!record||(record.purpose!=null&&record.purpose!=='conversation'))return false;
  if(!finished)return record.state==='streaming'&&record.endedAt==null;
  return typeof record.endedAt==='number'&&Number.isFinite(record.endedAt)&&['stop','tool-calls','max-tokens'].includes(record.state);
}

// A buffered response can deliver the first delta and final usage in one tick.
// Keep that observation for inspection, but do not extrapolate a decoding rate.
const minThroughputIntervalMs=250;
export function outputThroughput(record) {
  const missing={tokensPerSecond:null,outputTokens:null,generationMs:null,label:'—',basis:'API output tokens / observed generation interval'};
  if(!Number.isFinite(record?.endedAt)||!['stop','tool-calls','max-tokens'].includes(record.state))return missing;
  const tokens=record.usage?.outputTokens;
  const start=record.firstOutputAt??record.reasoningStartedAt??record.firstTextAt;
  const end=record.generationEndedAt??record.endedAt;
  if(!Number.isFinite(tokens)||tokens<0||!Number.isFinite(start)||!Number.isFinite(end)||end<start)return missing;
  const generationMs=end-start;
  if(generationMs<minThroughputIntervalMs)return {...missing,outputTokens:tokens,generationMs,reason:'interval-too-short'};
  const tokensPerSecond=tokens*1000/generationMs;
  if(!Number.isFinite(generationMs)||!Number.isFinite(tokensPerSecond))return missing;
  return {tokensPerSecond,outputTokens:tokens,generationMs,label:`${tokensPerSecond.toFixed(1)} tok/s`,basis:missing.basis};
}

export function liveOutputThroughput(record,now=Date.now()) {
  if(!record||record.state!=='streaming'||record.endedAt!=null||record.usage!=null)return null;
  const start=record.firstOutputAt??record.reasoningStartedAt??record.firstTextAt;
  const tokens=record.outputEstimate;
  if(!Number.isFinite(start)||!Number.isFinite(now)||now-start<minThroughputIntervalMs||!Number.isFinite(tokens)||tokens<=0)return null;
  const generationMs=now-start,tokensPerSecond=tokens*1000/generationMs;
  return {tokensPerSecond,outputTokens:tokens,generationMs,label:`≈${tokensPerSecond.toFixed(1)} tok/s`,estimated:true,scope:'live-conversation-average',basis:'Observed streamed characters / 3 / seconds since first output; rough estimate, not API token usage'};
}

export function modelFamily(value) {
  const model=String(value??'').toLowerCase();
  if(/(?:^|[/\s_-])(?:gpt(?:[-_\d.]|$)|o[134](?:[-_\s]|$))/.test(model))return 'gpt';
  if(model.includes('deepseek'))return 'deepseek';
  if(model.includes('claude'))return 'claude';
  if(model.includes('gemini'))return 'gemini';
  return 'generic';
}

export function sessionTiming(stats={},running=false,now=Date.now()) {
  const valid=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
  const active=running&&valid(stats.turnStartedAt);
  const turnMs=active?Math.max(0,now-stats.turnStartedAt):valid(stats.turnElapsedMs)?stats.turnElapsedMs:0;
  return {turnMs,totalMs:(valid(stats.totalTurnElapsedMs)?stats.totalTurnElapsedMs:0)+(active?turnMs:0)};
}
