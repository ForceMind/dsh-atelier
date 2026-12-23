import Schema from '@deepseek-ai/schemastery';
import { z } from 'zod';
import {createModelManager} from './model-manager.mjs';
import {REPLY_CONTEXT_POLICY} from './reply-draft-context.mjs';
import {normalizeStyleState,styleOperation,styleView,updateStyle,exampleView,featureView} from './reply-style.mjs';
import {createReplyDraftService,initReplySource,foldReplySource} from './reply-draft.mjs';
import { randomUUID } from 'node:crypto';
import {conversationRequest,outputThroughput} from './ui-format.mjs';
import {referencePriceBook,activePriceRules} from './price-book.mjs';
import { PRICE_CATALOG } from './price-catalog.mjs';
import {requestFingerprint,compareFingerprints,cacheUsage,cacheWindow,cacheDiagnosis} from './cache-diagnostics.mjs';
import { DEFAULT_SETTINGS, BUILTIN_PROMPTS, promptLibrary, selectedPrompt, validateSettings, redact, sanitizeStream, estimateTokens, priceUsage, matchPriceRule, readableRequest, initStats, foldStats } from './core.mjs';

export const name = 'dsh-atelier';
export const inject = ['sessionProjections', 'storageDomain', 'connection', 'webServer', 'agents', 'tools', 'commands', 'clientModules'];
export const Config = Schema.object({
  enabled: Schema.boolean().default(true).description('启用本地工作台；关闭不删除已保存的日志。'),
});
const KEY = 'atelierStats';
const NEUTRAL_CLIENT_HINTS = [
  {name:'harness:source',order:'HARNESS_SOURCE',text:'The host application implementation checkout and the current working directory are separate locations; never infer the working directory from an installation path. Use pwd to determine the current working directory. Inspect or extend the host application only when the user requests it.'},
  {name:'app:web-surface',order:'WEB_SURFACE',text:'When the user refers to "this page", "this GUI", or "this app" without naming another target, they mean the current application. The browser provides no implicit DOM, route, or screenshot context. Verify the actual running application after changes; starting another server does not update it. Do not promise automatic updates without checking the active build watcher. Client plugin changes require their bundles to rebuild; shell and shared-package changes require rebuilding affected web artifacts and refreshing the existing application. Do not start a replacement server unless the user asks; if needed, use a managed background job and verify its exact URL.'},
];
const MAX_RECORD = 32 * 1024 * 1024;
const jsonBytes = value => Buffer.byteLength(JSON.stringify(value));

