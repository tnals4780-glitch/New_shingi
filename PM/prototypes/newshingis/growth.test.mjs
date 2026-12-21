// 경험치 단계 경계값, 배지 6종 중복 방지, 실습 무경험치, 아바타 잠금 거절, 비공개 원칙, DB 보존을 검증한다
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {xpForLevel,levelFromXp,BADGES,AVATAR_COLORS,growth} from './growth.mjs'
import {scenarios} from './scenario.mjs'
import {generate} from './quiz.mjs'
import {passed} from './grades.mjs'

// 1. 단계 경계값 단위 테스트: 50 * n * (n - 1)
assert.equal(xpForLevel(1),0)
assert.equal(xpForLevel(2),100)
assert.equal(xpForLevel(3),300)
assert.equal(xpForLevel(4),600)
assert.equal(xpForLevel(5),1000)
assert.equal(xpForLevel(6),1500)
assert.equal(xpForLevel(0),0)

assert.deepEqual(levelFromXp(-50),{level:1,xp:0,floor:0,next:100,into:0,span:100,remaining:100,percent:0})
assert.deepEqual(levelFromXp(0),{level:1,xp:0,floor:0,next:100,into:0,span:100,remaining:100,percent:0})
assert.deepEqual(levelFromXp(99),{level:1,xp:99,floor:0,next:100,into:99,span:100,remaining:1,percent:99})
assert.deepEqual(levelFromXp(100),{level:2,xp:100,floor:100,next:300,into:0,span:200,remaining:200,percent:0})
assert.deepEqual(levelFromXp(299),{level:2,xp:299,floor:100,next:300,into:199,span:200,remaining:1,percent:99.5})
assert.deepEqual(levelFromXp(300),{level:3,xp:300,floor:300,next:600,into:0,span:300,remaining:300,percent:0})
assert.deepEqual(levelFromXp(599),{level:3,xp:599,floor:300,next:600,into:299,span:300,remaining:1,percent:99.7})
assert.deepEqual(levelFromXp(600),{level:4,xp:600,floor:600,next:1000,into:0,span:400,remaining:400,percent:0})
assert.deepEqual(levelFromXp(999),{level:4,xp:999,floor:600,next:1000,into:399,span:400,remaining:1,percent:99.8})
assert.deepEqual(levelFromXp(1000),{level:5,xp:1000,floor:1000,next:1500,into:0,span:500,remaining:500,percent:0})
assert.deepEqual(levelFromXp(1499),{level:5,xp:1499,floor:1000,next:1500,into:499,span:500,remaining:1,percent:99.8})
assert.deepEqual(levelFromXp(1500),{level:6,xp:1500,floor:1500,next:2100,into:0,span:600,remaining:600,percent:0})

assert.equal(BADGES.length,6)
assert.equal(Object.keys(AVATAR_COLORS).length,3)

