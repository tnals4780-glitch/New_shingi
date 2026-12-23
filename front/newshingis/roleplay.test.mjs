// 역할극 대화 생성, 결과 저장, 정답 비공개, 권한, 응시 중 차단을 확인한다
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {build,minTurns,maxTurns} from './roleplay.mjs'
import {generate} from './quiz.mjs'
const source=[
 '연결 나사 3EA 조립합니다.',
 '받침대 볼트를 23 N·m 로 조입니다.',
 '고객 정보는 외부에 공유하지 않습니다.',
 '사고 보고서는 당일 제출합니다.',
 '덮개 볼트 네 개를 끼웁니다.'
].join('\n')
const turns=build(source)
assert.ok(turns,'배포 문장이 충분하면 역할극을 만든다')
assert.ok(turns.length>=minTurns&&turns.length<=maxTurns)
assert.equal(new Set(turns.map(t=>t.evidence)).size,turns.length)
for(const t of turns){
 assert.ok(source.includes(t.evidence),t.evidence)
 assert.equal(t.choices.length,2)
 assert.equal(new Set(t.choices).size,2)
 assert.ok(t.choices.includes(t.choices[t.answer]))
 assert.equal(t.explanations.length,t.choices.length)
 assert.ok(t.explanations.every(x=>x.length>0))
 assert.ok(t.line.length<=300)
 assert.ok(!t.line.includes(t.choices[t.answer]),'상대 대사에 정답이 그대로 나오지 않는다')
 for(const n of (t.line+t.choices[t.answer]+t.explanations[t.answer]).match(/\d+(?:\.\d+)?/g)||[])assert.ok(source.includes(n),'매뉴얼에 없는 숫자 '+n)
 // 매뉴얼에 실제로 있는 문장을 오답으로 쓰면 두 선택지가 모두 맞는다
 assert.ok(!source.includes(t.choices[1-t.answer]),'오답이 매뉴얼에 있는 문장 '+t.choices[1-t.answer])
 assert.doesNotMatch(t.line,/^동료 ·/,'화면이 붙이는 이름과 겹침')
}
// 매뉴얼에 없는 사고·처벌 표현을 쓰지 않는다
const cleanTurns=build('연결 나사 3EA 조립합니다.\n받침대 볼트를 23 N·m 로 조입니다.\n고객 정보는 외부에 공유하지 않습니다.\n덮개 볼트 네 개를 끼웁니다.')
assert.ok(cleanTurns)
for(const t of cleanTurns)assert.doesNotMatch(t.line+t.choices.join()+t.explanations.join(),/사고|부상|화재|벌금|징계|해고|처벌|피해/)
// 근거 문장이 3개 미만이면 새 역할극을 만들지 않고 기존 방식을 쓴다
assert.equal(build('보고는 당일 합니다.'),null)
assert.equal(build('연결 나사 3EA 조립합니다.\n고객 정보는 외부에 공유하지 않습니다.'),null)

