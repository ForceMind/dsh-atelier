import {compactDuration,compactMoney,sessionTiming} from './ui-format.mjs';

export const metricCopy={
  zh:{totalElapsed:'总计',totalElapsedHelp:'会话各轮运行区间累计，含当前轮；不计两轮之间的空闲间隔。',reasoningUnreported:'API 未单独返回',reasoningUsageHelp:'思考流时长来自已收到的流片段；思考 tokens 只能使用 API 独立上报值。未上报不等于 0，不从总输出或时长推算。',speedLive:'生成中 · 实时估算均速',speedLiveTokens:'估算输出 tokens',detailLiveSpeed:'按已收到的思考、文字和工具参数字符数 ÷ 3 近似 tokens，再除以首个输出至今秒数；约每 0.5 秒刷新。不是准确分词或瞬时解码速度，停流时均速会下降。',speed:'输出速度',detailSpeed:'最近一次已完成请求的 API 输出 tokens ÷ 首个输出片段到用量返回的秒数；含可计费思考与工具参数，不含首段等待或工具执行。不是供应商内部解码速度。',briefSpeed:'最近完成请求 · API 输出 tokens/s',speedTokens:'API 输出 tokens',speedInterval:'生成区间',speedMissing:'生成中显示带 ≈ 的字符近似估算均速，结束后采用 API 用量均速；无输出时保留上次有效值。估算不等于准确 token 数。',cacheObserved:'近期观测比例（保守）',cacheCoverage:'累计字段覆盖',cacheObservedHelp:'保守观测比例把已报告读取量除以全部有效输入量，未报告样本不补猜缓存；它不是渠道真实命中率保证。',cacheLast:'本次命中',cacheRecent:'近期命中（已报告）',cacheMissing:'未报告缓存字段',cacheLifetime:'累计命中（已报告）',cacheDenominator:'读取缓存 ÷（未缓存输入＋读取＋写入），只对明确返回缓存字段的响应统计；缺字段不等于0命中。',costInput:'未缓存输入',costOutput:'输出',costRead:'缓存读取',costWrite:'缓存写入',moreDetails:'更多说明',briefModel:'当前会话模型',briefClock:'本轮耗时 · 含工具和等待',briefThought:'最近请求 · 可观测思考流',briefInput:'会话累计 · 未缓存输入',briefOutput:'会话累计 · 含思考 tokens',briefCache:'会话累计 · API 返回用量',briefCost:'会话累计估算 · 非实际账单',details:'指标说明',closeDetails:'关闭说明',detailsHint:'点击查看完整数值与统计口径',detailScope:'统计范围',detailSession:'当前会话已提交响应累计；不等于单次请求或当前上下文大小。',detailModel:'当前会话路由报告的模型与提供方；名称不证明渠道实际的上游映射。',detailClock:'本轮从开始到当前或结束的墙钟时间，包含模型生成、工具执行与等待。',detailThought:'最近一次请求中可观察的 reasoning 流区间，不是供应商内部的真实思考时间。',detailInput:'未缓存输入 tokens 的累计值；重复发送的历史在每次请求中都会重新计入。',detailOutput:'模型输出 tokens 累计，可能已包含 reasoning tokens；费用不重复叠加 reasoning。',detailCache:'API 返回的缓存读取与写入用量。命中比例按输入各桶计算，不代表上下文占用率。',detailCost:'已知请求费用的小计，按配置单价折算。不是余额、实际扣费或渠道账单。',detailProvider:'提供方',detailContext:'模型上下文容量',detailResponses:'已提交响应',detailAttempts:'请求尝试',detailLastRequest:'最近一次请求',detailRequestTime:'请求总用时',detailFirstChunk:'首段延迟',detailReasoningTokens:'思考 tokens（含于输出）',detailCacheRead:'缓存读取',detailCacheWrite:'缓存写入',detailCacheRatio:'累计缓存命中率',detailKnown:'已知费用小计',detailUnknown:'未知费用响应数',detailSource:'价格来源',detailUnknownNote:'缺失 usage 或价格会保留为未知；有小计不代表所有请求都已计价。',detailCostNote:'按单次输入量选择长短上下文档位；不含失败重试收费、工具附加费、渠道倍率、税费或特殊速度档。',detailCacheNote:'当前宿主不报告缓存写入 TTL；按匹配规则的默认写入单价估算，实际 TTL 可能不同。',detailModelNote:'提示词与价格在“设置 → 工作台”中按 profile 全局管理；本面板仅查看，不改配置。',detailMissing:'未返回数据',detailLastUsage:'最近一次 API 返回用量',detailRequestActual:'API 返回 usage',detailRequestEstimated:'字符近似估算（非供应商计费量）',detailSourcesNone:'尚无匹配的计价规则',detailOutputNote:'没有 reasoning 流时，思考区间显示 —，不推断或伪造为 0。'},
  en:{totalElapsed:'Total',totalElapsedHelp:'Sum of turn running intervals, including this turn; excludes idle gaps between turns.',reasoningUnreported:'Not separately reported by API',reasoningUsageHelp:'Reasoning duration measures observed stream segments. Reasoning tokens require a separate API counter; missing is not zero and is not inferred from output or duration.',speedLive:'Generating · live estimated average',speedLiveTokens:'Estimated output tokens',detailLiveSpeed:'Observed reasoning, text and tool-argument characters / 3 approximates tokens, divided by seconds since first output; refreshed about every 0.5 seconds. Not exact tokenization or instantaneous decoding. Pauses lower the average.',speed:'Output speed',detailSpeed:'Latest completed API output tokens / seconds from first output delta to usage arrival. Includes billable reasoning and tool arguments; excludes first-output waiting and tool execution. Not the provider’s internal decode rate.',briefSpeed:'Latest completed request · API output tokens/s',speedTokens:'API output tokens',speedInterval:'Generation interval',speedMissing:'Shows an explicitly approximate live average while generating, then API-usage average on completion. Keeps the previous valid value until output starts; estimated characters are not exact tokens.',cacheObserved:'Recent observed share',cacheCoverage:'Lifetime field coverage',cacheObservedHelp:'Observed share divides reported cache-read tokens by all valid input tokens; missing cache values are not inferred. It is not a guarantee of the actual upstream hit ratio.',cacheLast:'Latest hit ratio',cacheRecent:'Recent (reported)',cacheMissing:'Missing cache fields',cacheLifetime:'Lifetime (reported)',cacheDenominator:'Cache read / (uncached input + cache read + cache write), only for responses explicitly reporting cache fields. Missing is not zero.',costInput:'Uncached input',costOutput:'Output',costRead:'Cache read',costWrite:'Cache write',moreDetails:'More details',briefModel:'Current session model',briefClock:'This turn · includes tools and waiting',briefThought:'Latest request · observed reasoning stream',briefInput:'Session total · uncached input',briefOutput:'Session total · includes reasoning',briefCache:'Session total · API-reported usage',briefCost:'Session estimate · not an invoice',details:'Metric details',closeDetails:'Close details',detailsHint:'Click for full values and accounting scope',detailScope:'Scope',detailSession:'Cumulative committed responses in this session, not one request or current context size.',detailModel:'Model and provider reported by the session route. Names do not prove a reseller’s upstream mapping.',detailClock:'Wall-clock time from this turn’s start to now or completion, including generation, tools and waiting.',detailThought:'Observable reasoning-stream interval in the latest request, not the supplier’s internal thinking time.',detailInput:'Cumulative uncached input tokens. Repeated history is counted again each time it is sent.',detailOutput:'Cumulative output tokens may already include reasoning tokens. Reasoning is not billed twice.',detailCache:'Cache-read and cache-write usage returned by the API. The ratio uses input buckets, not context occupancy.',detailCost:'Known-cost subtotal at configured rates. Not a balance, actual charge or reseller invoice.',detailProvider:'Provider',detailContext:'Model context capacity',detailResponses:'Committed responses',detailAttempts:'Request attempts',detailLastRequest:'Latest request',detailRequestTime:'Request duration',detailFirstChunk:'First-chunk latency',detailReasoningTokens:'Reasoning tokens (in output)',detailCacheRead:'Cache read',detailCacheWrite:'Cache write',detailCacheRatio:'Cumulative cache-hit ratio',detailKnown:'Known-cost subtotal',detailUnknown:'Responses with unknown cost',detailSource:'Price source',detailUnknownNote:'Missing usage or pricing stays unknown. A subtotal does not mean every request has been priced.',detailCostNote:'Context tiers are selected per request. Failed-attempt charges, tool fees, reseller multipliers, taxes and special speed tiers are excluded.',detailCacheNote:'The host does not report cache-write TTL. The matched rule’s default write rate is assumed; actual TTL may differ.',detailModelNote:'Prompt and pricing settings are profile-global under Settings → Atelier. This panel is read-only.',detailMissing:'Not reported',detailLastUsage:'Latest API usage',detailRequestActual:'API-reported usage',detailRequestEstimated:'Character approximation (not billable API usage)',detailSourcesNone:'No matching price rule yet',detailOutputNote:'No reasoning stream means —, not an inferred or invented zero.'},
};
Object.assign(metricCopy.zh,{metricLoading:'正在读取',metricEmpty:'暂无请求记录',metricUnreported:'API 未上报',metricReadFailed:'读取失败',metricNoTiming:'时间不可用',metricNoCompleted:'暂无已完成的对话请求',metricNoReasoning:'未观测到思考流',metricNoSpeed:'暂无可用速度样本',metricCurrent:'当前对话请求',metricWaiting:'等待首段',metricInProgress:'进行中',metricLastCompleted:'最近已完成的对话请求；首段指首个流片段，不一定是文字。'});
Object.assign(metricCopy.en,{metricLoading:'Loading',metricEmpty:'No request records yet',metricUnreported:'Not reported by API',metricReadFailed:'Could not load',metricNoTiming:'Timing unavailable',metricNoCompleted:'No completed conversation request yet',metricNoReasoning:'No reasoning stream observed',metricNoSpeed:'No usable speed sample',metricCurrent:'Current conversation request',metricWaiting:'Waiting for first chunk',metricInProgress:'In progress',metricLastCompleted:'Latest completed conversation request; the first chunk need not contain text.'});
Object.assign(metricCopy.zh,{detailRequestTime:'最近完成 · 请求总用时',detailFirstChunk:'最近完成 · 首段延迟'});
Object.assign(metricCopy.en,{detailRequestTime:'Last completed · total request time',detailFirstChunk:'Last completed · first-chunk latency'});
Object.assign(metricCopy.zh,{
  speedTooShort:'观测区间过短，无法可靠估算速度',
  speedTooShortHelp:'从首个输出到用量返回不足 250 毫秒。流片段可能集中到达，因此只显示原始时长与输出量。',
  speedMissing:'生成中的 ≈ 表示按字符估算的均速；请求完成后改用 API 上报的输出量。',
  detailCost:'按 API 上报用量和匹配的参考价或自定义单价估算，仅合计可计价的响应。不是余额、实际扣费或渠道账单。',
  detailSourcesNone:'用量或价格不足，无法估算',
  detailRequestActual:'按 API 上报用量估算',
  detailRequestEstimated:'按字符数粗估，不计入会话小计',
  detailCacheNote:'未上报缓存用量不等于零。若未提供缓存写入有效期，费用按匹配规则的默认写入单价估算。',
});
Object.assign(metricCopy.en,{
  speedTooShort:'Interval too short for a reliable rate',
  speedTooShortHelp:'Less than 250 ms elapsed between first output and usage reporting. Chunks may have arrived together, so only the raw interval and output count are shown.',
  speedMissing:'≈ marks a live average estimated from characters. Completed requests use API-reported output tokens.',
  detailCost:'Estimated subtotal for responses with API-reported usage and matching reference or custom rates. Not a balance, actual charge or reseller invoice.',
  detailSourcesNone:'Insufficient usage or pricing data',
  detailRequestActual:'Estimated from API-reported usage',
  detailRequestEstimated:'Character estimate, excluded from session subtotal',
  detailCacheNote:'Missing cache usage is not zero. If the cache lifetime is unknown, the default write rate of the matched rule is used for the estimate.',
});
const numeric=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const reportedCacheRatio=accounting=>accounting?.reported!==0&&accounting?.input>0&&numeric(accounting.read)?accounting.read/accounting.input:null;
const durationBetween=(start,end)=>numeric(start)&&numeric(end)&&end>=start?end-start:null;
const moneyList=totals=>Object.entries(totals??{}).filter(([,amount])=>numeric(amount)).map(([currency,amount])=>compactMoney(amount,currency)).join(' + ');
export function reportedMetricUsage(stats,key){
  const value=stats?.usage?.[key];
  if(!numeric(value))return null;
  if(stats.usageReported)return stats.usageReported[key]>0?value:null;
  // Legacy projections normalized missing fields to 0. Retain positive totals,
  // and only trust a legacy zero when required counters/coverage prove it.
  if(value>0)return value;
  if(key==='cacheReadTokens'&&stats.cacheAccounting?.reported>0)return value;
  return ['inputTokens','outputTokens'].includes(key)&&stats.responses>(stats.unknownUsageResponses??0)?value:null;
}
export function metricDetail(kind,{stats=null,last=null,current=null,speed=null,cost=null,cache=null,loadState='ready',running=false,now=Date.now()}={},t=key=>key){
  const rows=[],notes=[];
  const absent=loadState==='loading'?'metricLoading':loadState==='error'?'metricReadFailed':last||stats?.attempts>0||stats?.responses>0||current?'metricUnreported':'metricEmpty';
  const missing=t(absent);
  const lastMissing=t(!last&&loadState==='ready'?'metricEmpty':absent);
  const count=(value,fallback=missing)=>numeric(value)?value.toLocaleString('en-US'):fallback;
  const tokens=(value,fallback=missing)=>numeric(value)?`${count(value)} tokens`:fallback;
  const time=(value,fallback=missing)=>numeric(value)?compactDuration(value):fallback;
  const row=(key,value)=>rows.push({label:t(key),value:String(value??missing)});
  const timing=sessionTiming(stats??{},running,now);
  const elapsed=(running&&numeric(stats?.turnStartedAt))||(stats?.turns!==0&&numeric(stats?.turnElapsedMs))?timing.turnMs:null;
  const reasoning=durationBetween(last?.reasoningStartedAt,last?.reasoningEndedAt??(last?.state==='streaming'?now:null));
  const titles={speed:'speed',model:'model',clock:'elapsed',thought:'reasoning',input:'input',output:'output',cache:'cache',cost:'cost'};
  const summaries={speed:'detailSpeed',model:'detailModel',clock:'detailClock',thought:'detailThought',input:'detailInput',output:'detailOutput',cache:'detailCache',cost:'detailCost'};
  let value=missing;
  let speedTooShort=false;
  if(kind==='speed'){
    const measured=speed??last?.throughput;
    speedTooShort=measured?.reason==='interval-too-short';
    const speedAbsent=speedTooShort?t('speedTooShort'):numeric(last?.usage?.outputTokens)?t('metricNoSpeed'):missing;
    value=!speedTooShort&&numeric(measured?.generationMs)&&numeric(measured?.outputTokens)&&measured.label&&measured.label!=='—'?measured.label:speedAbsent;
    row(measured?.estimated?'speedLiveTokens':'speedTokens',count(measured?.outputTokens??last?.usage?.outputTokens));
    row('speedInterval',time(measured?.generationMs,last?t('metricNoTiming'):missing));
    if(speed?.model)row('model',speed.model);
    notes.push(t('speedMissing'));
  }else if(kind==='model'){
    value=stats?.model||last?.model||missing;
    row('detailProvider',stats?.provider||last?.provider||missing);
    row('detailContext',tokens(stats?.contextWindow));
    row('detailResponses',count(stats?.responses));row('detailAttempts',count(stats?.attempts));notes.push(t('detailModelNote'));
  }else if(kind==='clock'){
    value=time(elapsed);row('totalElapsed',time(numeric(stats?.totalTurnElapsedMs)&&elapsed!==null?timing.totalMs:null));
    const clockAbsent=last?t('metricNoTiming'):absent==='metricUnreported'?t('metricNoCompleted'):missing;
    row('detailRequestTime',time(durationBetween(last?.startedAt,last?.endedAt),clockAbsent));
    const first=durationBetween(last?.startedAt,last?.firstChunkAt);
    row('detailFirstChunk',time(first!==null&&numeric(last.endedAt)&&last.firstChunkAt<=last.endedAt?first:null,clockAbsent));
    if(current)row('metricCurrent',t(numeric(current.firstChunkAt)?'metricInProgress':'metricWaiting'));
    notes.push(t('totalElapsedHelp'),t('metricLastCompleted'));
  }else if(kind==='thought'){
    value=time(reasoning,last?t('metricNoReasoning'):lastMissing);
    row('detailReasoningTokens',count(last?.usage?.reasoningTokens,last?t('reasoningUnreported'):lastMissing));
    notes.push(t('detailOutputNote'),t('reasoningUsageHelp'));
  }else if(kind==='input'||kind==='output'){
    const field=kind==='input'?'inputTokens':'outputTokens';
    value=tokens(reportedMetricUsage(stats,field));row('detailLastUsage',tokens(last?.usage?.[field],lastMissing));
    if(kind==='output')row('detailReasoningTokens',count(reportedMetricUsage(stats,'reasoningTokens')));
  }else if(kind==='cache'){
    const read=reportedMetricUsage(stats,'cacheReadTokens'),write=reportedMetricUsage(stats,'cacheWriteTokens');
    const input=reportedMetricUsage(stats,'inputTokens');
    // Only cacheAccounting pairs the reported reads with those same responses' inputs.
    const accounting=stats?.cacheAccounting;
    const total=[input,read,write].every(numeric)?input+read+write:null;
    const ratio=accounting?reportedCacheRatio(accounting):total>0?read/total:null;
    value=tokens(read);row('detailCacheWrite',tokens(write));row('detailCacheRatio',numeric(ratio)?`${(ratio*100).toFixed(1)}%`:read===null?missing:t('detailMissing'));
    notes.push(t('detailCacheNote'));
  }else if(kind==='cost'){
    value=moneyList(cost?.totals)||(cost?.unknown>0?t('detailSourcesNone'):missing);
    if(value!==missing||cost?.unknown>0)row('detailUnknown',count(cost?.unknown));
    if(last?.price?.known)row('detailLastRequest',`${compactMoney(last.price.amount,last.price.currency)} · ${t(last.usage?'detailRequestActual':'detailRequestEstimated')}`);
    for(const source of (cost?.sources??[]).slice(0,12))row('detailSource',String(source).slice(0,2048));
    notes.push(t('detailUnknownNote'),t('detailCostNote'),t('detailCacheNote'));
  }else return null;
  row('detailScope',t(kind==='clock'?'metricLastCompleted':kind==='thought'?'detailLastRequest':kind==='speed'?'briefSpeed':'detailSession'));
  const displayRows=[{label:t(titles[kind]),value},...rows.filter(row=>![t('detailScope'),t('detailSource')].includes(row.label))].slice(0,kind==='clock'?5:4);
  const moreRows=rows.filter(row=>row.label!==t('detailScope')&&!displayRows.includes(row));
  if(kind==='cost'&&cost?.components&&Object.keys(cost.components).length){
    const breakdown=Object.entries({input:'costInput',output:'costOutput',cacheRead:'costRead',cacheWrite:'costWrite'}).map(([key,label])=>{
      const amounts=Object.fromEntries(Object.entries(cost.components).map(([currency,items])=>[currency,items[key]]));
      const unknownCache=key.startsWith('cache')&&reportedMetricUsage(stats,`${key}Tokens`)===null;
      if(unknownCache)for(const currency of Object.keys(amounts))if(amounts[currency]===0)delete amounts[currency];
      return {label:t(label),value:moneyList(amounts)||t(unknownCache?'metricUnreported':'detailMissing')};
    });
    displayRows.splice(0,displayRows.length,{label:t('cost'),value},...breakdown);if(cost.unknown)displayRows.push({label:t('detailUnknown'),value:count(cost.unknown)});
  }
  if(kind==='cache'&&cache?.total>0){
    const percent=(ratio,fallback=t('detailMissing'))=>numeric(ratio)?`${(ratio*100).toFixed(1)}%`:fallback;
    const accounting=stats?.cacheAccounting;
    const coverage=(part,total)=>numeric(part)&&numeric(total)?`${part} / ${total}`:t('detailMissing');
    const ratioAbsent=cache.reported===0?t('metricUnreported'):t('detailMissing');
    displayRows.splice(0,displayRows.length,
      {label:t('cacheLast'),value:percent(last?.cache?.cacheReported===false?null:last?.cache?.ratio,last?.cache?.cacheReported?t('detailMissing'):last?t('metricUnreported'):lastMissing)},
      {label:t('cacheRecent'),value:percent(cache.reported===0?null:cache.weightedRatio,ratioAbsent)},
      {label:t('cacheLifetime'),value:percent(reportedCacheRatio(accounting),accounting?.reported===0?t('metricUnreported'):t('detailMissing'))},
      {label:t('cacheMissing'),value:coverage(cache.missing,cache.total)});
    notes.push(t('cacheDenominator'),t('cacheObservedHelp'));
    moreRows.push({label:t('cacheObserved'),value:percent(cache.reported===0?null:cache.observedRatio,ratioAbsent)},{label:t('cacheCoverage'),value:coverage(accounting?.reported,accounting?.reported+accounting?.missing)});
    for(const detail of rows)if(detail.label!==t('detailScope')&&!moreRows.includes(detail))moreRows.push(detail);
  }
  if(loadState==='stale')notes.push(t('metricReadFailed'));
  const briefKey={speed:'briefSpeed',model:'briefModel',clock:'briefClock',thought:'briefThought',input:'briefInput',output:'briefOutput',cache:'briefCache',cost:'briefCost'}[kind];
  const brief=t(speedTooShort?'speedTooShortHelp':kind==='speed'&&speed?.estimated?'speedLive':briefKey);
  return {kind,title:t(titles[kind]),value,summary:t(kind==='speed'&&speed?.estimated?'detailLiveSpeed':summaries[kind]),rows,notes,displayRows,moreRows,brief};
}

export function popoverPosition(anchor,panel,viewport,{gap=8,padding=12}={}){
  const width=Math.min(Math.max(panel.width||320,0),Math.max(0,viewport.width-padding*2));
  const height=Math.min(Math.max(panel.height||240,0),Math.max(0,viewport.height-padding*2));
  const left=Math.min(Math.max(padding,anchor.left),Math.max(padding,viewport.width-width-padding));
  const above=anchor.top-height-gap;const below=anchor.bottom+gap;
  const top=above>=padding?above:below+height<=viewport.height-padding?below:Math.max(padding,Math.min(above,viewport.height-height-padding));
  return {left:Math.round(left),top:Math.round(top),maxWidth:Math.max(0,viewport.width-padding*2),maxHeight:Math.max(0,viewport.height-padding*2)};
}
