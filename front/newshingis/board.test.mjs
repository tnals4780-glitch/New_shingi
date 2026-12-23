// 부서 게시판: 제목, 기존 글 표시, 상세·댓글, 권한, 공지, 검색, 쪽 나누기, 이스케이프, 길이 제한
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
const pw='example-passphrase'
const dir=mkdtempSync(join(tmpdir(),'oq-board-')),file=join(dir,'board.db'),port='3294',origin='http://127.0.0.1:'+port
const people=[['boss','A',''],['kim','A','교육'],['lee','A','교육'],['park','A','개발'],['rival','B',''],['spy','B','교육']]
const oldMessage='<b>기존 글</b> '+'가'.repeat(60)
{
 const db=new DatabaseSync(file)
 db.exec('CREATE TABLE posts(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,author TEXT,message TEXT);CREATE TABLE users(id TEXT PRIMARY KEY,org TEXT,company TEXT,dept TEXT,salt TEXT,pw BLOB,active INTEGER DEFAULT 1);')
 db.prepare('INSERT INTO posts VALUES(1,?,?,?,?)').run('A','교육','kim',oldMessage)
 for(const [id,org,dept] of people)db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'회사',dept,'salt',scryptSync(pw,'salt',64))
 db.close()
}
async function serve(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 return async()=>{const gone=once(child,'exit');child.kill();await gone}
}
const rows=(sql,...a)=>{const db=new DatabaseSync(file);try{return db.prepare(sql).all(...a)}finally{db.close()}}
const one=(sql,...a)=>rows(sql,...a)[0]
const boardOf=html=>{
 const start=html.indexOf('id="board"')
 assert.ok(start>=0,'게시판 영역 없음')
 const end=html.indexOf('</section>',start)
 assert.ok(end>start,'게시판 영역 끝 없음')
 return html.slice(start,end)
}
const articles=html=>(boardOf(html).match(/<article/g)||[]).length
let stop=await serve()
try{
 const users={}
 for(const [id,org,dept] of people){
  const r=await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id,pw})})
  assert.equal(r.status,303,'로그인 '+id)
  const cookie=r.headers.get('set-cookie').split(';')[0]
  const get=async path=>{const r=await fetch(origin+path,{headers:{origin,cookie},redirect:'manual'});return {status:r.status,text:await r.text()}}
  const post=async(path,data={},expected=303)=>{
   const r=await fetch(origin+'/'+path,{headers:{origin,cookie},redirect:'manual',method:'POST',body:new URLSearchParams(data)})
   assert.equal(r.status,expected,path+' '+JSON.stringify(data)+' by '+id)
   return r.text()
  }
  users[id]={id,org,dept,get,post}
 }
 const page=async(user,path='/')=>{
  const r=await users[user].get(path)
  assert.equal(r.status,200,path+' by '+user)
  return r.text
 }
 const deniedGet=async(user,path)=>{
  const r=await users[user].get(path)
  assert.equal(r.status,400,path+' by '+user)
 }
 const create=async(user,title,message)=>{
  const data={message}
  if(title!==undefined)data.title=title
  await users[user].post('post',data)
  return one('SELECT max(n) AS n FROM posts').n
 }
 const comment=async(user,n,message)=>{
  await users[user].post('board/comment',{n,message})
  return one('SELECT max(id) AS id FROM comments').id
 }
 // 기존 DB가 그대로 열리고 기존 글이 제목 대신 본문 앞부분으로 보인다
 const cols=rows('PRAGMA table_info(posts)').map(c=>c.name)
 for(const c of ['title','deleted','pinned'])assert.ok(cols.includes(c),'기존 posts에 '+c+' 추가')
 assert.equal(one('SELECT message FROM posts WHERE n=1').message,oldMessage)
 let html=await page('kim')
 let board=boardOf(html)
 assert.match(board,/&lt;b&gt;기존 글&lt;\/b&gt; 가+…/)
 assert.ok(!html.includes('<b>기존 글</b>'),'본문 이스케이프')
 assert.ok(board.includes('가'.repeat(60)),'기존 본문 유지')
 for(const user of ['park','spy','rival'])assert.doesNotMatch(boardOf(await page(user)),/기존 글/)
 assert.match(await page('kim','/?post=1'),/&lt;b&gt;기존 글&lt;\/b&gt;/)
 await page('boss','/?post=1')
 for(const user of ['park','spy','rival'])await deniedGet(user,'/?post=1')
 // 글 등록: 제목과 본문이 이스케이프되고 다른 부서·회사에는 보이지 않는다
 const first=await create('kim','제목 <i>하나</i>','본문 <script>x</script>')
 assert.equal(one('SELECT title FROM posts WHERE n=?',first).title,'제목 <i>하나</i>')
 board=boardOf(await page('kim'))
 assert.ok(board.includes('제목 &lt;i&gt;하나&lt;/i&gt;'))
 assert.ok(board.includes('본문 &lt;script&gt;x&lt;/script&gt;'))
 assert.ok(!board.includes('<script>x</script>'))
 assert.ok(boardOf(await page('lee')).includes('제목 &lt;i&gt;하나&lt;/i&gt;'))
 assert.doesNotMatch(boardOf(await page('park')),/제목 &lt;i&gt;하나/)
 for(const user of ['spy','rival'])assert.doesNotMatch(boardOf(await page(user)),/제목 &lt;i&gt;하나/)
 assert.match(await page('lee','/?post='+first),/본문 &lt;script&gt;x&lt;\/script&gt;/)
 board=boardOf(await page('boss'))
 assert.ok(board.includes('제목 &lt;i&gt;하나&lt;/i&gt;')&&board.includes('교육'),'관리자는 회사 글을 본다')
 for(const user of ['park','spy','rival'])await deniedGet(user,'/?post='+first)
 // 기존처럼 제목 없이 올린 글도 본문 앞부분을 제목처럼 보여준다
 const untitled=await create('lee',undefined,'제목 없는 새 글 '+'나'.repeat(40))
 board=boardOf(await page('lee'))
 assert.match(board,/제목 없는 새 글 나+…/)
 assert.equal(one('SELECT title FROM posts WHERE n=?',untitled).title,'')
 // 수정은 작성자만, 다른 부서·회사·관리자도 거절된다
 const edit={n:first,title:'바뀐 제목',message:'바뀐 본문'}
 for(const user of ['lee','park','spy','rival','boss'])await users[user].post('board/edit',edit,400)
 assert.equal(one('SELECT title FROM posts WHERE n=?',first).title,'제목 <i>하나</i>')
 await users.kim.post('board/edit',edit)
 const edited=await page('kim','/?post='+first)
 assert.ok(edited.includes('바뀐 제목')&&edited.includes('바뀐 본문'))
 await users.kim.post('board/edit',{n:first,title:'가'.repeat(101),message:'본문'},400)
 await users.kim.post('board/edit',{n:first,title:'제목',message:'가'.repeat(257)},400)
 await users.kim.post('board/edit',{n:first,title:'제목',message:''},400)
 await users.kim.post('board/edit',{n:first,title:'제목\0',message:'본문'},400)
 assert.equal(one('SELECT message FROM posts WHERE n=?',first).message,'바뀐 본문')
 await users.kim.post('post',{title:'가'.repeat(101),message:'본문'},400)
 await users.kim.post('post',{title:'제목',message:'가'.repeat(257)},400)
 await users.kim.post('post',{title:'제목',message:''},400)
 // 댓글 등록·수정·삭제와 권한
 const c1=await comment('kim',first,'댓글 <b>하나</b>')
 let detail=await page('kim','/?post='+first)
 assert.ok(detail.includes('댓글 &lt;b&gt;하나&lt;/b&gt;')&&!detail.includes('<b>하나</b>'))
 for(const user of ['park','spy','rival'])await users[user].post('board/comment',{n:first,message:'남의 댓글'},400)
 for(const user of ['park','spy','rival'])await users[user].post('board/comment',{n:first,message:'가'.repeat(257)},400)
 await users.kim.post('board/comment',{n:first,message:'가'.repeat(257)},400)
 const c2=await comment('lee',first,'이 둘째 댓글')
 await users.lee.post('board/comment-edit',{n:c1,message:'남의 댓글 수정'},400)
 for(const user of ['park','spy','rival','boss'])await users[user].post('board/comment-edit',{n:c2,message:'권한 없는 수정'},400)
 await users.kim.post('board/comment-edit',{n:c1,message:'고친 댓글'})
 detail=await page('kim','/?post='+first)
 assert.ok(detail.includes('고친 댓글')&&!detail.includes('댓글 &lt;b&gt;하나'))
 for(const user of ['kim','park','spy','rival'])await users[user].post('board/comment-delete',{n:c2},400)
 await users.lee.post('board/comment-delete',{n:c2})
 detail=await page('lee','/?post='+first)
 assert.ok(!detail.includes('이 둘째 댓글'))
 await users.lee.post('board/comment-edit',{n:c2,message:'삭제 댓글 수정'},400)
 await users.lee.post('board/comment-delete',{n:c2},400)
 const c3=await comment('kim',first,'관리자가 지울 댓글')
 for(const user of ['park','spy','rival'])await users[user].post('board/comment-delete',{n:c3},400)
 await users.boss.post('board/comment-delete',{n:c3})
 assert.ok(!(await page('kim','/?post='+first)).includes('관리자가 지울 댓글'))
 // 삭제: 작성자와 같은 회사 관리자만. 삭제한 글은 목록·상세·댓글에서 사라진다
 const commentsBefore=rows('SELECT count(*) AS total FROM comments WHERE post=?',first)[0].total
 assert.ok(commentsBefore>=1)
 for(const user of ['lee','park','spy','rival'])await users[user].post('board/delete',{n:first},400)
 await users.boss.post('board/delete',{n:first})
 for(const user of ['kim','lee','boss']){
  assert.ok(!boardOf(await page(user)).includes('바뀐 제목'),'삭제 글 목록 제외 '+user)
  await deniedGet(user,'/?post='+first)
 }
 for(const user of ['kim','spy','rival'])await users[user].post('board/comment',{n:first,message:'삭제 글 댓글'},400)
 await users.kim.post('board/comment-delete',{n:c1},400)
 const own=await create('kim','직접 지울 글','직접 지울 본문')
 await users.kim.post('board/delete',{n:own})
 await deniedGet('kim','/?post='+own)
 const parkPost=await create('park','개발 글','개발 본문')
 await deniedGet('kim','/?post='+parkPost)
 await users.kim.post('board/edit',{n:parkPost,title:'x',message:'y'},400)
 await users.kim.post('board/delete',{n:parkPost},400)
 await users.rival.post('board/delete',{n:parkPost},400)
 await users.park.post('board/delete',{n:parkPost})
 // 공지 고정·해제는 관리자만, 공지는 목록 맨 위에 온다
 const older=await create('kim','공지 대상 글','공지 대상 본문')
 const newer=await create('kim','최신 일반 글','최신 일반 본문')
 for(const user of ['kim','lee','park','spy','rival'])await users[user].post('board/pin',{n:older},400)
 await users.boss.post('board/pin',{n:older})
 board=boardOf(await page('kim'))
 assert.ok(board.includes('[공지]')&&board.indexOf('공지 대상 글')<board.indexOf('최신 일반 글'))
 assert.ok(board.slice(board.indexOf('<article'),board.indexOf('</article>')).includes('공지 대상 글'),'공지가 첫 글')
 await users.kim.post('board/unpin',{n:older},400)
 assert.ok(boardOf(await page('kim')).includes('[공지]'))
 await users.boss.post('board/unpin',{n:older})
 board=boardOf(await page('kim'))
 assert.ok(!board.includes('[공지]')&&board.indexOf('최신 일반 글')<board.indexOf('공지 대상 글'))
 assert.equal(one('SELECT pinned FROM posts WHERE n=?',older).pinned,0)
 // 검색: 제목과 본문, 부서·회사 범위, 삭제 글 제외, LIKE 특수문자와 길이 제한
 await create('kim','검색 표식 제목','본문에는 다른말')
 await create('park','개발 전용 표식','개발 본문 표식')
 const gone=await create('kim','삭제 검색 표식','삭제 검색 본문')
 await users.kim.post('board/delete',{n:gone})
 const q=async(user,text)=>{const r=await users[user].get('/?q='+encodeURIComponent(text));assert.equal(r.status,200,text+' by '+user);return boardOf(r.text)}
 const results=html=>{const i=html.indexOf('<article');return i<0?'':html.slice(i)}
 board=await q('kim','검색 표식 제목')
 assert.ok(results(board).includes('검색 표식 제목')&&!results(board).includes('개발 전용 표식'))
 assert.ok(results(await q('kim','본문에는 다른말')).includes('검색 표식 제목'))
 assert.ok(!results(await q('kim','개발 본문 표식')).includes('개발 전용 표식'))
 assert.ok(results(await q('park','개발 본문 표식')).includes('개발 전용 표식'))
 assert.ok(!results(await q('park','검색 표식 제목')).includes('검색 표식 제목'))
 assert.ok(results(await q('boss','개발 전용 표식')).includes('개발 전용 표식'))
 assert.ok(results(await q('boss','검색 표식 제목')).includes('검색 표식 제목'))
 assert.ok(!results(await q('boss','삭제 검색 표식')).includes('삭제 검색 표식'))
 assert.ok(!results(await q('kim','삭제 검색 표식')).includes('삭제 검색 표식'))
 assert.doesNotMatch(await q('spy','검색 표식 제목'),/<article/)
 assert.doesNotMatch(await q('kim','%'),/<article/)
 assert.doesNotMatch(await q('kim','_'),/<article/)
 const searchHtml=await page('kim','/?q='+encodeURIComponent('<b>검색'))
 assert.ok(boardOf(searchHtml).includes('&lt;b&gt;검색'))
 const tooLongSearch=await users.kim.get('/?q='+encodeURIComponent('가'.repeat(101)))
 assert.equal(tooLongSearch.status,400)
 // 쪽 나누기: 한 쪽 20개, 다음 쪽 이동, 잘못된 쪽 번호 거절
 for(let i=1;i<=45;i++)await users.spy.post('post',{title:'쪽글 '+String(i).padStart(2,'0'),message:'쪽 본문 '+i})
 board=await q('spy','쪽글')
 assert.equal((board.match(/<article/g)||[]).length,20)
 assert.ok(board.includes('/?q=%EC%AA%BD%EA%B8%80&amp;page=2'))
 assert.ok(board.indexOf('쪽글 45')<board.indexOf('쪽글 26')&&board.includes('쪽글 26'))
 board=boardOf(await page('spy','/?q='+encodeURIComponent('쪽글')+'&page=2'))
 assert.equal((board.match(/<article/g)||[]).length,20)
 assert.ok(board.includes('쪽글 25')&&board.includes('쪽글 06')&&!board.includes('쪽글 26'))
 board=boardOf(await page('spy','/?q='+encodeURIComponent('쪽글')+'&page=3'))
 assert.equal((board.match(/<article/g)||[]).length,5)
 assert.ok(board.includes('쪽글 05')&&board.includes('쪽글 01'))
 assert.equal(articles(await page('spy','/?page=99')),5)
 for(const bad of ['0','abc','-1']){
  const r=await users.spy.get('/?page='+bad)
  assert.equal(r.status,400,'쪽 번호 '+bad)
 }
 // 줄바꿈 본문: 브라우저는 줄바꿈을 CRLF로 보내므로 화면에서 허용한 256자가 거절되면 안 된다
 const lines=await create('kim','줄바꿈',('가'.repeat(15)+'\r\n').repeat(16).slice(0,-2))
 assert.equal(one('SELECT message FROM posts WHERE n=?',lines).message.length,255)
 // 글 이동은 게시판 위치로 간다
 assert.ok(boardOf(await page('kim')).includes('href="/?post='+lines+'#board"'))
 // 응시 중에는 게시판을 읽거나 쓸 수 없다
 const db=new DatabaseSync(file)
 db.prepare("INSERT INTO lessons(n,org,dept,title,source,items,state,mode) VALUES(900,'A','교육','시험','보고는 당일 합니다.',?,'배포','로컬 AI')").run(JSON.stringify([{q:'언제?',choices:['당일','내일'],answer:'당일',quote:'보고는 당일 합니다.',explain:'당일'}]))
 db.prepare("INSERT INTO exams VALUES('kim',900,'submit')").run()
 db.close()
 for(const path of ['/','/?post='+lines,'/?q=줄바꿈']){
  const text=await page('kim',encodeURI(path))
  assert.doesNotMatch(text,/id="board"/,'응시 중 게시판 '+path)
 }
 const before=[one('SELECT count(*) AS total FROM posts').total,one('SELECT count(*) AS total FROM comments').total]
 await users.kim.post('post',{message:'응시 중 글'},400)
 await users.kim.post('board/comment',{n:lines,message:'응시 중 댓글'},400)
 await users.kim.post('board/edit',{n:lines,title:'',message:'응시 중 수정'},400)
 await users.kim.post('board/delete',{n:lines},400)
 assert.deepEqual([one('SELECT count(*) AS total FROM posts').total,one('SELECT count(*) AS total FROM comments').total],before)
 console.log('PASS board')
}finally{
 await stop()
 rmSync(dir,{recursive:true,force:true})
}
