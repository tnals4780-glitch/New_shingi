// 교육 만화 규칙 선택, 검수 편집, WebM 저장·검증·권한·응시 중 차단·변경 후 무효화를 확인한다
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {generate} from './quiz.mjs'
import {
 BACKGROUNDS,ACTIONS,PROPS,MAX_VIDEO_BYTES,known,pickVisual,visualsOf,isWebm,sceneAlt,revisionOf
} from './media.mjs'

// 1. 목록 상수 확인
assert.deepEqual(BACKGROUNDS,['사무실','작업장','창고','회의실','교육장'])
assert.deepEqual(ACTIONS,['설명','확인','조립','기록','멈춤'])
assert.deepEqual(PROPS,['공구','서류','상자','보호구','모니터'])
assert.equal(MAX_VIDEO_BYTES,20*1024*1024)

// 2. 낱말 목록 기반 자동 선택 및 결정성 확인
assert.deepEqual(pickVisual('안녕하세요.'),{bg:'사무실',action:'설명',prop:'서류'})
assert.deepEqual(pickVisual('연결 나사 3EA 조립합니다.'),{bg:'작업장',action:'조립',prop:'공구'})
assert.deepEqual(pickVisual('창고에 상자를 적재하기 전에 보호구를 확인합니다.'),{bg:'창고',action:'확인',prop:'보호구'})
assert.deepEqual(pickVisual('회의실에서 안건을 기록하고 모니터로 공유합니다.'),{bg:'회의실',action:'기록',prop:'모니터'})
assert.deepEqual(pickVisual('교육장에서는 위험 설비를 즉시 멈춤합니다.'),{bg:'교육장',action:'멈춤',prop:'서류'})
assert.deepEqual(pickVisual('사무실 서류를 확인합니다.'),{bg:'사무실',action:'확인',prop:'서류'})
assert.deepEqual(
 pickVisual('작업장에서 볼트와 렌치로 조립합니다.'),
 pickVisual('작업장에서 볼트와 렌치로 조립합니다.')
)

// quote 우선, caption 보조, 관리자 지정 우선 확인
const sampleItems=[
 {scene:{caption:'어떤 업무 규칙을 확인해야 할까요?',quote:'연결 나사 3EA 조립합니다.'}},
 {scene:{caption:'창고에서 상자를 보관합니다.',quote:'보통 문장입니다.'}},
 {scene:{caption:'확인 완료',quote:'안전모와 장갑을 착용하고 멈춤 버튼을 누릅니다.'}},
]
const lessonOf=(items,visuals='')=>({title:'규칙',source:'보고는 당일 합니다.',items:JSON.stringify(items),visuals})
const autoVisuals=visualsOf(lessonOf(sampleItems))
assert.deepEqual(autoVisuals[0],{bg:'작업장',action:'조립',prop:'공구'})
assert.deepEqual(autoVisuals[1],{bg:'창고',action:'설명',prop:'상자'})
assert.deepEqual(autoVisuals[2],{bg:'사무실',action:'멈춤',prop:'보호구'})
const overridden=visualsOf(lessonOf(sampleItems,JSON.stringify({1:{bg:'교육장',action:'기록',prop:'모니터'}})))
assert.deepEqual(overridden[1],{bg:'교육장',action:'기록',prop:'모니터'})
assert.deepEqual(overridden[0],autoVisuals[0])

// 목록 밖 값 거절
assert.ok(known({bg:'창고',action:'멈춤',prop:'상자'}))
for(const bad of [
 {bg:'우주',action:'설명',prop:'서류'},
 {bg:'사무실',action:'점프',prop:'서류'},
 {bg:'사무실',action:'설명',prop:'망토'},
 {bg:'',action:'설명',prop:'서류'},
 {bg:'toString',action:'설명',prop:'서류'},
 {bg:null,action:'설명',prop:'서류'},
]){
 assert.ok(!known(bad),`목록 밖 값 거절 실패: ${JSON.stringify(bad)}`)
}

// 대체 글 확인
const alt=sceneAlt(0,sampleItems[0].scene,autoVisuals[0])
assert.match(alt,/장면 1/)
assert.match(alt,/작업장/)
assert.match(alt,/조립/)
assert.match(alt,/공구/)
assert.match(alt,/어떤 업무 규칙/)

