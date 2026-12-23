// 부서 게시판: 제목, 상세, 댓글, 권한, 공지, 검색, 쪽 나누기
const PAGE=20,TITLE_MAX=100,MESSAGE_MAX=256,COMMENT_MAX=256,SEARCH_MAX=100
const TITLE_PREVIEW=30
export function board({db,run,all,e,form,field,requireOk:check}){
 db.exec(`CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY,post INTEGER NOT NULL,author TEXT NOT NULL,message TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS comment_post ON comments(post)`)
 const columns=all('PRAGMA table_info(posts)').map(c=>c.name)
 if(!columns.includes('title'))db.exec("ALTER TABLE posts ADD COLUMN title TEXT NOT NULL DEFAULT ''")
 if(!columns.includes('deleted'))db.exec('ALTER TABLE posts ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0')
 if(!columns.includes('pinned'))db.exec('ALTER TABLE posts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0')
 const admin=u=>!u.dept
 const clean=(value,max,required=true)=>{
  const text=typeof value==='string'?value.replaceAll('\r\n','\n').trim():''
  if(!required&&!text)return ''
  check(text&&text.length<=max&&!text.includes('\0'))
  return text
 }
 const idOf=value=>{
  check(typeof value==='string'&&/^[1-9]\d{0,8}$/.test(value))
  return Number(value)
 }
 const titleOf=p=>{
  const title=p.title?.trim()
  if(title)return title
  const chars=[...p.message]
  return chars.length>TITLE_PREVIEW?chars.slice(0,TITLE_PREVIEW).join('')+'…':p.message
 }
 const inScope=(u,p)=>p.org===u.org&&(admin(u)||p.dept===u.dept)
 const findPost=(u,id)=>{
  const p=all('SELECT * FROM posts WHERE n=? AND org=?',id,u.org)[0]
  check(p&&!p.deleted&&inScope(u,p))
  return p
 }
 const escapeLike=text=>text.replaceAll('\\','\\\\').replaceAll('%','\\%').replaceAll('_','\\_')
 function listPage(u,q,pageNo){
  const where=['org=?','deleted=0'],args=[u.org]
  if(!admin(u)){where.push('dept=?');args.push(u.dept)}
  if(q){const pattern='%'+escapeLike(q)+'%';where.push("(title LIKE ? ESCAPE '\\' OR message LIKE ? ESCAPE '\\')");args.push(pattern,pattern)}
  const condition=where.join(' AND ')
  const total=all('SELECT count(*) AS total FROM posts WHERE '+condition,...args)[0].total
  const pages=Math.max(1,Math.ceil(total/PAGE))
  const current=Math.min(pageNo,pages)
  const rows=all('SELECT * FROM posts WHERE '+condition+' ORDER BY pinned DESC, n DESC LIMIT '+PAGE+' OFFSET ?',...args,(current-1)*PAGE)
  return {rows,total,pages,current}
 }
 const postForm='<label>제목 (100자 이내)<input required name="title" maxlength="100"></label><label>본문 (256자 이내)<textarea required name="message" maxlength="256"></textarea></label>'
 function listView(u,q,pageNo){
  const {rows,total,pages,current}=listPage(u,q,pageNo)
  let html='<section id="board"><h2>부서 게시판</h2>'
  if(u.dept)html+=form('post','게시',postForm)
  html+='<form method="get" action="/#board"><label>제목·본문 검색<input type="search" name="q" maxlength="100" value="'+e(q)+'"></label><button>검색</button></form>'
  html+='<p>'+e('글 '+total+'개 · '+current+'/'+pages+'쪽'+(q?' · 검색 ‘'+q+'’':''))+'</p>'
  if(!rows.length)html+='<p>글이 없습니다.</p>'
  for(const p of rows){
   html+='<article id="post-'+p.n+'"><h3>'+(p.pinned?'[공지] ':'')+'<a href="/?post='+p.n+'#board">'+e(titleOf(p))+'</a></h3>'
   html+='<p>'+e(p.author)+(admin(u)?' · '+e(p.dept):'')+'</p>'
   html+='<p>'+e(p.message)+'</p></article>'
  }
  if(pages>1){
   const link=no=>{
    const params=new URLSearchParams()
    if(q)params.set('q',q)
    if(no>1)params.set('page',String(no))
    const text=params.toString()
    return '/'+(text?'?'+text:'')+'#board'
   }
   html+='<nav>'
   if(current>1)html+='<a href="'+e(link(current-1))+'">이전 쪽</a> '
   html+='<span>'+current+' / '+pages+'</span>'
   if(current<pages)html+=' <a href="'+e(link(current+1))+'">다음 쪽</a>'
   html+='</nav>'
  }
  return html+'</section>'
 }
 function detailView(u,p){
  const isAdmin=admin(u),mine=p.author===u.id
  let html='<section id="board"><h2>부서 게시판</h2><p><a href="/#board">목록으로</a></p><article id="post-'+p.n+'">'
  html+='<h3>'+(p.pinned?'[공지] ':'')+e(titleOf(p))+'</h3>'
  html+='<p>'+e(p.author)+' · '+e(p.dept)+(p.pinned?' · 공지':'')+'</p>'
  html+='<p>'+e(p.message)+'</p>'
  if(mine)html+='<details><summary>글 수정</summary>'+form('board/edit','수정 저장','<label>제목 (100자 이내)<input name="title" maxlength="100" value="'+e(p.title??'')+'"></label><label>본문 (256자 이내)<textarea required name="message" maxlength="256">'+e(p.message)+'</textarea></label>',p.n)+'</details>'
  if(mine||isAdmin)html+=form('board/delete','삭제','',p.n)
  if(isAdmin)html+=p.pinned?form('board/unpin','공지 해제','',p.n):form('board/pin','공지 고정','',p.n)
  const comments=all('SELECT * FROM comments WHERE post=? AND deleted=0 ORDER BY id',p.n)
  html+='<h4>댓글 '+comments.length+'개</h4>'
  if(!comments.length)html+='<p>댓글이 없습니다.</p>'
  for(const c of comments){
   html+='<div class="comment" id="comment-'+c.id+'"><p>'+e(c.author)+' · '+e(c.message)+'</p>'
   if(c.author===u.id)html+='<details><summary>수정</summary>'+form('board/comment-edit','댓글 수정','<label>댓글 (256자 이내)<input required name="message" maxlength="256" value="'+e(c.message)+'"></label>',c.id)+'</details>'
   if(c.author===u.id||isAdmin)html+=form('board/comment-delete','댓글 삭제','',c.id)
   html+='</div>'
  }
  if(u.dept&&p.dept===u.dept)html+=form('board/comment','댓글 등록','<label>댓글 (256자 이내)<input required name="message" maxlength="256"></label>',p.n)
  return html+'</article></section>'
 }
 function section(u,query){
  const rawQ=query?.get?.('q')??''
  check(typeof rawQ==='string'&&!rawQ.includes('\0'))
  const q=rawQ.trim()
  check(!q||q.length<=SEARCH_MAX)
  const rawPage=query?.get?.('page')
  let pageNo=1
  if(rawPage!=null&&rawPage!=='')pageNo=idOf(rawPage)
  const rawPost=query?.get?.('post')
  if(rawPost!=null)return detailView(u,findPost(u,idOf(rawPost)))
  return listView(u,q,pageNo)
 }
 function post(path,u,body){
  if(path==='/post'){
   check(u.dept)
   const title=clean(body.title,TITLE_MAX,false)
   const message=clean(body.message,MESSAGE_MAX)
   run('INSERT INTO posts(org,dept,author,title,message,deleted,pinned) VALUES(?,?,?,?,?,0,0)',u.org,u.dept,u.id,title,message)
   return '/#board'
  }
  if(path==='/board/comment'){
   const p=findPost(u,idOf(body.n))
   check(u.dept&&p.dept===u.dept)
   const message=clean(body.message,COMMENT_MAX)
   run('INSERT INTO comments(post,author,message,deleted) VALUES(?,?,?,0)',p.n,u.id,message)
   return '/?post='+p.n+'#board'
  }
  if(path==='/board/comment-edit'||path==='/board/comment-delete'){
   const c=all('SELECT * FROM comments WHERE id=?',idOf(body.n))[0]
   check(c&&!c.deleted)
   const p=findPost(u,c.post)
   check(c.author===u.id||(path==='/board/comment-delete'&&admin(u)))
   if(path==='/board/comment-edit'){
    const message=clean(body.message,COMMENT_MAX)
    run('UPDATE comments SET message=? WHERE id=? AND deleted=0',message,c.id)
   }else run('UPDATE comments SET deleted=1 WHERE id=? AND deleted=0',c.id)
   return '/?post='+p.n+'#board'
  }
  const p=findPost(u,idOf(body.n))
  if(path==='/board/edit'){
   check(p.author===u.id)
   const title=clean(body.title,TITLE_MAX,false)
   const message=clean(body.message,MESSAGE_MAX)
   run('UPDATE posts SET title=?,message=? WHERE n=?',title,message,p.n)
   return '/?post='+p.n+'#board'
  }
  if(path==='/board/delete'){
   check(p.author===u.id||admin(u))
   run('UPDATE posts SET deleted=1 WHERE n=?',p.n)
   return '/#board'
  }
  if(path==='/board/pin'||path==='/board/unpin'){
   check(admin(u))
   run('UPDATE posts SET pinned=? WHERE n=?',path==='/board/pin'?1:0,p.n)
   return '/?post='+p.n+'#board'
  }
  throw Error()
 }
 return {section,post}
}