// 2. 인메모리 DB 단위 테스트: 배지 6종 계산, 중복 방지, 실습 무경험치, 아바타 잠금 거절
{
 const db=new DatabaseSync(':memory:')
 db.exec(`
  CREATE TABLE posts(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,author TEXT,message TEXT);
  CREATE TABLE plays(id TEXT,stage INTEGER,choice INTEGER,PRIMARY KEY(id,stage));
  CREATE TABLE lessons(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,source TEXT,items TEXT,state TEXT,mode TEXT,passmark REAL NOT NULL DEFAULT 100);
  CREATE TABLE scores(n INTEGER,id TEXT,score INTEGER,marks TEXT,PRIMARY KEY(n,id));
  CREATE TABLE retakes(n INTEGER,id TEXT,round INTEGER,score INTEGER,marks TEXT,PRIMARY KEY(n,id,round));
  CREATE TABLE game_plays(game INTEGER,item INTEGER,id TEXT,choice INTEGER,hit INTEGER,quote TEXT,PRIMARY KEY(game,item,id));
  CREATE TABLE drills(id INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,points TEXT,tol INTEGER,state TEXT,drawing TEXT NOT NULL DEFAULT '');
  CREATE TABLE drill_events(id INTEGER PRIMARY KEY,drill INTEGER,student TEXT,step INTEGER,x INTEGER,y INTEGER,hit INTEGER,at INTEGER);
  CREATE TEMP VIEW attempts AS SELECT n,id,1 AS round,score,marks FROM scores UNION ALL SELECT n,id,round,score,marks FROM retakes;
 `)
 const run=(sql,...a)=>db.prepare(sql).run(...a)
 const all=(sql,...a)=>db.prepare(sql).all(...a)
 const e=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const form=(action,label,body='',n='')=>`<form method="post" action="/${action}"><input type="hidden" name="n" value="${n}">${body}<button>${label}</button></form>`
 const field=(name,label,type='text')=>`<label>${label}<input required name="${name}" type="${type}"></label>`
 const requireOk=x=>{if(!x)throw Error('rejected')}
 const tries=(n,id)=>all('SELECT * FROM attempts WHERE n=? AND id=? ORDER BY round',n,id)
 const cleared=(rows,l)=>rows.some(s=>passed(s.score,l.passmark,JSON.parse(l.items).length))
 const arcade={xp:u=>all('SELECT count(DISTINCT quote) AS total FROM game_plays WHERE id=? AND hit=1',u.id)[0].total*10}
 const g=growth({db,run,all,e,form,field,requireOk,cleared,tries,scenarios,arcade})
 const u={id:'kim',org:'A',dept:'교육'}
 const badgeIds=()=>g.badges(u).filter(b=>b.earned).map(b=>b.id)
 const savedBadgeRows=()=>all('SELECT badge,count(*) c FROM badges WHERE id=? GROUP BY badge',u.id)

 // 초기 상태
 assert.equal(g.status(u).xp,0)
 assert.equal(g.status(u).level,1)
 assert.deepEqual(badgeIds(),[])

 // 잠긴 아바타 거절 (1단계)
 for(const bad of [
  {color:'teal'},
  {color:'coral'},
  {color:'unknown'},
  {color:'blue',hat:'on'},
  {color:'blue',glasses:'on'},
  {color:'blue',cape:'on'},
  {color:'blue',hat:'invalid'},
 ]){
  assert.throws(()=>g.post('/growth/avatar',u,bad))
 }
 g.post('/growth/avatar',u,{color:'blue'})
 assert.deepEqual(g.avatar(u),{color:'blue',hat:false,glasses:false,cape:false})
 // 관리자 거절
 assert.throws(()=>g.post('/growth/avatar',{id:'boss',org:'A',dept:''},{color:'blue'}))

 // 실습 완료 -> 배지 지급, 경험치 0 (미완료 상태에서는 미지급)
 run("INSERT INTO drills(org,dept,title,points,tol,state) VALUES('A','교육','실습1','[[100,100],[200,200]]',20,'배포')")
 run("INSERT INTO drill_events VALUES(NULL,1,'kim',0,100,100,1,1)")
 assert.deepEqual(badgeIds(),[])
 run("INSERT INTO drill_events VALUES(NULL,1,'kim',1,200,200,1,2)")
 assert.equal(g.status(u).xp,0)
 assert.deepEqual(badgeIds(),['first_drill'])
 // 두 번째 실습 완료해도 배지 중복 없음, 경험치 여전히 0
 run("INSERT INTO drills(org,dept,title,points,tol,state) VALUES('A','교육','실습2','[[100,100]]',20,'배포')")
 run("INSERT INTO drill_events VALUES(NULL,2,'kim',0,100,100,1,3)")
 assert.equal(g.status(u).xp,0)
 assert.deepEqual(badgeIds(),['first_drill'])

 // 첫 게시글 중복 방지
 run("INSERT INTO posts VALUES(NULL,'A','교육','kim','첫 글')")
 run("INSERT INTO posts VALUES(NULL,'A','교육','kim','둘째 글')")
 assert.deepEqual(badgeIds(),['first_post','first_drill'])

 // 상황 게임 오답 -> 미지급, 정답 -> 1회 지급 (중복 없음)
 run("INSERT INTO plays VALUES('kim',0,0)") // 오답
 assert.ok(!badgeIds().includes('first_game_hit'))
 run("INSERT INTO game_plays VALUES(1,0,'kim',0,1,'문장1')") // 정답 +10 XP
 run("INSERT INTO game_plays VALUES(2,0,'kim',0,1,'문장1')") // 중복 문장 +0 XP
 assert.equal(g.status(u).xp,10)
 assert.ok(badgeIds().includes('first_game_hit'))
 assert.equal(badgeIds().filter(id=>id==='first_game_hit').length,1)

 // 교육 1개 이수 (재응시 포함) -> +30 XP, 첫 교육 이수 1회
 const oneItem=JSON.stringify([{q:'q',choices:['a','b'],answer:'a'}])
 for(let i=1;i<=4;i++){
  run("INSERT INTO lessons(org,dept,title,source,items,state,mode,passmark) VALUES('A','교육',?,'s',?,'배포','m',100)",'과정'+i,oneItem)
 }
 run("INSERT INTO scores VALUES(1,'kim',0,'0')")
 run("INSERT INTO retakes VALUES(1,'kim',2,1,'1')")
 assert.equal(g.status(u).xp,40)
 assert.ok(badgeIds().includes('first_lesson'))
 assert.ok(!badgeIds().includes('three_lessons'))

 // 교육 3개 완료 -> +100 XP (2단계!)
 run("INSERT INTO scores VALUES(2,'kim',1,'1')")
 run("INSERT INTO scores VALUES(3,'kim',1,'1')")
 assert.equal(g.status(u).xp,100)
 assert.equal(g.status(u).level,2)
 assert.ok(badgeIds().includes('three_lessons'))
 // 교육 4개째 완료해도 배지 중복 없음
 run("INSERT INTO scores VALUES(4,'kim',1,'1')")
 assert.equal(g.status(u).xp,130)

 // 2단계 색상 2종 허용, 모자/안경/망토 거절
 g.post('/growth/avatar',u,{color:'teal'})
 assert.deepEqual(g.avatar(u),{color:'teal',hat:false,glasses:false,cape:false})
 g.post('/growth/avatar',u,{color:'coral'})
 assert.deepEqual(g.avatar(u),{color:'coral',hat:false,glasses:false,cape:false})
 assert.throws(()=>g.post('/growth/avatar',u,{color:'coral',hat:'on'}))
 assert.throws(()=>g.post('/growth/avatar',u,{color:'coral',glasses:'on'}))
 assert.throws(()=>g.post('/growth/avatar',u,{color:'coral',cape:'on'}))

 // 3단계 (300 XP): 모자 허용, 안경/망토 거절
 for(let i=2;i<=18;i++)run('INSERT INTO game_plays VALUES(1,?,?,0,1,?)',i,'kim','문장'+i)
 assert.equal(g.status(u).xp,300)
 assert.equal(g.status(u).level,3)
 g.post('/growth/avatar',u,{color:'teal',hat:'on'})
 assert.deepEqual(g.avatar(u),{color:'teal',hat:true,glasses:false,cape:false})
 assert.throws(()=>g.post('/growth/avatar',u,{color:'teal',glasses:'on'}))
 assert.throws(()=>g.post('/growth/avatar',u,{color:'teal',cape:'on'}))

 // 4단계 (600 XP): 안경 허용, 망토 거절
 for(let i=19;i<=48;i++)run('INSERT INTO game_plays VALUES(1,?,?,0,1,?)',i,'kim','문장'+i)
 assert.equal(g.status(u).xp,600)
 assert.equal(g.status(u).level,4)
 g.post('/growth/avatar',u,{color:'coral',hat:'on',glasses:'1'})
 assert.deepEqual(g.avatar(u),{color:'coral',hat:true,glasses:true,cape:false})
 assert.throws(()=>g.post('/growth/avatar',u,{color:'coral',cape:'on'}))

 // 5단계 (1000 XP): 망토 허용, 5단계 도달 배지 지급
 for(let i=49;i<=87;i++)run('INSERT INTO game_plays VALUES(1,?,?,0,1,?)',i,'kim','문장'+i)
 assert.equal(g.status(u).xp,990)
 assert.equal(g.status(u).level,4)
 assert.ok(!badgeIds().includes('level_5'))
 run('INSERT INTO game_plays VALUES(1,88,?,0,1,?)','kim','문장88')
 assert.equal(g.status(u).xp,1000)
 assert.equal(g.status(u).level,5)
 assert.ok(badgeIds().includes('level_5'))
 g.post('/growth/avatar',u,{color:'coral',hat:'on',glasses:'on',cape:'on'})
 assert.deepEqual(g.avatar(u),{color:'coral',hat:true,glasses:true,cape:true})

 // 배지 6종 전부 1회씩만 저장되었는지 확인
 const rows=savedBadgeRows()
 assert.equal(rows.length,6)
 assert.ok(rows.every(r=>r.c===1))
 // 반복 호출해도 중복 행 없음
 g.badges(u)
 g.badges(u)
 assert.equal(all('SELECT * FROM badges WHERE id=?',u.id).length,6)

 // 인라인 스타일·외부 이미지 없음, progress 막대 포함
 const html=g.display(u)
 assert.doesNotMatch(html,/style=|https?:\/\//i)
 assert.match(html,/<progress /)
 assert.match(html,/내 경험치 1000 XP/)
 assert.match(html,/5단계/)
 db.close()
}

// 3. 실제 HTTP 서버 통합 테스트: 기존 DB 호환, 아바타 저장/거절, 가상 오피스 표시, 동료 비공개 원칙, 재시작 보존
const pw='example-passphrase',source='보고는 당일 합니다.'
const dir=mkdtempSync(join(tmpdir(),'oq-growth-')),file=join(dir,'t.db'),port='3295',origin='http://127.0.0.1:'+port
const seed=new DatabaseSync(file)
seed.exec(`
 CREATE TABLE users(id TEXT PRIMARY KEY,org TEXT,company TEXT,dept TEXT,salt TEXT,pw BLOB,active INTEGER DEFAULT 1);
 CREATE TABLE lessons(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,source TEXT,items TEXT,state TEXT,mode TEXT,passmark REAL NOT NULL DEFAULT 100);
 CREATE TABLE scores(n INTEGER,id TEXT,score INTEGER,PRIMARY KEY(n,id));
`)
for(const [id,dept,org='A'] of [['boss',''],['kim','교육'],['peer','교육'],['dev','개발'],['spy','교육','B']]){
 seed.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'회사',dept,'salt',scryptSync(pw,'salt',64))
}
const items=await generate(source)
for(let i=1;i<=5;i++){
 seed.prepare("INSERT INTO lessons(org,dept,title,source,items,state,mode,passmark) VALUES('A','교육',?,?,?,'배포','로컬 AI',100)").run('규칙'+i,source,JSON.stringify(items))
}
// kim은 기존 DB에서 이미 3개 이수(90 XP) 상태
seed.prepare('INSERT INTO scores VALUES(1,?,3)').run('kim')
seed.prepare('INSERT INTO scores VALUES(2,?,3)').run('kim')
seed.prepare('INSERT INTO scores VALUES(3,?,3)').run('kim')
seed.close()