// 내용·그림 변경 시 revision 변경 확인
const baseLesson=lessonOf(sampleItems),rev0=revisionOf(baseLesson)
assert.equal(rev0,revisionOf(lessonOf(sampleItems)))
for(const change of [{title:'규칙2'},{source:'보고는 내일 합니다.'},{items:JSON.stringify([sampleItems[1],sampleItems[0],sampleItems[2]])},{visuals:JSON.stringify({1:{bg:'교육장',action:'기록',prop:'모니터'}})}])assert.notEqual(rev0,revisionOf({...baseLesson,...change}))

// 3. WebM 형식·용량 검사
const makeEbml=(docType,extra=Buffer.from([0x18,0x53,0x80,0x67,0x80]))=>{
 const dt=Buffer.from(docType,'ascii')
 const body=Buffer.concat([
  Buffer.from([0x42,0x86,0x81,0x01]),
  Buffer.from([0x42,0x82,0x80|dt.length]),
  dt,
 ])
 return Buffer.concat([Buffer.from([0x1a,0x45,0xdf,0xa3,0x80|body.length]),body,extra])
}
const fakeWebm=makeEbml('webm')
const fakeMkv=makeEbml('matroska')
assert.equal(isWebm(fakeWebm),true)
assert.equal(isWebm(readFileSync('demo/lesson.webm')),true)
assert.equal(isWebm(fakeMkv),false)
assert.equal(isWebm(Buffer.alloc(0)),false)
assert.equal(isWebm(Buffer.from('<html>hi</html>')),false)
assert.equal(isWebm(Buffer.from([0x00,0x00,0x00,0x18,0x66,0x74,0x79,0x70,0x6d,0x70,0x34,0x32])),false)
assert.equal(isWebm(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])),false)
assert.equal(isWebm(Buffer.concat([fakeWebm,Buffer.alloc(MAX_VIDEO_BYTES)])),false)

// 4. 실제 서버 통합 테스트
const pw='example-passphrase'
const source='연결 나사 3EA 조립합니다.\n창고에서 상자를 적재합니다.\n보고는 당일 제출합니다.'
const items=await generate(source)
const dir=mkdtempSync(join(tmpdir(),'oq-media-')),file=join(dir,'t.db'),port='3292',origin='http://127.0.0.1:'+port
async function serve(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 return async()=>{const gone=once(child,'exit');child.kill();await gone}
}
// 기존 스키마 DB 생성 후 데이터 보존 확인
let stop=await serve()
await stop()
const db=new DatabaseSync(file)
for(const [id,org,dept] of [['boss','A',''],['kim','A','교육'],['park','A','개발'],['rival','B',''],['spy','B','교육']])
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'회사',dept,'salt',scryptSync(pw,'salt',64))
// n=1: 배포 과정, n=2: 검수 과정, n=3: 다른 회사 배포 과정
db.prepare("INSERT INTO lessons(n,org,dept,title,source,items,state,mode) VALUES(1,'A','교육','조립 안전',?,?,'배포','모의')").run(source,JSON.stringify(items))
db.prepare("INSERT INTO lessons(n,org,dept,title,source,items,state,mode) VALUES(2,'A','교육','검수 과정',?,?,'검수','모의')").run(source,JSON.stringify(items))
db.prepare("INSERT INTO lessons(n,org,dept,title,source,items,state,mode) VALUES(3,'B','교육','타사 과정',?,?,'배포','모의')").run(source,JSON.stringify(items))
db.close()

