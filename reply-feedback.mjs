// Ephemeral Host ledger. Only onSample may update the opt-in aggregate style store.
// The Host caller must pass committed appends (never input edits or UI 'send' claims).
import {createHash,randomUUID} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
const TTL=300_000, intents=new Set(['plan','accept','advance','remind','answer','visibility']);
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
function authoredScene(text,source){
  // Deliberately small: unknown or mixed intent does not train a profile. The
  // just-observed model turn must actually be waiting for this kind of reply.
  const body=source.content.filter(b=>b.type==='text').map(b=>b.text).join('\n').slice(-1200);
  if(text.length>240||/[?？\n\r]/u.test(text)||/(?:但是|不过|如果|尚未|未通过|不通过|失败)|\b(?:but|unless|if|failed|rejected)\b/iu.test(text))return null;
  const line=canonical(text);
  if(/验收|\b(?:review|acceptance)\b/iu.test(body)&&/^(?:(?:这项|这步|本项|本次)?(?:验收)?通过|accepted|approved|looks good)$/iu.test(line))return 'accept';
  if(/方案|计划|\b(?:plan|proposal)\b/iu.test(body)&&/[?？]|请确认|等你确认|awaiting|please confirm/iu.test(body)&&/^(?:(?:可以[,， ]*)?(?:就)?按(?:这套|这个|该)(?:方案|计划)(?:来|做|实施|执行)?|(?:use|follow|go ahead with) (?:this|that|the) (?:plan|proposal))$/iu.test(line))return 'plan';
  return null;
}
export function createReplyFeedback({onSample=()=>{},now=Date.now,newId=randomUUID}={}){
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
  function observed(session,m){if(model(m)){const s=state(session);s.observedSource=m.id;s.offer=null;}}
  function generated(session,sourceId){const s=state(session);if(s.observedSource===sourceId)s.observedSource=null;s.offer=null;}
  function committed(session,m){
    const s=sessions.get(session),o=s?.offer;
    if(!s||!human(m))return;
    const observedSource=s.observedSource;s.observedSource=null;s.offer=null;
    if(!string(m.id,256))return;
    const text=plainText(m);if(!text)return;
    const rows=session.deriveMessages(), index=previousDialogue(rows),tail=rows[index],source=rows[previousDialogue(rows,index)];
    if(tail?.id!==m.id||!human(tail)||plainText(tail)!==text||!model(source))return;
    if(!o){
      if(!observedSource||observedSource!==source.id)return;
      const intent=authoredScene(text,source);if(intent)onSample(intent,text,{edited:true});
      return;
    }
    if(!o.inserted||!fresh(o)||source.id!==o.sourceId)return;
    const same=canonical(text)===canonical(o.text);
    // An insertion alone is not evidence that the final words express this
    // intent. Never attribute negative feedback, new tasks or ambiguous edits.
    if(!same&&!compatible(o,text))return;
    remember(s.scopeAliases,m.id,o.task,128);
    if(same)remember(s.exclude,m.id,true,256);
    if(o.intent!=='visibility')onSample(o.intent,text,{edited:!same});
  }
  return {offer,feedback,observed,generated,committed,excludeIds:session=>new Set(sessions.get(session)?.exclude.keys()??[])};
}