async function serve(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 return async()=>{const gone=once(child,'exit');child.kill();await gone}
}
const login=async id=>{
 const r=await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id,pw})})
 assert.equal(r.status,303)
 const cookie=r.headers.get('set-cookie').split(';')[0]
 return async(to='',data={},expected=to&&to!=='office'?303:200)=>{
  const r=await fetch(origin+'/'+to,{headers:{origin,cookie},redirect:'manual',...(to&&to!=='office'?{method:'POST',body:new URLSearchParams(data)}:{})})
  assert.equal(r.status,expected,to)
  return r.text()
 }
}

let stop=await serve()
try{
 const [boss,kim,peer,dev,spy]=await Promise.all(['boss','kim','peer','dev','spy'].map(login))
 // 기존 DB 데이터 유지 + 90 XP (1단계, 2단계까지 10 XP)
 let page=await kim()
 assert.match(page,/내 경험치 90 XP/)
 assert.match(page,/1단계/)
 assert.match(page,/10 XP/)
 assert.match(page,/첫 교육 이수/)
 assert.match(page,/교육 3개 이수/)
 assert.match(page,/<progress /)
 assert.doesNotMatch(page,/style=|https?:\/\//i)

 // 1단계에서 잠긴 항목 요청 거절
 await kim('growth/avatar',{color:'teal'},400)
 await kim('growth/avatar',{color:'blue',hat:'on'},400)

 // 4번째 교육 이수 -> 120 XP (2단계!)
 await kim('start',{n:4,kind:'submit'})
 await kim('submit',{n:4,a0:source,a1:'O',a2:'보고는'})
 await kim('post',{message:'안녕하세요'})
 await kim('play',{n:0,choice:1}) // +10 XP -> 130 XP
 page=await kim()
 assert.match(page,/내 경험치 130 XP/)
 assert.match(page,/2단계/)

 // 2단계 색상 저장 성공, 모자(3단계) 거절
 await kim('growth/avatar',{color:'teal'})
 await kim('growth/avatar',{color:'teal',hat:'on'},400)
 // 관리자는 아바타 설정 불가
 await boss('growth/avatar',{color:'blue'},400)

 // 가상 오피스 본인 화면에 저장된 모습 반영, 동료 /sync에는 아바타·단계·경험치 미노출
 const kimOffice=await kim('office',{},200)
 const kimAvatarMatch=kimOffice.match(/data-avatar="([^"]+)"/)
 assert.ok(kimAvatarMatch,'office data-avatar missing')
 const parsed=JSON.parse(kimAvatarMatch[1].replaceAll('&quot;','"').replaceAll('&amp;','&'))
 assert.deepEqual(parsed,{color:'teal',hat:false,glasses:false,cape:false})

 const kimTicket=kimOffice.match(/data-ticket="(\w+)"/)[1]
 const peerTicket=(await peer('office',{},200)).match(/data-ticket="(\w+)"/)[1]
 await kim('sync',{ticket:kimTicket,visible:1,share:1,x:400},200)
 const syncData=JSON.parse(await peer('sync',{ticket:peerTicket},200))
 assert.deepEqual(syncData.online,[{id:'kim',x:400}])

 // 본인이 켠 경우에만 같은 부서 동료가 옷차림을 본다. 단계·경험치는 보내지 않는다
 const seen=async(user,ticket)=>JSON.parse(await user('sync',{ticket},200)).online
 await kim('growth/avatar',{color:'teal',share:'on'})
 await kim('sync',{ticket:kimTicket,visible:1,share:1,x:400},200)
 assert.deepEqual(await seen(peer,peerTicket),[{id:'kim',x:400,avatar:{color:'teal',hat:false,glasses:false,cape:false}}])
 for(const outsider of [dev,spy]){
  const ticket=(await outsider('office',{},200)).match(/data-ticket="(\w+)"/)[1]
  assert.deepEqual(await seen(outsider,ticket),[])
 }
 // 위치를 공개하지 않으면 옷차림도 보내지 않는다
 await kim('sync',{ticket:kimTicket,visible:1},200)
 assert.deepEqual(await seen(peer,peerTicket),[{id:'kim'}])
 assert.match(await kim(),/name="share" value="on" checked/)
 assert.match(await kim(),/옷차림으로 단계를 짐작할 수 있습니다/)
 await kim('growth/avatar',{color:'teal'})
 await kim('sync',{ticket:kimTicket,visible:1,share:1,x:400},200)
 assert.deepEqual(await seen(peer,peerTicket),[{id:'kim',x:400}])

 // 동료 및 관리자 화면에 다른 직원 경험치·단계·순위 미노출
 const peerPage=await peer()
 const peerGrowth=peerPage.slice(peerPage.indexOf('class="growth"'),peerPage.indexOf('<h2>매뉴얼 질문</h2>'))
 assert.match(peerGrowth,/내 경험치 0 XP/)
 assert.match(peerGrowth,/<strong>1단계<\/strong>/)
 assert.doesNotMatch(peerGrowth,/kim|130 XP|순위|랭킹/)
 assert.match(peerGrowth,/name="color" value="blue" checked/)
 const bossPage=await boss()
 assert.doesNotMatch(bossPage,/130 XP|XP|2단계|순위|랭킹|가상 오피스 캐릭터/)

 // 서버 재시작 후에도 저장된 모습과 배지 유지
 await stop()
 stop=await serve()
 const kim2=await login('kim')
 const officeAgain=await kim2('office',{},200)
 const avatarAgain=JSON.parse(officeAgain.match(/data-avatar="([^"]+)"/)[1].replaceAll('&quot;','"').replaceAll('&amp;','&'))
 assert.deepEqual(avatarAgain,{color:'teal',hat:false,glasses:false,cape:false})
 assert.match(await kim2(),/내 경험치 130 XP/)

 // 응시 중에는 아바타 변경 거절
 await kim2('start',{n:5,kind:'submit'})
 await kim2('growth/avatar',{color:'coral'},400)
}finally{
 await stop()
 rmSync(dir,{recursive:true,force:true})
}