stop=await serve()
try{
 const login=async id=>{
  const r=await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id,pw})})
  assert.equal(r.status,303)
  const cookie=r.headers.get('set-cookie').split(';')[0]
  return {
   cookie,
   req:async(to='',data={},expected=to?303:200)=>{
    const r=await fetch(origin+'/'+to,{headers:{origin,cookie},redirect:'manual',...(to?{method:'POST',body:new URLSearchParams(data)}:{})})
    assert.equal(r.status,expected,to+' '+r.status)
    return r.text()
   },
   upload:async(n,body,contentType='video/webm')=>{
    const revision=(await boss.req()).match(new RegExp('data-n="'+n+'" data-revision="(\\w+)"'))?.[1]??'x'
    return fetch(origin+'/media/video?n='+n+'&revision='+revision,{method:'POST',headers:{origin,cookie,'content-type':contentType},body})
   },
   video:async(n,headers={})=>{
    return fetch(origin+'/media/video/'+n,{headers:{cookie,...headers}})
   }
  }
 }
 const [boss,kim,park,rival,spy]=await Promise.all(['boss','kim','park','rival','spy'].map(login))

 // 기존 데이터 보존 및 대체 글·자막 표시 확인
 const kimHome=await kim.req()
 assert.match(kimHome,/조립 안전/)
 assert.match(kimHome,/role="img"[^>]*aria-label="장면 1: 배경 작업장, 동작 조립, 소품 공구/)
 assert.match(kimHome,/<figcaption>어떤 업무 규칙을 확인해야 할까요\?/)
 // 저장된 영상이 아직 없으면 src가 없는 video와 기존 만들기 버튼이 보인다
 assert.doesNotMatch(kimHome,/src="\/media\/video\/1"/)
 assert.match(kimHome,/자막·음성 영상 만들기/)

 // 검수 화면에서 컷 그림 변경: 권한·목록 밖 값·배포 후 차단
 await kim.req('media/scene',{n:2,cut:0,bg:'회의실',action:'확인',prop:'모니터'},400)
 await park.req('media/scene',{n:2,cut:0,bg:'회의실',action:'확인',prop:'모니터'},400)
 await rival.req('media/scene',{n:2,cut:0,bg:'회의실',action:'확인',prop:'모니터'},400)
 await spy.req('media/scene',{n:2,cut:0,bg:'회의실',action:'확인',prop:'모니터'},400)
 await boss.req('media/scene',{n:2,cut:0,bg:'바다',action:'확인',prop:'모니터'},400)
 await boss.req('media/scene',{n:2,cut:0,bg:'회의실',action:'수영',prop:'모니터'},400)
 await boss.req('media/scene',{n:2,cut:0,bg:'회의실',action:'확인',prop:'방패'},400)
 await boss.req('media/scene',{n:2,cut:3,bg:'회의실',action:'확인',prop:'모니터'},400)
 // 배포된 과정(n=1)은 바꿀 수 없다
 await boss.req('media/scene',{n:1,cut:0,bg:'회의실',action:'확인',prop:'모니터'},400)
 // 검수 과정(n=2)은 자기 회사 관리자가 바꿀 수 있다
 await boss.req('media/scene',{n:2,cut:0,bg:'회의실',action:'확인',prop:'모니터'})
 const bossHome=await boss.req()
 assert.match(bossHome,/aria-label="장면 1: 배경 회의실, 동작 확인, 소품 모니터/)
 // 검수 중인 과정만 컷 그림 편집 폼이 보이고 배포된 과정에는 보이지 않는다
 assert.match(bossHome,/class="scene-edit"/)
 assert.doesNotMatch(bossHome.slice(bossHome.indexOf('조립 안전 #1')),/scene-edit/)

 // WebM 영상 업로드: 권한, 형식, 용량
 assert.equal((await kim.upload(1,fakeWebm)).status,400)
 assert.equal((await park.upload(1,fakeWebm)).status,400)
 assert.equal((await rival.upload(1,fakeWebm)).status,400)
 assert.equal((await spy.upload(1,fakeWebm)).status,400)
 assert.equal((await boss.upload(3,fakeWebm)).status,400) // 다른 회사 과정
 assert.equal((await boss.upload(1,Buffer.from('not webm'),'video/webm')).status,400)
 assert.equal((await boss.upload(1,fakeMkv,'video/webm')).status,400)
 assert.equal((await boss.upload(1,fakeWebm,'video/mp4')).status,400)
 // 20MB 제한: 크기를 밝힌 요청은 본문 없이도 바로, 밝히지 않은 요청은 한도를 넘자마자 끊는다
 const revision1=(await boss.req()).match(/data-n="1" data-revision="(\w+)"/)[1]
 const raw=(headers,feed)=>new Promise((resolve,reject)=>{
  const r=request(origin+'/media/video?n=1&revision='+revision1,{method:'POST',headers:{origin,cookie:boss.cookie,'content-type':'video/webm',...headers}},res=>{clearTimeout(timer);resolve(res.statusCode);r.destroy()})
  const timer=setTimeout(()=>{r.destroy();reject(Error('본문을 계속 기다림'))},5000)
  r.on('error',()=>{})
  feed(r)
 })
 assert.equal(await raw({'content-length':MAX_VIDEO_BYTES+1},r=>r.flushHeaders()),413)
 assert.equal(await raw({},r=>{r.write(fakeWebm);r.write(Buffer.alloc(MAX_VIDEO_BYTES))}),413) // 요청을 끝내지 않아도 거절한다

 // 정상 저장 (n=1 배포 과정, n=2 검수 과정)
 const up1=await boss.upload(1,fakeWebm,'video/webm;codecs=vp8,opus')
 assert.equal(up1.status,200)
 const up2=await boss.upload(2,fakeWebm,'video/webm')
 assert.equal(up2.status,200)

 // 학습자 화면에서 저장된 영상 바로 재생 + 자막 유지
 const kimAfter=await kim.req()
 assert.match(kimAfter,/src="\/media\/video\/1"/)
 assert.doesNotMatch(kimAfter,/자막·음성 영상 만들기/) // 저장된 영상이 있으면 다시 만들지 않는다

 // 정상 조회 및 Range 조회
 const got=await kim.video(1)
 assert.equal(got.status,200)
 assert.equal(got.headers.get('content-type'),'video/webm')
 assert.equal(got.headers.get('x-content-type-options'),'nosniff')
 assert.deepEqual(Buffer.from(await got.arrayBuffer()),fakeWebm)
 const ranged=await kim.video(1,{range:'bytes=0-3'})
 assert.equal(ranged.status,206)
 assert.deepEqual(Buffer.from(await ranged.arrayBuffer()),fakeWebm.subarray(0,4))

 assert.equal(ranged.headers.get('content-range'),'bytes 0-3/'+fakeWebm.length)
 const last=await kim.video(1,{range:'bytes=-5'})
 assert.deepEqual(Buffer.from(await last.arrayBuffer()),fakeWebm.subarray(-5))
 const open=await kim.video(1,{range:'bytes=2-'})
 assert.deepEqual(Buffer.from(await open.arrayBuffer()),fakeWebm.subarray(2))
 for(const range of ['bytes=5-2','bytes=9999-','bytes=-0','bytes=-','bytes=0-1,3-4','items=0-1','bytes=99999999999999999999-']){
  const r=await kim.video(1,{range})
  assert.equal(r.status,416,range)
  assert.equal(r.headers.get('content-range'),'bytes */'+fakeWebm.length)
 }

 // 다른 회사·부서·미로그인·미배포 직접 URL 차단
 assert.equal((await fetch(origin+'/media/video/1')).status,400)
 assert.equal((await park.video(1)).status,400)
 assert.equal((await rival.video(1)).status,400)
 assert.equal((await spy.video(1)).status,400)
 assert.equal((await kim.video(3)).status,400)
 assert.equal((await boss.video(3)).status,400) // 다른 회사 관리자도 차단
 assert.equal((await kim.video(2)).status,400) // 검수 중인 과정은 학습자에게 차단
 assert.equal((await boss.video(2)).status,200) // 자기 회사 관리자는 검수 중에도 확인 가능

 // 시험 응시 중 차단
 await kim.req('start',{n:1,kind:'submit'})
 assert.equal((await kim.video(1)).status,400)
 const examAnswers=Object.fromEntries(items.map((item,i)=>['a'+i,item.answer]))
 await kim.req('submit',{n:1,...examAnswers})
 assert.equal((await kim.video(1)).status,200)

 // 검수 화면에서 그림 선택 변경 시 기존 영상 무효화
 const stale=(await boss.req()).match(/data-n="2" data-revision="(\w+)"/)[1]
 await boss.req('media/scene',{n:2,cut:1,bg:'창고',action:'기록',prop:'상자'})
 assert.equal((await boss.video(2)).status,400)
 assert.doesNotMatch(await boss.req(),/src="\/media\/video\/2"/)

 // 그림을 바꾸기 전 화면에서 만든 영상은 새 그림의 영상으로 저장되지 않는다
 assert.equal((await fetch(origin+'/media/video?n=2&revision='+stale,{method:'POST',headers:{origin,cookie:boss.cookie,'content-type':'video/webm'},body:fakeWebm})).status,400)
 // 쓸 수 없게 된 영상은 DB에 남기지 않는다
 const stored=()=>{const db=new DatabaseSync(file);try{return db.prepare('SELECT n FROM videos ORDER BY n').all().map(v=>v.n)}finally{db.close()}}
 assert.deepEqual(stored(),[1])

 // 과정 내용 변경 시 기존 영상 무효화
 const db2=new DatabaseSync(file)
 db2.prepare("UPDATE lessons SET source=? WHERE n=1").run(source+'\n추가 문장입니다.')
 db2.close()
 assert.equal((await kim.video(1)).status,400)
 const afterChange=await kim.req()
 assert.doesNotMatch(afterChange,/src="\/media\/video\/1"/)
 assert.match(afterChange,/자막·음성 영상 만들기/)

 // 제목·문항 구성이 바뀌어도 기존 영상은 무효화된다
 assert.equal((await boss.upload(1,fakeWebm)).status,200)
 const db3=new DatabaseSync(file)
 db3.prepare("UPDATE lessons SET title='조립 안전 개정' WHERE n=1").run()
 db3.close()
 assert.equal((await kim.video(1)).status,400)
 assert.equal((await boss.upload(1,fakeWebm)).status,200)
 const db4=new DatabaseSync(file)
 db4.prepare('UPDATE lessons SET items=? WHERE n=1').run(JSON.stringify([...items].reverse()))
 db4.close()
 assert.equal((await kim.video(1)).status,400)

 // 같은 제목으로 새로 등록하면 구판의 영상을 지운다
 assert.equal((await boss.upload(1,fakeWebm)).status,200)
 assert.deepEqual(stored(),[1])
 await boss.req('new',{dept:'교육',title:'조립 안전 개정',source,passmark:80})
 assert.deepEqual(stored(),[])

 // CSP에 media-src 'self' blob: 포함 확인
 const csp=(await fetch(origin+'/')).headers.get('content-security-policy')
 assert.match(csp,/media-src 'self' blob:/)
}finally{
 await stop()
 rmSync(dir,{recursive:true,force:true})
}
// 5. 그림·영상 컬럼이 없던 기존 DB가 그대로 열리고 데이터가 남는지 확인
const oldDir=mkdtempSync(join(tmpdir(),'oq-media-old-')),oldFile=join(oldDir,'old.db'),oldPort='3291'
{
 const old=new DatabaseSync(oldFile)
 old.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,org TEXT,company TEXT,dept TEXT,salt TEXT,pw BLOB,active INTEGER DEFAULT 1);
 CREATE TABLE lessons(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,source TEXT,items TEXT,state TEXT,mode TEXT);
 CREATE TABLE scores(n INTEGER,id TEXT,score INTEGER,PRIMARY KEY(n,id));`)
 old.prepare("INSERT INTO users VALUES('boss','A','회사','','salt',?,1)").run(Buffer.alloc(0))
 old.prepare("INSERT INTO lessons(n,org,dept,title,source,items,state,mode) VALUES(1,'A','교육','옛 과정',?,?,'배포','')").run(source,JSON.stringify(items))
 old.close()
}
try{
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:oldPort,DB:oldFile,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 try{
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
  assert.equal((await fetch('http://127.0.0.1:'+oldPort+'/')).status,200)
 }finally{const gone=once(child,'exit');child.kill();await gone}
 const check=new DatabaseSync(oldFile)
 const cols=check.prepare('PRAGMA table_info(lessons)').all().map(c=>c.name)
 assert.ok(cols.includes('visuals')&&cols.includes('passmark')&&cols.includes('held'))
 const row=check.prepare('SELECT title,visuals FROM lessons WHERE n=1').get()
 assert.equal(row.title,'옛 과정')
 assert.equal(row.visuals,'')
 check.close()
}finally{
 rmSync(oldDir,{recursive:true,force:true})
}
