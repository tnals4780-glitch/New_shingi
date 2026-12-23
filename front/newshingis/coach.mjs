import {storyExample} from './learning.mjs'
import {multipleChoice,statement,quotable,plans,norm,reason,pieces,minimum,maximum} from './questions.mjs'
const ask=async(...args)=>(await import('./local.mjs')).local(...args)
export const projectModel='office-qwen'
const option=values=>({type:'string',enum:values})
// 문장마다 문항이 될 수 있는지, 아니면 왜 보류되는지 정한다
export function survey(source){
 const planned=[],held=[],spare=[],seen=new Set()
 let cursor=0
 const judge=(line,at,part)=>{
  const key=norm(line)
  if(!key)return ''
  const options=seen.has(key)||line.length<5?[]:plans(line,source)
  const why=seen.has(key)?'중복 문장':line.length<5?'5자 미만':options.length?'':reason(line,source)
  if(why&&!seen.has(key)&&quotable(line,at,source))spare.push({line,at})
  seen.add(key)
  if(!why)planned.push({line,at,options,tells:quotable(line,at,source),...(part?{part}:{})})
  return why
 }
 const lines=source.split('\n').filter(l=>!l.startsWith('# ')).flatMap(l=>l.split(/(?<=[.!?])\s+/)).map(s=>s.trim()).filter(Boolean)
 for(const line of lines){
  const at=source.indexOf(line,cursor)
  cursor=at+line.length
  if(line.length<=60){
   const why=judge(line,at)
   if(why)held.push({line,reason:why})
   continue
  }
  const {parts,why}=pieces(line),before=planned.length
  const left=parts.map(p=>({line:p.text,reason:judge(p.text,at+p.at,true)})).filter(h=>h.reason)
  // 나눠도 물을 것이 없으면 원래 문장 하나를 보류로 센다
  if(planned.length===before)held.push({line,reason:'60자 초과 · '+why})
  else held.push(...left)
 }
 return {planned,held,spare}
}
const spread=(list,n)=>Array.from({length:Math.min(n,list.length)},(_,i)=>list[Math.floor(i*list.length/Math.min(n,list.length))])
// 문장마다 한 유형만 맡기고, 가장 많은 유형도 전체의 절반을 넘지 않게 한다
function assign(facts,told){
 const by={},room=maximum-told
 for(const f of facts.toSorted((a,b)=>a.options.length-b.options.length)){
  const t=f.options.toSorted((a,b)=>(by[a.kind]?.length??0)-(by[b.kind]?.length??0))[0]
  ;(by[t.kind]??=[]).push({line:f.line,at:f.at,...(f.part?{part:true}:{}),kind:t.kind,text:t.text})
 }
 const groups=Object.values(by).map(g=>{
  // 정답이 같은 문장은 뒤로 미룬다
  const seen={},ranked=g.toSorted((a,b)=>a.at-b.at).map(f=>({f,nth:seen[f.text]=(seen[f.text]??0)+1}))
  return Object.values(Object.groupBy(ranked,r=>r.nth)).map(v=>v.map(r=>r.f))
 })
 const taken=groups.map(()=>0),sizes=groups.map(g=>g.flat().length)
 const sum=()=>taken.reduce((a,b)=>a+b,0)
 for(;;){
  const open=sizes.map((s,i)=>i).filter(i=>taken[i]<sizes[i]&&sum()<room)
  if(!open.length)break
  taken[open.toSorted((a,b)=>taken[a]-taken[b])[0]]++
 }
 for(;;){
  const top=taken.indexOf(Math.max(...taken))
  if(!sum()||sum()+told<=minimum||taken[top]<=(sum()+told)/2)break
  taken[top]--
 }
 return groups.flatMap((g,i)=>{
  const out=[]
  for(const tier of g)out.push(...spread(tier,taken[i]-out.length))
  return out
 }).sort((a,b)=>a.at-b.at)
}
// 빈칸 문항과 설명 고르기의 수를 정한다. 설명 고르기는 보기로 쓴 문장을 다른 문항에서 빼야 하므로 문항 수가 크게 줄면 만들지 않는다
const ended=f=>/[다요][.]?$/.test(f.line)
export function blend({planned,spare}){
 // 드문 유형의 문장은 빈칸 문항에 남겨 둔다
 const stock={}
 for(const o of planned.flatMap(p=>p.options))stock[o.kind]=(stock[o.kind]??0)+1
 const supply=f=>Math.min(...(f.options??[]).map(o=>stock[o.kind]))
 let best
 for(let told=0;told<=6;told++){
  const left=[...planned],extra=[...spare],sets=[]
  const take=(list,n,full)=>{
   const fit=list.filter(f=>f.tells!==false&&ended(f)===full).toSorted((a,b)=>supply(b)-supply(a))
   const got=spread(fit.slice(0,Math.max(n,Math.ceil(fit.length/2))),n)
   for(const f of got)list.splice(list.indexOf(f),1)
   return got
  }
  // 바꿔 쓸 문장은 물을 값이 있는 문장에서, 그대로 쓸 문장은 문항이 되지 못한 문장에서 먼저 고른다
  const truths=(n,full)=>{const got=take(extra,n,full);return [...got,...take(left,n-got.length,full)]}
  for(let i=0;i<told;i++){
   // 말끝이 하나만 다르면 그것이 정답처럼 보이므로 한 문항의 보기는 말끝을 맞춘다
   const changed=i%2?3:1,room=full=>[left,[...left,...extra]].map(l=>l.filter(f=>f.tells!==false&&ended(f)===full).length)
   const full=[true,false].find(v=>room(v)[0]>=changed&&room(v)[1]>=4)
   if(full===undefined)break
   if(changed===1)sets.push(['불일치',[...take(left,1,full),...truths(3,full)]])
   else sets.push(['일치',[...truths(1,full),...take(left,3,full)]])
  }
  if(sets.length<told)break
  const blanks=assign(left,told),kindsOf=new Set([...blanks.map(b=>b.kind),...sets.map(s=>s[0])])
  const total=blanks.length+told,most=Math.max(...Object.values(Object.groupBy(blanks,b=>b.kind)).map(v=>v.length),Math.ceil(told/2))
  if(!blanks.length||total<minimum)continue
  const score=(most*2<=total?100:0)+Math.min(total,10)+Math.max(0,total-10)*.3+2.5*kindsOf.size
  // 열 문항까지는 문항 수를, 그 뒤로는 유형 수를 더 중요하게 본다
  if(!best||score>best.score)best={score,blanks,sets}
 }
 return best
}
export async function compose(source,call=ask){
 const mix=blend(survey(source))
 if(!mix)return []
 const items=[],used=new Map()
 for(const {line:quote,at,part,kind} of mix.blanks)items.push({...await multipleChoice(quote,source,call,kind,used),quote,at,...(part?{part}:{})})
 for(const [kind,lines] of mix.sets)items.push(statement(kind,lines,source,used))
 const [,second,third]=items.map(i=>i.quote)
 const say=(...texts)=>option(texts.filter(t=>t.length<=66))
 const {teacher,staff}=await call('선배는 지침 A를 설명하고 신입은 지침 B를 지키겠다고 말합니다. 지침 A: '+second+' 지침 B: '+third+' 한국어 대사를 각각 고르세요.',{
  teacher:say(second,'기억하세요. '+second),staff:say('네, '+third,'확인했어요. '+third)},160)
 // 장면은 학습 단계에서 보이므로 시험 질문을 넣지 않는다
 storyExample(source).forEach((scene,i)=>{
  const quote=items[i].quote
  scene.replies[scene.correct]=quote
  items[i].scene={...scene,quote,caption:[scene.caption,teacher,staff][i],feedback:'매뉴얼 근거 · '+quote}
 })
 return items
}
export async function select(question,lines){
 const {answer}=await ask('문서에서 질문에 대한 정답을 한 문장 그대로 발췌하세요. 문서: '+JSON.stringify(lines)+' 질문: '+question,{answer:option(lines)},150)
 return {index:lines.indexOf(answer),answer}
}
export async function feedback(reply,quote,model){
 const fallback={mode:'원문 대조 연습',text:'아래 근거와 비교해 누가 무엇을 언제 해야 하는지 다시 설명해 주세요.'}
 if(model!==projectModel)return fallback
 try{
  const terms=quote.match(/[가-힣A-Za-z0-9]{2,}/g)||[]
  const missing=terms.filter(t=>!reply.includes(t)&&!/[다요]$/.test(t))
  const choices=missing.length?missing:terms
  if(!choices.length)return fallback
  const {focus}=await ask('직원에게 지침을 알려주세요. 직원 답변에서 빠지거나 중요한 핵심어 하나를 지침에서 고르세요. 직원: '+JSON.stringify(reply)+' 지침: '+JSON.stringify(quote),{focus:option([...new Set(choices)])},40)
  if(!choices.includes(focus))throw Error()
  const text=missing.length?'답변에 “'+focus+'” 표현이 없습니다. 같은 뜻인지 확인하고 해당 조건을 넣어 다시 설명해 보세요.':'지침의 “'+focus+'” 조건을 언급했습니다. 원문과 행동이나 금지 여부까지 일치하는지 확인하세요.'
  return {mode:'로컬 AI 핵심어 · 연습 피드백',text}
 }catch{return fallback}
}