// 4. CSS 정적 점검: 외부 리소스 없음, style.css에 growth 관련 반응형 규칙 존재
const css=readFileSync('style.css','utf8')
assert.doesNotMatch(css,/url\(|@import/i)
assert.match(css,/progress/)

// 5. room.js 렌더링 스모크 점검 (외부 이미지 없음, 색상·모자·안경·망토 그리기 확인, 375px 너비 동작)
import {draw} from './room.js'
function mockCtx(width){
 const fills=[],texts=[]
 return {
  canvas:{width,height:320},
  fillStyle:'',strokeStyle:'',lineWidth:1,font:'',textAlign:'',textBaseline:'',imageSmoothingEnabled:true,
  save(){},restore(){},translate(){},beginPath(){},closePath(){},rect(){},clip(){},
  moveTo(){},lineTo(){},ellipse(){},fill(){},stroke(){},
  createLinearGradient(){return {addColorStop(){}}},
  createRadialGradient(){return {addColorStop(){}}},
  measureText(s){return {width:s.length*8}},
  fillRect(x,y,w,h){fills.push({x,y,w,h,c:this.fillStyle})},
  fillText(t){texts.push(t)},
  fills,texts,
 }
}
const base=mockCtx(375)
draw(base,200,[{id:'peer',x:400}],'교육',{color:'blue',hat:false,glasses:false,cape:false})
const full=mockCtx(375)
draw(full,200,[{id:'peer',x:400}],'교육',{color:'teal',hat:true,glasses:true,cape:true})
const coral=mockCtx(960)
draw(coral,200,[],'교육',{color:'coral',hat:true,glasses:false,cape:false})
assert.ok(full.fills.some(f=>f.c==='#0f766e'),'teal coat color rendered')
assert.ok(full.fills.some(f=>f.c==='#6d28d9'),'cape color rendered')
assert.ok(full.fills.length>base.fills.length,'hat/glasses/cape add pixels')
assert.ok(coral.fills.some(f=>f.c==='#be3c52'),'coral coat color rendered')
// 동료가 공개한 옷차림만 그린다
const peerOnly=mockCtx(960)
draw(peerOnly,200,[{id:'peer',x:600,avatar:{color:'coral',hat:true,glasses:true,cape:true}}],'교육')
assert.ok(peerOnly.fills.some(f=>f.c==='#6d28d9')&&peerOnly.fills.some(f=>f.c==='#be3c52'),'공개한 동료 옷차림')
const hidden=mockCtx(960)
draw(hidden,200,[{id:'peer',x:600}],'교육',{color:'teal',hat:true,glasses:true,cape:false})
assert.ok(!hidden.fills.some(f=>f.c==='#6d28d9'),'공개하지 않은 동료 옷차림')
