// Ephemeral Host ledger. Only onSample may update the opt-in aggregate style store.
// The Host caller must pass committed appends (never input edits or UI 'send' claims).
import {createHash,randomUUID} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
const TTL=300_000, intents=new Set(['plan','accept','advance','remind','answer','visibility','free']);
export const replyMetadata = message => message?.role==='system'||message?.role==='developer'||(
 message?.role==='user'&&message.source?.kind&&message.source.kind!=='user'&&(
  ['snapshot','catalog','instructions'].includes(message.source.form)||
  ['runtime-context','model-selection'].includes(message.source.kind)&&[undefined,'notice'].includes(message.source.form)));
function previousDialogue(rows,from=rows.length){
  for(let i=from-1;i>=0;i--)if(!replyMetadata(rows[i]))return i;
  return -1;
}
const string=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
const plainText=m=>Array.isArray(m?.content)&&m.content.length===1&&m.content[0]?.type==='text'&&string(m.content[0].text,2048)?m.content[0].text.trim():null;
const human=m=>m?.role==='user'&&m.source?.kind==='user'&&m.source.form===undefined&&!m.interrupted;
const model=m=>m?.role==='assistant'&&m.source?.kind==='model'&&m.source.form===undefined&&!m.interrupted&&Array.isArray(m.content)&&!m.content.some(b=>b?.type==='tool-call')&&m.content.some(b=>b?.type==='text'&&string(b.text,16000));
const canonical=s=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu,' ').replace(/[.!。！]+$/u,'').trim();
function remember(map,key,value,cap){map.delete(key);map.set(key,value);if(map.size>cap)map.delete(map.keys().next().value);}
const escaped=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
// A complete, closed phrase, not a keyword anywhere in a larger sentence. Reject
// unfamiliar rewrites rather than trying to infer the intent of free-form text.
function compatible(o,text){
  const line=canonical(text), target=canonical(o.target), t=escaped(target);
  if(!line||!target||/[?？\n\r]/u.test(text))return false;
  if(/(?:不通过|未通过|没通过|不合格|失败|别做|暂停|取消|但是|不过|除非|如果)|\b(?:not|no|never|failed|reject(?:ed)?|cancel(?:led)?|instead|unless|if|but)\b/iu.test(line))return false;
  const matches=pattern=>new RegExp(`^(?:${pattern})$`,'u').test(line);
  switch(o.intent){
    case 'accept': return matches(`(?:这项|这步|本项|本次|${t})?(?:验收)?通过|(?:this (?:item|step) (?:is )?)?(?:accepted|approved)|looks good|${t} (?:is )?(?:approved|accepted)`);
    case 'plan': return matches(`(?:可以[,， ]*)?(?:就)?按(?:(?:这个|这套|该)(?:方案|计划|设计)|(?:这个|这套)(?:来|做)|${t}(?:方案|计划|设计)?)(?:来|做|继续|实施|执行)?|(?:use|follow|go ahead with|proceed with) (?:this|that|the|${t}) (?:plan|design|approach)`);
    case 'advance': return matches(`(?:请)?(?:继续|接着|接下来)(?:做|处理|核对|完成)?${t}|(?:please )?(?:continue(?: with)?|proceed with|move on to|start) (?:the )?${t}`);
    case 'remind': return matches(`(?:请)?(?:再)?(?:给我|发我|补上|补充|列出|提供)${t}|(?:请)?把${t}(?:也)?(?:发给我|给我|补上|列出来)|(?:please )?(?:include|give me|send me|show me|share|provide|list) (?:the )?${t}(?: please)?`);
    // Boundary answers can reverse meaning by changing a single word. Beyond
    // punctuation/case-only matches (handled as weak samples), learn nothing.
    default: return false;
  }
}
// Check whole turns, not just the last question: the operation or a caveat
// may be in an earlier block. Uninspectable or oversized turns fail closed.
const sensitive=/发布|上线|部署|推送|提交|删除|删掉|移除|清空|清除|覆盖|重置|销毁|付款|支付|购买|转账|下单|扣费|授权|授予|权限|公开|外发|发送|上传|凭据|密钥|密码|令牌|安装|卸载|迁移|启动宿主|启动浏览器|生产环境|不可逆|\b(?:publish|deploy|push|commit|delete|drop|erase|wipe|remove|overwrite|reset|payment|pay|buy|purchase|grant|authorize|permission|credential|password|token|secret|api key|install|uninstall|migrate|send|upload|production|start the host|launch the browser)\b/iu;
const uncertain=/```|示例|举例|假设|模拟|请回复|失败|不通过|未通过|未完成|尚未|暂停|取消|(?<!要)不要|无需|不用|不必|拒绝|还没|先别|暂不|不需要|不能|不可以|未获|\b(?:example|hypothetical|failed|rejected|cancelled|not|never|don't|unless)\b/iu;
function evidence(rows,index,exclude){
  const blocks=rows[index].content.filter(b=>b?.type==='text');
  if(!blocks.every(b=>string(b.text,16000)))return null;
  const body=blocks.map(b=>b.text).join('\n').normalize('NFKC').trim();
  if(body.length>16000||sensitive.test(body)||uncertain.test(body))return null;
  let prior='';
  for(let i=index-1;i>=0;i--){
    const m=rows[i];if(replyMetadata(m)||m?.role==='tool'||m?.role==='assistant')continue;
    if(!human(m)||!plainText(m))return null;
    const request=plainText(m).normalize('NFKC');
    if(sensitive.test(request)||uncertain.test(request))return null;
    if(!exclude.has(m.id))prior=request;
    break;
  }
  return {body,prior};
}
const stage=/下一阶段|下个阶段|下一步|第[一二三四五六七八九十0-9]{1,3}阶段/u;
function authoredScene(text,{body,prior}){
  // Only a terminal decision request qualifies. A topic mention plus an
  // unrelated question, or two independent questions, is not evidence.
  if(text.length>240||/[?？\n\r]/u.test(text)||/\?[\s\S]*\S/u.test(body))return null;
  const line=canonical(text), ask=body.replace(/[。.!?]+$/u,'').split(/[。.!?\n]/u).at(-1).trim();
  const review=/(?:请(?:你|您)?|等待?(?:你|您|用户)(?:的)?|可以|现在)验收(?:一下|吗)?$|\b(?:ready for|please|awaiting|waiting for) (?:your )?(?:review|acceptance)$/iu.test(ask);
  const next=ask.split(/[,;:]/u).at(-1).match(stage)?.[0];
  const waiting=/(?:请(?:你|您)?确认|等待?(?:你|您|用户)(?:的)?确认|(?:是否|能否|要不要)(?:可以)?(?:按|开始|执行|进入|继续|实施|采用)|\b(?:please confirm|awaiting (?:your )?(?:approval|confirmation)|shall I|should I)\b)/iu.test(ask)||body.endsWith('?')&&/(?:可以|开始|执行|进入|继续|实施|做|吗)/u.test(ask);
  if(review){
    if(waiting||next)return null;
    return /^(?:(?:好的?|可以)[, ]*)?(?:(?:这项|这步|本项|本次)?(?:验收)?通过了?|可以了|accepted|approved|looks good)$/iu.test(line)?'accept':null;
  }
  if(!waiting)return null;
  const reply=line.replace(/^(?:好的?|可以|ok(?:ay)?)[, ]*/u,'');
  if(next){
    // The assistant cannot establish the next step on its own.
    if(/[?？]|如果|考虑|是否|建议|等我通知|别|不|禁止/u.test(prior)||!/(?:进入|开始|继续|推进)/u.test(ask))return null;
    if(!new RegExp(`(?:进入|开始|继续|推进|再做|接着做) *${next}|${next} *(?:做|处理|核对|检查|开始|继续)`,'u').test(prior))return null;
    return ['开始','继续','执行',next,`进入${next}`,`开始${next}`,`继续${next}`,`继续做${next}`].includes(reply)?'advance':null;
  }
  const plan=/方案|计划|\b(?:plan|proposal)\b/iu;
  if(!plan.test(body)||/验收|还是|或者|是否正确|有没有|是否完整/u.test(ask))return null;
  if(!plan.test(ask)&&!/开始|执行|实施|采用|\b(?:proceed|start)\b/iu.test(ask)&&!/^(?:请确认|等你确认|please confirm)$/iu.test(ask))return null;
  return /^(?:开始|执行|开始执行|开始实施|开始吧|执行吧|(?:就)?按(?:这套|这个|该)(?:方案|计划)(?:来|做|实施|执行)?|(?:use|follow|go ahead with) (?:this|that|the) (?:plan|proposal))$/iu.test(reply)?'plan':null;
}
export function createReplyFeedback({onSample=()=>{},onOutcome=()=>{},now=Date.now,newId=randomUUID}={}){
  const sessions=new WeakMap();
  function state(session){let s=sessions.get(session);if(!s){s={offer:null,observedSource:null,scopeAliases:new Map(),ignored:new Map(),exclude:new Map()};sessions.set(session,s);}return s;}
  function fresh(o){const t=now();return Number.isFinite(t)&&t>=o.created&&t<o.expires;}
  function offer(session,sourceId,scope,c){
    if(!string(scope,256)||!string(sourceId,256)||!intents.has(c?.intent)||!string(c.target,80)||!string(c.text,240))return null;
    const s=state(session), task=s.scopeAliases.get(scope)??scope;
    // Keep distinct deliverables distinct. Ignore generic progress suffixes,
    // not explicit revision identifiers (v2, 第二版, etc.).
    const target=canonical(c.target).replace(/(?:的?(?:阶段进度|进度|结果|回执)|\s+(?:progress|status|results?))$/iu,'').trim()||canonical(c.target);
    const key=hash(JSON.stringify([task,c.intent,target]));
    // Assistant-only status reports may rename the target. A new authored
    // user request gets a fresh scope; an attributed acceptance does not.
    if(s.ignored.has(key))return null;
    const created=now();if(!Number.isFinite(created))return null;
    generated(session,sourceId);
    const id=newId();s.offer={id,sourceId,task,key,intent:c.intent,text:c.text.trim(),target:c.target,inserted:false,created,expires:created+TTL};return id;
  }
  function feedback(session,{sourceMessageId,offerId,event}){
    const s=sessions.get(session),o=s?.offer;
    if(!o||o.id!==offerId||o.sourceId!==sourceMessageId||o.inserted||!fresh(o)||!['inserted','dismissed'].includes(event))return false;
    const rows=session.deriveMessages(),last=rows[previousDialogue(rows)];
    if(last?.id!==o.sourceId||!model(last))return false;
    remember(s.ignored,o.key,true,64);
    if(event==='inserted')o.inserted=true;else s.offer=null;
    return true;
  }
  function observed(session,m){
    if(!model(m)||!string(m.id,256))return;
    const s=state(session);
    if(s.generatedSource===m.id)return; // Late/replayed notifications cannot reclassify a draft as authored.
    s.observedSource=m.id;s.offer=null;
  }
  function generated(session,sourceId){const s=state(session);s.generatedSource=sourceId;if(s.observedSource===sourceId)s.observedSource=null;s.offer=null;}
  function committed(session,m){
    const s=sessions.get(session),o=s?.offer;
    if(!s||!human(m))return;
    const observedSource=s.observedSource;s.observedSource=null;s.offer=null;
    if(!string(m.id,256))return;
    const text=plainText(m);if(!text)return;
    const rows=session.deriveMessages(), index=previousDialogue(rows),tail=rows[index],sourceIndex=previousDialogue(rows,index),source=rows[sourceIndex];
    if(tail?.id!==m.id||!human(tail)||plainText(tail)!==text||!model(source))return;
    if(!o){
      if(!observedSource||observedSource!==source.id)return;
      const context=evidence(rows,sourceIndex,s.exclude);
      const intent=context&&authoredScene(text,context);if(intent)onSample(intent,text,{edited:true});
      return;
    }
    if(!o.inserted||!fresh(o)||source.id!==o.sourceId)return;
    const wording=s=>canonical(s).replace(/[,\s]+/gu,'');
    const same=wording(text)===wording(o.text);
    // Count only attributable sends. Replacing a draft entirely is not adopting it.
    const a=wording(text),b=wording(o.text);
    const kept=b.length>=2&&a.startsWith(b)&&a.length<=b.length*2&&!uncertain.test(text)&&!sensitive.test(text);
    const context=evidence(rows,sourceIndex,s.exclude);
    const rewritten=!same&&o.intent!=='free'&&o.intent!=='visibility'&&context&&(compatible(o,text)||authoredScene(text,context)===o.intent);
    if(same||kept||rewritten)onOutcome(session,same?'sent':'edited');
    if(o.intent==='free'){
      if(same)remember(s.exclude,m.id,true,256);
      return;
    }
    // An insertion alone is not evidence that the final words express this
    // intent. Never attribute negative feedback, new tasks or ambiguous edits.
    if(!same&&!rewritten)return;
    remember(s.scopeAliases,m.id,o.task,128);
    if(same)remember(s.exclude,m.id,true,256);
    if(context&&o.intent!=='visibility'&&![text,o.target,o.text].some(t=>sensitive.test(t)||uncertain.test(t)))onSample(o.intent,text,{edited:!same});
  }
  return {offer,feedback,observed,generated,committed,excludeIds:session=>new Set(sessions.get(session)?.exclude.keys()??[])};
}
