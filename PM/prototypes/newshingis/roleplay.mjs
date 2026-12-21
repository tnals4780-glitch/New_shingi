// 배포된 과정의 문장에서 규칙으로 3~5번 주고받는 역할극을 만든다. 오답은 상황 게임과 같은 규칙을 쓴다
import {createHash} from 'node:crypto'
import {material,shape} from './games.mjs'
export const minTurns=3,maxTurns=5
const digest=x=>createHash('sha256').update(x).digest('hex')
const asks=[m=>'‘'+m+'’ 이 부분이 기억나지 않아요. 어떻게 하면 되나요?',m=>'작업하다가 ‘'+m+'’에서 막혔어요. 빈칸이 무엇인지 알려 주시겠어요?',m=>'‘'+m+'’라고 메모했는데 한 군데를 빠뜨렸어요. 어떻게 적어야 하나요?',
 m=>'신입 사원에게 ‘'+m+'’를 설명하려는데 빈칸이 생각나지 않아요. 무엇이라고 할까요?',m=>'안내문에 ‘'+m+'’라고만 적혀 있어요. 빈칸에 무엇을 넣어야 하나요?',m=>'교대 전에 확인하고 싶어요. ‘'+m+'’에서 빈칸은 무엇인가요?',m=>'제가 적은 메모예요. ‘'+m+'’ 비워 둔 곳을 채워 주시겠어요?',m=>'‘'+m+'’ 이 문장을 정확히 외우지 못했어요. 매뉴얼에는 어떻게 되어 있나요?']
