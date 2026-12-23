// 상황 게임과 지식 문서의 검수 단계, 권한, 보상, 응시 중 차단을 실제 서버로 확인한다
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {draft} from './games.mjs'
import {generate} from './quiz.mjs'
const pw='example-passphrase',manual='연결 나사 3EA 조립합니다.\n고객 정보는 외부에 공유하지 않습니다.',exam='보고는 당일 합니다.'
const pick=async(_,p)=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.enum?.[0]??'']))
const {items}=await draft(manual,pick)
const dir=mkdtempSync(join(tmpdir(),'oq-')),file=join(dir,'t.db'),port='3296',origin='http://127.0.0.1:'+port
async function serve(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 return async()=>{const gone=once(child,'exit');child.kill();await gone}
}
let stop=await serve()
await stop()
const db=new DatabaseSync(file)
for(const [id,org,dept] of [['boss','A',''],['kim','A','교육'],['park','A','개발'],['rival','B',''],['spy','B','교육']])db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'회사',dept,'salt',scryptSync(pw,'salt',64))
db.prepare("INSERT INTO docs(org,dept,title,source,state) VALUES('A','교육','조립 문서',?,'등록')").run(manual)
db.prepare("INSERT INTO lessons(org,dept,title,source,items,state,mode) VALUES('A','교육','보고',?,?,'배포','')").run(exam,JSON.stringify(await generate(exam)))
const game=()=>db.prepare("INSERT INTO games(org,dept,title,manual,source,items,held,state) VALUES('A','교육','조립 문서','d1',?,?,'[]','검수')").run(manual,JSON.stringify(items))
game();game()
db.close()
stop=await serve()
try{
 const login=async id=>{
  const r=await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id,pw})})
  const cookie=r.headers.get('set-cookie').split(';')[0]
  return async(to='',data={},expected=to&&to!=='office'?303:200)=>{
   const r=await fetch(origin+'/'+to,{headers:{origin,cookie},redirect:'manual',...(to&&to!=='office'?{method:'POST',body:new URLSearchParams(data)}:{})})
   assert.equal(r.status,expected,to)
   return r.text()
  }
 }
 const [boss,kim,park,rival,spy]=await Promise.all(['boss','kim','park','rival','spy'].map(login))
 const ask=(u,question)=>u('ask',{question},200)
 // 배포 전 문서와 다른 부서·회사 문서는 찾을 수 없다
 assert.match(await ask(kim,'연결 나사는 몇 개 조립하나요?'),/등록된 문서로는 알 수 없습니다/)
 for(const u of [kim,park,rival,spy])await u('doc/publish',{n:1,review:'on'},400)
 await boss('doc/publish',{n:1},400)
 // 매뉴얼이 배포되기 전에는 게임을 배포할 수 없다
 const revision=async n=>[...(await boss()).matchAll(/name="n" value="(\d+)"><input type="hidden" name="revision" value="([a-f0-9]+)"/g)].find(m=>m[1]===String(n))?.[2]
 await rival('game/approve',{n:1,review:'on',revision:await revision(1)},400)
 await kim('game/approve',{n:1,review:'on',revision:await revision(1)},400)
 await boss('game/approve',{n:1,review:'on',revision:'0'},400)
 await boss('game/approve',{n:1,review:'on',revision:await revision(1)})
 await boss('game/publish',{n:1},400)
 await boss('doc/publish',{n:1,review:'on'})
 const found=await ask(kim,'연결 나사는 몇 개 조립하나요?')
 assert.match(found,/문서 · 조립 문서 #1 · 1행 — 연결 나사 3EA/)
 for(const u of [park,spy]){
  assert.match(await ask(u,'연결 나사는 몇 개 조립하나요?'),/알 수 없습니다/)
  assert.doesNotMatch(await u(),/3EA|조립 문서/)
 }
 assert.doesNotMatch(await rival(),/3EA|조립 문서/)
 await boss('game/publish',{n:1})
 // 근거 없는 사고 내용을 넣으면 보류되고 승인할 수 없다
 const results=o=>Object.fromEntries(items[0].results.map((r,j)=>['r'+j,o?.[j]??r]))
 await boss('game/revise',{n:2,item:0,situation:items[0].situation,...results({0:'손가락이 절단되는 사고가 납니다.'})})
 assert.match(await boss(),/매뉴얼에 없는 사고·피해 표현/)
 assert.equal(await revision(2),undefined)
 await boss('game/approve',{n:2,review:'on',revision:'0'},400)
 await boss('game/revise',{n:2,item:0,situation:'조립을 앞둔 동료에게 무엇이라고 알려 줄까요?',...results()})
 await boss('game/remove',{n:2,item:1})
 await boss('game/approve',{n:2,review:'on',revision:await revision(2)})
 await boss('game/publish',{n:2})
 await boss('game/revise',{n:2,item:0,situation:'배포 뒤 수정',...results()},400)
 // 정답은 선택하기 전에 내려가지 않고, 선택한 뒤 결과와 근거가 보인다
 let page=await kim()
 assert.match(page,/상황 도전 · 우리 부서 매뉴얼/)
 assert.match(page,/상황 도전 · 정보보호/)
 const section=page.slice(page.indexOf('id="games"'),page.indexOf('class="docs"'))
 assert.doesNotMatch(section,/매뉴얼과 같은 선택|근거 ·|권장/)
 for(const u of [park,spy])await u('game/play',{n:1,item:0,choice:0},400)
 const right=items[0].answer
 await kim('game/play',{n:1,item:1,choice:0},400)
 await kim('game/play',{n:1,item:0,choice:9},400)
 await kim('game/play',{n:1,item:0,choice:right})
 await kim('game/play',{n:1,item:0,choice:right},400)
 page=await kim()
 assert.match(page,/근거 · 조립 문서 1행 · 연결 나사 3EA/)
 assert.match(page,/내 경험치 10 XP/)
 await kim('game/play',{n:1,item:1,choice:1-items[1].answer})
 assert.match(await kim(),/매뉴얼에서 하지 않도록 정한 행동입니다/)
 await kim('game/play',{n:2,item:0,choice:right}) // 다시 만든 같은 문장
 assert.match(await kim(),/내 경험치 10 XP/)
 await kim('play',{n:0,choice:1}) // 기존 정보보호 문제
 assert.match(await kim(),/내 경험치 20 XP/)
 // 응시 중에는 게임, 질문, 문서가 모두 닫힌다
 await park('start',{n:1,kind:'submit'},400)
 const other=await login('kim')
 const room=async user=>({ticket:(await user('office')).match(/data-ticket="([^"]+)"/)[1],visible:1})
 const old=await room(other)
 await other('sync',old,200)
 await kim('start',{n:1,kind:'submit'})
 await kim('office',{},400)
 await other('sync',{...old,message:'시험'},400)
 await kim('play',{n:1,choice:0},400)
 assert.match(await kim(),/응시 중에는 가상 오피스와 부서 채팅/)
 page=await kim()
 assert.doesNotMatch(page,/3EA|상황 도전|지식 문서/)
 await kim('ask',{question:'연결 나사는 몇 개 조립하나요?'},400)
 await kim('game/play',{n:1,item:0,choice:0},400)
 await kim('submit',{n:1,a0:exam,a1:'O',a2:'보고는'})
 await other('sync',old,400)
 await kim('sync',{...await room(kim),message:'제출 완료'},200)
 // 문서를 중지하면 질문과 게임에서 모두 빠진다
 await boss('doc/stop',{n:1})
 assert.match(await ask(kim,'연결 나사는 몇 개 조립하나요?'),/알 수 없습니다/)
 assert.doesNotMatch(await kim(),/3EA/)
 await kim('game/play',{n:1,item:0,choice:0},400)
 // 같은 제목을 새로 배포하면 옛 문서로 만든 게임은 보이지 않는다
 await boss('doc/new',{dept:'교육',title:'조립 문서',source:'연결 나사 5EA 조립합니다.'})
 await boss('doc/publish',{n:1,review:'on'})
 await boss('doc/publish',{n:2,review:'on'})
 page=await ask(kim,'연결 나사는 몇 개 조립하나요?')
 assert.ok(page.includes('5EA')&&!page.includes('3EA'))
 await boss('doc/new',{dept:'교육',title:'긴 문서',source:'가'.repeat(8001)},400)
 await kim('doc/new',{dept:'교육',title:'x',source:'y'},400)
}finally{
 await stop()
 rmSync(dir,{recursive:true,force:true})
}
