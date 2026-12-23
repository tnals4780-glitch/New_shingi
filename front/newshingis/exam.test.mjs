// 응시 중 원문 숨김, 기존 DB 보존, 관리자 집계를 실제 서버로 확인한다
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join as path} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {compose} from './coach.mjs'
import {generate} from './quiz.mjs'
import {overview,misses} from './metrics.mjs'
import {rate,passed} from './grades.mjs'
assert.equal(rate(2),66.7)
assert.equal(rate(4,5),80)
assert.ok(passed(4,80,5)&&!passed(3,80,5))
// 집계: 최소 인원 미만은 숨기고, 전체에서 빼서 알아낼 수 있으면 전체도 숨긴다
const people=(dept,n)=>Array.from({length:n},(_,i)=>({id:dept+i,dept,active:1}))
const lesson=dept=>({n:dept==='가'?1:2,dept,state:'배포',passmark:100,items:JSON.stringify(Array(5).fill({}))})
const done=[...people('가',6),...people('나',4)].map(p=>({id:p.id,n:p.dept==='가'?1:2,score:p.id.endsWith('0')?4:5}))
// 재응시: 한 번이라도 합격하면 이수 1건이다
assert.match(overview(people('가',5),[lesson('가')],[{id:'가0',n:1,score:3},{id:'가0',n:1,score:5},{id:'가1',n:1,score:3},{id:'가1',n:1,score:2}]),/가 · 5명 · 이수 1\/5건 \(20\.0%\) · 미이수 1 · 미응시 3/)
const hiddenRest=overview([...people('가',6),...people('나',4)],[lesson('가'),lesson('나')],done)
assert.match(hiddenRest,/가 · 6명 · 이수 5\/6건 \(83\.3%\)/)
assert.match(hiddenRest,/나 · 비공개 · 5명 미만/)
assert.match(hiddenRest,/전체 · 비공개/)
assert.match(overview([...people('가',6),...people('나',5)],[lesson('가'),lesson('나')],done),/전체 · 11명 · 이수 8\/11건/)
assert.doesNotMatch(overview(people('가',6),[lesson('가')],done),/가0/)
assert.match(misses(3,['101','111','110','011']),/비공개 · 5명 미만/)
assert.match(misses(3,['101','111','110','011','111']),/1번 오답 1\/5 \(20\.0%\).*2번 오답 1\/5.*3번 오답 1\/5/s)
assert.match(misses(3,['101','111','110','011','111'],6),/비공개 · 6명 미만/)