const rules=['이 규칙을 사람마다 다르게 말해요. 어느 쪽이 맞나요?','처음 맡은 일이라 헷갈려요. 어느 쪽으로 하면 되나요?','오랜만에 하는 일이라 자신이 없어요. 매뉴얼에는 어느 쪽으로 되어 있나요?','신입 사원에게 알려 줘야 해요. 어느 쪽이라고 말하면 되나요?','메모 두 개의 내용이 서로 달라요. 어느 쪽이 매뉴얼과 같은가요?']
function turn(quote,source,i){
 const s=shape(quote,source),seed=digest(quote)
 const wrong=s.wrong[parseInt(seed.slice(0,4),16)%s.wrong.length],answer=parseInt(seed[4],16)%2
 const line=s.secret===quote?rules[i%rules.length]:(s.scope?s.scope+' 작업이에요. ':'')+asks[i%asks.length](quote.replace(s.secret,'___').replace(/[.!]$/,''))
 return {
  line,answer,evidence:quote,
  choices:answer?[wrong.text,quote]:[quote,wrong.text],
  explanations:answer?[wrong.why,'매뉴얼과 같은 응답입니다.']:['매뉴얼과 같은 응답입니다.',wrong.why],
 }
}
// 화면을 그릴 때마다 긴 매뉴얼을 다시 분석하지 않도록 최근 결과를 둔다
const made=new Map()
export function build(source){
 if(!made.has(source)){
  if(made.size>=200)made.clear()
  made.set(source,compose(source))
 }
 return made.get(source)
}
function compose(source){
 const {usable}=material(source)
 if(usable.length<minTurns)return null
 const n=Math.min(maxTurns,usable.length)
 // 과정마다 다른 대사로 시작하되 한 역할극 안에서는 겹치지 않는다
 const first=parseInt(digest(source).slice(0,4),16)
 return Array.from({length:n},(_,i)=>turn(usable[Math.floor(i*usable.length/n)].line,source,first+i))
}
export function roleplay({db,run,all,e,form,requireOk:check}){
 db.exec(`CREATE TABLE IF NOT EXISTS roleplay_progress(
 id TEXT NOT NULL,n INTEGER NOT NULL,choices TEXT NOT NULL,revision TEXT NOT NULL,PRIMARY KEY(id,n));
 CREATE TABLE IF NOT EXISTS roleplay_attempts(
 n INTEGER NOT NULL,id TEXT NOT NULL,attempt INTEGER NOT NULL,score INTEGER NOT NULL,choices TEXT NOT NULL,turns TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(n,id,attempt))`)
 const revision=turns=>digest(JSON.stringify(turns))
 // 대사가 달라졌으면 진행 중으로 보지 않는다. 다시 시작하면 처음부터 한다
 const progress=(u,n,turns)=>{
  const row=all('SELECT * FROM roleplay_progress WHERE id=? AND n=?',u.id,n)[0]
  return row?.revision===revision(turns)?JSON.parse(row.choices):null
 }
 const attempts=(u,n)=>all('SELECT * FROM roleplay_attempts WHERE n=? AND id=? ORDER BY attempt',n,u.id)
 const said=(t,choice)=>'<p>동료 · '+e(t.line)+'</p><p>나 · '+e(t.choices[choice])+'</p>'
 // active면 서버가 원문·학습 자료·해설을 함께 가린다
 function display(u,l,turns){
  if(!turns)return {html:'',active:false}
  if(!u.dept)return {active:false,html:'<details><summary>역할극 대사 확인 · '+turns.length+'번 대화</summary>'+turns.map(t=>'<p>동료 · '+e(t.line)+'</p><p>'+e(t.choices.join(' / '))+'</p><p>정답 '+(t.answer+1)+'</p>').join('')+'</details>'}
  const chosen=progress(u,l.n,turns),mine=attempts(u,l.n)
  let html='<section class="roleplay" id="roleplay-'+l.n+'"><h3>역할극 · '+e(l.title)+'</h3>'
  if(chosen){
   const i=chosen.length,t=turns[i]
   html+='<p>'+(i+1)+'/'+turns.length+' 진행 중 · 끝날 때까지 매뉴얼과 학습 자료를 가립니다.</p>'+chosen.map((c,k)=>said(turns[k],c)).join('')+
    '<p><strong>동료</strong> · '+e(t.line)+'</p>'+
    form('roleplay/answer','응답 확정','<input type="hidden" name="turn" value="'+i+'"><fieldset><legend>'+(i+1)+'번째 응답</legend>'+
     t.choices.map((c,k)=>'<label><input type="radio" required name="choice" value="'+k+'">'+e(c)+'</label>').join('')+'</fieldset>',l.n)+
    form('roleplay/stop','그만두고 매뉴얼 보기','',l.n)
  }else{
   if(mine.length){
    const last=mine.at(-1),picks=JSON.parse(last.choices),then=JSON.parse(last.turns)
    html+='<p>최근 결과 · '+last.score+'/'+then.length+'</p>'+then.map((t,i)=>said(t,picks[i])+'<p>'+e(t.explanations[picks[i]])+'</p><p>근거 · '+e(t.evidence)+'</p>').join('')+
     '<p>기록 · '+mine.map(a=>a.attempt+'회 '+a.score+'/'+JSON.parse(a.turns).length).join(' · ')+'</p>'
   }else html+='<p>동료와 '+turns.length+'번 주고받으며 매뉴얼을 확인합니다. 결과는 시험 점수와 경험치에 반영하지 않습니다.</p>'
   html+=form('roleplay/start',mine.length?'다시 도전':'역할극 시작','',l.n)
  }
  return {html:html+'</section>',active:Boolean(chosen)}
 }
 function post(path,u,n,get){
  const l=all("SELECT * FROM lessons WHERE org=? AND dept=? AND n=? AND state='배포'",u.org,u.dept,n)[0]
  check(u.dept&&l)
  const turns=build(l.source),back='/#roleplay-'+l.n
  check(turns)
  const chosen=progress(u,l.n,turns)
  const drop=()=>run('DELETE FROM roleplay_progress WHERE id=? AND n=?',u.id,l.n)
  const save=choices=>run('INSERT OR REPLACE INTO roleplay_progress VALUES(?,?,?,?)',u.id,l.n,JSON.stringify(choices),revision(turns))
  if(path==='/roleplay/start'){if(!chosen)save([]);return back}
  if(path==='/roleplay/stop'){drop();return back}
  // 단계 번호가 다르면 같은 답을 두 번 보낸 것이다
  check(path==='/roleplay/answer'&&chosen&&get('turn')===String(chosen.length))
  const choice=get('choice')
  check(choice==='0'||choice==='1')
  chosen.push(Number(choice))
  if(chosen.length<turns.length)save(chosen)
  else{
   run('INSERT INTO roleplay_attempts VALUES(?,?,?,?,?,?,?)',l.n,u.id,attempts(u,l.n).length+1,chosen.filter((c,i)=>c===turns[i].answer).length,JSON.stringify(chosen),JSON.stringify(turns),Date.now())
   drop()
  }
  return back
 }
 return {display,post}
}