const pw='example-passphrase',items=await generate(source)
const dir=mkdtempSync(join(tmpdir(),'oq-')),file=join(dir,'t.db'),port='3293',origin='http://127.0.0.1:'+port
async function serve(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 return async()=>{const gone=once(child,'exit');child.kill();await gone}
}
let stop=await serve()
await stop()
const db=new DatabaseSync(file)
for(const [id,org,dept] of [['boss','A',''],['kim','A','교육'],['lee','A','교육'],['park','A','개발'],['rival','B',''],['spy','B','교육']])db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'회사',dept,'salt',scryptSync(pw,'salt',64))
const add=(org,dept,n,title)=>db.prepare("INSERT INTO lessons(org,dept,title,source,items,state,mode) VALUES(?,?,?,?,?,'배포','')").run(org,dept,title,source,JSON.stringify(items))
add('A','교육',1,'연결 규칙')
add('B','교육',2,'다른 회사 규칙')
db.close()
stop=await serve()
try{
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
 const [boss,kim,lee,park,spy]=await Promise.all(['boss','kim','lee','park','spy'].map(login))
 const section=html=>{
  const from=html.indexOf('id="roleplay-1"')
  if(from<0)return ''
  const to=html.indexOf('</section>',from)
  return html.slice(from,to)
 }
 const start=async u=>u('roleplay/start',{n:1})
 const answer=async(u,choice,expected=303)=>u('roleplay/answer',{n:1,choice,turn:section(await u()).match(/name="turn" value="(\d+)"/)?.[1]??0},expected)
 let page=await kim()
 assert.match(section(page),/역할극 시작/)
 assert.doesNotMatch(section(page),/정답|오답|근거 ·|해설/)
 await start(kim)
 page=await kim()
 assert.match(section(page),new RegExp('1/'+turns.length+' 진행'))
 assert.match(section(page),/roleplay\/answer/)
 assert.doesNotMatch(section(page),/정답|오답|근거 ·|해설/)
 await kim('roleplay/answer',{n:1,choice:'9'},400)
 await kim('roleplay/start',{n:2},400) // 다른 회사 과정은 번호를 넣어도 거절한다
 await park('roleplay/start',{n:1},400) // 다른 부서 과정도 거절한다
 await boss('roleplay/start',{n:1},400) // 관리자는 응시자가 아니다
 for(const [i,t] of turns.entries()){
  if(!i){
   // 진행 중에는 화면 전체에 원문과 근거가 없다. 학습 자료와 해설도 가린다
   for(const quote of source.split('\n'))assert.ok(page.split(quote).length-1<=section(page).split(quote).length-1,'진행 중 원문 노출 '+quote)
   assert.doesNotMatch(page,/<pre>|data-scenes|시험 시작/)
  }
  await answer(kim,i<3?t.answer:1-t.answer)
  if(!i){
   // 같은 단계를 다시 보내도 다음 단계의 답이 되지 않는다
   await kim('roleplay/answer',{n:1,choice:t.answer,turn:0},400)
   assert.match(section(await kim()),new RegExp('2/'+turns.length+' 진행'))
   await park('roleplay/answer',{n:1,choice:0,turn:1},400)
   await lee('roleplay/answer',{n:1,choice:0,turn:1},400) // 시작하지 않은 동료는 남의 진행을 잇지 못한다
  }
  page=await kim()
  if(i+1<turns.length){
   assert.match(section(page),new RegExp((i+2)+'/'+turns.length+' 진행'))
   assert.doesNotMatch(section(page),/정답|오답|근거 ·|해설/)
  }
 }
 page=await kim()
 assert.match(section(page),new RegExp('3/'+turns.length))
 assert.match(section(page),/매뉴얼과 같은 응답/)
 assert.match(section(page),/매뉴얼과 다른 선택/)
 assert.equal((section(page).match(/근거 ·/g)||[]).length,turns.length)
 assert.match(page,/내 경험치 0 XP/)
 assert.match(page,/미응시/)
 assert.doesNotMatch(page,/이수 · 정답률/)
 await answer(kim,turns[0].answer,400) // 끝난 뒤에는 다시 제출할 수 없다
 // 시도별 기록은 본인 화면에만 남는다
 await start(kim)
 for(const t of turns)await answer(kim,1-t.answer)
 page=await kim()
 assert.match(section(page),new RegExp('1회 3/'+turns.length))
 assert.match(section(page),new RegExp('2회 0/'+turns.length))
 assert.doesNotMatch(section(page),/3회/)
 assert.match(section(await lee()),/역할극 시작/)
 assert.equal(section(await park()),'')
 assert.equal(section(await spy()),'')
 assert.doesNotMatch(await boss(),/id="roleplay-|최근 결과|매뉴얼과 다른 응답/)
 // 응시 중에는 역할극이 열리지 않는다
 await kim('start',{n:1,kind:'submit'})
 assert.doesNotMatch(await kim(),/id="roleplay-|역할극 시작/)
 await kim('roleplay/start',{n:1},400)
 await kim('roleplay/answer',{n:1,choice:'0',turn:0},400)
 const exam=Object.fromEntries(items.map((item,i)=>['a'+i,item.answer]))
 await kim('submit',{n:1,...exam})
 assert.match(section(await kim()),new RegExp('2회 0/'+turns.length))
 // 그만두면 기록 없이 매뉴얼로 돌아간다
 await start(kim)
 await kim('roleplay/stop',{n:1})
 page=await kim()
 assert.match(page,/<pre>/)
 assert.doesNotMatch(section(page),/3회|진행 중/)
 // 진행 중에 내용이나 규칙이 바뀌면 그 진행은 이어지지 않고 처음부터 다시 할 수 있다
 await start(kim)
 const edit=(sql,...a)=>{const db=new DatabaseSync(file);try{db.prepare(sql).run(...a)}finally{db.close()}}
 edit('UPDATE lessons SET source=? WHERE n=1',source.replace('당일','다음 날'))
 await kim('roleplay/answer',{n:1,choice:0,turn:0},400)
 assert.doesNotMatch(section(await kim()),/진행 중/)
 await start(kim)
 assert.match(section(await kim()),new RegExp('1/'+turns.length+' 진행'))
 // 지난 결과는 그때의 대화로 보여 준다
 await kim('roleplay/stop',{n:1})
 assert.match(section(await kim()),/사고 보고서는 당일 제출합니다/)
 // 과정을 중지하면 이어 하거나 새로 시작할 수 없다
 await start(kim)
 edit("UPDATE lessons SET state='구판' WHERE n=1")
 assert.equal(section(await kim()),'')
 await kim('roleplay/answer',{n:1,choice:0,turn:0},400)
 await kim('roleplay/start',{n:1},400)
 // 자유 대화는 새 역할극이 생겨도 남는다
 edit("UPDATE lessons SET state='배포' WHERE n=1")
 await kim('roleplay/stop',{n:1})
 page=await kim()
 assert.match(page,/class="coach"/)
 assert.doesNotMatch(page,/&quot;correct&quot;/)
 // 관리자는 배포할 대사와 정답을 확인한다
 assert.match(await boss(),/역할극 대사 확인/)
}finally{
 await stop()
 rmSync(dir,{recursive:true,force:true})
}
