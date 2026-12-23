import {DatabaseSync} from 'node:sqlite'
import {createServer} from 'node:http'
import {createHash,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {generate,validate,extract} from './quiz.mjs'
import {office,sweep,sync} from './office.mjs'
import {board} from './board.mjs'
import {feedback,survey} from './coach.mjs'
import {week,summary,overview,misses} from './metrics.mjs'
import {hierarchy,mapMarkup,checkStory,media,speech} from './learning.mjs'
import {scenarios} from './scenario.mjs'
import {build,roleplay} from './roleplay.mjs'
import {videos} from './media.mjs'
import {upload as docsUpload} from './docs.mjs'
const db=new DatabaseSync(process.env.DB||'office.db')
db.exec(`
CREATE TABLE IF NOT EXISTS charts(org TEXT PRIMARY KEY,tree TEXT);
CREATE TABLE IF NOT EXISTS posts(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,author TEXT,message TEXT);
CREATE TABLE IF NOT EXISTS plays(id TEXT,stage INTEGER,choice INTEGER,PRIMARY KEY(id,stage));
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,org TEXT,company TEXT,dept TEXT,salt TEXT,pw BLOB,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS invites(code TEXT PRIMARY KEY,org TEXT,company TEXT,dept TEXT,id TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS lessons(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,source TEXT,items TEXT,state TEXT,mode TEXT);
CREATE TABLE IF NOT EXISTS measures(n INTEGER,id TEXT,pre INTEGER,due INTEGER,later INTEGER,PRIMARY KEY(n,id));
CREATE INDEX IF NOT EXISTS lesson_scope ON lessons(org,dept,state);
CREATE INDEX IF NOT EXISTS board_scope ON posts(org,dept,n);
CREATE TABLE IF NOT EXISTS scores(n INTEGER,id TEXT,score INTEGER,PRIMARY KEY(n,id));
CREATE TABLE IF NOT EXISTS exams(id TEXT PRIMARY KEY,n INTEGER,kind TEXT);
CREATE TABLE IF NOT EXISTS retakes(n INTEGER,id TEXT,round INTEGER,score INTEGER,marks TEXT,PRIMARY KEY(n,id,round));`)
const run=(sql,...a)=>db.prepare(sql).run(...a), all=(sql,...a)=>db.prepare(sql).all(...a)
import {threshold,passed,rate} from './grades.mjs'
import {ready,minimum} from './questions.mjs'
import {catalog} from './drawings.mjs'
if(!all('PRAGMA table_info(lessons)').some(c=>c.name==='passmark'))db.exec('ALTER TABLE lessons ADD COLUMN passmark REAL NOT NULL DEFAULT 100')
if(!all('PRAGMA table_info(lessons)').some(c=>c.name==='held'))db.exec("ALTER TABLE lessons ADD COLUMN held TEXT NOT NULL DEFAULT ''")
if(!all('PRAGMA table_info(scores)').some(c=>c.name==='marks'))db.exec('ALTER TABLE scores ADD COLUMN marks TEXT')
// scores는 첫 응시, retakes는 2회차부터다. 오답률과 사전·사후 비교는 첫 응시만 쓴다
db.exec('CREATE TEMP VIEW attempts AS SELECT n,id,1 AS round,score,marks FROM scores UNION ALL SELECT n,id,round,score,marks FROM retakes')
const tries=(n,id)=>all('SELECT * FROM attempts WHERE n=? AND id=? ORDER BY round',n,id)
const cleared=(rows,l)=>rows.some(s=>passed(s.score,l.passmark,JSON.parse(l.items).length))
const token=()=>randomBytes(24).toString('hex'), key=process.env.SETUP_KEY||token()
// 처음 켤 때 데모 회사를 만든다. 합성 이름이며 비밀번호는 아무도 모르는 임의 값이다
if(!all('SELECT 1 FROM users LIMIT 1').length){
 const org=token()
 for(const [id,dept] of [['manager',''],['employee','교육'],['colleague','교육']]){const salt=token();run('INSERT INTO users VALUES(?,?,?,?,?,?,1)',id,org,'데모 회사',dept,salt,scryptSync(token(),salt,64))}
}
const demoAdmin=()=>all("SELECT id FROM users WHERE dept='' AND active=1 ORDER BY rowid LIMIT 1")[0]?.id
const signIn=(res,id)=>{const s=token();sessions.set(s,{id,until:Date.now()+28800000});res.setHeader('Set-Cookie','oq='+s+'; HttpOnly; SameSite=Strict; Path=/');return s}
const sessions=new Map(), port=Number(process.env.PORT||3210), host='127.0.0.1:'+port
const e=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const field=(name,label,type='text')=>`<label>${label}<input required name="${name}" type="${type}"></label>`
const form=(action,label,body='',n='')=>`<form method="post" action="/${action}"><input type="hidden" name="n" value="${n}">${body}<button>${label}</button></form>`
const digest=x=>createHash('sha256').update(x).digest('hex')
const examNames={pre:'학습 전 진단',submit:'이수 시험',later:'지연 평가'}
// 응시 중인 시험. 배포가 끝난 과정이면 응시도 끝난 것으로 본다
// 이 PC 시연용. 로그인 대신 같은 회사의 데모 사용자를 골라 화면을 바꿔 본다
function switcher(u){
 const people=all('SELECT id,dept FROM users WHERE org=? AND active=1 ORDER BY rowid',u.org)
 return form('as','보기 전환','<label>데모 사용자<select name="id">'+people.map(v=>'<option value="'+e(v.id)+'"'+(v.id===u.id?' selected':'')+'>'+e(v.id+' · '+(v.dept||'관리자'))+'</option>').join('')+'</select></label>')
}
function taking(u){
 return u?.dept?all("SELECT l.*,x.kind FROM exams x JOIN lessons l USING(n) WHERE x.id=? AND l.org=? AND l.dept=? AND l.state='배포'",u.id,u.org,u.dept)[0]:null
}
const kindOf=item=>item.choices.length===2?'OX':item.choices.length?'객관식':'단답'
// 재응시마다 보기 순서를 바꾼다. 같은 회차 안에서는 새로 고쳐도 순서가 같다
function shuffled(choices,seed,round){
 if(round<2||choices.length<3)return choices
 const before=shuffled(choices,seed,round-1)
 const next=choices.toSorted((a,b)=>digest(seed+round+a)<digest(seed+round+b)?-1:1)
 return next.every((c,i)=>c===before[i])?[...next.slice(1),next[0]]:next
}
function examPage(l,u){
 const round=l.kind==='submit'?tries(l.n,u.id).length+1:1
 const body=JSON.parse(l.items).map((item,i)=>({...item,choices:shuffled(item.choices,u.id+'/'+l.n+'/'+i+'/',round)})).map((item,i)=>'<fieldset><legend>'+(i+1)+'. '+e(item.q)+'</legend>'+(item.choices.length?item.choices.map(c=>'<label><input type="radio" required name="a'+i+'" value="'+e(c)+'">'+e(c)+'</label>').join(''):field('a'+i,'답안'))+'</fieldset>').join('')
 return '<article class="exam"><h2>'+e(l.title)+' · '+examNames[l.kind]+(round>1?' '+round+'회차':'')+'</h2><p>제출할 때까지 매뉴얼과 다른 학습 자료는 열리지 않습니다.</p>'+form(l.kind,'제출',body,l.n)+'</article>'
}
function community(u,question,query){
 const plays=all('SELECT * FROM plays WHERE id=? ORDER BY stage',u.id)
 let html=progression.display(u)
 html+='<section><h2>매뉴얼 질문</h2>'+form('ask','근거 찾기',field('question','질문 또는 핵심어'))+
 (question||'')+'</section>'
 html+=bulletin.section(u,query)
 html+='<section><h2>상황 도전 · 정보보호</h2>'
 for(const p of plays){
  const s=scenarios[p.stage]
  html+='<p>'+(p.choice===s.correct?'정답 +10 XP':'오답')+' · '+e(s.explanation)+'</p>'
 }
 const s=scenarios[plays.length]
 return html+(s?form('play','선택 확정','<fieldset><legend>'+e(s.question)+'</legend>'+
 s.choices.map((c,i)=>'<label><input type="radio" required name="choice" value="'+i+'">'+e(c)+'</label>').join('')+'</fieldset>',plays.length):'도전 완료')+'</section>'
}
function dashboard(u,question,query){
 if(!u)return '<p>데모 사용자가 없습니다. office.db를 지우고 다시 켜면 데모 회사가 새로 만들어집니다.</p>'
 const admin=!u.dept
 let html='<nav>'+e([u.company,u.dept||'관리자',u.id].join(' · '))+switcher(u)+'</nav>'
 const exam=taking(u)
 if(exam)return html+'<p>응시 중에는 가상 오피스와 부서 채팅을 이용할 수 없습니다. 제출 후 다시 입장하세요.</p>'+examPage(exam,u)
 if(!admin)html+='<p><a href="/office">가상 오피스 입장 →</a></p><h2 id="training">교육장</h2>'
 const dept=field('dept','부서명')
 const staff=admin?all("SELECT id,dept,active FROM users WHERE org=? AND dept<>''",u.org):[]
 if(admin){
 html+=overview(staff,all('SELECT n,dept,state,passmark,items FROM lessons WHERE org=?',u.org),all('SELECT s.* FROM attempts s JOIN lessons l USING(n) WHERE l.org=?',u.org),process.env.MIN_GROUP,e)
 const tree=all('SELECT tree FROM charts WHERE org=?',u.org)[0]?.tree||''
 html+='<details><summary>조직도 설정</summary>'+form('chart','지도 갱신','<label>한 줄에 한 경로 · 부서명은 회사 내 고유해야 합니다<textarea required name="tree" maxlength="5000" placeholder="본사 / 경영 / 교육">'+e(tree)+'</textarea></label>')+'</details>'
 html+='<section><h2>구성원</h2>'+form('invite','24시간 초대 코드 발급',dept+field('id','수신자 아이디'))
 for(const v of all('SELECT * FROM invites WHERE org=? AND expires>?',u.org,Date.now()))
 html+=form('cancel','초대 취소',e(v.dept+' '+v.id+' '+v.code),v.code)
 for(const v of staff)if(v.active)html+=form('disable','접근 회수',e(v.dept+' '+v.id),e(v.id))
 html+='</section><section><h2>매뉴얼 등록</h2>같은 부서·제목을 등록하면 구판 배포가 중지됩니다.'+form('new','등록',dept+field('title','제목')+'<label>합격선 (%)<input type="number" required name="passmark" min="0.1" max="100" step="0.1" value="80"></label><label>매뉴얼 파일 불러오기 (.txt, .md, .pdf, .hwpx, .hwp)<input type="file" data-fill accept=".txt,.md,.pdf,.hwpx,.hwp,text/plain"></label><label>본문 · 공정마다 ‘# 공정명’ 줄로 나누면 질문에 범위가 표시됩니다<textarea required name="source" maxlength="8000"></textarea></label>')+'</section>'
 }
 for(const l of all("SELECT * FROM lessons WHERE org=? AND (?='' OR (dept=? AND state='배포')) ORDER BY n DESC",u.org,u.dept,u.dept)){
 const {n,state,source}=l, items=JSON.parse(l.items)
 html+='<article><h2>'+e(l.dept+' · '+l.title)+' #'+n+'</h2>'+e(state+' · '+l.mode+' · 합격선 '+l.passmark+'%')
 const turns=['검수','승인','배포'].includes(state)?build(source):null,acting=roles.display(u,l,turns)
 if(acting.active){html+=acting.html+'</article>';continue}
 html+='<pre>'+e(source)+'</pre>'
 if(admin&&['등록','검수','보류'].includes(state))html+=form('ai','로컬 AI 생성','',n)+(process.env.DB===':memory:'?form('mock','모의 생성 (테스트 전용)','',n):'')
 const scores=admin?new Map(all('SELECT * FROM scores WHERE n=?',n).map(s=>[s.id,s])):null
 const mine=admin?null:tries(n,u.id).at(-1)
 const measure=admin?null:all('SELECT * FROM measures WHERE n=? AND id=?',n,u.id)[0]
 html+=media(l,items,e,admin,!turns,clips.saved(l)>0)+acting.html
 let questions=''
 if(admin||mine)items.forEach((item,i)=>{
 const {q,choices,answer,quote,explain}=item
 questions+='<fieldset>'+(i+1)+'번 · '+(mine?.marks?(mine.marks[i]==='1'?'맞힘':'틀림')+' · ':'')+kindOf(item)+' · '+e(q)+'<p>'+e(choices.join(' / '))+'</p>정답 '+e(answer)+'<p>'+e(explain)+'</p>출처 '+source.slice(0,item.at??source.indexOf(quote)).split('\n').length+'행'+(item.part?' (긴 문장의 일부)':'')+' · '+e(quote)+'</fieldset>'
 })
 const start=(kind,label)=>form('start',label,'<input type="hidden" name="kind" value="'+kind+'">',n)
 const heldLines=admin&&l.held?JSON.parse(l.held):[]
 if(heldLines.length){
  const counts=Map.groupBy(heldLines,h=>h.reason)
  html+='<p>보류된 문장 '+heldLines.length+'개 · '+e([...counts].map(([r,v])=>r+' '+v.length).join(', '))+'</p><details><summary>보류 문장과 사유</summary>'+heldLines.map(h=>'<p>'+e(h.reason+' · '+h.line)+'</p>').join('')+'</details>'
 }
 if(!admin&&!mine&&!measure)html+='<details><summary>선택 · 학습 전 진단</summary>학습 전 풀어보세요. 점수는 이수와 무관하며 7일 후 같은 문제로 비교합니다.'+start('pre','진단 시작')+'</details>'
 if(measure?.due&&measure.later==null)html+=Date.now()>=measure.due?start('later','지연 평가 시작'):'<p>이수 시험 제출 7일 후 지연 평가가 열립니다.</p>'
 if(measure)html+='<p>사전 '+measure.pre+'/'+items.length+(measure.later==null?'':' · 지연 '+measure.later+'/'+items.length)+'</p>'
 html+=admin||mine?questions:'<p>'+items.length+'문항 · 시작하면 제출할 때까지 매뉴얼과 학습 자료가 보이지 않습니다.</p>'+start('submit','시험 시작')
 if(admin){
 if(state==='검수')html+=form('approve','검수 승인','<input type=hidden name=revision value='+digest(l.items)+'><label><input type="checkbox" required name="review">인용 근거·정답·해설과 만화·영상 대본·역할극 확인</label>',n)
 if(state==='승인')html+=form('publish','부서 배포','',n)
 if(['배포','구판'].includes(state)){
 html+=summary(all('SELECT pre,score AS post,later FROM measures JOIN scores USING(n,id) WHERE n=?',n),process.env.MIN_GROUP,items.length)+misses(items.length,[...scores.values()].map(v=>v.marks).filter(Boolean),process.env.MIN_GROUP)
 for(const v of staff.filter(v=>v.dept===l.dept))
 html+='<p>'+e(v.id)+' · '+(taken=>taken.length?(cleared(taken,l)?'이수':'미이수')+(taken.length>1?' · 응시 '+taken.length+'회':''):'미응시')(tries(n,v.id))+'</p>'
 }
 }else{
  const taken=tries(n,u.id)
  html+=status(mine,l.passmark,items.length)
  if(taken.length>1)html+='<p>'+taken.map(s=>s.round+'회 '+s.score+'/'+items.length+' '+(passed(s.score,l.passmark,items.length)?'이수':'미이수')).join(' · ')+'</p>'
  if(mine&&!cleared(taken,l))html+='<p>다시 응시하면 보기 순서가 바뀝니다. 한 번이라도 합격하면 이수합니다.</p>'+start('submit','다시 응시')
 }
 html+='</article>'
 }
 return html+(admin?bulletin.section(u,query)+library.display(u)+arcade.display(u)+practice.display(u):practice.display(u)+community(u,question,query)+arcade.display(u)+library.display(u))
}
function status(s,limit,total){return s?s.score+'/'+total+' · '+(passed(s.score,limit,total)?'이수':'미이수')+' · 정답률 '+rate(s.score,total).toFixed(1)+'%':'미응시'}
let failures=0
setInterval(()=>sweep(sessions),1000).unref()
setInterval(()=>{failures=0;for(const [k,v] of sessions)if(v.until<Date.now())sessions.delete(k)},60000).unref()
const requireOk=x=>{if(!x)throw Error()}
const bulletin=board({db,run,all,e,form,field,requireOk})
import {drills} from './drills.mjs'
function canRelease(l){
 if(l.mode==='모의 생성 (테스트 전용)')return process.env.DB===':memory:'
 return ready(JSON.parse(l.items),l.source)
}
const drawings=catalog(process.env.DRAWING_JSON)
const practice=drills({drawings,db,run,all,e,form,field,requireOk})
const clips=videos({db,run,all,requireOk})
const roles=roleplay({db,run,all,e,form,requireOk})
import {know} from './know.mjs'
import {games} from './games.mjs'
import {growth} from './growth.mjs'
const library=know({db,run,all,e,form,field,requireOk,extract})
const arcade=games({db,run,all,e,form,field,requireOk,model:()=>process.env.LOCAL_MODEL==='office-qwen'})
const progression=growth({db,run,all,e,form,field,requireOk,cleared,tries,scenarios,arcade})
createServer(async(req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; media-src 'self' blob:; form-action 'self'; frame-ancestors 'none'")
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Type','text/html; charset=utf-8')
 try{
 requireOk(req.headers.host===host)
 const url=new URL(req.url,'http://'+host),path=url.pathname
 if(['/office.js','/room.js','/studio.js','/art.js','/drill.js'].includes(path)){res.setHeader('Content-Type','text/javascript; charset=utf-8');return res.end(readFileSync(path.slice(1)))}
 if(path==='/style.css'){res.setHeader('Content-Type','text/css');return res.end(readFileSync('style.css'))}
 const sid=req.headers.cookie?.match(/(?:^|; )oq=([a-f0-9]{48})/)?.[1]
 const current=()=>{const s=sessions.get(sid);return s?.until>Date.now()?all('SELECT * FROM users WHERE active=1 AND id=?',s.id)[0]:null}
 if(req.method==='GET'&&path.startsWith('/drawing/')){
  const u=current(),id=path.slice(9)
  requireOk(u&&!taking(u)&&drawings.has(id)&&practice.allowed(u,id))
  res.setHeader('Content-Type','image/jpeg')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  return res.end(drawings.get(id).read())
 }
 const home=(question,query,user=current())=>res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OfficeQuest</title><link rel="stylesheet" href="/style.css"><header><h1>OfficeQuest</h1></header><main>'+dashboard(user,question,query)+'<script type="module" src="/studio.js"></script></main></html>')
 if(req.method==='GET'&&path==='/office'){
  const user=current()
  requireOk(user?.dept&&!taking(user))
  const session=sessions.get(sid)
  delete session.presence
  session.room=token()
  const tree=all('SELECT tree FROM charts WHERE org=?',user.org)[0]?.tree
  const paths=tree?hierarchy(tree):[]
  if(!paths.some(p=>p.split(' / ').at(-1)===user.dept))paths.push(user.dept)
  return res.end(office(user,session.room,e,mapMarkup(paths,user.dept,e),progression.avatar(user)))
 }
 if(req.method==='GET'&&path==='/'){
  // 로그인 화면 없이 첫 관리자로 들어간다
  if(!current()&&demoAdmin()){const id=demoAdmin();signIn(res,id);return home('',url.searchParams,all('SELECT * FROM users WHERE id=?',id)[0])}
  return home('',url.searchParams)
 }
 if(req.method==='GET'&&path.startsWith('/media/video/')){
  const u=current()
  requireOk(u&&!taking(u))
  return clips.play(req,res,u,path.slice(13))
 }
 requireOk(req.method==='POST'&&req.headers.origin==='http://'+host)
 if(path==='/media/video')return await clips.save(req,res,current,url.searchParams)
 if(path==='/doc/extract'){
  const u=current()
  requireOk(u&&!u.dept)
  return await docsUpload(req,res,url.searchParams)
 }
 let raw=''
 req.setEncoding('utf8')
 for await(const chunk of req){raw+=chunk;requireOk(raw.length<120000)}
 const body=Object.fromEntries(new URLSearchParams(raw))
 const get=k=>{const v=body[k]?.trim();requireOk(v&&v.length<=(k==='source'?8000:256)&&!v.includes('\0'));return v}
 const u=current(),n=body.n
 let back='/'
 if(path==='/voice'||path==='/coach'){
  requireOk(u)
  const permitted=()=>taking(u)?null:all("SELECT * FROM lessons WHERE n=? AND org=? AND (?='' OR (dept=? AND state='배포'))",n,u.org,u.dept,u.dept)[0]
  const lesson=permitted()
  requireOk(lesson)
  const items=JSON.parse(lesson.items)
  checkStory(items,lesson.source)
  if(path==='/coach'){
   const scene=items[get('scene')]?.scene
   requireOk(scene&&['0','1','2'].includes(body.scene))
   const result=await feedback(get('reply'),scene.quote,process.env.LOCAL_MODEL)
   requireOk(current()&&permitted()?.items===lesson.items)
   res.setHeader('Content-Type','application/json')
   return res.end(JSON.stringify({...result,quote:scene.quote}))
  }
  const lines=items.slice(0,3).map(item=>item.scene.caption)
  requireOk(JSON.stringify(lines)===body.lines)
  const audio=await speech(lines)
  requireOk(current()&&permitted()?.items===lesson.items)
  res.setHeader('Content-Type','application/json')
  return res.end(JSON.stringify(audio))
 }
 if(path==='/sync'){
  requireOk(u?.dept&&!taking(u))
  const result=sync(sessions,sid,u,body,()=>progression.shown(u))
  res.setHeader('Content-Type','application/json')
  return res.end(JSON.stringify(result))
 }
 if(path==='/logout')sessions.delete(sid)
 else if(path==='/as'){
  const target=all('SELECT * FROM users WHERE id=? AND active=1',get('id'))[0]
  requireOk(u&&target&&target.org===u.org)
  sessions.delete(sid)
  signIn(res,target.id)
 }
 else if(['/login','/create','/join'].includes(path)){
 requireOk(failures++<30)
 const id=get('id'),pw=body.pw
 requireOk(pw?.length>=12&&pw.length<=256)
 if(path==='/login'){
 const v=all('SELECT * FROM users WHERE id=? AND active=1',id)[0]
 const hash=scryptSync(pw,v?.salt||token(),64)
 requireOk(v&&timingSafeEqual(hash,v.pw))
 }else{
 const salt=token()
 let org=token(),dept='',company
 if(path==='/create'){requireOk(get('key')===key);company=get('company')}
 else{
 const v=all('SELECT * FROM invites WHERE code=? AND id=? AND expires>?',get('code'),id,Date.now())[0]
 requireOk(v)
 ;({org,dept,company}=v)
 }
 run('INSERT INTO users VALUES(?,?,?,?,?,?,1)',id,org,company,dept,salt,scryptSync(pw,salt,64))
 if(dept)run('DELETE FROM invites WHERE code=?',body.code.trim())
 }
 failures--
 const s=token()
 sessions.delete(sid)
 sessions.set(s,{id,until:Date.now()+28800000})
 res.setHeader('Set-Cookie','oq='+s+'; HttpOnly; SameSite=Strict; Path=/')
 }else{
 requireOk(u)
 const {org,dept}=u
 if(path==='/post'||path.startsWith('/board/')){
  requireOk(!taking(u))
  back=bulletin.post(path,u,body)
 }
 else if(path==='/media/scene')clips.scene(u,n,get)
 else if(path.startsWith('/doc/'))library.post(path,u,n,get)
 else if(path.startsWith('/game/')){
  requireOk(!taking(u))
  await arcade.post(path,u,n,get,()=>Boolean(current()))
 }
 else if(path.startsWith('/drill/'))practice.post(path,u,n,get,body.drawing)
 else if(path.startsWith('/growth/')){
  requireOk(!taking(u))
  progression.post(path,u,body)
 }
 else if(path.startsWith('/roleplay/')){
  requireOk(!taking(u))
  back=roles.post(path,u,n,get)
 }
 else if(path==='/ask'||path==='/play'){
 requireOk(dept&&!taking(u))
 if(path==='/ask'){
  const question=get('question')
  const before=JSON.stringify(library.search(u,question))
  const result=await library.answer(u,question)
  requireOk(current()&&before===JSON.stringify(library.search(u,question)))
  return home('<p>'+e(question)+'</p>'+result)
 }
 const stage=all('SELECT count(*) AS total FROM plays WHERE id=?',u.id)[0].total
 const choice=get('choice')
 requireOk(n===String(stage)&&scenarios[stage]?.choices.some((_,i)=>String(i)===choice))
 run('INSERT INTO plays VALUES(?,?,?)',u.id,stage,Number(choice))
 }else if(path==='/start'){
 const l=all("SELECT * FROM lessons WHERE org=? AND dept=? AND n=? AND state='배포'",org,dept,n)[0],kind=get('kind')
 requireOk(dept&&l&&!taking(u))
 const scored=all('SELECT 1 FROM scores WHERE n=? AND id=?',l.n,u.id).length
 const measure=all('SELECT * FROM measures WHERE n=? AND id=?',l.n,u.id)[0]
 requireOk(kind==='pre'?!scored&&!measure:kind==='submit'?!cleared(tries(l.n,u.id),l):kind==='later'&&measure?.due&&measure.later==null&&measure.due<=Date.now())
 run('INSERT OR REPLACE INTO exams VALUES(?,?,?)',u.id,l.n,kind)
 for(const session of sessions.values())if(session.id===u.id){
  delete session.presence
  delete session.room
 }
 }else if(['/pre','/submit','/later'].includes(path)){
 const l=all("SELECT * FROM lessons WHERE org=? AND dept=? AND n=? AND state='배포'",org,dept,n)[0]
 const exam=taking(u)
 requireOk(dept&&l&&exam?.n===l.n&&'/'+exam.kind===path)
 const marks=JSON.parse(l.items).map(({answer,choices},i)=>Number(choices.length?answer===get('a'+i):answer.split('|').map(x=>x.trim()).includes(get('a'+i)))).join('')
 const score=marks.replaceAll('0','').length
 if(path==='/pre'){
  requireOk(!all('SELECT 1 FROM scores WHERE n=? AND id=?',l.n,u.id).length)
  run('INSERT INTO measures(n,id,pre) VALUES(?,?,?)',l.n,u.id,score)
 }else if(path==='/later'){
  requireOk(run('UPDATE measures SET later=? WHERE n=? AND id=? AND later IS NULL AND due<=?',score,l.n,u.id,Date.now()).changes)
 }else{
  const round=tries(l.n,u.id).length+1
  if(round>1)run('INSERT INTO retakes VALUES(?,?,?,?,?)',l.n,u.id,round,score,marks)
  else{
  run('INSERT INTO scores VALUES(?,?,?,?)',l.n,u.id,score,marks)
  run('UPDATE measures SET due=? WHERE n=? AND id=?',Date.now()+week,l.n,u.id)
  }
 }
 run('DELETE FROM exams WHERE id=?',u.id)
 }else{
 requireOk(!dept)
 if(path==='/invite')run('INSERT INTO invites VALUES(?,?,?,?,?,?)',token(),org,u.company,get('dept'),get('id'),Date.now()+86400000)
 else if(path==='/cancel')requireOk(run('DELETE FROM invites WHERE org=? AND code=?',org,n).changes)
 else if(path==='/disable'){
  requireOk(run("UPDATE users SET active=0 WHERE org=? AND id=? AND dept<>''",org,n).changes)
  for(const [key,s] of sessions)if(s.id===n)sessions.delete(key)
 }
 else if(path==='/chart'){
  const tree=body.tree?.trim()
  requireOk(tree&&tree.length<=5000&&!tree.includes('\0'))
  hierarchy(tree)
  run('INSERT OR REPLACE INTO charts VALUES(?,?)',org,tree)
 }
 else if(path==='/new'){
 const d=get('dept'),title=get('title'),source=get('source').replaceAll('\r','')
 db.exec('BEGIN')
 try{
 run("UPDATE lessons SET state='구판' WHERE org=? AND dept=? AND title=?",org,d,title)
 run("INSERT INTO lessons(org,dept,title,source,items,state,mode,passmark) VALUES(?,?,?,?, '[]','등록','',?)",org,d,title,source,threshold(body.passmark))
 db.exec('COMMIT')
 clips.drop()
 }catch(err){db.exec('ROLLBACK');throw err}
 }else{
 const l=all('SELECT * FROM lessons WHERE org=? AND n=?',org,n)[0]
 requireOk(l)
 let state,items=l.items,mode=l.mode,held=l.held
 if(['/ai','/mock'].includes(path)&&['등록','검수','보류'].includes(l.state)){
 const model=path==='/ai'?process.env.LOCAL_MODEL:null
 requireOk(path==='/mock'?process.env.DB===':memory:':model==='office-qwen')
 const draft=await generate(l.source,model)
 const hold=model&&!ready(draft,l.source)
 items=JSON.stringify(hold?[]:validate(draft,l.source))
 const report=model?survey(l.source):{planned:[],held:[]}
 held=model?JSON.stringify(report.held):''
 mode=model?'로컬 AI '+model+(hold?' · 문항이 될 문장 '+report.planned.length+'개, 최소 '+minimum+'개가 필요합니다. 보류 사유를 보고 매뉴얼을 나누어 다시 등록하세요.':' · 4지선다 '+draft.length+'문항'+(report.planned.length>draft.length?' (통과한 문장 '+report.planned.length+'개 중 고르게 선택)':'')):'모의 생성 (테스트 전용)'
 state=hold?'보류':'검수'
 }else if(path==='/approve'&&l.state==='검수'&&body.review==='on'&&body.revision===digest(l.items)){
 requireOk(canRelease(l))
 validate(JSON.parse(items),l.source)
 checkStory(JSON.parse(items),l.source)
 state='승인'
 }else if(path==='/publish'&&l.state==='승인'&&canRelease(l))state='배포'
 else throw Error()
 requireOk(current()&&run('UPDATE lessons SET state=?,items=?,mode=?,held=? WHERE n=? AND org=? AND state=? AND items=?',state,items,mode,held,l.n,org,l.state,l.items).changes)
 if(items!==l.items){
  run("UPDATE lessons SET visuals='' WHERE n=?",l.n) // 새 대본에는 이전 컷 선택이 맞지 않는다
  clips.drop()
 }
 }
 }
 }
 res.writeHead(303,{Location:back}).end()
 }catch{res.writeHead(400).end('<p>요청 실패. 권한, 입력값, 처리 단계 또는 로컬 모델 설정과 생성 결과를 확인하세요.</p><a href="/">돌아가기</a>')}
}).listen(port,'127.0.0.1',()=>console.log('http://'+host+' (이 PC 시연용)'))


if(process.send)process.on('disconnect',async()=>{
 if(process.env.LOCAL_MODEL==='office-qwen')await (await import('./local.mjs')).closeLocal()
 process.exit(0)
})
