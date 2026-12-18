// Pure local preferences. The caller must supply only a confirmed user send;
// insertion/visibility/clicks are not feedback. Basic mode stores counters only.
import {randomUUID} from 'node:crypto';
export const OPENERS = Object.freeze({
  plan: ['就按这套', '就按这个', '可以', '好的', 'sounds good', 'okay', 'ok'],
  accept: ['验收通过', '这项通过', '通过', '可以', '好的', 'looks good', 'approved', 'okay', 'ok'],
  advance: ['接着', '继续', '下一步', '先', 'next', 'continue', 'go ahead', '好的', '可以', '进入', '开始', 'ok', 'okay'],
  remind: ['先把', '再把', '请', '把', 'please', 'also'],
  answer: ['之前说过', '先', '不用', '只要', 'yes', 'no', 'only'],
});
for (const words of Object.values(OPENERS)) Object.freeze(words);
const INTENTS = Object.keys(OPENERS);
const BINS = ['short', 'medium'];
const MAX_COUNT = 64, MAX_INPUT = 2048;
const empty = enabled => ({version:1, enabled, scenes:{}});
const plain = o => o !== null && typeof o === 'object' && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
// Never enumerate/copy arbitrary source keys, call accessors or coerce values.
const own = (o,k) => plain(o) ? Object.getOwnPropertyDescriptor(o,k)?.value : undefined;
const counter = n => Number.isSafeInteger(n) && n > 0 ? Math.min(n, MAX_COUNT) : 0;
function counts(raw, keys, budget=MAX_COUNT) {
  const result = {};
  for (const key of keys) {
    const n = Math.min(budget,counter(own(raw,key)));
    if (n) { result[key]=n; budget-=n; }
  }
  return result;
}
const total = bag => Object.values(bag).reduce((sum,n)=>sum+n,0);
const scene = () => ({written:{}, adopted:{}, openers:{}});
const LIMIT=12, TTL=30*86400000;
// Closed whole utterances: no arbitrary subject, names, project text, identifiers,
// links, dates, file paths, quoted output, directives or private values.
const examples={
  plan:/^(?:(?:好的?|可以)[ ,，]{0,2})?(?:开始|执行|开始执行|开始实施|开始吧|执行吧|(?:就)?按(?:这套|这个|该)(?:方案|计划)(?:来|做|实施|执行)?)$|^(?:use|follow|go ahead with) (?:this|the) (?:plan|proposal)$/iu,
  accept:/^(?:(?:好的?|可以)[ ,，]{0,2})?(?:(?:这项|这步|本项|本次)?(?:验收)?通过了?|可以了|accepted|approved|looks good)$/iu,
  advance:/^(?:(?:好的?|可以)[ ,，]{0,2})?(?:继续|开始|执行|(?:开始|进入|继续|接着)(?:做)?(?:下一步|下一项|下一阶段|下个阶段))$|^(?:go ahead|continue|next step)$/iu,
};
const eligible=(intent,text)=>typeof intent==='string'&&Object.hasOwn(examples,intent)&&typeof text==='string'&&text.length<=32&&text===text.trim()&&!/[\r\n]/u.test(text)&&examples[intent].test(text.replace(/[.!。！]$/u,''));
function safeItems(raw){
  const items=[],now=Date.now();
  if(!Array.isArray(raw))return items;
  for(let i=0;i<Math.min(raw.length,LIMIT);i++){
    const row=Object.getOwnPropertyDescriptor(raw,i)?.value;
    const id=own(row,'id'),text=own(row,'text'),intent=own(row,'intent'),created=own(row,'created');
    if(!eligible(intent,text)||!Number.isSafeInteger(created)||created>now||created<=now-TTL)continue;
    if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id))continue;
    if(!items.some(r=>r.id===id||r.text===text&&r.intent===intent))items.push({id,text,intent,created});
  }
  return items;
}
export function exampleView(state){
  const next=normalizeStyleState(state);
  return {enabled:next.examplesEnabled===true,items:(next.items??[]).map(({id,text,intent})=>({id,text,intent}))};
}
export function featureView(state){
  const f=normalizeStyleState(state).features??{};
  const winner=(a,b)=>{const x=f[a]??0,y=f[b]??0;return x+y<3||x===y?null:x>y?a:b;};
  return {ending:winner('plain','punctuated'),spacing:winner('spaced','compact')};
}

/** Normalize untrusted storage into detached, bounded, serializable state. */
export function normalizeStyleState(raw) {
  if (own(raw,'version') !== 1 || own(raw,'enabled') !== true) return empty(false);
  const state = empty(true), scenes = own(raw,'scenes');
  const features=counts(own(raw,'features'),['plain','punctuated','spaced','compact']);
  if(total(features))state.features=features;
  if(own(raw,'examplesEnabled')===true){state.examplesEnabled=true;state.items=safeItems(own(raw,'items'));}
  for (const intent of INTENTS) {
    const src = own(scenes,intent), written = counts(own(src,'written'),BINS), adopted = counts(own(src,'adopted'),BINS);
    if (!total(written) && !total(adopted)) continue;
    const openers = counts(own(src,'openers'),OPENERS[intent]);
    // Inconsistent historical/corrupt opener counts cannot turn passive
    // adoptions into evidence of user-authored wording.
    state.scenes[intent] = {written, adopted, openers:total(openers)<=total(written)?openers:{}};
  }
  return state;
}

