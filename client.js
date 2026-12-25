window.__ModuleLoader__.load({
  id: 'dsh-atelier-plugin',
  factory(require) {
    // Locale-pack adapter: preserve native Chat layout, elapsed time and accessibility.
    // Only public locale APIs are used; built-in dictionaries remain untouched.
    function installChatActivity(locale, {now=()=>Date.now(),schedule=setInterval,cancel=clearInterval,onDiagnostic=()=>{}}={}) {
      const variants={zh:'zh-x-atelier',en:'en-x-atelier'};
      const disposers=[];const dictionaries=new Map();const sessions=new Map();
      let settings={chatDynamicLabels:false,phrases:['正在整理思路'],rotationSeconds:4};
      let enabled=false;let timer;let disposed=false;let previousKey='';
      const variantBase=id=>Object.keys(variants).find(base=>variants[base]===id);
      for(const [base,id] of Object.entries(variants)) {
        disposers.push(locale.addLanguage({id,label:base==='zh'?'中文 · 动态工作提示':'English · Dynamic activity',fallback:base}));
      }
      function report(){const activeLocale=locale.getSnapshot().active;onDiagnostic({enabled,activeLocale,mechanism:'locale-pack',running:[...sessions.values()].some(Boolean),label:locale.bind('chat')('chat.deepDivingFor',{duration:'…'}),labels:['chat.deepDiving','chat.deepDivingFor']});}
      function publish(force=false){
        const active=locale.getSnapshot().active;const base=variantBase(active);
        const phrases=settings.phrases?.length?settings.phrases:['正在整理思路'];
        const phrase=String(phrases[Math.floor(now()/(Math.max(1,settings.rotationSeconds)*1000))%phrases.length]).replace(/[{}]/g,'');
        const key=`${base}:${phrase}`;
        if(!force&&key===previousKey)return;
        previousKey=key;
        const targets=force?['zh','en']:(base?[base]:[]);
        for(const language of targets) {
          const text=language==='zh'?phrase:`Working · ${phrase}`;
          dictionaries.get(language)?.();
          dictionaries.set(language,locale.register('chat',variants[language],{
            'chat.deepDiving':language==='zh'?'正在工作':'Working',
            'chat.deepDivingFor':language==='zh'?`${text}，用时 {duration} ···`:`${text} for {duration} ···`,
          }));
        }
        report();
      }
      function updateTimer(){
        if(timer!==undefined){cancel(timer);timer=undefined;}
        if(enabled&&[...sessions.values()].some(Boolean))timer=schedule(()=>publish(),1000);
      }
      function configure(next){
        if(disposed)return;
        const wasEnabled=enabled;const oldSettings=JSON.stringify(settings);
        settings={...settings,...next};enabled=settings.chatDynamicLabels===true;
        const active=locale.getSnapshot().active;
        if(enabled){
          if(!wasEnabled||JSON.stringify(settings)!==oldSettings)publish(true);
          if(!wasEnabled&&(active==='zh'||active==='en'))locale.setLocale(variants[active]);
        }else{
          const base=variantBase(active);if(base)locale.setLocale(base);
          for(const dispose of dictionaries.values())dispose();dictionaries.clear();previousKey='';
        }
        updateTimer();report();
      }
      return {
        configure,
        setRunning(id,value){if(disposed)return;const before=[...sessions.values()].some(Boolean);if(value===undefined)sessions.delete(id);else sessions.set(id,!!value);const after=[...sessions.values()].some(Boolean);if(before!==after)updateTimer();if(enabled&&after)publish();},
        diagnostic(){return {enabled,activeLocale:locale.getSnapshot().active,running:[...sessions.values()].some(Boolean)};},
        dispose(){
          if(disposed)return;disposed=true;if(timer!==undefined)cancel(timer);
          const base=variantBase(locale.getSnapshot().active);if(base)locale.setLocale(base);
          for(const dispose of dictionaries.values())dispose();dictionaries.clear();
          for(const dispose of disposers.reverse())dispose();sessions.clear();
        },
      };
    }

    // Shared compact labels; full values remain in accessible titles in the UI.
    function compactNumber(value) {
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
    function compactDuration(value) {
      const number=Number(value);
      if(value===null||value===undefined||!Number.isFinite(number)||number<0)return '—';
      if(number<1000)return `${Math.round(number)}ms`;
      const seconds=Math.floor(number/1000);
      if(seconds<60)return `${(number/1000).toFixed(number<10000?1:0)}s`;
      const minutes=Math.floor(seconds/60),rest=seconds%60;
      if(minutes<60)return `${minutes}m${String(rest).padStart(2,'0')}s`;
      return `${Math.floor(minutes/60)}h${String(minutes%60).padStart(2,'0')}m`;
    }
    function compactMoney(value,currency='USD') {
      const number=Number(value);
      if(value===null||value===undefined||!Number.isFinite(number)||number<0)return '—';
      const prefix=currency==='USD'?'$':currency==='CNY'?'¥':`${currency} `;
      const digits=number===0?0:number<0.01?5:number<1?4:2;
      return `${prefix}${number.toFixed(digits)}`;
    }
    // Legacy conversation records may omit purpose, but auxiliary requests never
    // stand in for normal conversation timing. Prefer completion time for ties/races.
    function conversationRequest(record,finished){
      if(!record||(record.purpose!=null&&record.purpose!=='conversation'))return false;
      if(!finished)return record.state==='streaming'&&record.endedAt==null;
      return typeof record.endedAt==='number'&&Number.isFinite(record.endedAt)&&['stop','tool-calls','max-tokens'].includes(record.state);
    }

    // A buffered response can deliver the first delta and final usage in one tick.
    // Keep that observation for inspection, but do not extrapolate a decoding rate.
    const minThroughputIntervalMs=250;
    function outputThroughput(record) {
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

    function liveOutputThroughput(record,now=Date.now()) {
      if(!record||record.state!=='streaming'||record.endedAt!=null||record.usage!=null)return null;
      const start=record.firstOutputAt??record.reasoningStartedAt??record.firstTextAt;
      const tokens=record.outputEstimate;
      if(!Number.isFinite(start)||!Number.isFinite(now)||now-start<minThroughputIntervalMs||!Number.isFinite(tokens)||tokens<=0)return null;
      const generationMs=now-start,tokensPerSecond=tokens*1000/generationMs;
      return {tokensPerSecond,outputTokens:tokens,generationMs,label:`≈${tokensPerSecond.toFixed(1)} tok/s`,estimated:true,scope:'live-conversation-average',basis:'Observed streamed characters / 3 / seconds since first output; rough estimate, not API token usage'};
    }

    function modelFamily(value) {
      const model=String(value??'').toLowerCase();
      if(/(?:^|[/\s_-])(?:gpt(?:[-_\d.]|$)|o[134](?:[-_\s]|$))/.test(model))return 'gpt';
      if(model.includes('deepseek'))return 'deepseek';
      if(model.includes('claude'))return 'claude';
      if(model.includes('gemini'))return 'gemini';
      return 'generic';
    }

    function sessionTiming(stats={},running=false,now=Date.now()) {
      const valid=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
      const active=running&&valid(stats.turnStartedAt);
      const turnMs=active?Math.max(0,now-stats.turnStartedAt):valid(stats.turnElapsedMs)?stats.turnElapsedMs:0;
      return {turnMs,totalMs:(valid(stats.totalTurnElapsedMs)?stats.totalTurnElapsedMs:0)+(active?turnMs:0)};
    }


    const metricCopy={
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
    function reportedMetricUsage(stats,key){
      const value=stats?.usage?.[key];
      if(!numeric(value))return null;
      if(stats.usageReported)return stats.usageReported[key]>0?value:null;
      // Legacy projections normalized missing fields to 0. Retain positive totals,
      // and only trust a legacy zero when required counters/coverage prove it.
      if(value>0)return value;
      if(key==='cacheReadTokens'&&stats.cacheAccounting?.reported>0)return value;
      return ['inputTokens','outputTokens'].includes(key)&&stats.responses>(stats.unknownUsageResponses??0)?value:null;
    }
    function metricDetail(kind,{stats=null,last=null,current=null,speed=null,cost=null,cache=null,loadState='ready',running=false,now=Date.now()}={},t=key=>key){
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

    function popoverPosition(anchor,panel,viewport,{gap=8,padding=12}={}){
      const width=Math.min(Math.max(panel.width||320,0),Math.max(0,viewport.width-padding*2));
      const height=Math.min(Math.max(panel.height||240,0),Math.max(0,viewport.height-padding*2));
      const left=Math.min(Math.max(padding,anchor.left),Math.max(padding,viewport.width-width-padding));
      const above=anchor.top-height-gap;const below=anchor.bottom+gap;
      const top=above>=padding?above:below+height<=viewport.height-padding?below:Math.max(padding,Math.min(above,viewport.height-height-padding));
      return {left:Math.round(left),top:Math.round(top),maxWidth:Math.max(0,viewport.width-padding*2),maxHeight:Math.max(0,viewport.height-padding*2)};
    }

    function sessionRecency(row,now=Date.now()){
      const at=row?.updatedAt;
      if(!row||row.blank===true||row.subagent!=null||typeof at!=='number'||!Number.isFinite(at)||at<=0||at>now)return {recent:false,hot:false};
      const age=now-at;
      return {recent:age<86400000,hot:age<3600000};
    }
    function sidebarAttribute(value){return String(value).replaceAll('\\','\\\\').replaceAll('"','\\"').replace(/[\n\r\f]/g,char=>`\\${char.charCodeAt(0).toString(16)} `);}
    function recentRowSelector(id){return `.JoiKIa_sessionRow[data-row-key="session:${sidebarAttribute(id)}"][role="treeitem"]:not(.JoiKIa_archived)`;}
    /** Select the first recent row crossed at the SAME top line in either direction. Pure geometry. */
    function crossedRecentRow(previousTop,currentTop,positions,skipId=null){
      if(!Number.isFinite(previousTop)||!Number.isFinite(currentTop)||Math.abs(currentTop-previousTop)<.5)return null;
      const down=currentTop>previousTop;
      const crossed=positions.filter(row=>row.id!==skipId&&Number.isFinite(row.top)&&(down?row.top>previousTop+.5&&row.top<=currentTop+.5:row.top<previousTop-.5&&row.top>=currentTop-.5));
      crossed.sort((a,b)=>down?a.top-b.top:b.top-a.top);
      return crossed[0]??null;
    }
    function recentSessionStyles(rows,now,{marks=true,snap=true}={},stop=null){
      const recent=[],hot=[];const seen=new Set();
      for(const row of rows){if(!row?.id||seen.has(row.id))continue;seen.add(row.id);const flags=sessionRecency(row,now);const selector=recentRowSelector(row.id);if(flags.recent)recent.push(selector);if(flags.hot)hot.push(selector);}
      const css=[];
      if(marks&&recent.length)css.push('.atelier-recent-dot{display:inline-block;width:6px;height:6px;flex:none;border-radius:50%;background:var(--dsw-alias-brand-primary);opacity:.65;pointer-events:none}.JoiKIa_slot:has(svg) .atelier-recent-dot{display:none}');
      if(snap&&stop&&hot.includes(recentRowSelector(stop.id))){
        const row=recentRowSelector(stop.id);const list=`.Kjh-qa_list[role="tree"]:has(${row})`;
        // Only arm one row for one crossing, then release. No persistent mandatory list or old-row snaps.
        if(stop.holding)css.push(`${list}{scroll-snap-type:y mandatory;scroll-padding-block-start:0;scroll-behavior:auto}${row}{scroll-snap-align:start;scroll-margin-block-start:0;scroll-snap-stop:always}`);
        if(stop.flash){const key=`atelier-recent-stop-${Math.max(0,Math.floor(stop.serial??0))}`;css.push(`${row}{animation:${key} 650ms ease-out 1}@keyframes ${key}{0%,30%{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,var(--dsw-specific-sidebar-fill));box-shadow:inset 2px 0 var(--dsw-alias-brand-primary)}100%{background:transparent;box-shadow:inset 2px 0 transparent}}`);}
      }
      return {css:css.join('\n'),recent:recent.length,hot:hot.length,mode:'bidirectional-top-crossing',scope:'dsh-0.2.1-rc.3 workspace row markup; native one-shot snap; no wheel cancellation'};
    }
    /** Read host geometry, render changes through the plugin's own style component only. */
    function observeRecentStops(doc,getHotIds,onStop,{now=()=>Date.now(),schedule=setTimeout,cancel=clearTimeout}={}){
      const listSelector='.Kjh-qa_list[role="tree"]';const positions=new WeakMap();let activeList=null;let lastInput=0;let lock=null;let serial=0;let releaseTimer,flashTimer,settleTimer;let disposed=false;
      const listOf=target=>target?.closest?.(listSelector)??null;
      const stopMotion=()=>doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
      const input=event=>{
        if(event.type==='wheel'&&(event.ctrlKey||event.metaKey||event.shiftKey||event.deltaY===0))return;
        const list=listOf(event.target);if(!list||stopMotion())return;
        if(event.type==='keydown'&&!['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(event.key))return;
        const fresh=list!==activeList||now()-lastInput>900;activeList=list;lastInput=now();if(fresh||!positions.has(list))positions.set(list,list.scrollTop);
      };
      const publish=(holding,flash)=>{if(!disposed&&lock)onStop({id:lock.id,serial:lock.serial,holding,flash});};
      const aligned=()=>{if(!lock||lock.element.isConnected===false||lock.list.isConnected===false)return false;const rect=lock.element.getBoundingClientRect();const top=lock.list.getBoundingClientRect().top+lock.list.clientTop;return Math.abs(rect.top-top)<=2;};
      const reveal=()=>{if(!lock||lock.shown||!aligned())return;lock.shown=true;publish(lock.holding,true);cancel(flashTimer);flashTimer=schedule(()=>{if(lock)publish(false,false);},700);};
      const scroll=event=>{
        const list=event.target;if(!list?.matches?.(listSelector))return;
        const previous=positions.get(list);const current=list.scrollTop;positions.set(list,current);
        if(lock?.holding){reveal();return;}
        if(list!==activeList||now()-lastInput>900||stopMotion()||!getHotIds().size)return;
        const hot=getHotIds();const top=list.getBoundingClientRect().top+list.clientTop;const candidates=[];
        // Only visible list rows. No session histories opened; no mutation of host elements.
        for(const element of list.querySelectorAll('.JoiKIa_sessionRow[data-row-key^="session:"][role="treeitem"]:not(.JoiKIa_archived)')){const id=element.getAttribute('data-row-key').slice(8);if(hot.has(id))candidates.push({id,top:current+element.getBoundingClientRect().top-top,element});}
        if(lock?.list===list&&Math.abs(current-lock.top)>=36)lock.rearmed=true;
        const skip=lock?.list===list&&!lock.rearmed&&now()<lock.cooldownUntil?lock.id:null;
        const target=crossedRecentRow(previous,current,candidates,skip);if(!target)return;
        cancel(releaseTimer);cancel(flashTimer);cancel(settleTimer);
        lock={...target,list,serial:++serial,holding:true,shown:false,cooldownUntil:now()+600,rearmed:false};publish(true,false);
        // Native re-snap happens after the plugin style commits; pulse only once the row is at the top.
        settleTimer=schedule(reveal,60);
        releaseTimer=schedule(()=>{if(!lock)return;reveal();lock.holding=false;publish(false,lock.shown);},240);
      };
      const snapChange=()=>reveal();
      doc.addEventListener('wheel',input,{capture:true,passive:true});doc.addEventListener('pointerdown',input,true);doc.addEventListener('keydown',input,true);doc.addEventListener('scroll',scroll,true);doc.addEventListener('scrollsnapchange',snapChange,true);
      return()=>{disposed=true;cancel(releaseTimer);cancel(flashTimer);cancel(settleTimer);doc.removeEventListener('wheel',input,true);doc.removeEventListener('pointerdown',input,true);doc.removeEventListener('keydown',input,true);doc.removeEventListener('scroll',scroll,true);doc.removeEventListener('scrollsnapchange',snapChange,true);lock=null;activeList=null;};
    }

    const bulkEffortLevels=['minimal','low','medium','high','xhigh','max'];

    function canAddModelEfforts(row){
      return row?.effortEligible===true&&Array.isArray(row.efforts)&&row.efforts.length===0&&typeof row.id==='string'&&!!row.id;
    }

    function modelEffortDraft(models,modelIds,efforts,fallback,provider){
      const ids=new Set(modelIds);
      if(!ids.size)return {issue:'models'};
      const rows=models.filter(row=>ids.has(row.id));
      if(ids.size!==modelIds.length||rows.length!==ids.size||new Set(rows.map(row=>row.id)).size!==ids.size||!rows.every(canAddModelEfforts))return {issue:'stale'};
      const keys=Object.keys(efforts);
      if(!keys.length)return {issue:'levels'};
      for(const key of keys){
        const value=efforts[key];
        if(!bulkEffortLevels.includes(key)||typeof value!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(value)||/^(off|none|false|null|disabled|disable|0)$/i.test(value))return {issue:'mapping'};
      }
      if([provider,...modelIds].some(value=>/google|gemini|vertex/i.test(value))&&keys.some(key=>key==='max'||efforts[key]!==key))return {issue:'gemini'};
      if(fallback&&!keys.includes(fallback))return {issue:'fallback'};
      return {modelIds:rows.map(row=>row.id),efforts:{...efforts}};
    }

    // Never confirm a broader selection or a different wire mapping than the user reviewed.
    function modelEffortPreviewMatches(result,draft){
      if(draft.issue||!Array.isArray(result?.rows)||result.rows.length!==draft.modelIds.length)return false;
      const ids=new Set(draft.modelIds),entries=Object.entries(draft.efforts);
      return result.rows.every(row=>{
        const before=row?.before?.efforts,after=row?.after?.efforts;
        return ids.delete(row?.id)&&Array.isArray(before)&&!before.length&&after&&typeof after==='object'&&!Array.isArray(after)&&
          Object.keys(after).length===entries.length&&entries.every(([key,value])=>after[key]===value);
      });
    }

    function modelReviewCurrent(review,provider,mode,sequence,now){
      return !!review&&review.provider===provider&&review.mode===mode&&review.sequence===sequence&&
        typeof review.previewId==='string'&&!!review.previewId&&now<review.expires;
    }

    function modelRequestCurrent(source,generation,sequence,current){
      return !!generation&&sequence===current&&generation===source.getSnapshot();
    }

    function modelPanelFocus(outcome,reviewFocused,focusElsewhere){
      if(outcome==='expired')return reviewFocused?'preview':null;
      if(focusElsewhere)return null;
      return outcome==='review'?'review':outcome==='result'?'result':null;
    }

    function installModelSettings(ctx,React,call){
      const h=React.createElement;
      const source=ctx.connection.generation,subscribe=listener=>source.subscribe(listener),snapshot=()=>source.getSnapshot();
      function Manager({fixedProvider}){
        const generation=React.useSyncExternalStore(subscribe,snapshot);
        React.useSyncExternalStore(listener=>ctx.locale.subscribe(listener),()=>ctx.locale.getSnapshot());
        const zh=ctx.locale.getSnapshot().active.startsWith('zh'),text=(cn,en)=>zh?cn:en;
        const [providers,setProviders]=React.useState([]),[provider,setProvider]=React.useState(fixedProvider??''),[models,setModels]=React.useState([]);
        const [error,setError]=React.useState(''),[busy,setBusy]=React.useState(false),[preview,setPreview]=React.useState(null),[saved,setSaved]=React.useState(false);
        const [context,setContext]=React.useState(''),[output,setOutput]=React.useState(''),[channelReasoning,setChannelReasoning]=React.useState(null);
        const [mode,setMode]=React.useState('model'),[selected,setSelected]=React.useState([]),[efforts,setEfforts]=React.useState({});
        const request=React.useRef(0),bulk=mode==='effort';
        const reviewTitle=React.useRef(null),previewButton=React.useRef(null);
        const reviewBox=React.useRef(null),resultBox=React.useRef(null),focusPending=React.useRef(false);
        const saving=React.useRef(false),[uncertain,setUncertain]=React.useState(false);
        React.useLayoutEffect(()=>{
          if(busy||!focusPending.current)return;
          focusPending.current=false;
          const target=preview?reviewTitle.current:resultBox.current,doc=target?.ownerDocument;
          if(target&&modelPanelFocus(preview?'review':'result',false,doc.activeElement!==doc.body&&doc.activeElement!==previewButton.current))target.focus();
        },[busy,preview,error,saved,uncertain]);
        function cancelReview(){invalidate();previewButton.current?.focus();}
        const draft=modelEffortDraft(models,selected,efforts,channelReasoning,provider);
        const expired=text('预览已失效，请重新预览。','Preview expired. Preview again.');
        const mismatch=text('返回内容与当前渠道或选择不符，请刷新列表。','Response does not match the provider or selection. Refresh the list.');
        function invalidate(){request.current++;setPreview(null);setSaved(false);setError('');}
        function resetDraft(){setSelected([]);setEfforts({});setContext('');setOutput('');}
        async function run(action,input,accept){
          if(!generation||generation!==snapshot())return;
          invalidate();const sequence=request.current;
          const current=()=>modelRequestCurrent(source,generation,sequence,request.current);
          saving.current=action.endsWith('-apply');focusPending.current=action!=='models';
          setBusy(true);
          try{
            const result=await call(action,input);
            if(!current())return;
            if(result.provider!==undefined&&result.provider!==(input.provider??provider))throw new Error(mismatch);
            accept(result,sequence);
          }catch(err){if(current()){
            if(saving.current){setUncertain(true);setModels([]);resetDraft();}
            setError(err?.message||String(err));
          }}finally{if(current()){saving.current=false;setBusy(false);}}
        }
        function load(id){
          setProvider(id);resetDraft();setModels([]);setChannelReasoning(null);
          if(!id){invalidate();setBusy(false);return;}
          return run('models',{provider:id},result=>{
            if(result.provider!==id||!Array.isArray(result.models))throw new Error(mismatch);
            setModels(result.models);setChannelReasoning(result.channelReasoning??null);setUncertain(false);
          });
        }
        React.useLayoutEffect(()=>{
          const interrupted=saving.current;
          saving.current=false;
          if(interrupted)setUncertain(true);
          if(!generation||interrupted||uncertain){
            invalidate();setModels([]);resetDraft();setChannelReasoning(null);setBusy(!generation);
          }else if(fixedProvider)load(fixedProvider);
          else run('models',{},result=>setProviders(result.providers));
          return ()=>{request.current++;};
        },[fixedProvider,generation]);
        function expireReview(){
          const box=reviewBox.current;
          if(modelPanelFocus('expired',box?.contains(box.ownerDocument.activeElement)))previewButton.current?.focus();
          invalidate();setError(expired);
        }
        React.useEffect(()=>{
          if(!preview)return;
          const timer=setTimeout(()=>{
            if(request.current===preview.sequence)expireReview();
          },Math.max(0,preview.expires-Date.now()));
          return ()=>clearTimeout(timer);
        },[preview,expired]);
        function prepare(){
          if(busy||uncertain||!provider||(bulk&&draft.issue))return;
          const changes={};
          if(context.trim())changes.contextWindow=Number(context);
          if(output.trim())changes.maxTokens=Number(output);
          const start=Date.now();
          return run(bulk?'effort-preview':'model-preview',bulk?{provider,...draft}:{provider,changes},(result,sequence)=>{
            const review={...result,mode,sequence,expires:start+1000*Math.min(300,result.expiresInSeconds)};
            if(!modelReviewCurrent(review,provider,mode,sequence,Date.now())||!Array.isArray(result.warnings)||!Array.isArray(result.rows)||
              !result.rows.length||(bulk&&!modelEffortPreviewMatches(result,draft)))throw new Error(mismatch);
            setPreview(review);
          });
        }
        function apply(){
          if(busy||uncertain||!preview||preview.sequence!==request.current)return;
          if(!modelReviewCurrent(preview,provider,mode,request.current,Date.now())){expireReview();return;}
          if(bulk&&!modelEffortPreviewMatches(preview,draft)){invalidate();setError(mismatch);return;}
          const {previewId}=preview;
          return run(bulk?'effort-apply':'model-apply',bulk?{provider,previewId}:{previewId},result=>{
            if(result.verified!==true||!Array.isArray(result.models))throw new Error(text('未核验保存结果，请刷新列表。','Save could not be verified. Refresh the list.'));
            setModels(result.models);resetDraft();setSaved(true);
          });
        }
        function edit(set,value){if(!busy){invalidate();set(value);}}
        function toggleEffort(key,checked){
          const next={...efforts};if(checked)next[key]=key;else delete next[key];edit(setEfforts,next);
        }
        const number=value=>typeof value==='number'?value.toLocaleString():'—';
        const button=(label,onClick,disabled=false,props={})=>h('button',{type:'button',disabled:busy||disabled,onClick,...props},label);
        const table=(headers,rows)=>h('div',{className:'atelier-model-scroll'},h('table',null,
          h('thead',null,h('tr',null,headers.map(label=>h('th',{key:label,scope:'col'},label)))),h('tbody',null,rows)));
        const eligible=models.filter(canAddModelEfforts),modelLabel=text('模型 ID','Model ID');
        const modelTable=table([modelLabel,text('上下文','Context'),text('最大输出','Max output'),text('当前思考档位','Current efforts'),text('目录默认','Catalog default')],models.map(row=>{
          const available=canAddModelEfforts(row);
          return h('tr',{key:row.id},h('td',null,h('label',{className:'atelier-model-choice'},
            bulk&&h('input',{type:'checkbox',disabled:busy||!available,checked:available&&selected.includes(row.id),
              onChange:event=>edit(setSelected,event.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}),h('code',null,row.id)),
            bulk&&!available&&h('small',null,row.efforts?.length?text('已有档位，不覆盖','Existing levels preserved'):text('非用户层显式模型、已禁用或配置受保护','Not explicitly user-defined, disabled or protected'))),
            h('td',null,number(row.contextWindow)),h('td',null,number(row.maxTokens)),h('td',null,row.efforts?.join(' / ')||'—'),h('td',null,row.reasoningDefault??'—'));
        }));
        const hints={
          models:eligible.length?text('请勾选要补充档位的模型。','Select models to update.'):text('当前渠道没有可补充档位的模型。','No models in this provider are eligible.'),stale:mismatch,
          levels:text('请至少勾选一个思考档位。','Select at least one reasoning level.'),
          gemini:text('请取消 max 并将 API 值改为与档位同名。','Deselect max and use the level names as API values.'),
          mapping:text('API 值须为 1–32 位英文字母、数字、_ 或 -，以字母或数字开头，不能使用 off 等关闭值。','Use 1–32 letters, digits, _ or - starting with a letter or digit. Disable values such as off are not allowed.'),
          fallback:text(`所选档位必须包含渠道回退值 ${channelReasoning}。若为 off 则不能补充。`,`Include the channel fallback ${channelReasoning}. An off fallback cannot be filled.`)
        };
        const effortFields=()=>h(React.Fragment,null,
          h('p',null,text('手动勾选档位，右侧填写 API 值（默认同名）。Gemini 仅支持同名映射，不支持 max。不能添加 off。','Choose levels and edit their API values. Gemini requires the default names and excludes max. off is unavailable.')),
          h('div',{className:'atelier-model-fields'},bulkEffortLevels.map(key=>{
            const checked=Object.hasOwn(efforts,key);
            return h('div',{className:'atelier-model-actions',key},h('label',{className:'atelier-model-choice'},
              h('input',{type:'checkbox',checked,disabled:busy,onChange:event=>toggleEffort(key,event.target.checked)}),key),
              h('input',{type:'text','aria-label':`${key} ${text('API 值','API value')}`,value:checked?efforts[key]:key,disabled:busy||!checked,spellCheck:false,
                onChange:event=>edit(setEfforts,{...efforts,[key]:event.target.value})}));
          })),!busy&&!saved&&draft.issue&&h('p',{role:'status'},hints[draft.issue]),
          button(text(`预览补充 · ${selected.length} 个模型`,`Preview additions · ${selected.length} models`),prepare,!!draft.issue,{ref:previewButton}));
        const capacityField=(label,value,set)=>h('label',null,label,h('input',{type:'number',min:1,max:10000000,value,disabled:busy,onChange:event=>edit(set,event.target.value)}));
        const capacityFields=()=>h(React.Fragment,null,h('div',{className:'atelier-model-fields'},
          capacityField(text('统一上下文 tokens（留空不改）','Context tokens (blank keeps existing)'),context,setContext),
          capacityField(text('统一最大输出 tokens（留空不改）','Max output tokens (blank keeps existing)'),output,setOutput)),
          h('p',null,text('仅填写渠道真实支持的容量；改大数字不会提高模型能力。预览覆盖当前全部模型，并同时修改渠道默认值。新增模型如有自己的容量仍会优先使用自己的值。','Use capacities actually supported upstream. Larger numbers do not expand a model. Preview targets every current model plus provider defaults; future models with explicit limits still take precedence.')),
          button(text('预览覆盖全部模型','Preview all-model override'),prepare,!models.length||(!context.trim()&&!output.trim()),{ref:previewButton}));
        const review=()=>h('div',{className:'atelier-model-warning',ref:reviewBox},
          h('h4',{ref:reviewTitle,tabIndex:-1},`${text('待确认','Review')} · ${provider} · ${preview.rows.length} ${text('个模型','models')}`),
          preview.warnings.map((warning,i)=>h('p',{key:i},warning==='仅声明所选模型的推理档位，不改渠道默认值。请确认上游支持这些 API 映射；保存不会发送测试请求。'
            ?text(warning,'Only selected models receive levels. Provider defaults stay unchanged. Check API mappings with your provider; saving sends no test request.'):warning)),
          table(bulk?[modelLabel,text('原档位','Before'),text('新增档位 → API 值','Added levels → API values')]:[modelLabel,text('上下文 旧 → 新','Context old → new'),text('输出 旧 → 新','Output old → new')],
            preview.rows.map(({id,before,after})=>h('tr',{key:id},h('td',null,id),
              h('td',null,bulk?text('无','None'):`${number(before.contextWindow)} → ${number(after.contextWindow)}`),
              h('td',null,bulk?Object.entries(after.efforts).map(([key,value])=>`${key} → ${value}`).join(' / '):`${number(before.maxTokens)} → ${number(after.maxTokens)}`)))),
          h('div',{className:'atelier-model-actions'},button(bulk?text('确认补充思考档位','Confirm and add reasoning levels'):text('确认保存覆盖','Confirm and save override'),apply),button(text('取消','Cancel'),cancelReview)));
        const title=text('渠道模型与批量设置','Provider models and bulk settings');
        return h('section',{className:'atelier atelier-model-manager','aria-label':title},h('style',null,`
    .atelier-model-manager{margin-top:24px;padding-top:20px;border-top:1px solid var(--dsw-alias-border-l1);font-size:13px}.atelier-model-manager h3{margin:0 0 8px;font-size:15px}.atelier-model-manager p{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}.atelier-model-manager select,.atelier-model-manager input{box-sizing:border-box;font:inherit;min-width:0;width:100%;padding:7px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}.atelier-model-manager label{display:block;font-size:12px;margin-bottom:5px}.atelier-model-manager button{font:inherit;padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer}.atelier-model-manager button:disabled{opacity:.45;cursor:default}.atelier-model-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:12px;margin:16px 0}.atelier-model-scroll{max-width:100%;max-height:24rem;overflow:auto;margin:14px 0}.atelier-model-manager table{border-collapse:collapse;width:100%;font-size:12px;text-align:left}.atelier-model-manager th,.atelier-model-manager td{border-bottom:1px solid var(--dsw-alias-border-l1);padding:8px 10px;vertical-align:top;overflow-wrap:anywhere}.atelier-model-manager code{font-size:11px}.atelier-model-warning{padding:10px 12px;background:var(--dsw-alias-bg-layer-1);border-radius:6px;margin-top:12px}.atelier-model-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.atelier-model-manager [role=alert]{color:var(--dsw-alias-state-error-primary)}.atelier-model-manager input:focus-visible,.atelier-model-manager button:focus-visible,.atelier-model-manager select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
    .atelier-model-manager button[aria-pressed=true]{border-color:var(--dsw-alias-brand-primary);font-weight:600}.atelier-model-manager label.atelier-model-choice{display:flex;align-items:center;gap:6px;margin:0}.atelier-model-manager input[type=checkbox]{width:auto;padding:0;margin:0;flex:none}.atelier-model-fields input[type=text]{flex:1}.atelier-model-fields input:disabled,.atelier-model-manager small{color:var(--dsw-alias-label-secondary)}.atelier-model-manager small{display:block;margin-top:4px;font-size:11px}
    `),h('h3',null,title),
          !fixedProvider&&h('label',null,text('渠道','Provider'),h('select',{value:provider,disabled:busy,onChange:event=>load(event.target.value)},h('option',{value:''},text('选择一个渠道','Choose provider')),providers.map(row=>h('option',{key:row.id,value:row.id},`${row.name} · ${row.id}`)))),
          provider&&h(React.Fragment,null,h('div',{className:'atelier-model-actions'},h('strong',null,`${text('模型','Models')} · ${models.length}`),button(text('刷新列表','Refresh'),()=>load(provider)),
            button(text('批量设置容量','Set capacities'),()=>bulk&&edit(setMode,'model'),false,{'aria-pressed':!bulk}),
            button(text('补充思考档位','Add reasoning levels'),()=>!bulk&&edit(setMode,'effort'),false,{'aria-pressed':bulk})),
            bulk&&h('p',null,text('只补充所选空档位模型，不覆盖已有档位，也不会自动探测 API 能力。请先向渠道确认支持的参数，否则请求可能失败。','Only selected models without levels are updated. No existing levels are overwritten and no API capabilities are auto-detected. Confirm support with your provider to avoid failed requests.')),
            bulk&&h('div',{className:'atelier-model-actions'},button(text(`全选可补充模型 (${eligible.length})`,`Select all eligible (${eligible.length})`),()=>edit(setSelected,eligible.map(row=>row.id)),!eligible.length),button(text('清空选择','Clear selection'),()=>edit(setSelected,[]),!selected.length)),
            modelTable,h('p',null,`${text('渠道思考回退（只读）','Channel reasoning fallback (read-only)')}: ${channelReasoning??'—'}`),
            h('p',null,text('当前档位与目录默认来自宿主模型服务，不代表当前会话选择。显式请求档位可覆盖渠道回退。','Levels and catalog defaults come from the host model service, not the session selection. Explicit request efforts may override the channel fallback.')),
            bulk?effortFields():capacityFields(),preview&&review()),
          !generation?h('p',{role:'status'},text('连接中断，预览已失效。正在等待重连…','Disconnected. Previews expired. Waiting for reconnection…')):busy&&h('progress',{'aria-label':text('处理中…','Working…')}),
          (error||uncertain)&&h('div',{role:'alert',tabIndex:-1,ref:resultBox},error,uncertain&&h('p',null,text('保存结果尚未核验，请刷新列表核对后再操作。','Save outcome unknown. Refresh and check the list before continuing.'))),
          saved&&h('p',{role:'status',tabIndex:-1,ref:resultBox},bulk?text('已保存并核验所选模型的思考档位。','Saved and verified reasoning levels for the selected models.'):text('已保存并核验当前模型容量。','Saved and verified current model capacities.')));
      }
      return ctx.slots.inject('settings.models.provider-card',()=>{
        const previous=ctx.slots.entries('settings.models.provider-card').filter(entry=>entry.options.key==='llm-pi-ai').sort((a,b)=>(b.options.priority??0)-(a.options.priority??0))[0];
        function ProviderManager(props){return h(React.Fragment,null,props.renderSlot('atelier.models.previous-extra',props),props.configured?h(Manager,{key:props.provider.provider,fixedProvider:props.provider.provider}):null);}
        const disposers=[ctx.slots.register({name:'settings.models.provider-card',key:'llm-pi-ai',priority:-10,children:{'atelier.models.previous-extra':{kind:'list',scope:'root'}}},ProviderManager)];
        if(previous)disposers.push(ctx.slots.register({name:'atelier.models.previous-extra',id:'preserved-adapter-extra',...(previous.inject?{inject:previous.inject}:{}),...(previous.locale?{locale:previous.locale}:{}),...(previous.store?{store:previous.store}:{})},previous.component));
        return ()=>{for(const dispose of disposers.reverse())dispose();};
      });
    }

    const priceEditorOwn=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
    // Never manufacture a free quote. Only create an exact route, and never
    // replace an in-progress draft, even if it is not yet valid for saving.
    function stagePriceGap(rows,item,currency){
      const {provider,model}=item;
      if(!['USD','CNY'].includes(currency)||![provider,model].every(id=>typeof id==='string'&&id.trim()===id&&id&&!/[\0*\r\n]/u.test(id))||provider.length>200||model.length>300)throw Error('Invalid price target');
      const index=rows.findIndex(r=>r.provider===provider&&r.model===model&&r.currency===currency);
      if(index>=0)return {rows,index};
      if(rows.length>=100)return null;
      const base=item.rule?.currency===currency?structuredClone(item.rule):{input:'',output:'',requireCacheRates:true};
      return {rows:[...rows,{...base,provider,model,currency}],index:rows.length};
    }
    const priceEditorPlain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
    const priceEditorNumericKeys=['input','output','cacheRead','cacheWrite','cacheWrite12h'];
    const priceEditorTopKeys=new Set(['provider','model','currency',...priceEditorNumericKeys,'requireCacheRates','longContext','source','checkedAt','label']);
    const priceEditorLongKeys=new Set(['threshold',...priceEditorNumericKeys]);
    function priceEditorRates(row,path){for(const key of ['input','output'])if(!priceEditorOwn(row,key))throw new Error(`${path}.${key} is required`);for(const key of priceEditorNumericKeys)if(priceEditorOwn(row,key)&&(typeof row[key]!=='number'||!Number.isFinite(row[key])||row[key]<0||row[key]>1000000))throw new Error(`${path}.${key}: use a number from 0 to 1000000`);}
    /** Parse and validate only prices, preserving valid optional fields and ordering. */
    function parsePriceDraft(text){
      const rows=JSON.parse(text);if(!Array.isArray(rows)||rows.length>100)throw new Error('Prices must be an array with at most 100 rules');
      rows.forEach((row,index)=>{const path=`prices[${index}]`;if(!priceEditorPlain(row))throw new Error(`${path}: expected an object`);for(const key of Object.keys(row))if(!priceEditorTopKeys.has(key))throw new Error(`${path}.${key}: unknown field`);
        for(const[key,max]of[['provider',200],['model',300]])if(typeof row[key]!=='string'||!row[key].trim()||row[key]!==row[key].trim()||row[key].length>max||row[key].includes('\0'))throw new Error(`${path}.${key}: enter a nonblank selector without surrounding spaces`);
        if(row.provider.includes('*')&&row.provider!=='*')throw new Error(`${path}.provider: use an exact provider or *`);
        if(typeof row.currency!=='string'||! /^[A-Z]{3}$/.test(row.currency))throw new Error(`${path}.currency: use a three-letter uppercase currency`);priceEditorRates(row,path);
        if(priceEditorOwn(row,'requireCacheRates')&&typeof row.requireCacheRates!=='boolean')throw new Error(`${path}.requireCacheRates: expected a boolean`);
        if(priceEditorOwn(row,'longContext')){const long=row.longContext;if(!priceEditorPlain(long))throw new Error(`${path}.longContext: expected an object`);for(const key of Object.keys(long))if(!priceEditorLongKeys.has(key))throw new Error(`${path}.longContext.${key}: unknown field`);if(![100000,272000].includes(long.threshold))throw new Error(`${path}.longContext.threshold: choose 100000 or 272000`);priceEditorRates(long,`${path}.longContext`);}
        for(const key of ['source','checkedAt','label'])if(priceEditorOwn(row,key)&&(typeof row[key]!=='string'||row[key].includes('\0')||row[key].length>(key==='source'?2048:300)))throw new Error(`${path}.${key}: invalid text`);
      });return rows;
    }
    /** Table edits preserve every unrelated property, including provenance and tiers. */
    function patchPriceRule(rows,index,key,value){if(!Array.isArray(rows)||!rows[index])throw new Error('Price row not found');return rows.map((row,at)=>{if(at!==index)return row;const next={...row};if(value===undefined)delete next[key];else next[key]=value;return next;});}
    function appendPriceRules(rows,entries){const additions=[];for(const entry of entries)if(!rows.some(row=>row.provider===entry.provider&&row.model===entry.model)&&!additions.some(row=>row.provider===entry.provider&&row.model===entry.model))additions.push(structuredClone(entry));if(rows.length+additions.length>100)throw new Error('Prices must contain at most 100 rules');return {rows:[...rows,...additions],added:additions.length,skipped:entries.length-additions.length};}

    // Keep the legacy skin and reuse its artwork without requiring BRE at runtime.
    function installReasoningAppearance(ctx,React){
      const h=React.createElement;
      function Appearance(){const skin=`
    body .bre-model-menu-host{width:min(320px,calc(100vw - 116px));padding:0!important;overflow:visible!important;background:transparent!important;border:0!important;box-shadow:none!important}
    body .bre-slider-body{overflow:visible!important;margin:0!important;background:transparent!important}body .bre-slider-advanced{padding:0!important;overflow:visible!important;background:transparent!important}
    body .bre-effort{height:44px;overflow:visible!important}
    body .bre-model-row{background:var(--dsw-alias-bg-overlay);border-radius:0 0 8px 8px}
    body .bre-model-row:hover{background:var(--dsw-alias-bg-layer-2)}
    body .bre-effort-slider{height:44px;overflow:visible!important;border-radius:10px;filter:none!important;--atelier-engine:#69dfff}
    body .bre-effort-slider .bre-effort-track{inset:8px 0;border-radius:8px;background:radial-gradient(ellipse at 80% 90%,#65338c99,transparent 60%),radial-gradient(ellipse at 22% 5%,#125c8b99,transparent 58%),linear-gradient(110deg,#040816,#101531 55%,#24123e)!important;box-shadow:inset 0 0 0 1px #99b6ff26,inset 0 0 18px #03051180,0 3px 12px #090b2326!important;animation:none!important}
    body .bre-effort-slider .bre-effort-track::before{content:"";position:absolute;inset:-30px;background:radial-gradient(circle at 8% 25%,#e8f4ff 0 1px,transparent 1.4px),radial-gradient(circle at 37% 62%,#83caff 0 .8px,transparent 1.2px),radial-gradient(circle at 68% 18%,#fff 0 .7px,transparent 1.1px),radial-gradient(circle at 90% 72%,#dab5ff 0 1px,transparent 1.4px);background-size:83px 49px,109px 61px,57px 43px,137px 53px;opacity:.7;animation:atelier-star-drift 32s linear infinite}
    body .bre-effort-slider .bre-effort-track::after{content:"";display:block;position:absolute;inset:0;background:linear-gradient(90deg,transparent,#8ac7ff15,transparent);opacity:.6}
    body .bre-effort-slider .bre-effort-fx,body .bre-effort-slider .bre-effort-canvas,body .bre-effort-slider .bre-effort-flare{display:none!important}
    body .bre-effort-slider .bre-effort-knob{width:96px;height:72px;left:var(--bre-progress);border:0!important;border-radius:0;background:none!important;box-shadow:none!important;filter:drop-shadow(0 0 4px #6ccfff80);transform:translate(-50%,-50%)!important;transition:left 150ms ease!important;animation:none!important;isolation:isolate}
    body .bre-effort-slider .bre-effort-knob::after{content:"";position:absolute;inset:0;background-image:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2290%22%20height%3D%2264%22%20viewBox%3D%220%200%2090%2064%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22h%22%20x2%3D%220.3%22%20y2%3D%221%22%3E%3Cstop%20stop-color%3D%22%23fff%22%2F%3E%3Cstop%20offset%3D%22.42%22%20stop-color%3D%22%23cddfee%22%2F%3E%3Cstop%20offset%3D%22.62%22%20stop-color%3D%22%23728fae%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23e4f5ff%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22w%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20stop-color%3D%22%23c9dcec%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23385378%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22g%22%20x2%3D%220%22%20y2%3D%221%22%3E%3Cstop%20stop-color%3D%22%23b9faff%22%2F%3E%3Cstop%20offset%3D%22.45%22%20stop-color%3D%22%2342b7e8%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23123e78%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Cg%20stroke%3D%22%23233956%22%20stroke-width%3D%22.8%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M31%2026%2021%206%2032%209%2055%2028%2055%2036%2032%2055%2021%2058%2031%2038%22%20fill%3D%22url%28%23w%29%22%2F%3E%3Cpath%20d%3D%22m30%2023-16-8-5%201%206%2016-6%2016%205%201%2016-8%22%20fill%3D%22%237799bd%22%2F%3E%3Cpath%20d%3D%22M18%2026Q45%2017%2070%2025L85%2032%2070%2039Q45%2047%2018%2038L23%2032Z%22%20fill%3D%22url%28%23h%29%22%2F%3E%3Cpath%20d%3D%22m49%2026%2014-1%209%207-9%206-14-1%204-5Z%22%20fill%3D%22url%28%23g%29%22%2F%3E%3Cpath%20d%3D%22m25%2029%2019-3m-19%209%2019%203M70%2027l9%205-9%205%22%20fill%3D%22none%22%20stroke%3D%22%23f6fbff%22%20stroke-width%3D%221%22%2F%3E%3Cpath%20d%3D%22m21%206%206%2015m-6%2037%206-15%22%20stroke%3D%22%2392d5ff%22%20stroke-width%3D%221.5%22%2F%3E%3Cpath%20d%3D%22m17%2026-4%206%204%206%22%20fill%3D%22none%22%20stroke%3D%22%2346ddff%22%20stroke-width%3D%223%22%2F%3E%3Cpath%20d%3D%22M33%2017%2042%2024M33%2047l9-7%22%20stroke%3D%22%23375575%22%2F%3E%3Ccircle%20cx%3D%2239%22%20cy%3D%2232%22%20r%3D%221.3%22%20fill%3D%22%23e0fcff%22%20stroke%3D%22none%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E");background-repeat:no-repeat;background-position:center;background-size:contain;animation:atelier-ship-hover 3s ease-in-out infinite}
    body .bre-effort-slider .bre-effort-knob::before{content:"";position:absolute;right:82%;top:42%;height:16%;width:calc(20px + var(--bre-progress) * .9);max-width:64px;border-radius:80% 8% 8% 80%;background:linear-gradient(90deg,transparent,#7055ff70 28%,var(--atelier-engine) 75%,#fff 99%);filter:blur(.5px);transform-origin:right center;animation:atelier-engine 1.2s ease-in-out infinite;z-index:-1}
    body .bre-effort-slider[data-top]{--atelier-engine:#e5b0ff}
    body .bre-effort-slider[data-top] .bre-effort-knob{filter:drop-shadow(0 0 7px #bb84ff)}
    body .bre-effort-slider[data-top] .bre-effort-knob::after{filter:drop-shadow(0 0 3px #d2a8ff) brightness(1.12)}
    body .bre-effort-slider .bre-effort-input{inset:-12px 0;width:100%;height:68px;cursor:grab;touch-action:pan-y}
    body .bre-effort-slider .bre-effort-input:active{cursor:grabbing}
    body .bre-effort-slider:has(.bre-effort-input:focus-visible){outline:2px solid var(--dsw-alias-brand-primary);outline-offset:3px}
    body .bre-effort-slider .bre-effort-input:focus-visible+.bre-effort-knob{outline:none}
    body .bre-effort.is-dragging .bre-effort-knob{transition:none!important}
    body .bre-effort.is-dragging .bre-effort-knob::before{filter:blur(.7px) brightness(1.5);animation:atelier-engine .35s ease-in-out infinite}
    body .bre-model-row{min-height:38px;padding:0 14px}
    body .bre-model-row-name{font-size:12px}
    body .bre-model-row-effort{font-size:11px;color:var(--dsw-alias-label-primary)}
    @keyframes atelier-star-drift{to{transform:translateX(-40px)}}
    @keyframes atelier-ship-hover{0%,100%{transform:translateY(-.8px)}50%{transform:translateY(.8px)}}
    @keyframes atelier-engine{0%,100%{opacity:.7;transform:scaleX(.85)}50%{opacity:1;transform:scaleX(1)}}
    @media(prefers-reduced-motion:reduce){body .bre-effort-slider .bre-effort-track::before,body .bre-effort-slider .bre-effort-knob::before,body .bre-effort-slider .bre-effort-knob::after{animation:none!important}body .bre-effort-slider .bre-effort-knob{transition:none!important}}
    @media(forced-colors:active){body .bre-effort-slider .bre-effort-track{background:Canvas!important;outline:1px solid CanvasText}body .bre-effort-slider .bre-effort-knob::after{background:CanvasText}body .bre-effort-slider .bre-effort-knob::before{display:none}}
    `;
        return h('style',{'data-atelier-reasoning-style':'deep-space-v2'},skin+skin.replaceAll('body .bre-', '.atelier-flight .af-').replaceAll('.bre-', '.af-').replaceAll('--bre-progress','--af-progress').replaceAll('atelier-engine','atelier-native-engine').replaceAll('atelier-star-drift','atelier-native-drift').replaceAll('atelier-ship-hover','atelier-native-hover'));
      }
      return ctx.slots.inject('shell.overlay',()=>ctx.slots.register({name:'shell.overlay',id:'atelier-reasoning-appearance',order:92},Appearance));
    }

    function effortView(snapshot){
      const {current,status,routable,pending,groups}=snapshot??{};
      if(status==='error')return {state:'error'};
      if(status!=='ready'||pending)return {state:'busy'};
      if(routable!==true||!current)return {state:'missing'};
      const {provider,model,reasoningEffort}=current;
      const group=groups?.find(g=>g.id===provider);
      const row=group?.models?.find(m=>m.id===model);
      if(!row)return {state:'missing'};
      const deepseek=['deepseek-account','deepseek-official'].includes(provider);
      const meta=row.reasoning;
      const levels=(Array.isArray(meta?.efforts)?meta.efforts:[]).filter(x=>typeof x?.id==='string'&&x.id.trim()&&(!deepseek||x.id!=='off'||meta.defaultEffort==='off'));
      if(!levels.length||new Set(levels.map(x=>x.id)).size!==levels.length)return {state:'empty',provider,model,deepseek};
      const currentId=reasoningEffort??meta.defaultEffort;
      return {state:'ready',provider,model,levels,currentId,explicit:reasoningEffort!=null,defaultId:meta.defaultEffort,
        key:JSON.stringify([provider,model,reasoningEffort,meta.defaultEffort,levels.map(x=>x.id)])};
    }

    // Keep the last confirmed choice on this client, never infer it from a catalog
    // default. A pair of IDs is a tuple, not a potentially ambiguous joined string.
    function flightMemory(storage){
      const key='atelier.flight.v1';
      const valid=x=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\x00-\x1f]/.test(x);
      function rows(){
        const raw=storage.getItem(key);
        if(raw===null)return [];
        if(typeof raw!=='string'||raw.length>500000)throw Error('Invalid flight data');
        const data=JSON.parse(raw);
        if(!Array.isArray(data)||!data.every(row=>Array.isArray(row)&&row.length===3&&row.every(valid)))throw Error('Invalid flight data');
        return data.slice(-100);
      }
      const same=([a,b],v)=>a===v.provider&&b===v.model;
      return {
        read(v){try{return rows().findLast(row=>same(row,v))?.[2]??null;}catch{return undefined;}},
        update(v,id){
          try{
            if(!valid(v.provider)||!valid(v.model))return false;
            const data=rows().filter(row=>!same(row,v));
            if(id!==null){
              if(!valid(id)||v.state!=='ready'||!v.explicit||id!==v.currentId||!v.levels.some(x=>x.id===id))return false;
              data.push([v.provider,v.model,id]);
            }
            if(data.length)storage.setItem(key,JSON.stringify(data.slice(-100)));else storage.removeItem(key);
            return this.read(v)===id;
          }catch{return false;}
        },
        clear(){try{storage.removeItem(key);return storage.getItem(key)===null;}catch{return false;}}
      };
    }

    async function commitEffort(directory,expected,id,locked,{signal,timeout=3500}={}){
      const live=effortView(directory.store.getSnapshot());
      if(signal?.aborted||locked||live.state!=='ready'||expected!==live.key||id===live.currentId||!live.levels.some(x=>x.id===id))return false;
      const result=await directory.select({provider:live.provider,model:live.model,reasoningEffort:id});
      if(signal?.aborted)return false;
      if(!result?.ok)throw Error(result?.error?.message||'');
      // Native select can resolve ok for a superseded generation. Wait only for
      // the matching explicit projection and never resubmit a timed-out change.
      return new Promise(resolve=>{
        let off,timer,done=false;
        const stop=()=>finish(false);
        function finish(ok){if(done)return;done=true;clearTimeout(timer);off?.();signal?.removeEventListener('abort',stop);resolve(ok);}
        function check(){
          const v=effortView(directory.store.getSnapshot());
          if(signal?.aborted||v.state!=='ready'||v.provider!==live.provider||v.model!==live.model||!v.levels.some(x=>x.id===id))return stop();
          if(v.explicit&&v.currentId===id)return finish(true);
          if(v.key!==expected)stop();
        }
        timer=setTimeout(stop,timeout);signal?.addEventListener('abort',stop,{once:true});
        off=directory.store.subscribe(check);if(done)off();else check();
      });
    }

    // Track native submissions, not arbitrary catalog changes. The dock outlives
    // the menu; a confirmed target is checked again immediately before writing.
    function watchEffortCarry(directory,generation,allowed=()=>true){
      let attempt=null,queued=null,previous=null,stopped=false,operation;
      const sameRoute=(a,b)=>!!a&&!!b&&a.provider===b.provider&&a.model===b.model;
      const same=(a,b)=>sameRoute(a,b)&&(a.reasoningEffort??null)===(b.reasoningEffort??null);
      function permitted(){try{return allowed();}catch{return false;}}
      const invalidate=()=>{attempt=queued=previous=null;operation?.abort();};
      function observe(){
        const gen=generation.getSnapshot(),s=directory.store.getSnapshot();
        if(stopped||!gen||!permitted()){invalidate();return;}
        if(s.status==='selecting'&&s.pending){
          queued=null;
          if(operation||attempt&&same(s.pending,attempt.to))return;
          const from=s.current,to=s.pending,id=from?.reasoningEffort;
          const target=effortView({...s,status:'ready',pending:null,routable:true,current:to});
          attempt=previous?.gen===gen&&same(from,previous.selection)&&s.routable===true&&from.provider===to.provider&&!sameRoute(from,to)&&id&&id!=='off'&&id!==target.currentId&&target.levels?.some(level=>level.id===id)&&
            (to.reasoningEffort==null||to.reasoningEffort===target.defaultId)
            ?{from:{...from},to:{...to},id,gen,until:Date.now()+5000}:null;
          return;
        }
        const view=effortView(s);
        previous=view.state==='ready'?{gen,selection:{...s.current}}:null;
        if(queued&&(queued.gen!==gen||view.key!==queued.key))queued=null;
        if(!attempt)return;
        if(s.status!=='ready'||s.pending||attempt.gen!==gen||Date.now()>attempt.until){attempt=null;return;}
        // rc.4 can clear pending before the saved selection reaches this store.
        if(same(s.current,attempt.from))return;
        const {to,id}=attempt;attempt=null;
        if(!same(s.current,to)||view.state!=='ready'||!view.levels.some(level=>level.id===id))return;
        const ticket=queued={key:view.key,gen};
        queueMicrotask(()=>{
          if(queued!==ticket)return;
          queued=null;
          if(stopped||generation.getSnapshot()!==gen||!permitted()||effortView(directory.store.getSnapshot()).key!==view.key)return;
          const controller=new AbortController();operation=controller;
          void commitEffort(directory,view.key,id,false,{signal:controller.signal}).catch(()=>false).finally(()=>{if(operation===controller)operation=null;});
        });
      }
      const offGeneration=generation.subscribe(invalidate),offStore=directory.store.subscribe(observe);
      observe();
      return()=>{stopped=true;invalidate();offStore();offGeneration();};
    }

    function flightStop(x,left,width,n){
      if(![x,left,width].every(Number.isFinite)||width<=0||!Number.isInteger(n)||n<1)return -1;
      return Math.min(n-1,Math.max(0,Math.floor((x-left)/width*n)));
    }
    function flightCenter(index,n){return index<0||index>=n?null:`${(index+.5)*100/n}%`;}
    function flightRelease(gesture,event,rect,key,n){
      if(!gesture||gesture.id!==event.pointerId||gesture.key!==key||!Number.isFinite(event.clientY)||event.clientY<rect.top-10||event.clientY>rect.bottom+10||event.clientX<rect.left-12||event.clientX>rect.left+rect.width+12)return -1;
      return flightStop(event.clientX,rect.left,rect.width,n);
    }
    // DSH 0.3.0-rc.2: use the original two buttons as two cells of ONE row.
    // Neither button is removed, intercepted or cloned. If the host changes shape,
    // keep its original layout rather than styling a neighbouring extension.
    function flightMenuCSS(){
      const model='button[role="menuitem"]:first-of-type';
      const effort='button[role="menuitem"]:not([data-model-menu-pane])';
      // CSS forbids nesting :has(). Check the root cells in independent conditions.
      const options='[data-slot="conversation.input.model.options"]';
      const root=`[data-model-menu][role="menu"]:has(>${model} [data-provider-id][data-model-id]):has(>${model} + ${effort} + ${options} .atelier-flight[data-ready])`;
      return `
      ${root}{display:grid;grid-template-columns:minmax(0,1fr) auto;width:min(320px,calc(100vw - 24px));min-width:0;padding:0;overflow:visible;background:transparent;border:0;box-shadow:none;isolation:isolate}
      ${root}>*{grid-column:1/-1;min-width:0;box-sizing:border-box}
      ${root}>div[aria-hidden="true"]:first-child{top:44px;border-radius:8px;box-shadow:var(--dsw-elevation-prominent)}
      ${root}>${options} .atelier-flight{grid-row:1;grid-column:1/-1;padding:0;z-index:1}
      ${root}>${model},${root}>${model} + ${effort}{grid-row:2;height:38px;min-width:0;padding:0 14px;font-size:12px;border-radius:0;background:var(--dsw-alias-bg-overlay);box-shadow:0 1px 0 var(--dsw-alias-border-l1)}
      ${root}>${model}{grid-column:1;padding-right:0;border-radius:8px 0 0 0}
      ${root}>${model} + ${effort}{grid-column:2;border-radius:0 8px 0 0;max-width:145px}
      ${root}>${model}>span:first-child,${root}>${model} + ${effort}>span:first-child{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
      ${root}>${model}>span:nth-child(2){text-align:left;color:inherit}
      ${root}>${model}>svg{display:none}
      ${root}>${model} + ${effort}>span:nth-child(2){color:var(--dsw-alias-state-business-primary);font-weight:500}
      ${root}>${options} button[data-model-menu-pane]{grid-column:1/-1;border-radius:0 0 8px 8px;padding-inline:14px}
      ${root}>${model}:is(:hover,:focus-visible),${root}>${model} + ${effort}:is(:hover,:focus-visible){background:var(--dsw-alias-bg-layer-2)}
      ${root}>button:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:-2px}
      @media(max-height:300px){${root}{overflow-y:auto}}`;
    }
    function installNativeEffort(ctx,React){
      const h=React.createElement,key='atelier-native-effort';
      const memory=flightMemory({getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v),removeItem:k=>localStorage.removeItem(k)});
      const useLanguage=()=>React.useSyncExternalStore(cb=>ctx.locale.subscribe(cb),()=>ctx.locale.getSnapshot().active).startsWith('zh');
      const title=zh=>zh?'思考强度':'Reasoning effort';
      const css=`
      .atelier-flight{box-sizing:border-box;width:100%;min-width:0;padding:5px 12px 6px;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.4;overflow-wrap:anywhere}
      .atelier-flight button{border:0;background:transparent;color:inherit;padding:0;font:inherit;cursor:pointer;border-radius:6px}
      .atelier-flight button:hover{background:var(--dsw-alias-bg-layer-2)}.atelier-flight button:disabled{opacity:.55;cursor:default}.atelier-flight :focus-visible{outline:2px solid var(--dsw-alias-brand-primary)}
      .atelier-flight .af-effort-slider{position:relative;isolation:isolate;cursor:grab;touch-action:pan-y;user-select:none;outline-offset:2px;border-radius:8px;margin:4px 0 5px}.atelier-flight .af-effort-track{position:absolute;overflow:hidden;pointer-events:none}.atelier-flight .af-effort-knob{position:absolute;top:50%;pointer-events:none;transform-origin:0 0}.atelier-flight .af-effort-slider:active{cursor:grabbing}.atelier-flight .af-effort-slider:active .af-effort-knob{transition:none!important}
      .atelier-flight .af-stop{position:absolute;top:50%;width:3px;height:3px;background:#c9eaff;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 6px #91d9ff}
      .atelier-flight .af-memory{display:flex;align-items:center;justify-content:flex-end;gap:8px}.atelier-flight .af-memory button,.atelier-flight small{color:var(--dsw-alias-label-secondary);font-size:11px}.atelier-flight .af-memory button{padding:3px 5px}
      .atelier-flight button.af-effort-slider{display:block;width:100%;margin:0;direction:ltr;overflow:visible;background:transparent;cursor:grab}
      .atelier-flight .af-bubble{position:absolute;bottom:calc(100% + 6px);left:clamp(36px,var(--af-hover),100% - 36px);transform:translateX(-50%);padding:3px 9px;border-radius:9px;background:var(--dsw-alias-bg-overlay);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);font-size:12px;pointer-events:none;white-space:nowrap}
      .atelier-flight .af-memory{background:var(--dsw-alias-bg-overlay);padding:0 8px}
      @media(max-width:350px){.atelier-flight .af-effort-knob{scale:.75}}
      @media(forced-colors:active){.atelier-flight .af-stop{background:CanvasText}}
      ${flightMenuCSS()}`;
      function Carry(p){
        const available=p.useSession(s=>s?.openState==='open'&&!s.running&&!s.removed&&!s.subagent);
        React.useEffect(()=>{
          if(!available)return;
          try{
            if(ctx.sessions.subagentAddress(p.sessionId))return;
            const directory=ctx.modelDirectories.directoryFor(p.sessionId);
            return watchEffortCarry(directory,ctx.connection.generation,()=>ctx.modelDirectories.directoryFor(p.sessionId)===directory);
          }catch{return;}
        },[p.sessionId,available]);
        return null;
      }
      function Pane(p){
        const zh=useLanguage();let directory,child;
        try{directory=ctx.modelDirectories.directoryFor(p.sessionId);child=ctx.sessions.subagentAddress(p.sessionId);}catch{directory=null;}
        if(!directory||child&&child.mode!=='continuable')return null;
        return h(Flight,{...p,key:p.sessionId,directory,child:!!child,zh});
      }
      function Flight(p){
        const {directory:d,zh}=p,t=(cn,en)=>zh?cn:en;
        const subscribe=React.useCallback(fn=>d.store.subscribe(fn),[d]);
        const state=React.useSyncExternalStore(subscribe,()=>d.store.getSnapshot());
        const snapshotView=effortView(state),[draft,setDraft]=React.useState(null);
        const mounted=React.useRef(false),writing=React.useRef(null),slider=React.useRef(null),drag=React.useRef(null);
        const [working,setWorking]=React.useState(false),[notice,setNotice]=React.useState(''),[hover,setHover]=React.useState(-1);
        // Removing or disabling the focused button while the directory saves would
        // close the menu before we can verify the projection and record memory.
        const v=working&&snapshotView.state==='busy'&&writing.current?.origin?writing.current.origin:snapshotView;
        React.useLayoutEffect(()=>{
          mounted.current=true;
          function invalidate(){drag.current=null;writing.current?.abort();writing.current=null;setWorking(false);setDraft(null);setNotice('');}
          const off=ctx.connection.generation.subscribe(invalidate);
          return()=>{mounted.current=false;writing.current?.abort();writing.current=null;off();};
        },[d]);
        React.useEffect(()=>{setNotice('');},[d,v.provider,v.model]);
        React.useLayoutEffect(()=>{drag.current=null;setDraft(null);setHover(-1);},[v.key,d,p.locked]);
        const box=(...children)=>h('div',{className:'atelier-flight',role:'group','aria-label':title(zh),'data-ready':v.state==='ready'?'':undefined},h('style',null,css),...children);
        // The root menu owns directory loading and retry, including after reconnect.
        if(v.state==='error')return null;
        const remembered=v.provider?memory.read(v):null;
        if(v.state!=='ready')return v.state==='empty'&&!v.deepseek?box(h('small',null,t('无档位 · 可在设置 → 模型中核对','No levels · Check Settings → Models')),remembered&&h('button',{role:'menuitem',type:'button',disabled:p.locked||working,onClick:forget},t('清除旧记忆','Forget previous level')),notice):null;
        const label=id=>v.levels.find(x=>x.id===id)?.name||id||t('提供商默认','Provider default');
        const selected=draft?.key===v.key?draft.id:v.currentId;
        const idx=v.levels.findIndex(x=>x.id===selected),last=v.levels.length-1;
        const canRecall=remembered&&v.levels.some(x=>x.id===remembered);
        const locked=working||p.locked;
        function recall(){
          if(p.locked||working||!canRecall||memory.read(v)!==remembered)return;
          setDraft({key:v.key,id:remembered});setNotice('');slider.current?.focus();
        }
        function forget(){
          if(working||p.locked)return;
          const ok=remembered===undefined?memory.clear():memory.update(v,null);
          setDraft(null);setNotice(ok?t('已清除记忆，当前档位不变。','Memory cleared. Selection unchanged.'):t('本地存储不可用','Local storage unavailable'));slider.current?.focus();
        }
        async function apply(selected){
          if(locked||writing.current||!mounted.current||selected==null||selected===v.currentId)return;
          const generation=ctx.connection.generation.getSnapshot();if(!generation)return;
          const operation=new AbortController();operation.origin=v;writing.current=operation;setWorking(true);setNotice('');
          const current=()=>mounted.current&&!operation.signal.aborted&&writing.current===operation&&ctx.connection.generation.getSnapshot()===generation&&ctx.modelDirectories.directoryFor(p.sessionId)===d;
          try{
            if(!current())return;
            const ok=await commitEffort(d,v.key,selected,p.locked,{signal:operation.signal});
            if(!current())return;
            const applied=effortView(d.store.getSnapshot());
            if(applied.provider!==v.provider||applied.model!==v.model)return;
            if(!ok||!applied.explicit||applied.currentId!==selected){p.reportFailure(t('未确认新档位，请核对当前选择。','Selection not confirmed. Check the current level.'));return;}
            if(!memory.update(applied,selected)){p.reportFailure(t('档位已生效，但无法保存本地记忆。','Level applied, but local memory could not be saved.'));return;}
            p.dismiss();
          }catch(e){if(mounted.current&&!operation.signal.aborted)p.reportFailure(e.message||t('思考强度更新失败','Reasoning selection failed'));}
          finally{if(writing.current===operation){writing.current=null;setWorking(false);}}
        }
        const n=v.levels.length;
        const hint=p.child?t('仅更改此子会话','Child session only'):t('应用时也会尝试保存为新会话默认值','Applying also tries to save the new-session default');
        function preview(i){setDraft({key:v.key,id:v.levels[i]?.id??v.currentId});setNotice('');}
        function choose(i){if(locked||!v.levels[i])return;setDraft(null);void apply(v.levels[i].id);}
        function point(e){const rect=e.currentTarget.getBoundingClientRect();return flightStop(e.clientX,rect.left,rect.width,n);}
        function cancel(e){if(drag.current?.id===e.pointerId){drag.current=null;setDraft(null);setHover(-1);}}
        function keys(e){
          if(e.nativeEvent.isComposing||locked||e.altKey||e.ctrlKey||e.metaKey)return;
          const step={ArrowLeft:idx-1,ArrowRight:idx+1,Home:0,PageDown:0,End:last,PageUp:last};
          if(e.key==='Escape'){drag.current=null;setDraft(null);return;}
          if(e.key==='Tab'){setDraft(null);e.stopPropagation();return;}
          if(!Object.hasOwn(step,e.key)&&!['Enter','r','Delete'].includes(e.key))return;
          e.preventDefault();e.stopPropagation();if(drag.current)return;
          setHover(-1);if(Object.hasOwn(step,e.key))preview(Math.max(0,Math.min(last,step[e.key])));
          else if(!e.repeat){if(e.key==='Enter')choose(idx);else if(e.key==='r')recall();else if(remembered)forget();}
        }
        const ship=h('span',{className:'af-effort-knob','aria-hidden':true});
        const bubble=drag.current?idx:hover>=0?hover:draft?idx:-1;
        return box(h('button',{ref:slider,className:'af-effort-slider',type:'button',role:'menuitem','aria-disabled':!!locked,'aria-busy':working,'aria-label':`${title(zh)} · ${label(selected)}`,'aria-description':hint,'data-top':idx===last?'':undefined,style:{'--af-progress':flightCenter(idx,n)},
            onKeyDown:keys,onBlur:()=>{if(!drag.current)setDraft(null);},onPointerDown:e=>{if(locked||!e.isPrimary||e.button!==0||drag.current)return;e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);drag.current={id:e.pointerId,key:v.key};setHover(-1);preview(point(e));},
            onPointerMove:e=>{if(drag.current?.id===e.pointerId)preview(point(e));else if(!drag.current&&e.pointerType==='mouse')setHover(point(e));},onPointerLeave:()=>setHover(-1),onPointerCancel:cancel,onLostPointerCapture:cancel,
            onPointerUp:e=>{if(drag.current?.id!==e.pointerId)return;const i=flightRelease(drag.current,e,e.currentTarget.getBoundingClientRect(),v.key,n);drag.current=null;if(i<0)setDraft(null);else choose(i);}},
            h('span',{className:'af-effort-track','aria-hidden':true},v.levels.map((x,i)=>h('span',{key:x.id,className:'af-stop',style:{left:flightCenter(i,n)}}))),idx>=0&&ship,
            v.levels[bubble]&&h('span',{className:'af-bubble',style:{'--af-hover':flightCenter(bubble,n)}},label(v.levels[bubble].id))),
          remembered!==null&&remembered!==v.currentId&&h('div',{className:'af-memory'},
            canRecall&&remembered!==v.currentId&&h('button',{type:'button',role:'menuitem',disabled:locked,onClick:recall},t('预览上次 · ','Preview last · ')+label(remembered)),
            h('button',{type:'button',role:'menuitem',disabled:locked,onKeyDown:e=>{if(e.key==='Tab')e.stopPropagation();},onClick:forget},remembered===undefined?t('重置本地记忆','Reset memory'):t('清除记忆','Forget'))),
          notice&&h('small',{role:'status'},notice));
      }
      ctx.slots.inject('conversation.input.model.options',()=>ctx.slots.register({name:'conversation.input.model.options',id:key,order:-25},Pane));
      ctx.slots.inject('conversation.composer.dock',()=>ctx.slots.register({name:'conversation.composer.dock',id:'atelier-native-effort-carry',order:-30},Carry));
    }

    // Additive navigation only: each feature retains its own lifecycle and storage.
    function installIntegrationHub(ctx,React){
      const h=React.createElement;
      return ctx.inject(['layout'],injected=>{
      const ctx=injected;
      function Hub({close}){
        React.useSyncExternalStore(fn=>ctx.locale.subscribe(fn),()=>ctx.locale.getSnapshot());
        const zh=ctx.locale.getSnapshot().active.startsWith('zh'),text=(cn,en)=>zh?cn:en;
        const[error,setError]=React.useState('');
        const contextAvailable=ctx.slots.entries('sidebar.panellist').some(entry=>entry.options.id==='dsh-context');
        function open(id){try{ctx.layout.selectPanel(id);close();}catch(err){setError(err.message??String(err));}}
        const rows=[
          ['Atelier',text('指标、价格、提示词和请求审计；模型容量管理。','Metrics, pricing, prompts, request auditing and model capacities.'),text('本地版与公开版二选一启用；迁移验收后再卸载旧版。','Enable either the local or public edition, never both. Validate migration before removal.')],
          ['Better Reasoning Effort',text('飞船滑块直接使用 DSH 的模型目录，无需 BRE。自动适配、切模记忆等能力未完整替代。','The flight slider uses DSH’s directory without BRE. Automatic adaptation and per-model memory are not fully replaced.'),text('缺少档位时到「设置 → 模型」查看对应渠道，只配置上游支持的档位。','For missing levels, check the provider in Settings → Models. Declare only levels supported upstream.')],
          ['BrowserSkill',text('浏览器连接、Agent Window、浏览器工具与人工协助。','Browser connection, Agent Windows, automation tools and human assistance.'),text('仍需保留；没有迁入 Atelier，不复制连接与权限存储。','Still required; no browser backend or permission storage has moved into Atelier.')],
          ['dsh-context',text('上下文洞察、请求组成与趋势、上下文浏览、Fleet 和文件活动。','Context Insights, request composition and trends, Context Browser, Fleet and file activity.'),text('仍需保留；Atelier 用量统计不能替代完整上下文分析。','Still required; Atelier usage metrics do not replace full context analysis.')],
        ];
        return h('section',{className:'atelier-integration-hub','data-atelier-integrations':'navigation-v1'},h('style',null,`
    .atelier-integration-hub{max-width:880px;font-size:13px;line-height:1.65;color:var(--dsw-alias-label-primary)}.atelier-integration-hub h2{font-size:18px;margin:0 0 8px}.atelier-integration-hub p{color:var(--dsw-alias-label-secondary);margin:6px 0}.atelier-integration-card{padding:14px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}.atelier-integration-card h3{font-size:14px;margin:0}.atelier-integration-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}.atelier-integration-hub button{font:inherit;padding:7px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:inherit;cursor:pointer}.atelier-integration-hub button:disabled{opacity:.5;cursor:default}.atelier-integration-hub button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.atelier-integration-hub [role=alert]{color:var(--dsw-alias-state-error-primary)}
    `),h('h2',null,text('整合与依赖','Integrations and dependencies')),h('p',null,text('统一入口，不等于已替代原插件。此页面不修改配置、不禁用或卸载插件。','Unified navigation is not feature replacement. This page does not change configuration, disable or uninstall plugins.')),rows.map(([name,description,note])=>h('article',{key:name,className:'atelier-integration-card'},h('h3',null,name),h('p',null,description),h('p',null,note))),h('p',null,text('注意：宿主模型选择会后台保存部署默认；当前没有严格“仅本会话覆盖／恢复继承”接口，不提供误导性的重置按钮。','The host selector also saves the deployment default in the background. A strict session-only override/reset API is not available; no misleading reset button is offered.')),h('div',{className:'atelier-integration-actions'},h('button',{type:'button',disabled:!contextAvailable,onClick:()=>open('dsh-context')},text('打开上下文洞察','Open Context Insights')),h('button',{type:'button',onClick:()=>open('plugins')},text('打开插件管理（不自动改动）','Open plugin manager (no automatic changes)'))),!contextAvailable&&h('p',null,text('上下文入口当前未注册；请检查 dsh-context 是否启用。','Context entry is not currently registered; check whether dsh-context is enabled.')),error&&h('p',{role:'alert'},error));
      }
      return ctx.slots.inject('settings.section',()=>ctx.slots.register({name:'settings.section',id:'atelier-integrations',order:26,label:()=>ctx.locale.getSnapshot().active.startsWith('zh')?'整合与依赖':'Integrations'},Hub));
      });
    }

    // Mouse and keyboard Tab both accept only; native Send remains the sole submit path.
    function replyDraftInputEmpty(input){return !!input&&input.draft===''&&input.phase==='plain'&&!input.claim&&!input.queue?.length&&Array.isArray(input.attachmentIds)&&input.attachmentIds.length===0&&Array.isArray(input.occurrences)&&input.occurrences.length===0;}
    function replyDraftSessionReady(session){return !!session&&session.openState==='open'&&!session.running&&!session.removed&&!session.subagent&&Array.isArray(session.pendingSubmissions)&&session.pendingSubmissions.length===0;}
    function replyDraftReady(state){return !!state.sessionId&&!!state.sourceMessageId&&replyDraftInputEmpty(state.input)&&replyDraftSessionReady(state.session)&&state.editable&&!state.composing&&typeof state.actions?.captureInsertion==='function'&&typeof state.actions?.insertText==='function';}
    function replyDraftCanApply(before,after){return replyDraftReady(after)&&before.sessionId===after.sessionId&&before.sourceMessageId===after.sourceMessageId&&before.actions===after.actions&&before.editor===after.editor&&before.touch===after.touch&&before.epoch===after.epoch&&before.input.draftRev===after.input.draftRev&&before.input.attachmentIds===after.input.attachmentIds;}
    const replyNoneReasons={
     echo:['已略过复述或空泛承诺','Skipped a restatement or deferred promise'],observation:['需要你实际观察后反馈','Waiting for your own observation'],
     'no-context':['可用上下文不足','Not enough context'],abstained:['模型未建议回复','No suggestion from the model'],
     invalid:['建议格式不符合要求','Invalid suggestion format'],filtered:['未通过建议检查','Suggestion filtered out'],
     duplicate:['已略过重复建议','Duplicate suggestion skipped'],disabled:['自动生成已关闭','Automatic suggestions are off'],
      unsafe:['候选未通过检查','Suggestion did not pass validation'],stale:['已被更新的决定取代','Superseded by a newer decision'],
     unsupported:['建议缺少依据','Not enough evidence for a suggestion'],'in-progress':['任务正在执行，无需催促','Work is already in progress'],
    };
    const replyFailureMessages={
     auth:['认证失败，请检查渠道凭据','Authentication failed. Check provider credentials.'],
     forbidden:['访问被拒绝，请检查模型权限','Access denied. Check model permissions.'],
     limited:['请求受限，请检查额度或稍后手动重试','Rate limited. Check quota or retry manually later.'],
     server:['模型服务异常，请稍后手动重试','Provider error. Retry manually later.'],
     network:['无法连接模型服务，请检查网络或代理','Cannot reach the provider. Check the network or proxy.'],
      timeout:['草稿生成超时，请稍后手动重试','Draft timed out. Retry manually later.'],cancelled:['草稿生成已取消','Draft generation cancelled.'],
      'timeout-route':['读取草稿模型目录超过本地时限','Draft model lookup exceeded the local deadline'],
      'timeout-prepare':['准备草稿请求超过本地时限','Draft preparation exceeded the local deadline'],
      'timeout-first-output':['等待草稿首段输出超过本地时限','Waiting for first output exceeded the local deadline'],
      'timeout-stream':['接收草稿输出超过本地时限','Streaming exceeded the local deadline'],
      'timeout-upstream':['模型调用链报告超时','The model call reported a timeout'],
     model:['草稿模型不可用，请检查渠道或重新选择模型','Draft model unavailable. Check the provider or choose another model.'],
     low:['请改用支持 low 思考档位的草稿模型','Choose a draft model that supports low reasoning effort.'],
     output:['模型输出异常或不完整，草稿已丢弃','Invalid or incomplete model output. Draft discarded.'],
     changed:['会话内容已变化，草稿已丢弃','Conversation changed. Draft discarded.'],
     failed:['草稿生成失败，请检查模型设置后手动重试','Generation failed. Check model settings and retry manually.'],
    };
    const replyStages={route:['模型目录','Model lookup'],prepare:['请求准备','Preparation'],'first-output':['等待首段','First output'],stream:['接收输出','Streaming']};
    function replyDraftFailureKey(error){
     const message=typeof error==='string'?error:error?.message;
     if(typeof message!=='string')return 'failed';
     const key=message.match(/\[reply-draft:([a-z-]+)\]/)?.[1];
     if(key&&Object.hasOwn(replyFailureMessages,key))return key;
     if(/Invalid (reply draft|abstention) response/.test(message))return 'output';
     if(message.includes('already-attempted'))return 'already-attempted';
     if(message.includes('已变化'))return 'changed';
     return 'failed';
    }
    async function generateReplyDraft({read,call,automatic=false,claim}){
     const before=read();if(!replyDraftReady(before))return null;
     const span=before.actions.captureInsertion();if(!span||span.start!==0||span.end!==0||span.draftRev!==before.input.draftRev)return null;
     // Spend the automatic attempt only at the RPC boundary, never on an idle wake-up.
     if(automatic&&claim&&!claim(before))return null;
     const result=await call('reply-draft',{sessionId:before.sessionId,sourceMessageId:before.sourceMessageId,automatic});
     if(!replyDraftCanApply(before,read()))return null;
     if(!result||result.sourceMessageId!==before.sourceMessageId||result.sent===true)throw Error('Invalid reply draft response');
     if(result.origin==='local'||result.intent==='visibility'){
      if(result.origin!=='local'||result.intent!=='visibility'||result.kind!=='candidate'||result.sent!==false||!replyIdentifier(result.offerId)||typeof result.text!=='string'||! /^(?:(?:滑块|滑杆|按钮|图标|工具栏|侧边栏|菜单|输入框|开关)回来了。|The (?:slider|button|icon|toolbar|sidebar) is back\.)$/u.test(result.text))return {kind:'none',reason:'invalid'};
      return {before,span,result};
     }
     if(result.reasoningEffort!=='low')throw Error('Invalid reply draft response');
     if(result.kind==='none'){
      if(result.sent!==false||result.text!=null)throw Error('Invalid abstention response');
      return {kind:'none',reason:typeof result.reason==='string'&&Object.hasOwn(replyNoneReasons,result.reason)?result.reason:'none'};
     }
     // v8 manual and automatic suggestions both carry an attributable offer. The
     // older manual wire format had neither an origin nor an offer id.
     const legacy=!automatic&&result.origin===undefined&&result.offerId===undefined&&
      (result.kind===undefined&&result.intent===undefined||result.kind==='candidate'&&result.sent===false&&['plan','accept','advance','remind','answer'].includes(result.intent));
     if(!legacy&&(result.kind!=='candidate'||result.sent!==false||result.origin!==undefined&&result.origin!=='model'||!replyIdentifier(result.offerId)||!['plan','accept','advance','remind','answer','free'].includes(result.intent)))return {kind:'none',reason:'invalid'};
     if(typeof result.text!=='string'||!result.text.trim())throw Error('Invalid reply draft response');
     return {before,span,result};
    }
    function replyDraftStatus(last,state,t){
     if(state.sourceMessageId===undefined)return t('等待同步回复来源。若一直未同步，请重新打开会话。','Waiting for the reply source. Reopen the session if it does not sync.');
     if(!state.sourceMessageId)return t('等待助手完成文字回复。','Waiting for a completed assistant reply.');
     if(!last||last.sessionId!==state.sessionId||last.sourceMessageId!==state.sourceMessageId)return '';
     const label=last.automatic?t('最近自动生成：','Last automatic attempt: '):t('最近手动生成：','Last manual attempt: ');
      const messages={...replyNoneReasons,none:['没有可用建议','No suitable suggestion'],candidate:['已生成建议','Suggestion generated'],visibility:['本地短反馈，请在看到控件后使用','Local suggestion: use only if visible'],
      discarded:['输入或编辑器已变化，建议已丢弃','Input or editor changed; suggestion discarded'],
       preparing:['输入框尚未就绪，未发起请求','Editor not ready; no request sent'],
        'already-attempted':['已尝试，可手动重试','Already attempted; retry manually'],...replyFailureMessages};
     return label+t(...(Object.hasOwn(messages,last.key)?messages[last.key]:messages.none));
    }
    function applyReplyDraftOutcome(result,automatic,showCandidate,showNoCandidate){
     if(!result)return;
     if(result.kind==='none'){if(!automatic)showNoCandidate(result.reason);return;}
     showCandidate(result);
    }
    // Restored candidates share their result identity. Consume synchronously before
    // invoking the native edit, even when it reenters the UI or refuses the CAS.
    const closedReplyOffers=new WeakSet();
    function noteReplyFeedback(call,candidate,event){
     const {offerId,sourceMessageId}=candidate.result;
     if(typeof call!=='function'||typeof offerId!=='string'||!offerId||sourceMessageId!==candidate.before.sourceMessageId)return;
     try{Promise.resolve(call('reply-feedback',{sessionId:candidate.before.sessionId,sourceMessageId,offerId,event})).catch(()=>{});}catch{/* An optional observation cannot change a completed UI action. */}
    }
    function acceptReplyDraft(candidate,state,call){
     if(!candidate?.result||closedReplyOffers.has(candidate.result)||!replyDraftCanApply(candidate.before,state))return false;
     closedReplyOffers.add(candidate.result);
     let inserted=false;
     try{inserted=candidate.before.actions.insertText(candidate.result.text,candidate.span)===true;}catch{/* The native editor can disappear. */}
     if(inserted)noteReplyFeedback(call,candidate,'inserted');
     return inserted;
    }
    function dismissReplyDraft(candidate,state,call){
     if(!candidate?.result||closedReplyOffers.has(candidate.result)||!replyDraftCanApply(candidate.before,state))return false;
     closedReplyOffers.add(candidate.result);noteReplyFeedback(call,candidate,'dismissed');return true;
    }
    function restoreReplyCandidate(candidate,state){
     if(!candidate||closedReplyOffers.has(candidate.result)||candidate.before.sessionId!==state.sessionId||candidate.before.sourceMessageId!==state.sourceMessageId||candidate.before.actions!==state.actions||candidate.before.editor!==state.editor||candidate.before.epoch!==state.epoch||!replyDraftReady(state))return null;
     const span=state.actions.captureInsertion();if(!span||span.start!==0||span.end!==0||span.draftRev!==state.input.draftRev)return null;
     return {...candidate,before:state,span};
    }
    function replyDraftTab(event){return event.key==='Tab'&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.isComposing&&event.keyCode!==229&&!event.defaultPrevented&&!event.repeat;}
    // Effect identity: ignore unrelated history, selection, settings and projection updates.
    function replyIdleDependencies(state,enabled,delaySeconds){
     return [enabled,state.sessionId,state.actions,state.sourceMessageId,state.input?.draftRev,state.editor,state.touch,delaySeconds];
    }
    function scheduleReplyDraft({ready,auto,delaySeconds,sourceMessageId,attempted,run,set=setTimeout,clear=clearTimeout}){
     if(!ready||!auto||!sourceMessageId||attempted.has(sourceMessageId)||!Number.isInteger(delaySeconds)||delaySeconds<0||delaySeconds>60)return()=>{};
     let active=true;
     const claim=before=>{
      if(!active||before.sourceMessageId!==sourceMessageId||attempted.has(sourceMessageId))return false;
      attempted.add(sourceMessageId);return true;
     };
      // A Lexical selection can settle without another input-store update. Retry
      // only the local preflight (never a dispatched call), with a bounded delay.
      let retries=0;
      function wake(){
        if(!active||attempted.has(sourceMessageId))return;
        run(claim);
        if(active&&!attempted.has(sourceMessageId)&&retries<3)timer=set(wake,[120,350,900][retries++]);
      }
      let timer=set(wake,delaySeconds*1000);
     return()=>{active=false;clear(timer);};
    }
    function observeReplyDraftEditor(editor,changed,{now=Date.now,Observer=globalThis.MutationObserver}={}){
     let touch=0,composing=false,until=0,active=true,timer;
     const notify=()=>{touch++;changed();};const start=()=>{composing=true;notify();};const end=()=>{composing=false;until=now()+10;notify();clearTimeout(timer);timer=setTimeout(()=>active&&changed(),11);};
     const edits=['beforeinput','input','paste','drop','cut'],capture={capture:true};editor.addEventListener('compositionstart',start,capture);editor.addEventListener('compositionend',end,capture);for(const type of edits)editor.addEventListener(type,notify,capture);
     const observer=Observer?new Observer(notify):null;observer?.observe(editor,{attributes:true,attributeFilter:['data-composer-composing','contenteditable']});
     return{read:()=>({editor,touch,editable:active&&editor.isConnected&&editor.isContentEditable,composing:composing||now()<until||editor.hasAttribute('data-composer-composing')}),dispose(){active=false;clearTimeout(timer);observer?.disconnect();editor.removeEventListener('compositionstart',start,capture);editor.removeEventListener('compositionend',end,capture);for(const type of edits)editor.removeEventListener(type,notify,capture);}};
    }
    // The slot and Lexical root have independent lifetimes. Watch only the owning card,
    // never the document; a missing or replaced editor cannot accept a previous offer.
    function observeReplyComposer(card,changed,keys,Observer=globalThis.MutationObserver){
     let editor=null,watch=null,active=true;
     const detach=()=>{editor?.removeEventListener('keydown',keys);watch?.dispose();watch=null;};
     const sync=()=>{
      if(!active||editor&&card.contains(editor))return;
      const next=card.querySelector('[data-composer-input]');if(next===editor)return;
      detach();editor=next;
      if(editor){watch=observeReplyDraftEditor(editor,()=>changed(false),{Observer});editor.addEventListener('keydown',keys);}
      changed(true);
     };
     const observer=Observer?new Observer(sync):null;
     observer?.observe(card,{childList:true,subtree:true});sync();
     return {read:()=>watch?.read(),dispose(){active=false;observer?.disconnect();detach();}};
    }
    function loadReplyOptions({call,success,failure,set=setTimeout,clear=clearTimeout}){
     let active=true,timer,attempt=0;
     const run=async()=>{try{const value=await call('reply-options',{});if(active)success(value);}catch(error){if(!active)return;failure(error);if(attempt<3)timer=set(run,[1000,3000,8000][attempt++]);}};
     run();return()=>{active=false;clear(timer);};
    }
    function replySuggestionStyles(){return `.atelier-reply-settings{max-height:min(75vh,34rem);overflow-y:auto}.atelier-reply-style{min-width:0;margin:0;padding:6px;border:1px solid var(--dsw-alias-border-l2)}.atelier-reply-style ul{margin:4px 0;padding-inline-start:1.2em;overflow-wrap:anywhere}.atelier-reply-draft{position:relative;display:inline-flex;align-items:center;gap:4px;font:inherit;color:var(--dsw-alias-label-secondary)}.atelier-reply-draft button{font:inherit;color:inherit;background:transparent;border:0;border-radius:8px;padding:5px 8px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}.atelier-reply-draft button:hover{background:var(--dsw-alias-interactive-bg-hover)}.atelier-reply-draft button:disabled{opacity:.45;cursor:default}.atelier-reply-settings{position:absolute;bottom:calc(100% + 10px);left:0;width:min(310px,75vw);box-sizing:border-box;padding:14px;z-index:25;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-specific-input-major);box-shadow:var(--dsw-elevation-soft);display:grid;gap:14px;font-size:13px}.atelier-reply-settings header,.atelier-reply-settings footer{display:flex;justify-content:space-between;align-items:center}.atelier-reply-settings label{display:flex;align-items:center;gap:8px}.atelier-reply-settings .atelier-reply-model-label{display:grid;gap:6px}.atelier-reply-settings input[type=number]{width:64px}.atelier-reply-settings select{width:100%;min-width:0;padding:7px;border-radius:6px;font:inherit;color:inherit;background:var(--dsw-specific-input-major);border:1px solid var(--dsw-alias-border-l2)}.atelier-reply-settings small{line-height:1.5;color:var(--dsw-alias-label-tertiary)}[data-composer-card]:has([data-atelier-reply-candidate]) [data-composer-placeholder]{visibility:hidden}.atelier-reply-candidate{position:absolute;top:12px;left:14px;right:8px;box-sizing:border-box;pointer-events:none;color:var(--dsw-alias-label-secondary);font:inherit;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;max-height:var(--dsh-composer-text-max-height,260px);overflow:auto;z-index:2}.atelier-reply-candidate-text{min-width:0;white-space:pre-wrap}.atelier-candidate-tab-space{display:inline-block;width:50px;height:1px}.atelier-reply-candidate>.atelier-accept-suggestion{position:absolute;right:8px;bottom:0}.atelier-accept-suggestion{pointer-events:auto;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-secondary);padding:0 5px;font:inherit;font-size:11px;line-height:22px}.atelier-accept-suggestion:hover{background:var(--dsw-alias-interactive-bg-hover)}.atelier-accept-suggestion:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}.atelier-reply-error{max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}`;}
    const styleIntentNames=Object.freeze({plan:['方案确认','Plan confirmation'],accept:['验收通过','Acceptance'],advance:['推进下一步','Next step'],remind:['补交遗漏','Missing deliverable'],answer:['已有决定','Prior decision'],free:['自然回复','Natural reply']});
    const replyIdentifier=id=>typeof id==='string'&&id.length<=256&&id.trim()===id&&id.length>0&&!/[\u0000-\u001f]/u.test(id);
    async function requestReplyStyle(call,op,id){
     if(!['read','enable','disable','clear','examples-on','examples-off','remove-example'].includes(op)||(op==='remove-example'?!replyIdentifier(id):id!==undefined))throw Error('Invalid reply style action');
     const value=await call('reply-style',id===undefined?{op}:{op,id});
     if(typeof value?.enabled!=='boolean'||!Array.isArray(value.styles)||value.styles.length>6||value.styles.some(s=>!s||!Object.hasOwn(styleIntentNames,s.intent)||!['short','medium'].includes(s.brevity)||(s.opener!=null&&(typeof s.opener!=='string'||s.opener.length>64))))throw Error('Invalid reply style response');
     const result={enabled:value.enabled,styles:value.enabled?value.styles.map(({intent,brevity,opener})=>({intent,brevity,...(opener?{opener}:{})})):[]};
     const examples=value.examples;
     if(examples!==undefined){
      if(typeof examples?.enabled!=='boolean'||examples.enabled&&!value.enabled||!Array.isArray(examples.items)||examples.items.length>12)throw Error('Invalid example response');
      const ids=new Set();
      result.examples={enabled:examples.enabled,items:examples.enabled?examples.items.map(item=>{
       if(!replyIdentifier(item?.id)||ids.has(item.id)||typeof item.text!=='string'||!item.text.trim()||item.text.length>240||!Object.hasOwn(styleIntentNames,item.intent))throw Error('Invalid example');
       ids.add(item.id);return {id:item.id,text:item.text,intent:item.intent};
      }):[]};
     }
     return result;
    }
    function replyPrefs(value){
     if(!['auto','short','normal'].includes(value?.length)||!['adaptive','direct'].includes(value.tone))throw Error('Invalid reply preferences');
     return {length:value.length,tone:value.tone};
    }
    async function requestReplyStats(call,sessionId,patch={}){
     if(!replyIdentifier(sessionId)||!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!['reset','preferences'].includes(k))||('reset' in patch&&(patch.reset!==true||'preferences' in patch)))throw Error('Invalid stats request');
     const value=await call('reply-stats',{sessionId,...(patch.reset?{reset:true}:'preferences' in patch?{preferences:replyPrefs(patch.preferences)}:{})});
     const stats={preferences:replyPrefs(value?.preferences),last:null};
     for(const key of ['attempts','generated','inserted','dismissed','sent','edited']){
      if(!Number.isSafeInteger(value[key])||value[key]<0)throw Error('Invalid stats response');
      stats[key]=value[key];
     }
     if(value.last){
       const {durationMs,contextEstimate,origin,key,stage,timeoutSource}=value.last;
      const positive=x=>Number.isFinite(x)&&x>=0?Math.round(x):null;
      const safeKey=typeof key==='string'&&(Object.hasOwn(replyNoneReasons,key)||Object.hasOwn(replyFailureMessages,key)||['candidate','visibility','none','already-attempted'].includes(key));
       stats.last={durationMs:positive(durationMs),contextEstimate:positive(contextEstimate),origin:['local','model'].includes(origin)?origin:null,key:safeKey?key:'none'};
       if(typeof stage==='string'&&Object.hasOwn(replyStages,stage))stats.last.stage=stage;
       if(['local','upstream'].includes(timeoutSource))stats.last.timeoutSource=timeoutSource;
     }
     return stats;
    }
    function installReplyDraft(ctx,React,call){
     const h=React.createElement,views=new Map();
     function SessionSuggestions({sessionId,t,onChanged}){
      const [stats,setStats]=React.useState(null),[pending,setPending]=React.useState(false),[failed,setFailed]=React.useState(false),[reset,confirmReset]=React.useState(false);
      const ticket=React.useRef(null);
      async function perform(patch={}){
       if(ticket.current)return;
       const token={};ticket.current=token;setPending(true);setFailed(false);confirmReset(false);
       if(patch.preferences)onChanged();
       try{const next=await requestReplyStats(call,sessionId,patch);if(ticket.current===token)setStats(next);}
       catch{if(ticket.current===token)setFailed(true);}
       finally{if(ticket.current===token){ticket.current=null;setPending(false);}}
      }
      React.useEffect(()=>{void perform();return()=>{ticket.current=null;};},[sessionId]);
      const prefs=stats?.preferences,last=stats?.last;
      const select=(key,title,choices)=>h('label',{className:'atelier-reply-model-label'},title,h('select',{disabled:pending,value:prefs[key],onChange:e=>void perform({preferences:{...prefs,[key]:e.target.value}})},choices.map(([id,caption])=>h('option',{key:id,value:id},caption))));
      const outcome=last&&(Object.hasOwn(replyFailureMessages,last.key)?t(...replyFailureMessages[last.key]):Object.hasOwn(replyNoneReasons,last.key)?t(...replyNoneReasons[last.key]):['candidate','visibility'].includes(last.key)?t('已生成','Generated'):t('未提供候选','No suggestion'));
       const origin=last?.origin==='local'?t('本地','Local'):last?.origin==='model'?t('模型请求流程','Model call path'):'—';
       const phase=last?.timeoutSource&&last.stage?t(...replyStages[last.stage]):null;
      return h('fieldset',{className:'atelier-reply-style'},h('legend',null,t('本会话 · 即时生效','This session · applies immediately')),
       prefs&&select('length',t('建议长度','Length'),[['auto',t('自动','Auto')],['short',t('简短','Short')],['normal',t('标准','Normal')]]),
       prefs&&select('tone',t('表达方式','Tone'),[['adaptive',t('跟随我的习惯','Adaptive')],['direct',t('直接','Direct')]]),
        stats&&h('details',null,h('summary',null,t('生成统计','Suggestion statistics')),
         h('small',null,t('仅本会话内存统计，重载可能重置。','Session memory only. Reloading may reset these counts.')),
         h('p',null,last?[origin,outcome,phase,last.durationMs===null?'—':last.durationMs+' ms',last.contextEstimate===null?'—':'≈ '+last.contextEstimate+' tokens'].filter(Boolean).join(' · '):t('暂无记录','No attempts yet')),
         h('div',null,[[t('尝试','Attempts'),'attempts'],[t('生成','Generated'),'generated'],[t('填入','Inserted'),'inserted'],[t('忽略','Dismissed'),'dismissed'],[t('原样发送','Sent unchanged'),'sent'],[t('修改后发送','Sent edited'),'edited']].map(([caption,k])=>`${caption} ${stats[k]}`).join(' · ')),
        h('button',{type:'button',disabled:pending,onClick:()=>void perform()},t('刷新','Refresh')),
        h('button',{type:'button',disabled:pending,onClick:()=>reset?void perform({reset:true}):confirmReset(true)},reset?t('确认清零','Confirm reset'):t('清零统计','Reset counts')),
        reset&&h('button',{type:'button',onClick:()=>confirmReset(false)},t('取消','Cancel'))),
       failed?h('small',{role:'alert'},t('偏好或统计操作失败。','Session operation failed.'),h('button',{type:'button',disabled:pending,onClick:()=>void perform()},t('重新读取','Reload'))):pending&&h('small',{role:'status'},t('正在同步…','Syncing…')));
     }
     function ReplyStylePreferences({t,onChanged}){
      const [value,show]=React.useState(null),[busy,setBusy]=React.useState(false),[failed,setFailed]=React.useState(false);
      const request=React.useRef(null),alive=React.useRef(false);
      const [confirm,setConfirm]=React.useState(false);
      async function perform(op,id){
       if(!alive.current||request.current)return;
       const token={};request.current=token;setBusy(true);setFailed(false);
       setConfirm(false);if(op!=='read')onChanged();
       try{const next=await requestReplyStyle(call,op,id);if(alive.current&&request.current===token)show(next);}
       catch{if(alive.current&&request.current===token){show(null);setFailed(true);}}
       finally{if(alive.current&&request.current===token){request.current=null;setBusy(false);}}
      }
      React.useEffect(()=>{alive.current=true;void perform('read');return()=>{alive.current=false;request.current=null;};},[]);
      return h('fieldset',{className:'atelier-reply-style'},h('legend',null,t('跨会话表达偏好','Cross-session writing style')),
       !value?h('small',{role:'status'},failed?t('无法读取表达偏好。','Writing preferences unavailable.'):t('正在读取…','Loading…')):h(React.Fragment,null,
        h('label',null,h('input',{type:'checkbox',checked:value.enabled,disabled:busy,onChange:e=>void perform(e.target.checked?'enable':'disable')}),t('学习简短表达偏好','Learn compact writing preferences')),
        h('small',null,t('独立保存并立即生效；关闭会停止学习并清除已存偏好。','Changes apply immediately. Turning this off stops learning and clears saved preferences.')),
        value.enabled&&(value.styles.length?h('ul',null,value.styles.map(({intent,brevity,opener})=>h('li',{key:intent},t(...styleIntentNames[intent]),' · ',brevity==='short'?t('简短','Short'):t('适中','Medium'),opener?' · '+t('起句：','Opener: ')+opener:''))):h('small',null,t('暂无已学习偏好。','No learned preferences yet.'))),
         value.enabled&&value.examples&&h('div',null,
          h('label',null,h('input',{type:'checkbox',checked:value.examples.enabled,disabled:busy||confirm,onChange:e=>e.target.checked?setConfirm(true):void perform('examples-off')}),t('个性化短句示例','Personal examples')),
          confirm&&h('div',{role:'group'},h('p',null,t('开启后，筛选过的固定短句会保存在本地（最多 12 条、30 天），并可能跨会话发送给草稿模型。是否同意？','Selected fixed phrases will be saved locally (up to 12 for 30 days) and may be sent across sessions to the suggestion model. Allow this?')),
           h('button',{type:'button',disabled:busy,onClick:()=>setConfirm(false)},t('取消','Cancel')),h('button',{type:'button',disabled:busy,onClick:()=>void perform('examples-on')},t('同意并开启','Allow and enable'))),
          value.examples.enabled&&h('details',null,h('summary',null,t('查看示例','View examples')+' · '+value.examples.items.length),
           h('small',null,t('关闭示例会清除短句，保留基础统计。','Turning off examples clears phrases, not style counts.')),
           h('ul',null,value.examples.items.map(({id,text,intent},i)=>h('li',{key:id},t(...styleIntentNames[intent]),' · ',text,h('button',{type:'button','aria-label':t('删除示例 ','Delete example ')+(i+1),disabled:busy,onClick:()=>void perform('remove-example',id)},t('删除','Delete'))))))),
         value.enabled&&h('button',{type:'button',disabled:busy,onClick:()=>void perform('clear')},t('清除偏好和示例（保留开关）','Clear learning data (keep switches)'))),
       failed&&h('button',{type:'button',disabled:busy,onClick:()=>void perform('read')},t('重新读取','Retry')));
     }
     function channel(id){if(!views.has(id))views.set(id,{text:'',accept:null,listeners:new Set()});return views.get(id);}
     function publish(id,text,accept=null,visibility=false){const view=channel(id);if(view.text===text&&view.accept===accept&&view.visibility===visibility)return;view.text=text;view.accept=accept;view.visibility=visibility;for(const fn of view.listeners)fn();}
     function Candidate(props){
      const view=channel(props.sessionId),root=React.useRef(null),token=React.useId().replace(/[^a-zA-Z0-9_-]/g,''),[geometry,setGeometry]=React.useState(null),[height,setHeight]=React.useState(0);
      const accept=React.useSyncExternalStore(fn=>{view.listeners.add(fn);return()=>view.listeners.delete(fn);},()=>view.accept);
      const text=view.text,zh=ctx.locale.getSnapshot().active.startsWith('zh');
      const hint=view.visibility?(zh?'看到后再用 · Tab 只填入':'If visible · Tab to insert'):'';
      React.useLayoutEffect(()=>{
       if(!text||!root.current){setHeight(0);return;}
       const card=root.current.closest('[data-composer-card]'),editor=card?.querySelector('[data-composer-input]');if(!editor)return;
       const measure=()=>{const c=card.getBoundingClientRect(),e=editor.getBoundingClientRect(),style=getComputedStyle(editor);const next={left:e.left-c.left,top:e.top-c.top,width:e.width,font:style.font,lineHeight:style.lineHeight,letterSpacing:style.letterSpacing,padding:style.padding,wordBreak:style.wordBreak,overflowWrap:style.overflowWrap};setGeometry(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);};
       measure();const observer=new ResizeObserver(measure);observer.observe(editor);window.addEventListener('resize',measure);return()=>{observer.disconnect();window.removeEventListener('resize',measure);};
      },[text]);
      React.useLayoutEffect(()=>{if(!text||!root.current)return;const element=root.current;const measure=()=>setHeight(Math.ceil(element.getBoundingClientRect().height));measure();const observer=new ResizeObserver(measure);observer.observe(element);return()=>observer.disconnect();},[text,geometry]);
      return text?h('div',{ref:root,'data-atelier-reply-candidate':token,className:'atelier-reply-candidate','aria-live':'polite',style:geometry?{left:geometry.left,top:geometry.top,width:geometry.width,font:geometry.font,lineHeight:geometry.lineHeight,letterSpacing:geometry.letterSpacing,padding:geometry.padding,wordBreak:geometry.wordBreak,overflowWrap:geometry.overflowWrap}:undefined},
       h('style',null,`[data-composer-card]:has([data-atelier-reply-candidate="${token}"]) :is([data-input-scroll],[data-composer-input]){min-height:${height}px}`),
       h('div',{className:'atelier-reply-candidate-text'},text,hint&&h('small',{style:{marginInlineStart:'0.6em',color:'var(--dsw-alias-label-tertiary)'}},hint),h('span',{'aria-hidden':true,className:'atelier-candidate-tab-space'})),h('button',{type:'button',className:'atelier-accept-suggestion','data-atelier-accept-suggestion':'',onClick:()=>accept?.(),'aria-label':hint||(zh?'采纳建议到输入框':'Insert suggestion'),title:hint||(zh?'点击或按Tab采纳，不发送':'Click or Tab to insert, not send')},'Tab ↹')):null;
     }
     function ReplyDraft(props){
      React.useSyncExternalStore(fn=>ctx.locale.subscribe(fn),()=>ctx.locale.getSnapshot());const zh=ctx.locale.getSnapshot().active.startsWith('zh'),t=(cn,en)=>zh?cn:en;
      const anchor=React.useRef(null),watch=React.useRef(null),live=React.useRef({}),epoch=React.useRef(0),mounted=React.useRef(false),flight=React.useRef(false),candidate=React.useRef(null),cachedCandidate=React.useRef(null),attempted=React.useRef(new Set());
      const[models,setModels]=React.useState([]),[recommended,setRecommended]=React.useState(null),[optionsError,setOptionsError]=React.useState(''),[settingsOpen,setSettingsOpen]=React.useState(false),[busy,setBusy]=React.useState(false),[options,setOptions]=React.useState(null),[form,setForm]=React.useState(null),[saving,setSaving]=React.useState(false),[message,setMessage]=React.useState(''),[tick,rerender]=React.useState(0);
      const selectInput=React.useCallback(input=>{live.current.input=input;return input;},[]),selectSession=React.useCallback(session=>{live.current.session=session;return session;},[]);
      const input=props.useInput(selectInput),session=props.useSession(selectSession),sourceMessageId=props.useProjection('atelierReplySource',s=>s?.messageId);
      const [last,setLast]=React.useState(null);
      live.current={...live.current,input,session,sourceMessageId,sessionId:props.sessionId,actions:props.inputActions};
      const suggestionView=channel(props.sessionId),suggestionText=React.useSyncExternalStore(fn=>{suggestionView.listeners.add(fn);return()=>suggestionView.listeners.delete(fn);},()=>suggestionView.text);
      const read=()=>({...live.current,...(watch.current?.read()??{editable:false,composing:true}),epoch:epoch.current});
      const hide=()=>{candidate.current=null;publish(props.sessionId,'');};
      const drop=()=>{cachedCandidate.current=null;hide();};
      function acceptCandidate(expected){const chosen=candidate.current;if(!chosen||chosen!==expected)return false;const state=read();drop();return acceptReplyDraft(chosen,state,call);}
      function displayCandidate(offer){cachedCandidate.current=offer;candidate.current=offer;publish(props.sessionId,offer.result.text,()=>acceptCandidate(offer),offer.result.intent==='visibility');}
      React.useLayoutEffect(()=>{
       mounted.current=true;epoch.current++;flight.current=false;setBusy(false);drop();setMessage('');
       const card=anchor.current?.closest('[data-composer-card]');
       const keys=event=>{
        if(event.defaultPrevented||event.isComposing||event.keyCode===229)return;
        const chosen=candidate.current;if(!chosen)return;const state=read();if(state.editor!==event.target)return;
        if(event.key==='Escape'){if(dismissReplyDraft(chosen,state,call))drop();return;}
        if(replyDraftTab(event)&&acceptCandidate(chosen)){event.preventDefault();event.stopImmediatePropagation();}
       };
       watch.current=card?observeReplyComposer(card,replaced=>{if(replaced)drop();else hide();if(mounted.current)rerender(n=>n+1);},keys):null;
       const visibility=()=>{rerender(n=>n+1);};document.addEventListener('visibilitychange',visibility);rerender(n=>n+1);
       return()=>{mounted.current=false;epoch.current++;drop();watch.current?.dispose();watch.current=null;document.removeEventListener('visibilitychange',visibility);};
      },[props.sessionId,props.inputActions]);
      React.useLayoutEffect(()=>{attempted.current=new Set();setLast(null);setOptions(null);setForm(null);setSettingsOpen(false);setSaving(false);setModels([]);setRecommended(null);},[props.sessionId]);
      React.useLayoutEffect(()=>{setMessage('');},[sourceMessageId]);
      React.useEffect(()=>loadReplyOptions({call,success:value=>{setOptions(value);setForm({auto:value.auto,delaySeconds:value.delaySeconds,provider:value.provider??'',model:value.model??''});setOptionsError('');},failure:()=>setOptionsError(t('无法读取草稿设置。','Draft settings unavailable.'))}),[props.sessionId,settingsOpen]);
      React.useEffect(()=>{if(!settingsOpen)return;let active=true;call('reply-models',{}).then(value=>{if(active){setModels(value.items);setRecommended(value.recommended);}}).catch(()=>active&&setMessage(t('无法读取草稿模型列表。','Draft model list unavailable.')));return()=>{active=false;};},[settingsOpen]);
      React.useEffect(()=>{const saved=cachedCandidate.current;if(!saved)return;const current=read();if(saved.before.sourceMessageId!==current.sourceMessageId||saved.before.sessionId!==current.sessionId||saved.before.epoch!==current.epoch||!replyDraftSessionReady(current.session)){drop();return;}const restored=restoreReplyCandidate(saved,current);if(restored)displayCandidate(restored);else hide();},[input,session,sourceMessageId,tick]);
      async function generate(automatic=false,claim){
       const before=read();
       if(!mounted.current||flight.current||!replyDraftReady(before)||(automatic&&(document.visibilityState!=='visible'||candidate.current)))return;
       const ticket={};flight.current=ticket;
       const current=()=>mounted.current&&before.epoch===epoch.current&&before.sourceMessageId===live.current.sourceMessageId&&before.sessionId===live.current.sessionId;
       const record=key=>setLast({sessionId:before.sessionId,sourceMessageId:before.sourceMessageId,automatic,key});
       let requested=false;
       try{
        const result=await generateReplyDraft({read,automatic,claim,call:(...args)=>{
         // A manual generation supersedes this reply's still-pending idle attempt.
         // In particular, don't pay again just because the manual draft was filtered.
         if(!automatic)attempted.current.add(before.sourceMessageId);
         requested=true;setBusy(true);drop();setMessage('');return call(...args);
        }});
        if(!current())return;
        if(!requested){if(automatic)record('preparing');else setMessage(t('输入状态已变化，请重试。','Input changed. Please retry.'));return;}
        record(!result?'discarded':result.kind==='none'?result.reason:result.result.intent==='visibility'?'visibility':'candidate');
        applyReplyDraftOutcome(result,automatic,displayCandidate,reason=>setMessage(Object.hasOwn(replyNoneReasons,reason)?t(...replyNoneReasons[reason]):t('没有可用建议','No suitable suggestion')));
       }
       catch(error){
        if(!current())return;
        const key=replyDraftFailureKey(error);record(key);
        if(key!=='already-attempted')setMessage(t(...replyFailureMessages[key]));
       }
       finally{if(mounted.current&&flight.current===ticket){flight.current=false;setBusy(false);}}
      }
      const state=read(),ready=replyDraftReady(state)&&document.visibilityState==='visible';
      // Unrelated Session snapshots and option re-reads must not restart idle time.
      const autoReady=ready&&!busy&&!saving&&!settingsOpen&&!suggestionText&&!optionsError&&options?.auto===true;
      React.useLayoutEffect(()=>scheduleReplyDraft({ready:autoReady,auto:true,delaySeconds:options?.delaySeconds,sourceMessageId,attempted:attempted.current,run:claim=>generate(true,claim)}),replyIdleDependencies(state,autoReady,options?.delaySeconds));
      async function save(event){
       event.preventDefault();if(saving||!form||!Number.isInteger(form.delaySeconds)||form.delaySeconds<0||form.delaySeconds>60)return;
       epoch.current++;drop();setSaving(true);
       try{
        const value=await call('reply-options',{revision:options.revision,replyOptions:form});
        if(!mounted.current||props.sessionId!==live.current.sessionId)return;
        setOptions(value);setOptionsError('');setForm({auto:value.auto,delaySeconds:value.delaySeconds,provider:value.provider??'',model:value.model??''});
        // An open settings panel intentionally suspends the idle timer. Resume on save.
        drop();setSettingsOpen(false);setMessage(t('已保存','Saved'));
       }catch{if(mounted.current&&props.sessionId===live.current.sessionId)setMessage(t('未能保存，请重新打开设置并检查模型。','Save failed. Reopen settings and check the model.'));}
       finally{if(mounted.current)setSaving(false);}
      }
         const help=t('独立low请求，默认推荐Luna，可能收费；Tab采纳，输入时隐藏，删空恢复，不自动发送。','Separate low request, preferring Luna; may incur charges. Tab accepts; typing hides; clearing restores; never sends.');
       const choice=form?JSON.stringify([form.provider,form.model]):'[]';
       const routeChanged=!!form&&(form.provider!==(options?.provider??'')||form.model!==(options?.model??''));
        const status=replyDraftStatus(last,state,t)||(!busy&&options?.auto&&ready?t(`关闭面板后空闲 ${options.delaySeconds} 秒尝试生成。`,`Close this panel and wait ${options.delaySeconds}s while idle.`):'');
        const timedOut=last?.sessionId===state.sessionId&&last?.sourceMessageId===state.sourceMessageId&&/^timeout(?:-|$)/u.test(last?.key??'');
        const toolbarMessage=timedOut&&!busy&&message?t('草稿生成超时','Draft timed out'):message||optionsError;
       const blocked=sourceMessageId&&!ready?(!replyDraftSessionReady(session)?t('等待会话空闲。','Waiting for the session to become idle.'):!state.editable?t('等待输入框可编辑。','Waiting for an editable composer.'):t('请清空输入、附件和队列，并结束输入法组合。','Clear the draft, attachments and queue and finish composing.')):'';
       return h('span',{ref:anchor,className:'atelier-reply-draft'},
        h('style',null,replySuggestionStyles()),
        h('button',{type:'button',onClick:()=>setSettingsOpen(!settingsOpen),title:help,'aria-label':t('回复建议设置','Reply suggestion settings'),'aria-expanded':settingsOpen,'data-atelier-reply-settings':''},h('svg',{width:15,height:15,viewBox:'0 0 20 20',fill:'none','aria-hidden':true},h('path',{d:'M4 4h12v8H9l-4 4v-4H4z',stroke:'currentColor',strokeWidth:1.4,strokeLinejoin:'round'})),busy?t('生成中','Drafting'):t('回复建议','Suggestions')),
         settingsOpen&&h('form',{className:'atelier-reply-settings',onSubmit:save,onKeyDown:event=>{if(event.key==='Escape'){event.stopPropagation();setSettingsOpen(false);}}},h('header',null,h('strong',null,t('回复建议','Reply suggestions')),h('button',{type:'button','aria-label':t('关闭回复建议设置','Close suggestion settings'),onClick:()=>setSettingsOpen(false)},'×')),
         (status||blocked)&&h('small',{role:'status','data-atelier-reply-status':''},[status,blocked].filter(Boolean).join(' · ')),
         form?h(React.Fragment,null,h('label',null,h('input',{type:'checkbox',checked:form.auto,disabled:saving,onChange:event=>setForm({...form,auto:event.target.checked})}),t('空闲时自动生成','Generate automatically when idle')),
         h('label',null,t('等待时间','Idle delay'),h('input',{type:'number',min:0,max:60,step:1,value:form.delaySeconds,disabled:saving,onChange:event=>setForm({...form,delaySeconds:event.target.value===''?'':Number(event.target.value)})}),t('秒','seconds')),
         h('label',{className:'atelier-reply-model-label'},t('建议专用模型','Suggestion model'),h('select',{value:choice,disabled:saving,onChange:event=>{const[provider,model]=JSON.parse(event.target.value);setForm({...form,provider,model});}},h('option',{value:JSON.stringify(['',''])},recommended?t('默认推荐：','Recommended: ')+recommended.model:t('默认推荐Luna（未配置）','Luna recommended (not configured)')),form.model&&!models.some(item=>item.provider===form.provider&&item.model===form.model)&&h('option',{value:choice},form.provider+' / '+form.model+' '+t('（当前不可用）','(unavailable)')),models.map(item=>h('option',{key:JSON.stringify([item.provider,item.model]),value:JSON.stringify([item.provider,item.model])},item.provider+' / '+item.name)))),
          h('small',{role:'status'},t('生效模型：','Active model: '),options?.resolved?options.resolved.provider+' / '+options.resolved.model:t('不可用','Unavailable'),routeChanged?t(' · 请先保存模型选择',' · Save selection first'):''),
          h('small',null,t('最近对话和已启用的偏好会发给建议模型。打开面板暂停自动计时，每条回复自动尝试一次。独立 low 请求可能收费。Tab 只填入，不代你发送。','Recent dialogue and enabled preferences go to the suggestion model. Auto pauses here; one automatic attempt per reply. Low requests may incur charges. Tab inserts only.')),
          h('footer',null,h('button',{type:'button',disabled:busy||saving||routeChanged||!replyDraftReady(state),onClick:()=>{if(routeChanged)return;setSettingsOpen(false);generate(false);},'data-atelier-reply-draft-button':''},t('立即生成','Generate now')),h('button',{type:'submit',disabled:saving||!Number.isInteger(form.delaySeconds)||form.delaySeconds<0||form.delaySeconds>60},saving?t('保存中…','Saving…'):t('保存','Save')))):h('small',null,optionsError||t('读取设置…','Loading settings…')),
         h(SessionSuggestions,{key:'stats:'+props.sessionId,sessionId:props.sessionId,t,onChanged:()=>{epoch.current++;drop();}}),
         h(ReplyStylePreferences,{key:'style:'+props.sessionId,t,onChanged:()=>{epoch.current++;drop();}})),
         h('span',{role:'status',className:'atelier-reply-error',title:message||optionsError},toolbarMessage));
      }
      const cleanups=[ctx.slots.inject('conversation.input.left',()=>ctx.slots.register({name:'conversation.input.left',id:'atelier-reply-draft',order:40},ReplyDraft)),ctx.slots.inject('conversation.input.overlay',()=>ctx.slots.register({name:'conversation.input.overlay',id:'atelier-reply-candidate',order:40},Candidate))];return()=>{for(const dispose of cleanups)dispose();views.clear();};
    }

    const React = require('react');
    const h = React.createElement;
    const NS = 'atelier-v13';
    const dicts = {
      zh: {title:'工作台',logs:'请求日志',settings:'全局设置',chatDynamic:'对话中使用动态等待提示',chatDynamicHelp:'替换对话底部“深度求索中”，保留鲸鱼动画和原生计时。通过“中文 · 动态工作提示”语言包生效，其余翻译回退原中文；关闭后恢复原文案。',library:'提示词库',libraryHelp:'选择后点击保存设置，全局生效。DSH 原版会撤销本插件的身份/软件说明覆盖，恢复当前版本动态组装的内置内容（含工具规则），并非固定文本快照。',customPrompt:'自定义（未匹配库条目）',presetName:'新条目名称',storePreset:'将当前提示词存入库',deletePreset:'删除选中的自定义条目',presetStored:'已加入待保存的提示词库；请保存设置。',presetDeleted:'已从待保存库移除；请保存设置。',nameRequired:'请填写条目名称',scopeHelp:'此页设置保存在当前 DSH profile，影响所有现有和新建会话；不是当前会话专属。保存后从各会话下一次请求生效，历史消息不改写。',reduceIdentity:'减少发送的客户端标识（全局）',reduceHelp:'将内置客户端自述改为中性措辞，并停止附带安装路径和界面 URL 的两项标识上下文。保留工具用法、权限和工作目录约束；历史对话、工具定义与请求头仍可能包含名称，不保证匿名。',idle:'已就绪',running:'正在工作',thinking:'思考流',generating:'生成中',tool:'工具运行中',waiting:'等待确认',model:'模型',elapsed:'本轮',reasoning:'思考',input:'输入',output:'输出',cache:'缓存命中',cost:'API 估算',unknown:'未配置价格',estimate:'估算',actual:'API 返回用量',empty:'安装后新的模型请求会出现在这里；过去的请求不追溯补录。',privacy:'日志仅保存在本地，含对话、工具参数和代码。凭据模式会脱敏，但不是 DLP；请勿直接公开。',layer:'这里保存 DSH 转换前的归一化请求、转换后的响应流，不是渠道商最终收到的 HTTP JSON / 原始 SSE。',refresh:'刷新',more:'更多请求',readMore:'继续读取',json:'完整记录 JSON',text:'请求原文（按角色展开）',chunks:'响应流 JSONL（DSH）',response:'响应文本',download:'下载当前视图',save:'保存设置',saving:'保存中…',saved:'设置已保存；新请求生效，旧历史不改写。',identity:'自定义身份段',identityHelp:'仅替换 harness:identity，不删除工具规则或系统安全约束；不能保证渠道无法识别 DSH。',identityText:'身份提示词（留空即移除此身份句）',extra:'追加系统指令',capture:'记录完整请求与响应正文',retention:'日志保留天数',quota:'日志容量上限（MiB）',rotation:'趣味提示轮换秒数',phrases:'趣味状态词（每行一句）',prices:'API 计价表（JSON）',priceHelp:'价格单位为每百万 tokens；provider/model 为实际标识，支持 *。缓存是独立计费桶；reasoning 已包含在输出里，不重复加价。未匹配显示未知，不当成免费。',example:'填入计价示例（需改为你的渠道单价）',conflict:'读取或保存失败',request:'请求',duration:'请求耗时',ttft:'首段延迟',noReasoning:'未观测到思考流',partial:'正文被截断或未启用记录，请检查记录标记',configure:'在工作台视图配置价格与提示词',local:'本地',noPrice:'示例不是官方现价，请按供应商账单填写。',recorded:'已记录请求',pageLimit:'为保护性能，正文按页显示；继续读取或下载当前已加载视图。',currency:'币种',unavailable:'暂未获得数据'},
      en: {title:'Atelier',logs:'Request logs',settings:'Global settings',chatDynamic:'Dynamic waiting text in Chat',chatDynamicHelp:'Replace Chat’s bottom Deep diving label while keeping native animation and elapsed time. Uses an English · Dynamic activity language pack; other translations fall back to English. Disable to restore native labels.',library:'Prompt library',libraryHelp:'Choose then Save settings to apply globally. DSH original removes plugin overrides and restores the current built-in assembly, including tool guidance; it is not a frozen prompt snapshot.',customPrompt:'Custom (not matching a library entry)',presetName:'New preset name',storePreset:'Add current prompt to library',deletePreset:'Delete selected custom preset',presetStored:'Added to draft library; save settings to persist.',presetDeleted:'Removed from draft library; save settings to persist.',nameRequired:'Enter a preset name',scopeHelp:'Settings belong to this profile and apply to all current and future sessions from their next request. Historical messages stay unchanged.',reduceIdentity:'Reduce outgoing client identification (global)',reduceHelp:'Use neutral built-in client guidance and omit the installation-path and GUI-URL contexts. Tool, permission and working-directory rules remain. History, tool definitions and headers may still reveal the client; this is not anonymity.',idle:'Ready',running:'Working',thinking:'Reasoning stream',generating:'Generating',tool:'Running tool',waiting:'Waiting for confirmation',model:'Model',elapsed:'Turn',reasoning:'Reasoning',input:'Input',output:'Output',cache:'Cache read',cost:'API estimate',unknown:'Price not configured',estimate:'Estimated',actual:'API usage',empty:'New model requests will appear after installation. Earlier requests are not backfilled.',privacy:'Local logs contain conversations, tool arguments and code. Credential patterns are masked; this is not DLP. Do not publish logs unreviewed.',layer:'These are DSH normalized requests before conversion and normalized response streams after conversion, not final HTTP JSON or raw SSE.',refresh:'Refresh',more:'More requests',readMore:'Read next page',json:'Full record JSON',text:'Readable request',chunks:'Response stream JSONL (DSH)',response:'Response text',download:'Download current view',save:'Save settings',saving:'Saving…',saved:'Saved for new requests. Existing history stays unchanged.',identity:'Customize identity section',identityHelp:'Replaces harness:identity only. Tool guidance and safeguards remain. This cannot guarantee an unidentifiable client.',identityText:'Identity prompt (empty removes the sentence)',extra:'Additional system instructions',capture:'Record complete request and response bodies',retention:'Log retention days',quota:'Log quota (MiB)',rotation:'Activity phrase rotation seconds',phrases:'Activity phrases (one per line)',prices:'API pricing rules (JSON)',priceHelp:'Prices per million tokens. Match actual provider/model IDs; * is allowed. Cache buckets are separate. Reasoning is already in output and is not charged twice. Unknown is not free.',example:'Insert pricing example (replace with your rates)',conflict:'Read or save failed',request:'Request',duration:'Request duration',ttft:'First chunk latency',noReasoning:'No reasoning stream observed',partial:'Body truncated or capture disabled; inspect capture markers.',configure:'Configure prices and prompt in Atelier',local:'Local',noPrice:'The example is not an official current rate. Use your supplier invoice.',recorded:'Recorded requests',pageLimit:'Body display is paginated. Load more or download the currently loaded view.',currency:'Currency',unavailable:'Data not available'},
    };
    const css = `
.atelier{color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55;box-sizing:border-box}.atelier *{box-sizing:border-box}.atelier-dock{width:100%;display:flex;flex-wrap:wrap;gap:5px 15px;padding:6px 4px;color:var(--dsw-alias-label-secondary);font-size:11px}.atelier-state{display:inline-flex;gap:7px;align-items:center;color:var(--dsw-alias-label-primary)}.atelier-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}.atelier-dot.busy{background:var(--dsw-alias-brand-primary);animation:atelier-pulse 1.4s ease-in-out infinite}@keyframes atelier-pulse{50%{opacity:.35}}@media(prefers-reduced-motion:reduce){.atelier-dot.busy{animation:none}}.atelier-page{width:100%;min-width:0;align-self:stretch;flex:1 1 auto;height:100%;overflow:auto;scrollbar-gutter:stable;padding:24px;max-width:none;margin:0;text-align:left}.atelier-page section,.atelier-page form,.atelier-page [role=tabpanel]{width:100%;min-width:0;text-align:left}.atelier-grid>*,.atelier-list,.atelier-record{min-width:0;text-align:left}.atelier-page pre{text-align:left}.atelier-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.atelier h2{font-size:20px;margin:0}.atelier h3{font-size:14px;margin:16px 0 8px}.atelier-muted{color:var(--dsw-alias-label-secondary)}.atelier-note{padding:12px 14px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);margin:12px 0}.atelier-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.atelier button{font:inherit;cursor:pointer;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:7px 12px;border-radius:8px}.atelier button:hover{background:var(--dsw-alias-bg-layer-2)}.atelier button:disabled{opacity:.5;cursor:default}.atelier button[aria-selected=true]{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}.atelier button:focus-visible,.atelier textarea:focus-visible,.atelier input:focus-visible,.atelier select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.atelier-grid{display:grid;grid-template-columns:minmax(220px,300px) minmax(0,1fr);gap:16px}.atelier-list{display:flex;flex-direction:column;gap:6px}.atelier-list button{text-align:left}.atelier-list .selected{border-color:var(--dsw-alias-brand-primary)}.atelier-code{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:16px;font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:65vh;overflow:auto;margin:8px 0}.atelier-metrics{display:flex;flex-wrap:wrap;gap:12px 24px;margin:12px 0}.atelier-metric strong{display:block;font-size:17px;font-weight:600}.atelier-form{max-width:850px}.atelier-form label{display:block;margin:16px 0 6px;font-weight:500}.atelier-form textarea,.atelier-form input[type=text],.atelier-form input[type=number],.atelier select{width:100%;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:10px;font:inherit}.atelier-form textarea{resize:vertical;min-height:80px}.atelier-form .code{font-family:ui-monospace,monospace}.atelier-row{display:flex;gap:16px;align-items:center;flex-wrap:wrap}.atelier-switch{display:flex!important;align-items:center;gap:10px}.atelier-error{color:var(--dsw-alias-state-error-primary);white-space:pre-wrap}.atelier-success{color:var(--dsw-alias-state-success-primary)}@media(max-width:760px){.atelier-page{padding:16px}.atelier-grid{grid-template-columns:1fr}.atelier-list{max-height:230px;overflow:auto}.atelier-code{max-height:50vh}}

.atelier-dock{width:auto;min-width:0;flex:1 1 auto;align-items:center;justify-content:flex-start;gap:4px 12px;padding:3px 0;font-size:11px;line-height:20px;font-variant-numeric:tabular-nums;font-feature-settings:'tnum';font-weight:400}.atelier-cell{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;min-width:0;height:20px}.atelier-cell svg{width:14px;height:14px;flex:none;display:block;opacity:.72}.atelier-cell .atelier-value{color:var(--dsw-alias-label-secondary)}.atelier-cell.model{max-width:180px;gap:6px}.atelier-cell.model .atelier-value{overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-primary)}.atelier-cell.model svg{width:17px;height:17px;color:var(--dsw-alias-brand-primary);opacity:1}.atelier-provider{font-size:10px;opacity:.65;overflow:hidden;text-overflow:ellipsis;max-width:68px}.atelier-cell.cost{margin-left:2px}.atelier-orbit-spin{transform-origin:12px 12px;animation:atelier-orbit 4s linear infinite}.atelier-orbit-reverse{transform-origin:12px 12px;animation:atelier-orbit 5.5s linear infinite reverse}.atelier-orbit-core{animation:atelier-breathe 2s ease-in-out infinite}.atelier-paused .atelier-orbit-spin,.atelier-paused .atelier-orbit-reverse,.atelier-paused .atelier-orbit-core{animation:none}.atelier-sr{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}@keyframes atelier-orbit{to{transform:rotate(360deg)}}@keyframes atelier-breathe{50%{opacity:.4}}@media(prefers-reduced-motion:reduce){.atelier-orbit-spin,.atelier-orbit-reverse,.atelier-orbit-core{animation:none}}@media(max-width:700px){.atelier-dock{gap:3px 9px;font-size:10px}.atelier-cell.model{max-width:150px}.atelier-provider{display:none}}

.atelier button.atelier-cell{appearance:none;border:0;background:transparent;color:inherit;font:inherit;line-height:20px;padding:2px 4px;margin:-2px -4px;border-radius:5px;cursor:pointer;transition:background .12s ease}.atelier button.atelier-cell:hover,.atelier button.atelier-cell[aria-expanded=true]{background:var(--dsw-alias-bg-layer-2)}.atelier button.atelier-cell:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.atelier-metric-popover{position:fixed;inset:auto;margin:0;padding:0;width:360px;box-sizing:border-box;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;overflow:auto;font:13px/1.55 system-ui,sans-serif;pointer-events:auto;z-index:1000;box-shadow:0 6px 24px color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent)}.atelier-metric-popover[popover]:not(:popover-open):not([data-fallback]){display:none}.atelier-popover-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 16px 8px}.atelier-popover-head h3{margin:0;font-size:14px;font-weight:600}.atelier .atelier-popover-close{display:grid;place-items:center;width:26px;height:26px;padding:0;margin:0;flex:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:6px;cursor:pointer;font-size:20px}.atelier-popover-close:hover{background:var(--dsw-alias-bg-layer-2)}.atelier-popover-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.atelier-popover-body{padding:0 16px 16px}.atelier-popover-value{font-size:20px;font-weight:600;line-height:1.4;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.atelier-popover-summary{margin:7px 0 12px;color:var(--dsw-alias-label-secondary)}.atelier-popover-rows{margin:0;display:flex;flex-direction:column;gap:9px}.atelier-popover-row{display:grid;grid-template-columns:minmax(88px,.8fr) minmax(0,1.5fr);gap:14px;align-items:start}.atelier-popover-row dt{color:var(--dsw-alias-label-secondary)}.atelier-popover-row dd{margin:0;text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;white-space:pre-wrap}.atelier-popover-notes{margin:13px 0 0;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;color:var(--dsw-alias-label-secondary)}.atelier-popover-notes p{margin:6px 0 0}

.atelier-metric-popover{width:300px;background:#F8F9FA;background:light-dark(#F8F9FA,var(--dsw-alias-bg-layer-1));border-radius:8px;border-color:color-mix(in srgb,var(--dsw-alias-border-l1) 40%,transparent);font-family:inherit;font-size:12px;line-height:1.5;box-shadow:0 0 2px color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent),0 4px 16px color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent)}.atelier-metric-popover::backdrop{background:transparent}.atelier-popover-head{padding:10px 12px 8px;gap:10px}.atelier-popover-head h3{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}.atelier .atelier-popover-close{width:20px;height:20px;font-size:17px}.atelier-popover-body{padding:0 12px 10px}.atelier-popover-rows{gap:0}.atelier-popover-row{grid-template-columns:minmax(74px,.8fr) minmax(0,1.5fr);gap:12px;padding:4px 0;line-height:18px}.atelier-popover-row dd{font-weight:400}.atelier-popover-brief{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);margin:8px 0 0;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1)}.atelier-popover-more{margin-top:8px;font-size:11px}.atelier-popover-more>summary{cursor:pointer;color:var(--dsw-alias-label-secondary);width:fit-content;border-radius:3px}.atelier-popover-more>summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.atelier-popover-more .atelier-popover-notes{margin:6px 0 0;padding:0;border:0;line-height:1.6}.atelier-popover-more .atelier-popover-notes p{overflow-wrap:anywhere}

.atelier-page [hidden]{display:none!important}.atelier-page .atelier-list>button{width:100%;min-width:0;text-align:left}.atelier-grid{width:100%;min-width:0;grid-template-columns:minmax(210px,300px) minmax(0,1fr)}.atelier-page .atelier-code{min-width:0;max-width:100%;text-align:left;overflow:auto}@media(max-width:700px){.atelier-page{padding:18px 16px}.atelier-grid{grid-template-columns:minmax(0,1fr)}}

.atelier-setup{padding:14px 16px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);margin:0 0 18px}.atelier .atelier-setup h3{margin:0}.atelier-setup p{margin:8px 0}.atelier-setup .atelier-row{margin-top:12px}

.atelier-settings-navigation{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:8px;margin-top:16px}.atelier-settings-panel{padding:4px 0 16px}.atelier-settings-panel>h3:first-child{margin-top:8px}.atelier-settings-details{border-top:1px solid var(--dsw-alias-border-l1);padding:12px 0;margin-top:14px}.atelier-settings-details>summary{cursor:pointer;color:var(--dsw-alias-label-secondary)}.atelier-price-scroll{width:100%;max-width:100%;overflow:auto}.atelier-price-table{width:100%;border-collapse:collapse;min-width:780px;font-size:12px}.atelier-price-table th{font-weight:500;text-align:left;color:var(--dsw-alias-label-secondary);padding:8px 6px}.atelier-price-table td{padding:6px;border-bottom:1px solid var(--dsw-alias-border-l1);vertical-align:top}.atelier .atelier-price-table input{width:100%;min-width:68px;padding:6px 7px}.atelier-price-table td:first-child,.atelier-price-table td:nth-child(2){min-width:145px}.atelier-price-table td:nth-child(3){width:65px}.atelier-price-extra>td{padding-top:0}.atelier-price-extra summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:11px}.atelier-price-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;padding:12px 0}.atelier-price-options label{display:flex;flex-direction:column;gap:4px}.atelier-price-options label:has(input[type=checkbox]){flex-direction:row;align-items:center}.atelier .atelier-price-options input[type=checkbox]{width:auto;min-width:0}.atelier-price-tier{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:10px}
.atelier button.atelier-cell{position:relative}.atelier button.atelier-cell::after{content:attr(data-metric-tip);position:absolute;bottom:calc(100% + 8px);left:0;z-index:1100;display:none;width:max-content;max-width:min(280px,70vw);white-space:pre-line;overflow-wrap:anywhere;text-align:left;font:11px/1.5 system-ui,sans-serif;padding:7px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay);box-shadow:0 2px 10px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);pointer-events:none}.atelier button.atelier-cell.cost::after{left:auto;right:0}.atelier button.atelier-cell[data-metric-tip]:not([aria-expanded=true]):is(:hover,:focus-visible)::after{display:block}
.atelier-footer-container{position:relative;width:max-content;max-width:100%;min-width:0;flex:none}.atelier-footer-container .atelier-dock{display:flex!important;position:relative;width:max-content;min-width:0;flex-wrap:nowrap;gap:12px}.atelier-footer-container .atelier-dock>button.atelier-cell{position:relative!important;inset:auto!important;visibility:visible!important;display:inline-flex!important;width:auto!important;flex:0 0 auto!important}.atelier-footer-container .atelier-dock>button.atelier-cell::after{position:absolute}.atelier-footer-container[data-hide-model=true] .atelier-dock>button.model{position:absolute!important;visibility:hidden!important;pointer-events:none!important;top:0!important;left:0!important;width:max-content!important}.atelier-footer-container[data-hide-input=true] .atelier-dock>button.input{position:absolute!important;visibility:hidden!important;pointer-events:none!important;top:0!important;left:0!important;width:max-content!important}.atelier-footer-container[data-hide-cache=true] .atelier-dock>button.cache{position:absolute!important;visibility:hidden!important;pointer-events:none!important;top:0!important;left:0!important;width:max-content!important}.atelier-footer-container[data-hide-output=true] .atelier-dock>button.output{position:absolute!important;visibility:hidden!important;pointer-events:none!important;top:0!important;left:0!important;width:max-content!important}.atelier-footer-container[data-hide-cost=true] .atelier-dock>button.cost{position:absolute!important;visibility:hidden!important;pointer-events:none!important;top:0!important;left:0!important;width:max-content!important}.atelier-footer-container[data-hide-thought=true] .atelier-dock>button.thought{position:absolute!important;visibility:hidden!important;pointer-events:none!important;top:0!important;left:0!important;width:max-content!important}
.atelier-cache-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}.atelier-cache-grid dt{font-size:11px;color:var(--dsw-alias-label-secondary)}.atelier-cache-grid dd{margin:2px 0 0;font-variant-numeric:tabular-nums}.atelier-cache-grid~.atelier-list{font-size:11px;gap:4px}
`;
    const number = value => compactNumber(value);
    const seconds = ms => compactDuration(ms);
    function costLabel(cost,t) {
      const parts = Object.entries(cost?.totals ?? {}).map(([currency,amount])=>compactMoney(amount,currency));
      if (cost?.unknown) parts.push(t('unknown'));
      return parts.join(' + ') || t('unknown');
    }
    const setupCopy={zh:{sidebarRecentLabel:'24 小时内聊过（非未读）',sidebarTitle:'左侧会话列表',sidebarMarks:'24 小时内聊过的会话加点',sidebarSnap:'最近 1 小时的会话滚动到顶部时停靠',sidebarHelp:'按原生“最近更新”时间判断；近期点不是未读点，不替换运行或审批状态。仅最近 1 小时会话经过列表顶部时短暂停靠，并轻亮一次提示对应行；上下方向一致，继续滚动可离开。不重排、不置顶，不取消滚轮输入。系统开启减少动态效果时不吸附。',cacheObserved:'近期观测比例（保守）',catalogSkipped:'已有同型号跳过',catalogImportUser:'追加此组参考价到草稿',catalogUnits:'（输入／缓存读取／输出，每百万 tokens）',cachePanel:'缓存诊断',cacheAnalyze:'分析最近请求',cacheSummary:'已报告样本命中率',cacheFieldCoverage:'缓存字段覆盖',cacheSystem:'系统段变化',cacheTools:'工具定义变化',cacheOptions:'请求选项变化',cacheHistory:'历史非追加变化',cacheStableUnknown:'前缀稳定但未报告',cacheStableLow:'前缀稳定但低命中',cacheAdvice:'建议：固定模型与思考档位；工具按需加载但避免反复切换；稳定前缀前不要插入动态内容；摘要/压缩后允许缓存重新预热；若前缀稳定却波动，向渠道核对路由、TTL与缓存字段。不要发额外付费请求“刷命中”。',cacheLimit:'仅分析归一化请求，不是上游缓存键；相同消息数不等于可缓存token数。缺缓存字段不等于0命中。',catalog:'官方文档价格预设',catalogHelp:'固定文档快照，不是实时官网报价。只追加有证据的精确型号，不覆盖已有同型号规则。',catalogImport:'追加文档快照条目',catalogPending:'待核实：',catalogAdded:'已加入草稿，请保存；未核实型号不参与计价。',setup:'首次使用',setupIntro:'三步确认；设置对当前 profile 的所有会话生效。',setupPrivacy:'正文记录',setupPrivacyHelp:'默认关闭。开启会保存对话、代码和工具参数；脱敏不等于可安全公开。',setupPrompt:'提示词方案',setupPrices:'API 价格',setupPricesHelp:'未匹配价格时显示未知；不会按免费处理。可在下方计价表编辑。',setupNext:'下一步',setupBack:'上一步',setupDone:'保存并完成',setupLater:'稍后设置',setupReopen:'使用引导',setupSummary:'仅在最后确认时保存，不自动修改沙箱或权限。'},en:{sidebarRecentLabel:'Active within 24 hours (not unread)',sidebarTitle:'Sidebar sessions',sidebarMarks:'Mark sessions active within 24 hours',sidebarSnap:'Snap sessions active within one hour to the top when scrolling',sidebarHelp:'Uses the native last-updated timestamp. Recency is not unread state and does not replace activity/approval indicators. Only recent-hour sessions crossing the top edge of the list briefly stop and pulse once, in either direction. Continue scrolling to leave; no reordering, pinning or cancelled wheel input. Disabled under reduced motion.',cacheObserved:'Recent observed share',catalogSkipped:'existing selectors skipped',catalogImportUser:'Append this reference group to draft',catalogUnits:'(input / cache read / output per million tokens)',cachePanel:'Cache diagnostics',cacheAnalyze:'Analyze recent requests',cacheSummary:'Hit ratio (reported samples)',cacheFieldCoverage:'Cache-field coverage',cacheSystem:'System changes',cacheTools:'Tool schema changes',cacheOptions:'Option changes',cacheHistory:'Non-append history changes',cacheStableUnknown:'Stable prefix, cache unreported',cacheStableLow:'Stable prefix, low hit ratio',cacheAdvice:'Keep model and reasoning settings stable; load tools on demand without repeatedly toggling them; avoid dynamic content ahead of stable prefixes; allow warm-up after compaction. If stable requests fluctuate, verify routing, TTL and reporting with the provider. Do not send extra paid requests just to warm caches.',cacheLimit:'Normalized requests, not upstream cache keys. Message counts are not cached token counts. Missing fields are not zero hits.',catalog:'Official-document price presets',catalogHelp:'Fixed-document snapshots, not live website prices. Append evidenced exact models without replacing existing rules.',catalogImport:'Append documented entries',catalogPending:'Pending verification: ',catalogAdded:'Added to draft; save to apply. Unverified models are not priced.',setup:'Getting started',setupIntro:'Three steps. Settings affect every session in this profile.',setupPrivacy:'Body capture',setupPrivacyHelp:'Off by default. Enabling stores conversation, code and tool arguments; redaction does not make exports safe to share.',setupPrompt:'Prompt preset',setupPrices:'API pricing',setupPricesHelp:'Unmatched prices remain unknown, not free. Edit the price table below.',setupNext:'Next',setupBack:'Back',setupDone:'Save and finish',setupLater:'Later',setupReopen:'Setup guide',setupSummary:'Only the final confirmation saves. Sandbox and tool permissions do not change.'}};
    return {
      inject:['slots','locale','connection'],
      apply(ctx) {
        for (const [id,dict] of Object.entries(dicts)) ctx.effect(()=>ctx.locale.register(NS,id,{...dict,...metricCopy[id],...setupCopy[id]}));
        const translate = ctx.locale.bind(NS);
        const call = async (action,args={}) => {
          const result = await ctx.connection.rpc.call('/api','atelier',{...args,action});
          if (!result.ok) throw new Error(result.error?.message ?? 'Atelier RPC failed');
          return result.value;
        };
        let activity;let sidebarTime=Date.now();let sidebarDisplay={marks:true,snap:true};const sidebarListeners=new Set();const sidebarSubscribe=listener=>{sidebarListeners.add(listener);return()=>sidebarListeners.delete(listener);};
        const updateSidebar=display=>{const next={marks:display.sidebarRecentMarks!==false,snap:display.sidebarRecentSnap!==false};if(next.marks===sidebarDisplay.marks&&next.snap===sidebarDisplay.snap)return;sidebarDisplay=next;for(const listener of sidebarListeners)listener();};
        ctx.effect(()=>{
          let stopped=false;let pollTimer;let lastReport=0;
          activity=installChatActivity(ctx.locale,{onDiagnostic:value=>{
            if(stopped||Date.now()-lastReport<5000)return;lastReport=Date.now();
            call('client-report',{runtime:{...value,build:'atelier-1.8.0-dev.16'}}).catch(error=>console.error('[atelier] client diagnostic:',error));
          }});
          async function refreshDisplay(){
            try{const display=await call('display');if(!stopped){activity.configure(display);updateSidebar(display);}}catch(error){console.error('[atelier] display settings:',error);}
            if(!stopped)pollTimer=setTimeout(refreshDisplay,10000);
          }
          refreshDisplay();
          return()=>{stopped=true;clearTimeout(pollTimer);activity.dispose();};
        });
        function RecentSessionDot(props){
          const row=props.useSessions(snapshot=>snapshot.byId[props.sessionId]);const display=React.useSyncExternalStore(sidebarSubscribe,()=>sidebarDisplay);const time=React.useSyncExternalStore(sidebarSubscribe,()=>sidebarTime);
          if(!display.marks||!sessionRecency(row,time).recent)return null;
          return h('span',{className:'atelier-recent-dot',role:'img','aria-label':translate('sidebarRecentLabel'),title:translate('sidebarRecentLabel')});
        }
        function SidebarRecentMonitor(props){
          const summaries=props.useSessions(snapshot=>snapshot.byId);const options=React.useSyncExternalStore(sidebarSubscribe,()=>sidebarDisplay);const[now,setNow]=React.useState(Date.now);
          React.useEffect(()=>{const timer=setInterval(()=>{sidebarTime=Date.now();setNow(sidebarTime);for(const listener of sidebarListeners)listener();},30000);return()=>clearInterval(timer);},[]);
          const[stop,setStop]=React.useState(null);const hotRef=React.useRef(new Set());hotRef.current=new Set(options.snap?Object.values(summaries??{}).filter(row=>sessionRecency(row,now).hot).map(row=>row.id):[]);
          React.useEffect(()=>observeRecentStops(document,()=>hotRef.current,setStop),[]);
          const result=React.useMemo(()=>recentSessionStyles(Object.values(summaries??{}),now,options,stop),[summaries,now,options,stop]);
          React.useEffect(()=>{call('client-report',{runtime:{build:'atelier-1.8.0-dev.16',sidebar:{recent:result.recent,hot:result.hot,marks:options.marks,snap:options.snap,mode:result.mode}}}).catch(error=>console.error('[atelier] sidebar diagnostic:',error));},[result.recent,result.hot,options]);
          return h('style',{'data-atelier-sidebar':'recent-v1'},result.css);
        }
        function ActivityMonitor(props){
          const status=props.useSessionStatus(snapshot=>snapshot);
          React.useEffect(()=>{const ids=[];for(const [id,row] of status){ids.push(id);activity?.setRunning(id,row.running);}return()=>{for(const id of ids)activity?.setRunning(id,undefined);};},[status]);
          return null;
        }
        function useT() {
          React.useSyncExternalStore(fn=>ctx.locale.subscribe(fn),()=>ctx.locale.getSnapshot());
          return translate;
        }
        function useStatus(props) {
          const projection = props.useProjection('atelierStats', state => state);
          const running = props.useSession(s=>s?.running??false);
          const [value,setValue]=React.useState(null);
          const [error,setError]=React.useState('');
          const [now,setNow]=React.useState(Date.now());const[liveSpeed,setLiveSpeed]=React.useState(null);
          React.useEffect(()=>{
            let cancelled=false,timer;setLiveSpeed(null);if(!running)return;
            async function refreshSpeed(){try{const data=await call('live-speed',{sessionId:props.sessionId});if(!cancelled){setLiveSpeed({...data,receivedAt:Date.now()});setNow(Date.now());}}catch{/* Full status retains its own error reporting. */}if(!cancelled)timer=setTimeout(refreshSpeed,500);}
            refreshSpeed();return()=>{cancelled=true;clearTimeout(timer);};
          },[props.sessionId,running]);
          React.useEffect(()=>{
            let cancelled=false; let timer;
            async function refresh() {
              try {const data=await call('status',{sessionId:props.sessionId});if(!cancelled){setValue(data);setError('');}}
              catch(e){if(!cancelled)setError(String(e.message));}
              if(!cancelled)timer=setTimeout(refresh,running?1500:10000);
            }
            refresh();return()=>{cancelled=true;clearTimeout(timer);};
          },[props.sessionId,running,projection?.lastSeq]);
          React.useEffect(()=>{
            if(!running)return;
            const id=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(id);
          },[running]);
          return {value,error,stats:projection??value?.stats,running,now,liveSpeed};
        }
        function Glyph({kind}) {
          const paths={speed:'M4 17a9 9 0 1 1 16 0M12 13l5-5M7 17h10',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',thought:'M9 4a4 4 0 0 0-5 4 4 4 0 0 0-1 7 4 4 0 0 0 6 4m6-15a4 4 0 0 1 5 4 4 4 0 0 1 1 7 4 4 0 0 1-6 4M9 4v16m6-16v16M6 10h3m6 4h3',input:'M12 20V4m-5 5 5-5 5 5M5 20h14',output:'M12 4v16m-5-5 5 5 5-5M5 4h14',cache:'M19 8V5h-3M5 16v3h3M18 6a8 8 0 0 0-13 4m1 8a8 8 0 0 0 13-4',cost:'M20 7c0 2-4 3-8 3s-8-1-8-3 4-3 8-3 8 1 8 3Zm0 0v5c0 2-4 3-8 3s-8-1-8-3V7m16 5v5c0 2-4 3-8 3s-8-1-8-3v-5',model:'M8 3H5v5m14 0V3h-3M5 16v5h3m8 0h3v-5M8 8h8v8H8z'};
          return h('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:paths[kind]??paths.model}));
        }
        function ModelGlyph({model,running}) {
          if(modelFamily(model)!=='gpt')return h(Glyph,{kind:'model'});
          return h('svg',{viewBox:'0 0 24 24',className:running?'':'atelier-paused','aria-hidden':true,fill:'none'},
            h('circle',{cx:12,cy:12,r:2.3,fill:'currentColor',className:'atelier-orbit-core'}),
            h('ellipse',{cx:12,cy:12,rx:9,ry:4.5,stroke:'currentColor',strokeWidth:1,opacity:.45,transform:'rotate(-32 12 12)'}),
            h('ellipse',{cx:12,cy:12,rx:9,ry:4.5,stroke:'currentColor',strokeWidth:1,opacity:.45,transform:'rotate(44 12 12)'}),
            h('g',{className:'atelier-orbit-spin'},h('circle',{cx:19.7,cy:7.3,r:1.7,fill:'currentColor'})),
            h('g',{className:'atelier-orbit-reverse'},h('circle',{cx:5.5,cy:6.2,r:1.2,fill:'currentColor',opacity:.7})),
          );
        }
        function Metric({kind,label,value,full,onClick,expanded,controls,hidden}){return h('button',{type:'button',className:`atelier-cell ${kind}`,'data-metric-hidden':hidden?'true':undefined,'data-metric-tip':`${label}: ${value}`,'aria-label':`${label}: ${value}`,'aria-haspopup':'dialog','aria-expanded':!!expanded,'aria-controls':expanded?controls:undefined,onClick},h(Glyph,{kind}),h('span',{className:'atelier-value'},value));}
        function MetricPopover({detail,anchor,id,onClose,t}){
          const panel=React.useRef(null);const closeButton=React.useRef(null);const closeRef=React.useRef(onClose);closeRef.current=onClose;
          React.useLayoutEffect(()=>{
            const element=panel.current;if(!element||!anchor)return;
            let live=true;let native=false;let observer;
            const position=()=>{if(!live||!anchor.isConnected){if(live)closeRef.current(false);return;}const rect=anchor.getBoundingClientRect();const box=element.getBoundingClientRect();const place=popoverPosition(rect,box,{width:window.innerWidth,height:window.innerHeight});Object.assign(element.style,{left:`${place.left}px`,top:`${place.top}px`,maxWidth:`${place.maxWidth}px`,maxHeight:`${place.maxHeight}px`});};
            const outside=event=>{if(!element.contains(event.target)&&!anchor.contains(event.target))closeRef.current(false);};
            const escape=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeRef.current(true);}};
            const toggled=event=>{if(event.newState==='closed'&&live)closeRef.current(false);};
            const focusLeft=event=>{if(event.relatedTarget&&!element.contains(event.relatedTarget)&&!anchor.contains(event.relatedTarget))closeRef.current(false);};
            element.addEventListener('focusout',focusLeft);
            element.addEventListener('toggle',toggled);
            if(typeof element.showPopover==='function'){element.showPopover();native=true;}else{element.dataset.fallback='';element.style.display='block';}
            position();closeButton.current?.focus({preventScroll:true});
            window.addEventListener('resize',position);window.addEventListener('scroll',position,true);document.addEventListener('pointerdown',outside,true);element.addEventListener('keydown',escape);
            if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(position);observer.observe(element);}
            return()=>{live=false;observer?.disconnect();window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);document.removeEventListener('pointerdown',outside,true);element.removeEventListener('keydown',escape);element.removeEventListener('focusout',focusLeft);element.removeEventListener('toggle',toggled);if(native&&element.matches(':popover-open'))element.hidePopover();};
          },[anchor,detail.kind]);
          return h('div',{ref:panel,id,popover:'auto',className:'atelier-metric-popover',role:'dialog','aria-modal':false,'aria-labelledby':`${id}-title`,'aria-describedby':`${id}-summary`,'data-atelier-metric-detail':detail.kind},
            h('div',{className:'atelier-popover-head'},h('h3',{id:`${id}-title`},detail.title),h('button',{ref:closeButton,type:'button',className:'atelier-popover-close','aria-label':t('closeDetails'),onClick:()=>onClose(true)},'×')),
            h('div',{className:'atelier-popover-body'},
              h('dl',{className:'atelier-popover-rows'},detail.displayRows.map((row,index)=>h('div',{key:`${row.label}-${index}`,className:'atelier-popover-row'},h('dt',null,row.label),h('dd',null,row.value)))),
              h('p',{id:`${id}-summary`,className:'atelier-popover-brief'},detail.brief),
              h('details',{className:'atelier-popover-more'},h('summary',null,t('moreDetails')),h('div',{className:'atelier-popover-notes'},h('p',null,detail.summary),detail.moreRows.map((row,index)=>h('p',{key:`row-${index}`},h('span',null,`${row.label} · `),row.value)),detail.notes.map((note,index)=>h('p',{key:index},note)))),
            ),
          );
        }
        function Status(props) {
          const t=useT();const {value,error,stats,running,now,liveSpeed}=useStatus(props);
          const loadState=error?(value?'stale':'error'):value?'ready':'loading';
          const last=value&&Object.hasOwn(value,'lastCompleted')?value.lastCompleted:conversationRequest(value?.last,true)?value.last:null;
          const clockLive=liveSpeed?.live;
          const current=running?((Array.isArray(clockLive)&&clockLive.every(row=>Object.hasOwn(row,'firstChunkAt'))?clockLive:value?.live??[])
            .filter(row=>conversationRequest(row,false)).sort((a,b)=>b.startedAt-a.startedAt)[0]??null):null;
          const liveRecord=running?(liveSpeed?.live??value?.live??[]).filter(row=>conversationRequest(row,false)).sort((a,b)=>b.startedAt-a.startedAt)[0]:null;
          const liveRate=liveOutputThroughput(liveRecord,liveSpeed?liveSpeed.sampledAt+Math.max(0,now-liveSpeed.receivedAt):now);
          const speed=liveRate?{...liveRate,model:liveRecord.model,provider:liveRecord.provider}:liveRecord?null:value?.speed??null;
          const model=stats?.model||last?.model||t('unavailable');const provider=stats?.provider||last?.provider||'—';
          const timing=sessionTiming(stats??{},running,now);
          const elapsed=stats&&(stats.turns!==0||running)?timing.turnMs:null;
          const totalElapsed=elapsed===null?null:timing.totalMs;
          const thought=(current?.reasoningStartedAt!=null?current:null)??value?.thought??last;
          const reasoning=thought?.reasoningStartedAt!=null?(thought.reasoningEndedAt??thought.endedAt??(thought.state==='streaming'?now:NaN))-thought.reasoningStartedAt:null;
          const usage=Object.fromEntries(['inputTokens','outputTokens','cacheReadTokens'].map(key=>[key,reportedMetricUsage(stats,key)]));
          const full=n=>n==null?t(loadState==='loading'?'metricLoading':loadState==='error'?'metricReadFailed':last||stats?.attempts>0?'metricUnreported':'metricEmpty'):`${n.toLocaleString()} tokens`;
          const costs=value?.cost&&(Object.keys(value.cost.totals??{}).length||value.cost.unknown>0)?costLabel(value.cost,t):'—';
          const [opened,setOpened]=React.useState(null);const popoverId=React.useId();const openedRef=React.useRef(null);openedRef.current=opened;
          const closeDetails=React.useCallback((restoreFocus=false)=>{const current=openedRef.current;setOpened(null);if(restoreFocus&&current?.anchor?.isConnected)current.anchor.focus({preventScroll:true});},[]);
          const openDetails=kind=>event=>{const anchor=event.currentTarget;setOpened(current=>current?.kind===kind?null:{kind,anchor});};
          const detail=opened?metricDetail(opened.kind,{stats,last:opened.kind==='thought'?thought:last,current,speed,cost:value?.cost,cache:value?.cache,loadState,running,now},t):null;
          React.useEffect(()=>{setOpened(null);},[props.sessionId]);
          const clickable=kind=>({onClick:openDetails(kind),expanded:opened?.kind===kind,controls:popoverId});
          React.useEffect(()=>{
            call('client-report',{runtime:{build:'atelier-1.8.0-dev.16',footer:{mode:'metrics-only',iconCount:8,speed:speed?.label??'—',family:modelFamily(model),model,input:compactNumber(usage.inputTokens),output:compactNumber(usage.outputTokens),cache:compactNumber(usage.cacheReadTokens),elapsed:compactDuration(elapsed),cost:costs,animation:modelFamily(model)==='gpt'?'orbital':'model-icon',clickable:true,popoverKind:opened?.kind??'',popoverNative:typeof HTMLElement!=='undefined'&&typeof HTMLElement.prototype.showPopover==='function'}}}).catch(error=>console.error('[atelier] footer diagnostic:',error));
          },[model,usage.inputTokens,usage.outputTokens,usage.cacheReadTokens,running,costs,speed?.label,opened?.kind]);
          return h('div',{className:'atelier atelier-dock','data-atelier-footer':'metrics-only','data-model-family':modelFamily(model)},
            h('button',{type:'button',className:'atelier-cell model','data-metric-tip':`${t('model')}: ${model}`,'aria-label':`${t('model')}: ${model}, ${provider}`,'aria-haspopup':'dialog','aria-expanded':opened?.kind==='model','aria-controls':opened?.kind==='model'?popoverId:undefined,onClick:openDetails('model')},h(ModelGlyph,{model,running}),h('span',{className:'atelier-value'},model),h('span',{className:'atelier-provider'},provider)),
            h(Metric,{kind:'clock',...clickable('clock'),label:t('elapsed'),value:`${t('elapsed')} ${seconds(elapsed)} · ${t('totalElapsed')} ${seconds(totalElapsed)}`,full:`${t('elapsed')}: ${seconds(elapsed)}\n${t('totalElapsed')}: ${seconds(totalElapsed)}`}),
            h(Metric,{kind:'thought',...clickable('thought'),label:t('reasoning'),value:reasoning===null?'—':seconds(reasoning),full:reasoning===null?t('noReasoning'):`${t('reasoning')}: ${seconds(reasoning)}`}),
            h(Metric,{kind:'input',...clickable('input'),label:t('input'),value:number(usage.inputTokens),full:`${t('input')}: ${full(usage.inputTokens)}`}),
            h(Metric,{kind:'output',...clickable('output'),label:t('output'),value:number(usage.outputTokens),full:`${t('output')}: ${full(usage.outputTokens)}`}),
            h(Metric,{kind:'speed',...clickable('speed'),label:t('speed'),value:speed?.label??'—',full:`${t('speed')}: ${speed?.label??'—'}\n${t(speed?.reason==='interval-too-short'?'speedTooShort':speed?.estimated?'detailLiveSpeed':'detailSpeed')}`}),
            h(Metric,{kind:'cache',...clickable('cache'),label:t('cache'),value:number(usage.cacheReadTokens),full:`${t('cache')}: ${full(usage.cacheReadTokens)}`}),
            h(Metric,{kind:'cost',...clickable('cost'),label:t('cost'),value:`API ${costs}`,full:`${t('cost')}: ${costs}\n${t('briefCost')}${value?.cost?.unknown?`\n${t('detailUnknown')}: ${value.cost.unknown}`:''}`}),
            error&&h('span',{className:'atelier-error',role:'status',title:error},'!'),
            detail&&h(MetricPopover,{key:detail.kind,detail,anchor:opened.anchor,id:popoverId,onClose:closeDetails,t}),
          );
        }
        function CachePanel(props){
          const t=useT();const[data,setData]=React.useState(null);const[busy,setBusy]=React.useState(false);const[error,setError]=React.useState('');const sessionRef=React.useRef(props.sessionId);sessionRef.current=props.sessionId;
          React.useEffect(()=>{setData(null);setError('');setBusy(false);},[props.sessionId]);
          async function analyze(){const sessionId=props.sessionId;setBusy(true);setError('');try{const value=await call('cache',{sessionId});if(sessionRef.current===sessionId)setData(value);}catch(error){if(sessionRef.current===sessionId)setError(error.message);}finally{if(sessionRef.current===sessionId)setBusy(false);}}
          const percentage=value=>typeof value==='number'?`${(value*100).toFixed(1)}%`:'—';
          return h('details',{className:'atelier-note'},h('summary',null,t('cachePanel')),h('p',null,t('cacheLimit')),h('button',{type:'button',disabled:busy,onClick:analyze},t('cacheAnalyze')),error&&h('p',{role:'alert',className:'atelier-error'},error),data&&h(React.Fragment,null,h('dl',{className:'atelier-cache-grid'},[[t('cacheSummary'),percentage(data.recent.weightedRatio)],[t('cacheObserved'),percentage(data.recent.observedRatio)],[t('cacheFieldCoverage'),`${data.recent.reported}/${data.recent.total}`],[t('cacheSystem'),data.prefix.compared?data.prefix.systemChanges:'—'],[t('cacheTools'),data.prefix.compared?data.prefix.toolChanges:'—'],[t('cacheOptions'),data.prefix.compared?data.prefix.optionChanges:'—'],[t('cacheHistory'),data.prefix.compared?data.prefix.historyRewrites:'—'],[t('cacheStableLow'),data.prefix.compared?data.prefix.stableButLow:'—'],[t('cacheStableUnknown'),data.prefix.compared?data.prefix.stableUnreported:'—']].map(([label,value])=>h('div',{key:label},h('dt',null,label),h('dd',null,value)))),h('div',{className:'atelier-list'},data.recent.samples.slice(0,8).map(row=>h('div',{key:row.id},`${new Date(row.startedAt).toLocaleTimeString()} · ${row.model} · ${row.cacheReported?percentage(row.ratio):t('cacheMissing')}`))),h('p',null,t('cacheAdvice'))));
        }
        function LogView(props) {
          const t=useT();const [rows,setRows]=React.useState([]);const [total,setTotal]=React.useState(0);
          const [selected,setSelected]=React.useState(null);const [view,setView]=React.useState('text');
          const [detail,setDetail]=React.useState(null);const [error,setError]=React.useState('');
          const [busy,setBusy]=React.useState(false);
          const pageBusy=React.useRef(false);const current=React.useRef({});
          current.current={sessionId:props.sessionId,selected,view};
          async function load(offset=0) {
            const sessionId=props.sessionId;setBusy(true);
            try{const data=await call('logs',{sessionId,offset,limit:30});if(current.current.sessionId!==sessionId)return;setRows(previous=>offset?[...previous,...data.items]:data.items);setTotal(data.total);setError('');}
            catch(e){if(current.current.sessionId===sessionId)setError(e.message);}finally{if(current.current.sessionId===sessionId)setBusy(false);}
          }
          React.useEffect(()=>{setRows([]);setSelected(null);setDetail(null);load();},[props.sessionId]);
          React.useEffect(()=>{
            if(!selected)return;let cancelled=false;setDetail(null);setBusy(true);
            call('get',{sessionId:props.sessionId,id:selected,view}).then(data=>{if(!cancelled){setDetail(data);setError('');}}).catch(e=>{if(!cancelled)setError(e.message);}).finally(()=>{if(!cancelled)setBusy(false);});
            return()=>{cancelled=true;};
          },[props.sessionId,selected,view]);
          async function readMore() {
            if(pageBusy.current||!detail||detail.nextOffset===null)return;
            const identity=current.current;const offset=detail.nextOffset;pageBusy.current=true;setBusy(true);
            try{const next=await call('get',{sessionId:identity.sessionId,id:identity.selected,view:identity.view,offset});
              if(current.current.sessionId===identity.sessionId&&current.current.selected===identity.selected&&current.current.view===identity.view)
                setDetail(old=>old&&old.id===identity.selected&&old.view===identity.view&&old.nextOffset===offset?({...next,text:old.text+next.text}):old);
            }catch(e){if(current.current===identity)setError(e.message);}finally{pageBusy.current=false;setBusy(false);}
          }
          function download() {
            if(!detail)return;
            const blob=new Blob([detail.text],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);
            const anchor=document.createElement('a');anchor.href=url;anchor.download=`atelier-${selected}-${view}${detail.nextOffset!==null?'-partial':''}.${view==='json'?'json':view==='chunks'?'jsonl':'txt'}`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
          }
          return h('section',null,h(CachePanel,props),
            h('div',{className:'atelier-head'},h('h3',null,`${t('recorded')} · ${total}`),h('button',{onClick:()=>load(),disabled:busy},t('refresh'))),
            h('div',{className:'atelier-note'},t('layer')),
            error&&h('p',{role:'alert',className:'atelier-error'},error),
            rows.length===0?h('p',{className:'atelier-muted'},t('empty')):
            h('div',{className:'atelier-grid'},
              h('div',{className:'atelier-list'},rows.map(row=>h('button',{key:row.id,className:selected===row.id?'selected':'',onClick:()=>setSelected(row.id)},
                h('strong',null,row.model),h('div',{className:'atelier-muted'},`${new Date(row.startedAt).toLocaleTimeString()} · ${row.state}`),h('div',{className:'atelier-muted'},`${row.provider} · ${row.purpose}`),h('div',null,`${seconds((row.endedAt??Date.now())-row.startedAt)} · ${row.usage?t('actual'):t('estimate')}`))),rows.length<total&&h('button',{onClick:()=>load(rows.length),disabled:busy},t('more'))),
              h('div',null,selected?h(React.Fragment,null,
                h('div',{className:'atelier-tabs',role:'tablist'},['text','json','chunks','response'].map(key=>h('button',{key,role:'tab','aria-selected':view===key,onClick:()=>setView(key)},t(key)))),
                detail?.truncated&&h('p',{className:'atelier-error'},t('partial')),
                h('pre',{className:'atelier-code',tabIndex:0},detail?.text??'…'),
                detail&&h('div',{className:'atelier-row'},detail.nextOffset!==null&&h('button',{onClick:readMore,disabled:busy},t('readMore')),h('button',{onClick:download},t('download')),h('small',{className:'atelier-muted'},`${detail.text.length.toLocaleString()} / ${detail.totalChars.toLocaleString()}`)),
                h('p',{className:'atelier-muted'},t('pageLimit')),
              ):h('p',{className:'atelier-muted'},t('request'))),
            ),
          );
        }
        function Settings() {
          const t=useT();const [state,setState]=React.useState(null);const [phrases,setPhrases]=React.useState('');const [prices,setPrices]=React.useState('[]');const [error,setError]=React.useState('');const [message,setMessage]=React.useState('');const [busy,setBusy]=React.useState(false);
          const [presetId,setPresetId]=React.useState('custom');const [presetName,setPresetName]=React.useState('');
          const [setupStep,setSetupStep]=React.useState(null);const setupChecked=React.useRef(false);
          const [category,setCategory]=React.useState('appearance');const categoryId=React.useId();const [jsonDraft,setJsonDraft]=React.useState(null);const [jsonError,setJsonError]=React.useState('');
          const copy=t('model')==='模型'?{appearance:'外观',prompts:'提示词',logs:'日志',pricing:'API 计价',draft:'分类切换保留草稿，修改后统一保存。',reference:'预填参考价格',referenceHelp:'已预填人民币与美元两套参考价，选择后随全部设置保存并影响统计和底栏。来源包括官方文档快照及用户提供的参考价，不代表实际扣款；币种不自动换算。',custom:'自定义覆盖规则',customHelp:'仅需特殊价格时展开；这些规则覆盖同币种的预填参考价。原有规则不会被自动改写。',period:'DeepSeek 计价场景',peak:'高峰',offpeak:'非高峰',periodHelp:'手动场景，仅切换 DeepSeek 的峰谷价；不按当前时间或节假日自动切换。',bookMissing:'当前参考价表尚未加载，请刷新后重试。',advanced:'高级：JSON 导入／导出',jsonHelp:'JSON 与表格对应同一份规则。修改后须显式应用到草稿，校验失败不会覆盖表格。',apply:'应用 JSON 到草稿',discard:'放弃 JSON 修改',pending:'JSON 有未应用修改，请先应用或放弃再保存。',add:'添加规则',remove:'删除',provider:'渠道',model:'模型',currency:'币种',input:'输入',output:'输出',read:'缓存读取',write:'缓存写入',more:'更多规则选项',write12:'12h 缓存写入',strict:'缓存用量必须配置明确单价',label:'规则备注',source:'价格来源 URL',checked:'核验日期',tier:'长上下文档位',none:'未启用',empty:'尚无自定义覆盖规则，使用预填参考价即可。',units:'单价按每百万 tokens；缓存单价留空表示未配置，币种不自动换算。',applied:'JSON 已应用到表格草稿，尚未保存。'}:{appearance:'Appearance',prompts:'Prompts',logs:'Logs',pricing:'API pricing',draft:'Drafts stay when switching categories. Save all changes together.',reference:'Prefilled reference prices',referenceHelp:'CNY and USD reference tables are prefilled. Save the selected currency and scenario to update statistics and footer. Documentation snapshots and user references; not actual charges. No currency conversion.',custom:'Custom override rules',customHelp:'Expand only for special prices. These override prefilled references in the same currency. Existing rules are not silently rewritten.',period:'DeepSeek pricing scenario',peak:'Peak',offpeak:'Off-peak',periodHelp:'Manual DeepSeek peak/off-peak scenario only; no clock or holiday automation.',bookMissing:'Reference table has not loaded. Refresh and try again.',advanced:'Advanced: JSON import / export',jsonHelp:'JSON and the table use the same rule set. Apply edits explicitly; invalid JSON does not replace the table.',apply:'Apply JSON to draft',discard:'Discard JSON edits',pending:'JSON has unapplied edits. Apply or discard before saving.',add:'Add rule',remove:'Delete',provider:'Provider',model:'Model',currency:'Currency',input:'Input',output:'Output',read:'Cache read',write:'Cache write',more:'More rule options',write12:'12h cache write',strict:'Require explicit cache rates',label:'Rule label',source:'Price source URL',checked:'Checked date',tier:'Long-context tier',none:'Disabled',empty:'No custom overrides. Prefilled reference prices are used.',units:'Prices per million tokens. Blank cache rates are unconfigured; no currency conversion.',applied:'JSON applied to the table draft, not saved yet.'};
          const priceRows=JSON.parse(prices);const jsonPending=jsonDraft!==null;
          const [audit,setAudit]=React.useState(null),[refreshAudit,setRefreshAudit]=React.useState(0);
          const customPanel=React.useRef(null),focusRow=React.useRef(null);
          const [focusSeq,moveFocus]=React.useState(0),[confirmReload,setConfirmReload]=React.useState(false);
          const dirtyPrices=!!state&&JSON.stringify(priceRows)!==JSON.stringify(state.settings.prices);
          const say=(zh,en)=>t('model')==='模型'?zh:en;
          const selectedCurrency=state?.settings.priceCurrency??'USD';const selectedPeriod=state?.settings.pricePeriod??'peak';const peakRows=state?.priceBook?.peak?.[selectedCurrency];const referenceRows=peakRows?.flatMap(row=>{const off=state?.priceBook?.offpeak?.[selectedCurrency]?.find(other=>other.model===row.model);return off&&row.model.startsWith('deepseek')?[{...row,scenario:'peak'},{...off,scenario:'offpeak'}]:[row];});
          const showPrice=value=>typeof value==='number'&&Number.isFinite(value)?value.toLocaleString(undefined,{maximumFractionDigits:6}):'—';
          React.useEffect(()=>{
            if(!state||category!=='pricing')return;
            let active=true;setAudit(null);
            call('price-audit',{currency:selectedCurrency}).then(result=>{
              if(active)setAudit(result.currency===selectedCurrency&&result.revision===state.revision?result:{stale:true});
            }).catch(()=>{if(active)setAudit({failedRead:true});});
            return()=>{active=false;};
          },[category,selectedCurrency,state?.revision,refreshAudit]);
          React.useEffect(()=>{
            if(focusRow.current===null||!customPanel.current)return;
            const {index,field}=focusRow.current;focusRow.current=null;customPanel.current.open=true;
            const row=customPanel.current.querySelector(`[data-price-index="${index}"]`);
            const options=row?.nextElementSibling?.querySelector('details');
            const tier=field.startsWith('longContext');if(tier&&options)options.open=true;
            const cell=(tier?options:row)?.querySelector(`[data-rate="${field}"]`)??row?.querySelector('input[type=number]');
            cell?.focus();cell?.scrollIntoView({block:'nearest'});
          },[focusSeq]);
          function editGap(item){
            if(busy||jsonPending)return;
            const result=stagePriceGap(priceRows,item,selectedCurrency);
            if(!result){setError(say('已达 100 条上限，请先整理自定义规则。','Limit of 100 rules reached.'));return;}
            if(result.rows!==priceRows&&dirtyPrices)return;
            focusRow.current={index:result.index,field:item.gaps?.[0]??(item.tierHidden?'longContext':'input')};
            if(result.rows!==priceRows)editPrices(result.rows);
            moveFocus(n=>n+1);
            setMessage(say('已定位到自定义草稿。核对单价后保存才会生效。','Review the custom draft and save to apply.'));
          }
          function coverage(){
            const ready=audit?.currency===selectedCurrency&&audit.revision===state.revision&&Array.isArray(audit.rows);
            const issues=ready?audit.rows.filter(r=>r.status!=='priced').sort((a,b)=>Number(b.status==='missing')-Number(a.status==='missing')):[];
            return h('section',{className:'atelier-note','data-atelier-price-audit':''},
              h('div',{className:'atelier-head'},h('strong',null,say('已注册模型 · 价格检查','Registered models · Price check')+' · '+selectedCurrency),
                h('button',{type:'button',disabled:busy,onClick:()=>setRefreshAudit(n=>n+1)},say('重新检查','Check again'))),
              h('p',{role:'status'},ready?say(`共 ${audit.rows.length} 个渠道 / 模型组合 · 缺价 ${audit.missing} · 费率不全 ${audit.partial}`,`${audit.rows.length} routes · ${audit.missing} missing · ${audit.partial} partial`):audit?.stale?say('设置已变更，请保留草稿后重新载入。','Settings changed. Preserve your draft before reloading.'):audit?.failedRead?say('模型目录读取失败，请重新检查。','Catalog unavailable. Retry the check.'):say('正在核对…','Checking…')),
              ready&&h('p',{className:'atelier-muted'},say('按已保存规则检查，未保存的修改不计入。只读目录，不试调模型。','Uses saved rules, not draft edits. No model calls.')),
              (dirtyPrices||jsonPending)&&h('p',{role:'status'},say('请先保存当前单价修改，再补下一项；已有草稿仍可定位。','Save your edits before adding another rate. Existing drafts remain accessible.')),
              ready&&(audit.failed.length||audit.skipped)?h('p',{role:'alert'},say('未完整检查：','Incomplete check: ')+audit.failed.join(', ')+say(` · 跳过 ${audit.skipped} 项`,` · ${audit.skipped} skipped`)):null,
              issues.length>0&&h('div',{style:{maxHeight:'18rem',overflow:'auto'}},issues.map(item=>{
                const missing=item.status==='missing';
                const gaps=(item.gaps??[]).map(field=>(field.startsWith('longContext.')?copy.tier+' ':'')+copy[priceFieldNames[field.split('.').at(-1)]]);
                if(item.tierHidden)gaps.push(say('自定义价未分长短档','Custom rate lacks long tier'));
                const reason=missing?say('未配置单价','No price'):say('缺少：','Missing: ')+gaps.join(' / ');
                const key=JSON.stringify([item.provider,item.model]);
                const exists=priceRows.some(r=>r.currency===selectedCurrency&&r.provider===item.provider&&r.model===item.model);
                const label=exists?say('定位草稿','Find draft'):say('补价','Add rate');
                return h('div',{className:'atelier-row',key,style:{paddingBlock:'6px',flexWrap:'wrap'}},
                  h('div',{style:{flex:'1 1 14rem',overflowWrap:'anywhere'}},h('strong',null,item.model),h('div',{className:'atelier-muted'},item.provider+' · '+reason)),
                  h('button',{type:'button',disabled:busy||jsonPending||(!exists&&dirtyPrices),onClick:()=>editGap(item),'aria-label':`${label} · ${item.provider} / ${item.model}`},label));
              })));
          }
          const referenceTable=()=>Array.isArray(referenceRows)?h('div',{className:'atelier-price-scroll atelier-price-book','data-price-currency':selectedCurrency,'data-price-period':selectedPeriod},h('table',{className:'atelier-price-table'},h('thead',null,h('tr',null,[copy.model,copy.currency,copy.input,copy.read,copy.output].map((label,index)=>h('th',{key:index,scope:'col'},label)))),h('tbody',null,referenceRows.map((row,index)=>h('tr',{key:`${row.model}-${index}`},h('td',null,row.model,row.scenario?` · ${copy[row.scenario]}${selectedPeriod===row.scenario?' ✓':''}`:''),h('td',null,row.currency??selectedCurrency),...['input','cacheRead','output'].map(key=>h('td',{key},showPrice(row[key])))))))):h('p',{role:'status',className:'atelier-muted'},copy.bookMissing);
          function editPrices(rows){setPrices(JSON.stringify(rows,null,2));setError('');setMessage('');setConfirmReload(false);}
          function applyJson(){try{editPrices(parsePriceDraft(jsonDraft??prices));setJsonDraft(null);setJsonError('');setMessage(copy.applied);}catch(error){setJsonError(error.message);}}
          const panel=(key,...children)=>h('section',{key,id:`${categoryId}-${key}-panel`,role:'tabpanel','aria-labelledby':`${categoryId}-${key}-tab`,hidden:category!==key,className:'atelier-settings-panel'},...children);
          const priceFieldNames={provider:'provider',model:'model',currency:'currency',input:'input',output:'output',cacheRead:'read',cacheWrite:'write',cacheWrite12h:'write12'};
          const patchPrice=(index,key,value)=>editPrices(patchPriceRule(priceRows,index,key,value));
          const rateField=(row,index,key,tier=false)=>h('input',{'data-rate':tier?'longContext.'+key:key,type:'number',min:0,max:1000000,step:'any',disabled:busy||jsonPending,value:(tier?row.longContext:row)?.[key]??'','aria-label':`${copy[priceFieldNames[key]]} · ${row.model||index+1}${tier?' · '+copy.tier:''}`,onChange:event=>{const raw=event.target.value;const value=raw===''?(['input','output'].includes(key)?'':undefined):Number(raw);if(tier){const next={...row.longContext};if(value===undefined)delete next[key];else next[key]=value;patchPrice(index,'longContext',next);}else patchPrice(index,key,value);}});
          const priceTable=()=>h(React.Fragment,null,priceRows.length?h('div',{className:'atelier-price-scroll'},h('table',{className:'atelier-price-table'},h('thead',null,h('tr',null,[copy.provider,copy.model,copy.currency,copy.input,copy.output,copy.read,copy.write,''].map((label,index)=>h('th',{key:index,scope:'col'},label)))),h('tbody',null,priceRows.map((row,index)=>h(React.Fragment,{key:index},h('tr',{'data-price-index':index},
            ...['provider','model','currency'].map(key=>h('td',{key},h('input',{type:'text',maxLength:key==='currency'?3:key==='provider'?200:300,disabled:busy||jsonPending,value:row[key]??'','aria-label':`${copy[key]} ${index+1}`,onChange:event=>patchPrice(index,key,key==='currency'?event.target.value.toUpperCase():event.target.value)}))),
            ...['input','output','cacheRead','cacheWrite'].map(key=>h('td',{key},rateField(row,index,key))),h('td',null,h('button',{type:'button',disabled:busy||jsonPending,'aria-label':`${copy.remove} ${row.model||index+1}`,onClick:()=>editPrices(priceRows.filter((_,at)=>at!==index))},copy.remove))),
            h('tr',{className:'atelier-price-extra'},h('td',{colSpan:8},h('details',null,h('summary',null,`${copy.more}${row.longContext?' · '+copy.tier:''}${row.label?' · '+row.label:''}`),h('div',{className:'atelier-price-options'},
              h('label',null,h('input',{type:'checkbox',disabled:busy||jsonPending,checked:row.requireCacheRates===true,onChange:event=>patchPrice(index,'requireCacheRates',event.target.checked)}),copy.strict),h('label',null,copy.write12,rateField(row,index,'cacheWrite12h')),
              ...[['label','label',300],['source','source',2048],['checkedAt','checked',300]].map(([key,label,maxLength])=>h('label',{key},copy[label],h('input',{type:'text',maxLength,disabled:busy||jsonPending,value:row[key]??'',onChange:event=>patchPrice(index,key,event.target.value||undefined)}))),
              h('label',null,copy.tier,h('select',{'data-rate':'longContext',disabled:busy||jsonPending,value:row.longContext?.threshold??'',onChange:event=>patchPrice(index,'longContext',event.target.value?{...row.longContext,threshold:Number(event.target.value),input:row.longContext?.input??row.input??0,output:row.longContext?.output??row.output??0}:undefined)},h('option',{value:''},copy.none),[100000,272000].map(value=>h('option',{key:value,value},`> ${value.toLocaleString()} tokens`)))),
              row.longContext&&h('div',{className:'atelier-price-tier'},['input','output','cacheRead','cacheWrite','cacheWrite12h'].map(key=>h('label',{key},copy[priceFieldNames[key]],rateField(row,index,key,true))))
            ))))
          ))))):h('p',{className:'atelier-muted'},copy.empty),h('div',{className:'atelier-row'},h('button',{type:'button',disabled:busy||jsonPending||priceRows.length>=100,onClick:()=>editPrices([...priceRows,{provider:'',model:'',currency:state.settings.priceCurrency??'USD',input:0,output:0}])},copy.add),h('small',{className:'atelier-muted'},`${priceRows.length}/100 · ${copy.units}`)));
          const promptKeys=['identityEnabled','identityText','extraPrompt','hideClientIdentity'];
          const matchingPreset=(settings,library)=>(library??[]).find(row=>promptKeys.every(key=>key==='identityText'&&!row.identityEnabled&&!settings.identityEnabled||row[key]===settings[key]))?.id??'custom';
          async function load(){try{const value=await call('settings');setState(value);setPresetId(value.selectedPrompt??matchingPreset(value.settings,value.promptLibrary));setPhrases(value.settings.phrases.join('\n'));setPrices(JSON.stringify(value.settings.prices,null,2));setJsonDraft(null);setJsonError('');if(!setupChecked.current){setupChecked.current=true;if(!value.settings.onboardingCompleted)setSetupStep(0);}setError('');}catch(e){setError(e.message);}}
          React.useEffect(()=>{load();},[]);
          const patch=(key,value)=>{setState(old=>({...old,settings:{...old.settings,[key]:value}}));if(promptKeys.includes(key))setPresetId('custom');};
          function choosePreset(id){const row=state.promptLibrary?.find(item=>item.id===id);setPresetId(id);if(row)setState(old=>({...old,settings:{...old.settings,...Object.fromEntries(promptKeys.map(key=>[key,row[key]]))}}));}
          function storePreset(){
            if(!presetName.trim()){setError(t('nameRequired'));return;}
            const row={id:`user-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,name:presetName.trim(),description:'',...Object.fromEntries(promptKeys.map(key=>[key,state.settings[key]]))};
            setState(old=>({...old,settings:{...old.settings,promptLibrary:[...(old.settings.promptLibrary??[]),row]},promptLibrary:[...(old.promptLibrary??[]),{...row,builtin:false}]}));setPresetId(row.id);setPresetName('');setError('');setMessage(t('presetStored'));
          }
          function deletePreset(){if(!state.promptLibrary?.some(row=>row.id===presetId&&!row.builtin))return;setState(old=>({...old,settings:{...old.settings,promptLibrary:old.settings.promptLibrary.filter(row=>row.id!==presetId)},promptLibrary:old.promptLibrary.filter(row=>row.id!==presetId)}));setPresetId('custom');setMessage(t('presetDeleted'));}
          async function save(event){event.preventDefault();if(jsonPending){setCategory('pricing');setError(copy.pending);return;}setBusy(true);setMessage('');try{const value=await call('save',{revision:state.revision,settings:{...state.settings,phrases:phrases.split('\n').map(v=>v.trim()).filter(Boolean),prices:parsePriceDraft(prices)}});setState(previous=>({...previous,...value}));setPrices(JSON.stringify(value.settings.prices,null,2));setConfirmReload(false);setPresetId(value.selectedPrompt??'custom');setMessage(t('saved'));setError('');}catch(e){setError(e.message);}finally{setBusy(false);}}

          async function finishSetup(){if(jsonPending){setCategory('pricing');setError(copy.pending);return;}setBusy(true);try{const value=await call('save',{revision:state.revision,settings:{...state.settings,onboardingCompleted:true,phrases:phrases.split('\n').map(value=>value.trim()).filter(Boolean),prices:parsePriceDraft(prices)}});setState(previous=>({...previous,...value}));setSetupStep(null);setMessage(t('saved'));setError('');}catch(error){setError(error.message);}finally{setBusy(false);}}
          const field=(key,label,rows=3)=>h('div',{key},h('label',{htmlFor:`atelier-${key}`},t(label)),h('textarea',{id:`atelier-${key}`,value:state.settings[key],rows,onChange:e=>patch(key,e.target.value)}));
          const toggle=(key,label)=>h('label',{key,className:'atelier-switch'},h('input',{type:'checkbox',checked:state.settings[key],onChange:e=>patch(key,e.target.checked)}),t(label));
          return h('form',{className:'atelier-form',onSubmit:save},error&&h('p',{role:'alert',className:'atelier-error'},error),message&&h('p',{role:'status',className:'atelier-success'},message),state&&h(React.Fragment,null,
            setupStep!==null?h('section',{className:'atelier-setup','aria-label':t('setup')},h('div',{className:'atelier-head'},h('h3',null,`${t('setup')} · ${setupStep+1}/3`),h('button',{type:'button',onClick:()=>setSetupStep(null)},t('setupLater'))),h('p',{className:'atelier-muted'},t('setupIntro')),
              setupStep===0?h(React.Fragment,null,h('strong',null,t('setupPrivacy')),toggle('captureEnabled','capture'),h('p',{className:'atelier-muted'},t('setupPrivacyHelp'))):setupStep===1?h(React.Fragment,null,h('label',null,t('setupPrompt')),h('select',{value:presetId,onChange:event=>choosePreset(event.target.value)},h('option',{value:'custom'},t('customPrompt')),(state.promptLibrary??[]).map(row=>h('option',{key:row.id,value:row.id},row.name)))):h(React.Fragment,null,h('strong',null,t('setupPrices')),h('p',{className:'atelier-muted'},`${priceRows.length} · ${t('setupPricesHelp')}`),h('p',{className:'atelier-muted'},t('setupSummary'))),
              h('div',{className:'atelier-row'},setupStep>0&&h('button',{type:'button',onClick:()=>setSetupStep(step=>step-1)},t('setupBack')),h('button',{type:'button',disabled:busy,onClick:()=>setupStep<2?setSetupStep(step=>step+1):finishSetup()},t(setupStep<2?'setupNext':'setupDone')))):
              h('button',{type:'button',onClick:()=>setSetupStep(0)},t('setupReopen')),
            h('p',{className:'atelier-muted atelier-settings-scope'},t('scopeHelp')),
            h('div',{className:'atelier-settings-navigation',role:'tablist','aria-label':t('settings')},['appearance','prompts','logs','pricing'].map(key=>h('button',{key,id:`${categoryId}-${key}-tab`,type:'button',role:'tab','aria-selected':category===key,'aria-controls':`${categoryId}-${key}-panel`,onClick:()=>setCategory(key)},copy[key]))),h('p',{className:'atelier-muted'},copy.draft),
            panel('prompts',h('h3',null,t('library')),h('p',{className:'atelier-muted'},t('libraryHelp')),
            h('label',{htmlFor:'atelier-prompt-library'},t('library')),h('select',{id:'atelier-prompt-library',value:presetId,onChange:e=>choosePreset(e.target.value)},h('option',{value:'custom'},t('customPrompt')),(state.promptLibrary??[]).map(row=>h('option',{key:row.id,value:row.id},row.name))),
            h('p',{className:'atelier-muted'},state.promptLibrary?.find(row=>row.id===presetId)?.description),
            h('label',{htmlFor:'atelier-preset-name'},t('presetName')),h('input',{id:'atelier-preset-name',type:'text',maxLength:100,value:presetName,onChange:e=>setPresetName(e.target.value)}),
            h('div',{className:'atelier-row'},h('button',{type:'button',onClick:storePreset},t('storePreset')),h('button',{type:'button',onClick:deletePreset,disabled:!state.promptLibrary?.some(row=>row.id===presetId&&!row.builtin)},t('deletePreset'))),
            toggle('hideClientIdentity','reduceIdentity'),h('p',{className:'atelier-muted'},t('reduceHelp')),
            toggle('identityEnabled','identity'),h('p',{className:'atelier-muted'},t('identityHelp')),field('identityText','identityText'),field('extraPrompt','extra',5)),
            panel('appearance',h('h3',null,t('sidebarTitle')),toggle('sidebarRecentMarks','sidebarMarks'),toggle('sidebarRecentSnap','sidebarSnap'),h('p',{className:'atelier-muted'},t('sidebarHelp')),
            toggle('chatDynamicLabels','chatDynamic'),h('p',{className:'atelier-muted'},t('chatDynamicHelp')),h('div',{className:'atelier-row'},h('label',null,t('rotation'),h('input',{type:'number',min:1,max:60,value:state.settings.rotationSeconds,onChange:event=>patch('rotationSeconds',Number(event.target.value))}))),h('details',{className:'atelier-settings-details'},h('summary',null,t('phrases')),h('label',{htmlFor:'atelier-phrases'},t('phrases')),h('textarea',{id:'atelier-phrases',value:phrases,rows:5,onChange:e=>setPhrases(e.target.value)}))),
            panel('logs',h('h3',null,t('logs')),toggle('captureEnabled','capture'),h('p',{className:'atelier-muted'},t('privacy')),
            h('div',{className:'atelier-row'},[['retentionDays','retention',1,365],['maxLogMB','quota',1,4096]].map(([key,label,min,max])=>h('div',{key},h('label',{htmlFor:`atelier-${key}`},t(label)),h('input',{id:`atelier-${key}`,type:'number',min,max,value:state.settings[key],onChange:e=>patch(key,Number(e.target.value))}))))),
            panel('pricing',h('h3',null,copy.pricing),h('div',{className:'atelier-row atelier-price-selection'},h('label',null,copy.currency,h('select',{'aria-label':copy.currency,value:selectedCurrency,disabled:busy,onChange:event=>patch('priceCurrency',event.target.value)},h('option',{value:'USD'},'USD · $'),h('option',{value:'CNY'},'CNY · ¥')))),h('p',{className:'atelier-muted'},copy.referenceHelp),h('p',{className:'atelier-muted'},`${t('model')==='模型'?'DeepSeek 高峰／非高峰同时列出；当前估算使用：':'Both DeepSeek rates are listed; estimate uses: '}${copy[selectedPeriod]}。`),coverage(),h('h3',null,copy.reference),referenceTable(),h('p',{className:'atelier-muted'},copy.units),
              h('details',{ref:customPanel,className:'atelier-settings-details atelier-price-custom'},h('summary',null,`${copy.custom} · ${priceRows.length}`),h('p',{className:'atelier-muted'},copy.customHelp),h('p',{className:'atelier-muted'},t('priceHelp')),jsonPending&&h('p',{role:'status',className:'atelier-error'},copy.pending),priceTable(),h('details',{className:'atelier-settings-details atelier-price-json'},h('summary',null,copy.advanced),h('p',{className:'atelier-muted'},copy.jsonHelp),h('label',{htmlFor:'atelier-prices'},copy.advanced),h('textarea',{id:'atelier-prices',className:'code',value:jsonDraft??prices,rows:12,disabled:busy,onChange:event=>{setJsonDraft(event.target.value);setJsonError('');}}),jsonError&&h('p',{role:'alert',className:'atelier-error'},jsonError),h('div',{className:'atelier-row'},h('button',{type:'button',disabled:busy||!jsonPending,onClick:applyJson},copy.apply),h('button',{type:'button',disabled:busy||!jsonPending,onClick:()=>{setJsonDraft(null);setJsonError('');}},copy.discard))))),
            error&&h('p',{className:'atelier-error'},error),
            h('div',{className:'atelier-row'},h('button',{type:'submit',disabled:busy||jsonPending},t(busy?'saving':'save')),h('button',{type:'button',onClick:()=>setConfirmReload(true),disabled:busy},t('refresh'))),
            confirmReload&&h('div',{className:'atelier-row'},say('重新载入会丢弃所有未保存的设置。','Reloading discards all unsaved settings.'),
              h('button',{type:'button',disabled:busy,onClick:()=>setConfirmReload(false)},say('保留草稿','Keep draft')),
              h('button',{type:'button',disabled:busy,onClick:async()=>{setBusy(true);setConfirmReload(false);setMessage('');try{await load();setRefreshAudit(n=>n+1);}finally{setBusy(false);}}},say('丢弃并载入','Discard and reload'))),
          ),!state&&error&&h('button',{type:'button',onClick:load},t('refresh')));
        }
        const pageTabs=new Map();
        function Page(props) {
          const t=useT();const tabKey=props.sessionId??'default';const tabsId=React.useId();const [tab,setTab]=React.useState(()=>pageTabs.get(tabKey)??'logs');
          const chooseTab=key=>{pageTabs.delete(tabKey);pageTabs.set(tabKey,key);if(pageTabs.size>100)pageTabs.delete(pageTabs.keys().next().value);setTab(key);};
          return h('div',{className:'atelier atelier-page'},h('div',{className:'atelier-head'},h('h2',null,t('title')),h('span',{className:'atelier-muted'},t('local'))),
            h('div',{className:'atelier-note'},t('privacy')),
            h('div',{className:'atelier-tabs',role:'tablist'},['logs','settings'].map(key=>h('button',{key,id:`${tabsId}-${key}-tab`,type:'button',role:'tab','aria-controls':`${tabsId}-${key}-panel`,'aria-selected':tab===key,onClick:()=>chooseTab(key)},t(key)))),
            h('div',{id:`${tabsId}-logs-panel`,'aria-labelledby':`${tabsId}-logs-tab`,hidden:tab!=='logs',role:'tabpanel'},h(LogView,props)),h('div',{id:`${tabsId}-settings-panel`,'aria-labelledby':`${tabsId}-settings-tab`,hidden:tab!=='settings',role:'tabpanel'},h(Settings)),
          );
        }
        function Dock(props){
          const ref=React.useRef(null);const[hidden,setHidden]=React.useState([]);
          React.useLayoutEffect(()=>{
            const node=ref.current;const dock=node?.closest('[data-composer-dock]');const card=dock?.parentElement?.querySelector('[data-composer-card]');if(!dock||!card)return;let frame,disposed=false;
            const update=()=>{if(disposed)return;const row=node.querySelector('.atelier-dock');if(!row)return;const priority=['clock','speed','thought','cost','output','cache','input','model'];const cells=Array.from(row.children).filter(cell=>cell.matches('button.atelier-cell'));
              let owner=node;while(owner.parentElement&&owner.parentElement!==dock)owner=owner.parentElement;
              const siblings=Array.from(dock.children).filter(child=>child!==owner);const nativeWidth=siblings.reduce((sum,child)=>sum+child.getBoundingClientRect().width,0);const outerGap=parseFloat(getComputedStyle(dock).columnGap)||12;const gap=parseFloat(getComputedStyle(row).columnGap)||12;const available=Math.max(0,card.clientWidth-nativeWidth-outerGap*siblings.length-16);let used=0;const next=[];
              for(const kind of priority){const cell=cells.find(cell=>cell.classList.contains(kind));if(!cell)continue;const style=getComputedStyle(cell);const needed=cell.getBoundingClientRect().width+(parseFloat(style.marginLeft)||0)+(parseFloat(style.marginRight)||0)+(used?gap:0);if(used+needed<=available||kind==='clock'||kind==='speed')used+=needed;else next.push(kind);}
              setHidden(old=>old.join(',')===next.join(',')?old:next);
            };
            const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(update);};const resize=new ResizeObserver(schedule);resize.observe(card);resize.observe(dock);const mutation=new MutationObserver(schedule);mutation.observe(node,{childList:true,characterData:true,subtree:true});document.fonts?.ready.then(schedule);schedule();return()=>{disposed=true;resize.disconnect();mutation.disconnect();cancelAnimationFrame(frame);};
          },[]);
          return h('div',{ref,className:'atelier-footer-container',...Object.fromEntries(['model','input','cache','output','cost','thought'].map(kind=>['data-hide-'+kind,hidden.includes(kind)?'true':undefined]))},h('style',null,css),h(Status,{...props,key:props.sessionId}));
        }
        function View(props){return h(React.Fragment,null,h('style',null,css+'\n[data-conversation-content]:has([data-atelier-view="workbench"]) > [data-width-handle]{display:none!important;pointer-events:none!important}'),h('div',{'data-atelier-view':'workbench',style:{display:'contents'}},h(Page,props)));}
        ctx.slots.inject('sidebar.session.row.leading',()=>ctx.slots.register({name:'sidebar.session.row.leading',id:'atelier-recent-dot',order:20},RecentSessionDot));
        ctx.slots.inject('shell.overlay',()=>ctx.slots.register({name:'shell.overlay',id:'atelier-recent-session-monitor',order:91},SidebarRecentMonitor));
        ctx.slots.inject('shell.overlay',()=>ctx.slots.register({name:'shell.overlay',id:'atelier-activity-monitor',order:90},ActivityMonitor));
        ctx.slots.inject('conversation.composer.dock',()=>[
          ctx.slots.register({name:'conversation.composer.dock',id:'activity',order:0,priority:-10},Dock),
        ]);
        ctx.slots.inject('conversation.view',()=>ctx.slots.register({name:'conversation.view',id:'atelier',order:35,label:()=>translate('title')},View));
        function GlobalSettings(){return h('div',{className:'atelier atelier-page'},h('style',null,css),h('h2',null,translate('settings')),h(Settings));}
        installModelSettings(ctx,React,call);
        installReasoningAppearance(ctx,React);
         ctx.inject(['modelDirectories','sessions'],scope=>installNativeEffort(scope,React));
        installIntegrationHub(ctx,React);
        installReplyDraft(ctx,React,call);
        ctx.slots.inject('settings.section',()=>ctx.slots.register({name:'settings.section',id:'atelier-global',order:25,label:()=>translate('title')},GlobalSettings));
      },
    };
  },
});