const manual='연결 나사 3EA 조립합니다.\n덮개 볼트 네 개를 끼웁니다.\n사고 보고서는 당일 제출합니다.\n받침대 볼트를 23 N·m 로 조입니다.\n회의록은 팀장이 봅니다.'
const items=await compose(manual,async(_,p)=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.enum?.[0]??''])))
const old='보고는 당일 합니다.',pw='example-passphrase'
const dir=mkdtempSync(path(tmpdir(),'oq-')),file=path(dir,'t.db')
// 개선 전 스키마로 만든 DB
const db=new DatabaseSync(file)
db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,org TEXT,company TEXT,dept TEXT,salt TEXT,pw BLOB,active INTEGER DEFAULT 1);
CREATE TABLE lessons(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,source TEXT,items TEXT,state TEXT,mode TEXT,passmark REAL NOT NULL DEFAULT 100);
CREATE TABLE scores(n INTEGER,id TEXT,score INTEGER,PRIMARY KEY(n,id));`)
const user=(id,org,dept)=>db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'회사',dept,'salt',scryptSync(pw,'salt',64))
const staff=['s0','s1','s2','s3','s4']
user('boss','A','');user('rival','B','');user('outsider','A','개발')
for(const s of staff)user(s,'A','교육')
const add=(title,source,list,mark)=>db.prepare("INSERT INTO lessons(org,dept,title,source,items,state,mode,passmark) VALUES('A','교육',?,?,?,'배포','로컬 AI',?)").run(title,source,JSON.stringify(list),mark)
add('기존 과정',old,await generate(old),66.7)
add('새 과정',manual,items,75)
db.prepare('INSERT INTO scores VALUES(1,?,2)').run('s0')
db.close()
const port='3297',origin='http://127.0.0.1:'+port
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
try{
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 const login=async id=>{
  const r=await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id,pw})})
  assert.equal(r.status,303)
  const cookie=r.headers.get('set-cookie').split(';')[0]
  return async(to='',data={},expected=to?303:200)=>{
   const r=await fetch(origin+'/'+to,{headers:{origin,cookie},redirect:'manual',...(to?{method:'POST',body:new URLSearchParams(data)}:{})})
   assert.equal(r.status,expected,to)
   return r.text()
  }
 }
 const [boss,rival,outsider,...team]=await Promise.all(['boss','rival','outsider',...staff].map(login))
 const s=team[0],s1=team[1]
 // 기존 이수 기록과 합격선은 그대로다
 assert.match(await s(),/2\/3 · 이수 · 정답률 66\.7%/)
 assert.match(await s(),/내 경험치 30 XP/)
 // 학습 단계에는 원문이 있고 시험 문항은 없다
 let page=await s1()
 assert.ok(page.includes('회의록은 팀장이 봅니다.'))
 assert.ok(!page.includes('___'))
 const right=Object.fromEntries(items.map((q,i)=>['a'+i,q.answer]))
 await s1('submit',{n:2,...right},400) // 시작하지 않으면 제출할 수 없다
 await outsider('start',{n:2,kind:'submit'},400)
 await boss('start',{n:2,kind:'submit'},400)
 await s1('start',{n:2,kind:'later'},400)
 const secrets=html=>{
  assert.ok(html.includes('___'))
  assert.ok(!html.includes('회의록은 팀장이'),'원문')
  assert.ok(!html.includes(old),'다른 과정 원문')
  assert.doesNotMatch(html,/정답|오답|근거 ·|출처|data-scenes|<pre>/)
  for(const q of items){
   assert.ok(!html.includes(q.explain))
   assert.equal(html.split('value="'+q.answer+'"').length,2)
   assert.equal(html.split(q.answer).length,3) // 보기의 값과 글자에만 나온다
  }
 }
 for(const kind of ['pre','submit']){
  await s1('start',{n:2,kind})
  secrets(await s1())
  const again=await login('s1')
  secrets(await again()) // 다시 로그인해도 유지된다
  await s1('ask',{question:'회의록'},400)
  await s1('coach',{n:2,scene:0,reply:'테스트'},400)
  await s1('voice',{n:2,lines:JSON.stringify(items.slice(0,3).map(i=>i.scene.caption))},400)
  await s1('start',{n:1,kind:'submit'},400)
  await s1(kind==='pre'?'submit':'pre',{n:2,...right},400)
  await s1('submit',{n:1,a0:old,a1:'O',a2:'보고는'},400)
  const {a3,...missing}=right
  await s1(kind,{n:2,...missing},400)
  secrets(await s1())
  if(kind==='pre'){
   await s1('pre',{n:2,...right,a0:items[0].choices.find(c=>c!==items[0].answer)})
   page=await s1()
   assert.ok(page.includes('회의록은 팀장이 봅니다.')&&!page.includes('___'))
   assert.match(page,/사전 3\/4/)
  }
 }
 await s1('submit',{n:2,...right,a1:items[1].choices.find(c=>c!==items[1].answer)})
 page=await s1()
 assert.match(page,/3\/4 · 이수 · 정답률 75\.0%/)
 assert.ok(page.includes(items[1].explain)&&page.includes('회의록은 팀장이 봅니다.'))
 assert.match(page,/2번 · 틀림/)
 assert.match(page,/1번 · 맞힘/)
 await s1('start',{n:2,kind:'submit'},400)
 // 관리자 집계: 5명이 응시해야 문항별 오답률이 보인다
 assert.doesNotMatch(await boss(),/번 오답 \d/)
 // 미이수자는 다시 응시하고 회차별 기록이 남는다
 const s2=team[2],order=html=>[...html.matchAll(/type="radio"[^>]*name="a0" value="([^"]+)"/g)].map(m=>m[1])
 await s2('start',{n:2,kind:'submit'})
 const orders=[order(await s2())]
 const bad={...right,a0:items[0].choices.find(c=>c!==items[0].answer),a2:items[2].choices.find(c=>c!==items[2].answer)}
 await s2('submit',{n:2,...bad})
 assert.match(await s2(),/2\/4 · 미이수/)
 for(const answers of [bad,right]){
  await s2('start',{n:2,kind:'submit'})
  page=await s2()
  secrets(page)
  orders.push(order(page))
  assert.deepEqual(order(await s2()),orders.at(-1)) // 새로 고쳐도 순서는 같다
  await s2('submit',{n:2,...answers})
 }
 assert.ok(orders.every(o=>o.length===4))
 assert.notDeepEqual(orders[0],orders[1])
 assert.notDeepEqual(orders[1],orders[2])
 page=await s2()
 assert.match(page,/1회 2\/4 미이수 · 2회 2\/4 미이수 · 3회 4\/4 이수/)
 assert.match(page,/내 경험치 30 XP/)
 await s2('start',{n:2,kind:'submit'},400) // 이수한 뒤에는 다시 보지 않는다
 for(const p of [team[0],team[3],team[4]]){
  await p('start',{n:2,kind:'submit'})
  await p('submit',{n:2,...right})
 }
 page=await boss()
 assert.match(page,/1번 오답 1\/5/) // 재응시 결과는 오답률에 넣지 않는다
 assert.match(page,/s2 · 이수 · 응시 3회/)
 assert.match(page,/name="passmark"[^>]*value="80"/)
 assert.match(page,/합격선 66\.7%/)
 assert.match(page,/2번 오답 1\/5 \(20\.0%\)/)
 assert.match(page,/교육 · 5명 · 이수 6\/10건 \(60\.0%\)/)
 assert.match(page,/개발 · 비공개/)
 for(const p of [rival,s1,outsider])assert.doesNotMatch(await p(),/번 오답 \d|이수 6\/10건/)
}finally{
 const gone=once(child,'exit')
 child.kill()
 await gone
 rmSync(dir,{recursive:true,force:true})
}