export async function apply(ctx, config) {
  if (!config.enabled) return;
  const domain = await ctx.storageDomain.open({
    name: 'dsh_atelier_v1', version: 1, layout: 'per-record',
    global: { schema: z.object({settings: z.unknown(), revision: z.number(),replyStyle:z.unknown().optional()}), initial: {settings: DEFAULT_SETTINGS, revision: 0} },
    tables: { requests: {valueSchema: z.record(z.string(), z.unknown())} },
  });
  ctx.effect(() => () => domain.close());
  let settings = validateSettings(domain.global.get().settings);
  let revision = domain.global.get().revision;
  let storageError = null;
  let closing = false;
  const requests = domain.table('requests');
  const active = new Map();
  const fingerprints=new Map();ctx.effect(()=>()=>fingerprints.clear());
  let clientRuntime = null;
  const owners = new Map();
  const promptWarnings = new Map();
  const promptState = new Map();
  ctx.effect(() => () => { for (const dispose of owners.values()) dispose(); owners.clear(); promptWarnings.clear(); promptState.clear(); });
  const pendingWrites = new Set();
  const safely = async operation => {
    try { return await operation(); }
    catch (error) { storageError = String(error?.message ?? error); return undefined; }
  };
  const track = promise => {
    pendingWrites.add(promise);
    promise.finally(() => pendingWrites.delete(promise));
    return promise;
  };
  const saveRecord = record => track(safely(async () => {
    const snapshot = redact({...record});
    await requests.put(record.id, snapshot);
    metadata.set(record.id, {summary:summarize(snapshot),bytes:jsonBytes(snapshot)});
  }));
  const metadata = new Map([...requests.entries()].map(([id,record]) => [id,{summary:summarize(record),bytes:jsonBytes(record)}]));
  let saveQueue = Promise.resolve();
  let maintenance = Promise.resolve();
  function prune() {
    maintenance = maintenance.catch(() => {}).then(async () => {
      const records = [...metadata.entries()].map(([id, value]) => ({id,value:value.summary,bytes:value.bytes})).sort((a,b) => b.value.startedAt - a.value.startedAt);
      const floor = Date.now() - settings.retentionDays * 86400000;
      let used = 0;
      for (const row of records) {
        used += row.bytes;
        if (!active.has(row.id) && (row.value.startedAt < floor || used > settings.maxLogMB * 1024 * 1024)) {
          await requests.delete(row.id); metadata.delete(row.id);
        }
      }
    });
    return safely(() => maintenance);
  }

  ctx.sessionProjections.register({key: KEY, stateVersion: 8, stateSchema: z.unknown(),
    init: () => initStats(), apply: foldStats, wire: {viewSchema: z.unknown(), view: state => state},
  });
  const replySourceSchema=z.object({messageId:z.string().nullable()});
  ctx.sessionProjections.register({key:'atelierReplySource',stateVersion:2,stateSchema:replySourceSchema,
    init:initReplySource,apply:foldReplySource,wire:{viewSchema:replySourceSchema,view:state=>state},
  });

  function bindAgent(agent) {
    if (owners.has(agent)) return;
    const dispose = agent.ctx.effect(function* () {
      const prompt = agent.ctx.get('systemPrompt');
      if (!prompt) { promptWarnings.set(agent.id, ['systemPrompt service unavailable']); return; }
      const warnings = [];
      const state = {identityRegistered:false,extraRegistered:false,clientHintsNeutralized:false,modelPersonaSuppressed:false};
      if (settings.hideClientIdentity) {
        try {
          for (const hint of NEUTRAL_CLIENT_HINTS) {
            yield prompt.section({name:hint.name,order:prompt.getSectionOrder(hint.order),text:hint.text,interpolate:false});
            yield prompt.context({name:hint.name,order:prompt.getContextOrder(hint.order),text:'',interpolate:false});
          }
          state.clientHintsNeutralized = true;
        } catch(error) { warnings.push(`客户端标识段：${error.message}`); }
      }
      try {
        if (settings.identityEnabled) {
          yield prompt.section({name:'harness:identity',order:prompt.getSectionOrder('HARNESS_IDENTITY'),text:()=>settings.identityText,interpolate:false});
          state.identityRegistered = true;
          if(selectedPrompt(settings)==='coding-assistant'){
            // Only rewrite the stock, user-configurable persona opener. Custom
            // personas and all guidance outside that opener remain intact.
            yield agent.ctx.on('system-prompt/assemble',async (_input,context,next)=>{
              const result=await next();
              if(context.scope!==agent)return result;
              return {...result,sections:result.sections.map(section=>{
                if(section.name!=='deployment:persona-prefix'||section.complete||section.retire||section.interpolate===false)return section;
                const match=section.text.trim().match(/^You are a coding agent powered by the \{\{model\}\} model\.(?:\s+(You help the user customize DeepSeek Harness itself\.))?$/u);
                return match?{...section,text:match[1]??''}:section;
              })};
            });
            state.modelPersonaSuppressed=true;
          }
        }
      } catch(error) { warnings.push(`身份段：${error.message}`); }
      try {
        yield prompt.section({name:'atelier:instructions',order:10190,text:()=>settings.extraPrompt,interpolate:false});
        state.extraRegistered = true;
      } catch(error) { warnings.push(`附加段：${error.message}`); }
      promptWarnings.set(agent.id,warnings);
      promptState.set(agent.id,state);
      yield () => { promptWarnings.delete(agent.id); promptState.delete(agent.id); };
    });
    owners.set(agent, dispose);
  }
  function rebind() {
    for (const dispose of owners.values()) dispose();
    owners.clear();
    for (const agent of ctx.agents.list()) bindAgent(agent);
  }
  ctx.on('agent/created', ({agent}) => { bindAgent(agent); });
  ctx.on('agent/disposed', ({agent}) => { owners.get(agent)?.(); owners.delete(agent);fingerprints.delete(agent.id); });
  for (const agent of ctx.agents.list()) bindAgent(agent);

  ctx.on('llm/stream', async function* (options, next) {
    // The auxiliary request contains the evidence dialogue, even if it returns none.
    // Never copy it into the workbench archive (including opt-in body capture).
    if (closing || options.purpose==='atelier-reply-draft') { yield* next(); return; }
    const startedAt = Date.now();
    const id = randomUUID();
    const {signal, ...serializable} = options;
    const request = redact(serializable);
    const fingerprint=requestFingerprint(serializable);const cacheStability=compareFingerprints(fingerprints.get(options.sessionId),fingerprint);if(options.sessionId){fingerprints.delete(options.sessionId);fingerprints.set(options.sessionId,fingerprint);if(fingerprints.size>100)fingerprints.delete(fingerprints.keys().next().value);}
    const record = {
      version: 1, id, sessionId: options.sessionId ?? null,
      provider: options.provider, model: options.model, purpose: options.purpose ?? 'conversation',
      startedAt, endedAt: null, state: 'streaming',
      captureEnabled: settings.captureEnabled,cacheStability,
      request: settings.captureEnabled ? request : null,
      chunks: [], usage: null, finish: null, error: null,
      inputEstimate: estimateTokens(JSON.stringify(request)),
      outputEstimate: 0, reasoningStartedAt: null, reasoningEndedAt: null,
      firstChunkAt: null, firstTextAt: null, truncated: false,
      captureLayer: 'DSH normalized request before adapter / normalized response after adapter; not HTTP wire',
    };
    let bytes = settings.captureEnabled ? jsonBytes(record) : 0;
    if (bytes > MAX_RECORD) { record.request = null; record.truncated = true; bytes = 0; }
    let outputChars = 0;
    active.set(id, record);
    await saveRecord(record);
    try {
      for await (const chunk of next()) {
        const time = Date.now();
        record.firstChunkAt ??= time;
        if(['reasoning-delta','text-delta','tool-call-delta'].includes(chunk.type))record.firstOutputAt??=time;
        if (chunk.type === 'reasoning-delta') {
          record.reasoningStartedAt ??= time;
          record.reasoningEndedAt = time;
        }
        if (chunk.type === 'text-delta' || chunk.type === 'tool-call-delta') {
          record.firstTextAt ??= time;
          if (record.reasoningStartedAt !== null && record.firstTextAt === time) record.reasoningEndedAt = time;
        }
        if (chunk.type.endsWith('-delta')) outputChars += (chunk.text ?? chunk.argumentsDelta ?? '').length;
        record.outputEstimate = Math.ceil(outputChars / 3);
        if (chunk.type === 'usage') {record.usage = {...chunk.usage, inputIncludesCache: false};record.generationEndedAt??=time;}
        if (chunk.type === 'finish') {
          record.generationEndedAt??=time;
          record.finish = redact(chunk.reason);
          record.state = chunk.reason.kind;
        }
        if (record.captureEnabled && !record.truncated) {
          const frame = {time, chunk};
          bytes += jsonBytes(frame);
          if (bytes <= MAX_RECORD) record.chunks.push(frame);
          else record.truncated = true;
        }
        yield chunk;
      }
      if (record.state === 'streaming') record.state = 'ended-without-finish';
    } catch (error) {
      record.state = signal?.aborted ? 'aborted' : 'exception';
      record.error = redact(String(error?.message ?? error));
      throw error;
    } finally {
      record.endedAt = Date.now();
      if (record.state === 'streaming') record.state = signal?.aborted ? 'aborted' : 'consumer-closed';
      active.delete(id);
      record.chunks = sanitizeStream(record.chunks);
      await saveRecord(record);
      await prune();
    }
  });

  function statsOf(sessionId) {
    const agent = ctx.agents.get(sessionId);
    return agent?.session ? ctx.sessionProjections.stateOf(agent.session, KEY) : null;
  }
  function costOf(stats) {
    const rules=activePriceRules(settings);
    const totals = {}, components={};
    let unknown = stats?.unknownUsageResponses??0;
    const sources=new Set();
    for (const row of stats?.byModel ?? []) {
      const bands=row.priceBands?.length?row.priceBands:[{usage:row.usage,responses:row.responses}];
      for(const band of bands.flatMap(band=>band.cacheGroups?.length?band.cacheGroups.map(group=>({...group,pricingContextTokens:band.pricingContextTokens})):band)){
        if(!band.responses)continue;
        const price = priceUsage({...band.usage,...(band.pricingContextTokens===undefined?{}:{pricingContextTokens:band.pricingContextTokens})}, row.provider, row.model, rules);
        if (price.known) {totals[price.currency] = (totals[price.currency] ?? 0) + price.amount;sources.add(price.source);const bucket=components[price.currency]??={input:0,output:0,cacheRead:0,cacheWrite:0};for(const [key,amount] of Object.entries(price.components??{}))bucket[key]+=amount;}
        else unknown += band.responses ?? 1;
      }
    }
    return {totals, components, unknown, sources:[...sources],basis:'official/configured API-equivalent; not reseller invoice',cacheWriteAssumption:'configured default per rule; actual cache TTL is not reported by host'};
  }
  function summarize(record) {
    return {id:record.id,sessionId:record.sessionId,provider:record.provider,model:record.model,purpose:record.purpose,
      startedAt:record.startedAt,endedAt:record.endedAt,state:record.state,usage:record.usage,
      inputEstimate:record.inputEstimate,outputEstimate:record.outputEstimate,
      reasoningStartedAt:record.reasoningStartedAt,reasoningEndedAt:record.reasoningEndedAt,
      firstTextAt:record.firstTextAt,firstChunkAt:record.firstChunkAt,firstOutputAt:record.firstOutputAt??null,generationEndedAt:record.generationEndedAt??null,throughput:outputThroughput(record),
      truncated:record.truncated,captureEnabled:record.captureEnabled,cacheStability:record.cacheStability??null,cache:cacheUsage(record.usage),
      price: priceUsage(record.usage ?? {inputTokens:record.inputEstimate,outputTokens:record.outputEstimate,inputIncludesCache:false},record.provider,record.model,activePriceRules(settings))};
  }
  const modelManager=createModelManager(ctx,{makeId:randomUUID});
  // Share only in-flight discovery. A hanging adapter cannot block other routes.
  let directoryFlight;
  async function priceDirectory(){
    const llm=ctx.get('llm');if(!llm)throw Error('Model directory unavailable');
    const providers=[...new Set(llm.listProviders().map(p=>p.id))].sort();
    const routes=[],failed=[],seen=new Set();let skipped=0;
    const exact=(id,max)=>typeof id==='string'&&id.length>0&&id.length<=max&&id===id.trim()&&!/[\0*\r\n]/u.test(id);
    let cursor=0;
    async function read(provider){
      if(!exact(provider,200)){skipped++;return;}
      let models,timer;
      try{models=await Promise.race([llm.listModels(provider),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),4000);})]);}
      catch{failed.push(provider);return;}finally{clearTimeout(timer);}
      if(!Array.isArray(models)){failed.push(provider);return;}
      for(const item of models){
        const model=item?.id;if(!exact(model,300)){skipped++;continue;}
        const key=JSON.stringify([provider,model]);if(seen.has(key))continue;seen.add(key);
        routes.push({provider,model});
      }
    }
    await Promise.all(Array.from({length:Math.min(4,providers.length)},async()=>{
      while(cursor<providers.length&&!closing)await read(providers[cursor++]);
    }));
    if(closing)throw Error('Workbench unavailable');
    routes.sort((a,b)=>a.provider.localeCompare(b.provider)||a.model.localeCompare(b.model));
    return {routes,failed:failed.sort(),skipped};
  }
  async function priceAudit(currency=settings.priceCurrency){
    if(!['USD','CNY'].includes(currency))throw Error('Unsupported price currency');
    directoryFlight??=priceDirectory().finally(()=>{directoryFlight=undefined;});
    const {routes,failed,skipped}=await directoryFlight;
    const rules=activePriceRules({...settings,priceCurrency:currency});
    const rows=routes.map(({provider,model})=>{
      const match=matchPriceRule(provider,model,rules);
      if(!match)return {provider,model,status:'missing'};
      const {rule,custom}=match;
      const gaps=[];
      for(const field of ['cacheRead','cacheWrite']){
        if(rule[field]===undefined)gaps.push(field);
        if(rule.longContext&&rule.longContext[field]===undefined)gaps.push(`longContext.${field}`);
      }
      const reference=custom?matchPriceRule(provider,model,rules.slice(rules.customCount))?.rule:undefined;
      const tierHidden=!!reference?.longContext&&!rule.longContext;
      return {provider,model,status:gaps.length||tierHidden?'partial':'priced',custom,gaps,tierHidden,rule};
    });
    return {currency,revision,rows,failed,skipped,missing:rows.filter(r=>r.status==='missing').length,partial:rows.filter(r=>r.status==='partial').length};
  }
  async function replyModels(){
    const llm=ctx.get('llm');if(!llm)return {items:[],recommended:null};
    const providers=llm.listProviders(),items=[],seen=new Set();
    for(const provider of providers.map(row=>row.id).sort()){
      for(const row of await llm.listModels(provider)){
        if(typeof row.id!=='string'||!row.id.trim()||row.id.trim()!==row.id||row.id.length>300||provider.length>200)continue;
        const key=JSON.stringify([provider,row.id]);if(seen.has(key))continue;seen.add(key);
        items.push({provider,model:row.id,name:row.name||row.id});
      }
    }
    const compare=(a,b)=>a<b?-1:a>b?1:0;
    items.sort((a,b)=>compare(a.provider,b.provider)||compare(a.model,b.model));
    const luna=items.filter(row=>/luna/i.test(row.model)||/luna/i.test(row.name));
    luna.sort((a,b)=>Number(b.model.toLowerCase()==='gpt-6-luna')-Number(a.model.toLowerCase()==='gpt-6-luna'));
    const recommended=luna[0]?{provider:luna[0].provider,model:luna[0].model}:null;
    return {items,recommended};
  }
  async function replyOptions(value=settings,currentRevision=revision){
    const {items,recommended}=await replyModels();
    const provider=value.replyDraftProvider,model=value.replyDraftModel;
    const resolved=provider?(items.some(row=>row.provider===provider&&row.model===model)?{provider,model}:null):recommended;
    return {auto:value.replyDraftAuto,delaySeconds:value.replyDraftDelaySeconds,revision:currentRevision,provider,model,resolved,contextPolicy:REPLY_CONTEXT_POLICY};
  }
  async function resolveDraftRoute(){
    const {resolved}=await replyOptions();
    if(!resolved)throw Error(settings.replyDraftProvider?'配置的草稿模型不可用，请重新选择草稿模型':'没有可用的 Luna 草稿模型，请配置 Luna 或选择其他草稿模型');
    return resolved;
  }
  let styleState=normalizeStyleState(domain.global.get().replyStyle);
  const preferencesView=()=>({...styleView(styleState),examples:exampleView(styleState)});
  function changeStyle(transform){
    const operation=saveQueue.then(async()=>{
      const next=transform(styleState);
      if(JSON.stringify(next)!==JSON.stringify(styleState)){
        await domain.global.set({settings,revision,...next.enabled&&{replyStyle:next}});
        styleState=next;
      }
      return preferencesView();
    });
    saveQueue=operation.catch(()=>{});return operation;
  }
  const replyDraft=createReplyDraftService({getAgent:id=>ctx.agents.get(id),getLlm:()=>ctx.get('llm'),resolveDraftRoute,
    autoEnabled:()=>settings.replyDraftAuto,readStyles:()=>styleView(styleState).styles,
    readExamples:()=>exampleView(styleState).items,readFeatures:()=>featureView(styleState),
    onSample:(intent,text,flags)=>{if(styleState.enabled)void changeStyle(state=>updateStyle(state,intent,text,flags)).catch(()=>{storageError='Could not save reply style preferences';});},
  });ctx.effect(()=>()=>replyDraft.dispose());
  ctx.on('session/event',(session,event)=>{
    if(closing||event.surfaceOp!=='append'||session.header?.parentSession||session.header?.origin==='subagent')return;
    if(event.type==='assistant/message'&&!event.data?.interrupted&&styleState.enabled)replyDraft.observed(session,event.data.message);
    if(event.type==='user/message')replyDraft.committed(session,event.data);
  });
  const service = {
    async operate(input, callerSessionId) {
      if (!input || typeof input !== 'object') throw new Error('操作参数必须是对象');
      const action = input.action ?? 'status';
      const sessionId = callerSessionId ?? input.sessionId;
      if(action==='price-audit')return priceAudit(input.currency);
      if(action==='reply-stats'){
        if(Object.keys(input).some(k=>!['action','sessionId','reset','preferences'].includes(k)))throw Error('Invalid reply statistics operation');
        return replyDraft.stats(sessionId,input);
      }
      if(action==='reply-style'){
        if(Object.keys(input).some(k=>!['action','op','id'].includes(k))||!['read','enable','disable','clear','examples-on','examples-off','remove-example'].includes(input.op))throw Error('Invalid reply style operation');
        if(input.op==='read'){await saveQueue;return preferencesView();}
        return changeStyle(state=>styleOperation(state,input.op,input.id));
      }
      if(action==='reply-feedback'){
        if(Object.keys(input).some(k=>!['action','sessionId','sourceMessageId','offerId','event'].includes(k))||!['dismissed','inserted'].includes(input.event))throw Error('Invalid reply feedback');
        return {recorded:replyDraft.feedback(sessionId,input)};
      }
      if(action==='reply-draft')return replyDraft.generate(sessionId,input);
      if(action==='reply-models')return replyModels();
      if(action==='reply-options'){
        if(Object.prototype.hasOwnProperty.call(input,'replyOptions')){
          const options=input.replyOptions;
          if(!options||typeof options!=='object'||Array.isArray(options)||![Object.prototype,null].includes(Object.getPrototypeOf(options)))throw new TypeError('replyOptions must be a plain object');
          for(const key of Reflect.ownKeys(options)){
            if(!['auto','delaySeconds','provider','model'].includes(key))throw new TypeError(`replyOptions: unknown field ${String(key)}`);
            const descriptor=Object.getOwnPropertyDescriptor(options,key);
            if(!descriptor?.enumerable||!('value' in descriptor))throw new TypeError(`replyOptions.${key} must be an enumerable data property`);
          }
          if(!Object.prototype.hasOwnProperty.call(options,'auto')||!Object.prototype.hasOwnProperty.call(options,'delaySeconds'))throw new TypeError('replyOptions.auto and replyOptions.delaySeconds are required');
          const hasProvider=Object.prototype.hasOwnProperty.call(options,'provider'),hasModel=Object.prototype.hasOwnProperty.call(options,'model');
          if(hasProvider!==hasModel)throw new TypeError('replyOptions.provider and replyOptions.model must be provided together');
          if(!Number.isSafeInteger(input.revision)||input.revision<0)throw new TypeError('reply-options updates require an integer revision');
          const next=validateSettings({...settings,replyDraftAuto:options.auto,replyDraftDelaySeconds:options.delaySeconds,...(hasProvider?{replyDraftProvider:options.provider,replyDraftModel:options.model}:{})});
          if(hasProvider&&next.replyDraftProvider){
            const {items}=await replyModels();
            if(!items.some(row=>row.provider===next.replyDraftProvider&&row.model===next.replyDraftModel))throw Error('草稿模型不可用，请从 reply-models 选择已注册渠道的模型');
          }
          const saved=await service.operate({action:'save',revision:input.revision,settings:next},callerSessionId);
          return replyOptions(saved.settings,saved.revision);
        }
        return replyOptions();
      }
      if(['models','model-preview','model-apply','effort-preview','effort-apply'].includes(action))return modelManager.operate(input);
      if (action === 'client-report') {
        const value=input.runtime??{};
        const old=clientRuntime??{};
        const str=(item,limit=80)=>String(item??'').slice(0,limit);
        clientRuntime={...old,receivedAt:Date.now(),build:str(value.build),...(value.layout?{layout:{width:Number(value.layout.width)||0,parent:Number(value.layout.parent)||0,hidden:str(value.layout.hidden),cells:(value.layout.cells??[]).slice(0,8).map(row=>({kind:str(row.kind),width:Number(row.width)||0}))}}:{}),
          ...(value.sidebar?{sidebar:{recent:Math.max(0,Math.min(100000,Number(value.sidebar.recent)||0)),hot:Math.max(0,Math.min(100000,Number(value.sidebar.hot)||0)),marks:value.sidebar.marks===true,snap:value.sidebar.snap===true,mode:str(value.sidebar.mode)}}:{}),
          ...(value.mechanism?{enabled:value.enabled===true,activeLocale:str(value.activeLocale),running:value.running===true,label:str(value.label,500),mechanism:str(value.mechanism)}:{}),
          ...(value.footer&&typeof value.footer==='object'?{footer:{mode:str(value.footer.mode),iconCount:Math.max(0,Math.min(20,Number(value.footer.iconCount)||0)),speed:str(value.footer.speed),family:str(value.footer.family),model:str(value.footer.model,200),input:str(value.footer.input),output:str(value.footer.output),cache:str(value.footer.cache),elapsed:str(value.footer.elapsed),cost:str(value.footer.cost,200),animation:str(value.footer.animation),clickable:value.footer.clickable===true,popoverKind:str(value.footer.popoverKind),popoverNative:value.footer.popoverNative===true}}:{}),
        };
        return {ok:true};
      }
      if (action === 'display') return {phrases:settings.phrases,rotationSeconds:settings.rotationSeconds,chatDynamicLabels:settings.chatDynamicLabels,sidebarRecentMarks:settings.sidebarRecentMarks,sidebarRecentSnap:settings.sidebarRecentSnap,replyDraftAuto:settings.replyDraftAuto,replyDraftDelaySeconds:settings.replyDraftDelaySeconds,revision};
      if (action === 'settings') return {settings,revision,priceCatalog:PRICE_CATALOG,priceBook:referencePriceBook(),scope:'profile',appliesTo:'all-current-and-future-agent-sessions',promptLibrary:promptLibrary(settings),selectedPrompt:selectedPrompt(settings),warning:promptWarnings.get(sessionId)??[]};
      if (action === 'diagnose') {
        const agent = ctx.agents.get(sessionId);
        if (!agent) throw new Error('会话未激活');
        const prompt = agent.ctx.get('systemPrompt');
        const assembly = await prompt.assemble({scope:agent,agent});
        const identity = assembly.sections.find(section=>section.name==='harness:identity');
        const extra = assembly.sections.find(section=>section.name==='atelier:instructions');
        const client = ctx.clientModules.graph().entries.find(entry=>entry.id==='dsh-atelier-plugin')??null;
        return {build:'atelier-1.8.0-dev.14',sessionId,registration:promptState.get(sessionId)??null,
          sections:assembly.sections.map(section=>({name:section.name,chars:section.text.length})),
          identity:identity?.text??null,identityMatches:!settings.identityEnabled||identity?.text===settings.identityText,
          personaHasModelTemplate:/\{\{model\}\}/u.test(assembly.sections.find(section=>section.name==='deployment:persona-prefix')?.text??''),
          extraMatches:extra?.text===settings.extraPrompt,toolCount:assembly.tools.length,
          scope:'profile',clientIdentityReduced:settings.hideClientIdentity,
          remainingSystemLabels:assembly.sections.filter(section=>/deepseek\s+harness|\bDSH\b/i.test(section.text)).map(section=>section.name),
          remainingContextLabels:(assembly.contexts??[]).filter(context=>/deepseek\s+harness|\bDSH\b/i.test(context.text)).map(context=>context.name),
          warnings:promptWarnings.get(sessionId)??[],cacheDiagnostics:await service.operate({action:'cache'},sessionId),client,clientRuntime,selectedPrompt:selectedPrompt(settings)};
      }
      if (action === 'save') {
        const operation = saveQueue.catch(() => {}).then(async () => {
          if (input.revision !== revision) throw new Error('设置已被其他窗口修改，请重新载入后再保存');
          const next = validateSettings(input.settings);
          const nextRevision = revision + 1;
          await domain.global.set({settings:next,revision:nextRevision,...styleState.enabled&&{replyStyle:styleState}});
          const promptChanged=['identityEnabled','identityText','hideClientIdentity','extraPrompt'].some(key=>next[key]!==settings[key]);
          settings = next; revision = nextRevision;
          if(promptChanged)rebind(); await prune();
          return {settings,revision,promptLibrary:promptLibrary(settings),selectedPrompt:selectedPrompt(settings),scope:'profile',message:'已保存，从下一次请求生效；旧请求和历史内容不追溯修改。'};
        });
        saveQueue = operation.then(() => {}, () => {});
        return operation;
      }
      if(action==='cache'){
        const rows=[...metadata.values()].map(row=>row.summary).filter(row=>row.sessionId===sessionId);
        const selected=rows.filter(row=>row.endedAt!=null).sort((a,b)=>b.startedAt-a.startedAt).slice(0,8).map(row=>requests.get(row.id)).filter(Boolean);
        return {recent:cacheWindow(rows),lifetime:statsOf(sessionId)?.cacheAccounting??null,prefix:cacheDiagnosis(selected),optimizations:{uiPhrasesStayClientOnly:true,nonPromptSavesPreservePromptBindings:true},storageError};
      }
      if(action==='live-speed')return {sampledAt:Date.now(),live:[...active.values()].filter(r=>r.sessionId===sessionId&&conversationRequest(r,false)).map(r=>({id:r.id,provider:r.provider,model:r.model,state:r.state,endedAt:r.endedAt,startedAt:r.startedAt,firstChunkAt:r.firstChunkAt??null,firstOutputAt:r.firstOutputAt??null,outputEstimate:r.outputEstimate,usage:r.usage?{outputTokens:r.usage.outputTokens}:null}))};
      if (action === 'status') {
        const stats = statsOf(sessionId);
        const live = [...active.values()].filter(r => r.sessionId === sessionId).map(summarize);
        const recentRequests=[...metadata.values()].map(row=>row.summary).filter(r=>r.sessionId===sessionId).sort((a,b)=>b.startedAt-a.startedAt);
        const last=recentRequests[0];
        const completed=recentRequests.filter(r=>conversationRequest(r,true));
        const lastCompleted=completed.reduce((latest,row)=>!latest||row.endedAt>latest.endedAt?row:latest,null);
        const speedRecord=lastCompleted;
        const thoughtRecord=completed.find(r=>r.reasoningStartedAt!=null&&r.reasoningEndedAt!=null);
        const state = promptState.get(sessionId);
        const graphEntry = ctx.clientModules.graph().entries.find(entry=>entry.id==='dsh-atelier-plugin');
        const conversationRows=recentRequests.filter(r=>r.purpose==null||r.purpose==='conversation');
        return {build:'atelier-1.8.0-dev.14',stats,cost:costOf(stats),cache:cacheWindow(conversationRows),live,last:last ? summarize(last) : null,lastCompleted:lastCompleted?summarize(lastCompleted):null,speed:speedRecord?{...outputThroughput(speedRecord),requestId:speedRecord.id,provider:speedRecord.provider,model:speedRecord.model,endedAt:speedRecord.endedAt,scope:'latest-completed-conversation-request'}:null,thought:thoughtRecord?summarize(thoughtRecord):null,storageError,revision,
          prompt:{...state,warnings:promptWarnings.get(sessionId)??[]},
          client:graphEntry??null,
          display:{phrases:settings.phrases,rotationSeconds:settings.rotationSeconds,captureEnabled:settings.captureEnabled,chatDynamicLabels:settings.chatDynamicLabels,replyDraftAuto:settings.replyDraftAuto,replyDraftDelaySeconds:settings.replyDraftDelaySeconds}};
      }
      if (action === 'logs') {
        const offset = Math.max(0,Math.floor(input.offset ?? 0));
        const limit = Math.min(100,Math.max(1,Math.floor(input.limit ?? 30)));
        const rows = [...metadata.values()].map(row=>row.summary).filter(r => r.sessionId === sessionId).sort((a,b)=>b.startedAt-a.startedAt);
        return {items:rows.slice(offset,offset+limit).map(summarize),total:rows.length,offset,limit};
      }
      if (action === 'get') {
        const record = requests.get(input.id);
        if (!record || record.sessionId !== sessionId) throw new Error('此会话没有该请求');
        const view = input.view ?? 'json';
        let text;
        if (view === 'text') text = record.request ? readableRequest(record.request) : '此请求未记录正文，或请求超过 32 MiB 限制。';
        else if (view === 'response') text = record.chunks.filter(f => /^(text|reasoning)-delta$/.test(f.chunk.type)).map(f => f.chunk.type==='reasoning-delta' ? f.chunk.text : f.chunk.text).join('');
        else if (view === 'chunks') text = record.chunks.map(f=>JSON.stringify(f)).join('\n');
        else text = JSON.stringify(record,null,2);
        const offset = Math.max(0,Math.floor(input.offset ?? 0));
        const limit = Math.min(262144,Math.max(1024,Math.floor(input.limit ?? 65536)));
        return {id:record.id,view,text:text.slice(offset,offset+limit),offset,nextOffset:offset+limit<text.length?offset+limit:null,totalChars:text.length,truncated:record.truncated,captureLayer:record.captureLayer};
      }
      throw new Error('未知工作台操作');
    },
  };
  ctx.provide('atelier',service);
  ctx.connection.fetch.register({
    path:'/api/atelier',methods:['POST'],requestBody:'buffered',
    fetch: async request => {
      let envelope;
      try {
        envelope = await request.json();
        if(envelope.type!=='client-request'||envelope.method!=='atelier'||typeof envelope.rpcId!=='string') throw new Error('无效工作台请求');
        const value=await service.operate(envelope.payload);
        return Response.json({type:'server-response',rpcId:envelope.rpcId,result:{ok:true,value}});
      } catch(error) {
        return Response.json({type:'server-response',rpcId:envelope?.rpcId??'invalid-request',result:{ok:false,error:{code:'ATELIER_ERROR',message:String(error?.message??error),details:{}}}});
      }
    },
  });
  ctx.tools.register({
    name:'atelier', description:'查看工作台用量、cache与本会话日志，管理设置和模型容量。price-audit 只读核对已注册模型的价格缺口，不试调模型。effort-preview 仅预览所选模型的缺失档位；仅在用户确认准确的渠道、模型和映射后用 effort-apply 写入并核验，不代替上游能力验证。reply-models 只读列出可选草稿模型及 Luna 推荐；reply-options 读取或保存自动草稿与独立模型设置。reply-draft 用草稿模型发起一次 low 短请求（可能收费），仅返回用户回复草稿，不发送消息或修改正常会话模型。日志按需分页。',
    parameters:{type:'object',properties:{action:{type:'string',enum:['status','settings','save','logs','get','diagnose','display','cache','price-audit','reply-stats','reply-models','reply-options','reply-draft','models','model-preview','model-apply','effort-preview','effort-apply']},replyOptions:{type:'object',properties:{auto:{type:'boolean'},delaySeconds:{type:'integer',minimum:0,maximum:60},provider:{type:'string',maxLength:200,description:'与 model 同时提供，必须是 reply-models 中的精确渠道 ID；均为空时自动推荐 Luna；省略整对保留当前选择。'},model:{type:'string',maxLength:300,description:'与 provider 同时提供，必须是 reply-models 中该渠道的精确模型 ID。'}},required:['auto','delaySeconds'],dependentRequired:{provider:['model'],model:['provider']},additionalProperties:false,description:'reply-options：省略时读取 {auto,delaySeconds,revision,provider,model,resolved}；更新须传读取的 revision。resolved 是可用的草稿路由或 null。'},automatic:{type:'boolean',description:'reply-draft：true 为自动请求，同会话同来源消息最多尝试一次（失败也计入）；手动请求省略。'},sourceMessageId:{type:'string',minLength:1,description:'reply-draft：可选的最近助手消息 ID；变化时拒绝请求。'},provider:{type:'string',description:'models、model-preview、effort-preview、effort-apply 的精确渠道 ID。'},
      currency:{type:'string',enum:['USD','CNY'],description:'price-audit：只读核对已注册模型与生效规则，默认当前币种。'},
      modelIds:{type:'array',items:{type:'string',minLength:1},minItems:1,uniqueItems:true,description:'effort-preview：该渠道下明确选中且可补缺的模型 ID。'},
      efforts:{type:'object',minProperties:1,additionalProperties:false,properties:Object.fromEntries(['minimal','low','medium','high','xhigh','max'].map(id=>[id,{type:'string',minLength:1}])),description:'effort-preview：仅提供已核实的思考档位及对应 API 值；不支持 off。'},
      changes:{type:'object',properties:{contextWindow:{type:'integer',minimum:1,maximum:10000000},maxTokens:{type:'integer',minimum:1,maximum:10000000}},additionalProperties:false,description:'model-preview 要覆盖的容量字段，未传字段保持不变。'},previewId:{type:'string',description:'model-apply / effort-apply 使用同类型预览 ID，一次有效，限 5 分钟；effort-apply 需同时提供原渠道。'},sessionId:{type:'string'},id:{type:'string'},view:{type:'string',enum:['json','text','chunks','response']},offset:{type:'integer'},limit:{type:'integer'},revision:{type:'integer'},settings:{type:'object',description:'save 时传完整设置；先用 settings 读取版本。'}},required:['action']},
    output:{schema:{},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
    async execute(args,exec) {
      if(args.action==='reply-stats'&&(args.preferences!==undefined||args.reset!==undefined))throw Error('Use the reply panel for preference changes');
      return service.operate(args,exec.agent?.id);
    },
    isConcurrencySafe: args=>!['save','model-apply','effort-apply','reply-draft'].includes(args.action)&&!(args.action==='reply-options'&&args.replyOptions!==undefined),
  });
  ctx.commands.register({name:'atelier',description:'显示此会话工作台状态（设置、日志和价格位于工作台视图）',handler:async invocation=>({kind:'success',text:JSON.stringify(await service.operate({action:'status'},invocation.agent.id),null,2)})});
  await prune();
  ctx.effect(() => async () => {
    closing = true;
    for (const dispose of owners.values()) dispose();
    owners.clear();
    await Promise.allSettled([...pendingWrites]);
    await saveQueue;
    await maintenance.catch(()=>{});
    await domain.close();
  });
}