/** Disable erases all learned preferences. Clear erases them but keeps opt-in. */
export function styleOperation(state, op, id) {
  if (op === 'disable') return empty(false);
  const normalized = normalizeStyleState(state);
  if (op === 'clear') return normalized.examplesEnabled?{...empty(true),examplesEnabled:true,items:[]}:empty(normalized.enabled);
  if (op === 'examples-on')return {...normalized,enabled:true,examplesEnabled:true,items:normalized.items??[]};
  if (op === 'examples-off'){delete normalized.examplesEnabled;delete normalized.items;return normalized;}
  if (op === 'remove-example'){
    if(!normalized.items?.some(r=>r.id===id))throw new TypeError('Example unavailable');
    normalized.items=normalized.items.filter(r=>r.id!==id);return normalized;
  }
  if (op === 'enable') return {...normalized,enabled:true};
  throw new TypeError('Unknown reply style operation');
}

function halve(bag) {
  for (const key of Object.keys(bag)) { const n = Math.floor(bag[key]/2); if (n) bag[key]=n; else delete bag[key]; }
}
const inc = (bag,key) => { bag[key] = counter((bag[key] ?? 0)+1); };
function lengthBin(text) {
  // One CJK grapheme base costs one unit; a space-delimited word costs two.
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
  const n = (text.match(cjk) ?? []).length;
  const words = text.replace(cjk,' ').match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu) ?? [];
  const units = n + 2*words.length;
  return !units ? null : units <= 16 ? 'short' : 'medium';
}
function fixedOpener(intent,text) {
  const lower = text.toLowerCase();
  return OPENERS[intent].find(key => {
    if (!lower.startsWith(key)) return false;
    const rest = lower.slice(key.length);
    if (!rest || /^[\s\p{P}]/u.test(rest)) return true;
    // Chinese instructions commonly start with these words without a space.
    if (['好的','可以'].includes(key)) return /^(?:开始|执行|继续|进入|按|验收|通过)/u.test(rest);
    return ['就按这套','就按这个','接着','继续','下一步','进入','开始','先','先把','再把','请','把','不用','只要'].includes(key) && /^\p{Script=Han}/u.test(rest);
  });
}

/** edited:true means confirmed user-authored/edited wording. All other sends
 * carry only a weak length vote, never an opener. Invalid input is a no-op. */
export function updateStyle(state,intent,text,options={}) {
  const next = normalizeStyleState(state);
  if (!next.enabled || !INTENTS.includes(intent) || typeof text !== 'string' || text.length > MAX_INPUT) return next;
  const clean = text.normalize('NFKC').trim();
  if (!clean || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(clean)) return next;
  const bin = lengthBin(clean);
  if (!bin) return next;
  const s = next.scenes[intent] ??= scene(), edited = own(options,'edited') === true;
  const bag = edited ? s.written : s.adopted;
  if (total(bag) >= MAX_COUNT) { halve(bag); if (edited) halve(s.openers); }
  inc(bag,bin);
  if (edited) {
    const opener = fixedOpener(intent,clean); if (opener) inc(s.openers,opener);
    const f=next.features??={};if(total(f)>MAX_COUNT-2)halve(f);
    inc(f,/\p{P}$/u.test(clean)?'punctuated':'plain');
    if(/\p{Script=Han}/u.test(clean))inc(f,/\p{Script=Han} +\p{Script=Han}/u.test(clean)?'spaced':'compact');
    if(next.examplesEnabled&&eligible(intent,text)){
      const prior=next.items.find(r=>r.intent===intent&&r.text===text);
      const item={id:prior?.id??randomUUID(),intent,text,created:Date.now()};
      next.items=[item,...next.items.filter(r=>r!==prior)].slice(0,LIMIT);
    }
  }
  return next;
}

/** Only scene-level hints are model-facing. Opt-in never supplies consent. */
export function styleView(state) {
  const {enabled,scenes} = normalizeStyleState(state), styles=[];
  for (const intent of INTENTS) {
    const s = scenes[intent]; if (!s) continue;
    const weakTotal=total(s.adopted), strongTotal=total(s.written);
    // Four unchanged sends equal at most one authored sample in total,
    // no matter how many times model-written suggestions were accepted.
    if (!strongTotal && weakTotal<4) continue;
    const weakWeight = 1/Math.max(4,weakTotal);
    const score = bin => (s.written[bin]??0) + (s.adopted[bin]??0)*weakWeight;
    const delta=score('short')-score('medium');
    const tie=(s.written.short??0)-(s.written.medium??0);
    if (delta===0 && tie===0) continue;
    const hint={intent,brevity:(delta||tie)>0?'short':'medium'};
    const ranked=Object.entries(s.openers).sort((a,b)=>b[1]-a[1]);
    const best=ranked[0];
    if (best && best[1]>=2 && best[1]*2>=strongTotal && best[1]>(ranked[1]?.[1]??0)) hint.opener=best[0];
    styles.push(hint);
  }
  return {enabled,styles};
}
