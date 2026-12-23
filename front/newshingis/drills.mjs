import {createHash} from 'node:crypto'
const version=d=>createHash('sha256').update(JSON.stringify([d.id,d.drawing,d.points,d.tol])).digest('hex')
export const withinTolerance=([cx,cy],x,y,tol)=>Math.abs(cx-x)<=tol&&Math.abs(cy-y)<=tol
export function drills({drawings=new Map(),db,run,all,e,form,field,requireOk:check}){
 db.exec(`CREATE TABLE IF NOT EXISTS drills(
 id INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,points TEXT,tol INTEGER,state TEXT);
 CREATE TABLE IF NOT EXISTS drill_events(
 id INTEGER PRIMARY KEY,drill INTEGER,student TEXT,step INTEGER,x INTEGER,y INTEGER,
 hit INTEGER,at INTEGER);
 CREATE INDEX IF NOT EXISTS drill_history ON drill_events(drill,student,hit)`)
 if(!all('PRAGMA table_info(drills)').some(c=>c.name==='drawing'))db.exec("ALTER TABLE drills ADD COLUMN drawing TEXT NOT NULL DEFAULT ''")
 db.exec('CREATE TABLE IF NOT EXISTS drill_checks(drill INTEGER PRIMARY KEY, revision TEXT, reviewer TEXT, basis TEXT, checked INTEGER)')
 const confirmed=d=>!d.drawing||all('SELECT 1 FROM drill_checks WHERE drill=? AND revision=?',d.id,version(d)).length>0
 const owner=u=>!u.dept&&u.id&&u.id===process.env.DRAWING_ADMIN
 const allowed=(u,id)=>owner(u)||Boolean(u.dept&&all("SELECT * FROM drills WHERE org=? AND dept=? AND drawing=? AND state='배포'",u.org,u.dept,id).some(confirmed))
 const board='<canvas width="800" height="400" aria-label="작업점 실습판"></canvas>'
 const progress=(id,user)=>all('SELECT count(*) attempts,coalesce(sum(hit),0) done FROM drill_events WHERE drill=? AND student=?',id,user)[0]
 function display(u){
  const admin=!u.dept
  let html='<section class="drills"><h2>작업점 실습</h2><p>실습 결과는 교육 이수 점수와 별도로 기록됩니다.</p>'
  const picker=owner(u)&&drawings.size?'<label>도면 출처<select name="drawing"><option value="">합성 작업판</option>'+[...drawings].map(([key,d])=>'<option value="'+key+'" data-marks="'+e(JSON.stringify(d.points))+'">'+e(d.label)+'</option>').join('')+'</select></label><p>도면 변경 시 기존 좌표가 초기화됩니다. 표시 순서는 작업 순서가 아닙니다. 불명확한 후보는 삭제하고 수동으로 지정하세요.</p><output></output>':''
  if(admin)html+='<details><summary>실습 만들기</summary><form data-drill="edit" method="post" action="/drill/new">'+field('dept','대상 부서')+field('title','학습자에게 보여 줄 작업 지시')+
   picker+'<p>작업판을 순서대로 누르세요. 가로와 세로 각각 0~1000 기준으로 좌표를 저장합니다.</p>'+board+
   '<label>작업점 (한 줄에 x,y · 최대 30개)<textarea required name="source"></textarea></label><label>각 축 허용 오차 (0~100)<input type="number" required min="0" max="100" name="tol"></label><button>검수 요청</button></form></details>'
  const rows=admin?all('SELECT * FROM drills WHERE org=?',u.org):all("SELECT * FROM drills WHERE org=? AND dept=? AND state='배포'",u.org,u.dept)
  for(const d of rows){
   if(d.drawing&&!drawings.size)continue // 도면 자료를 연결하지 않은 서버에서는 도면 실습을 내보이지 않는다
   const points=JSON.parse(d.points)
   html+='<article><h3>'+e(d.title)+'</h3><p>'+e(d.dept)+' · '+d.state+' · 허용 오차 ±'+d.tol+'</p>'
   if(d.drawing&&(!drawings.has(d.drawing)||!allowed(u,d.drawing))){
    html+='<p>원본 연결을 확인하세요.</p></article>'
    continue
   }
   if(admin){
    if(d.state==='검수'){
     html+='<form data-drill="edit" data-image="'+d.drawing+'" method="post" action="/drill/revise"><input type="hidden" name="n" value="'+d.id+'">'+(d.drawing?e(drawings.get(d.drawing).label):'합성 작업판')+board+'<label>검수 좌표<textarea required name="source">'+points.map(p=>p.join(',')).join('\n')+'</textarea></label><label>허용 오차<input type="number" min="0" max="100" required name="tol" value="'+d.tol+'"></label><button>수정 저장</button></form>'
    }else if(d.drawing)html+='<p>'+e(drawings.get(d.drawing).label)+'</p><form data-drill="review" data-image="'+d.drawing+'" data-points="'+e(d.points)+'">'+board+'</form>'
    html+='<p>작업 순서 '+points.map(p=>p.join(',')).join(' → ')+'</p>'
    if(d.drawing&&!confirmed(d))html+='<p>현장 순서·허용 오차 미확정 · 좌표와 오차는 검토 초안입니다. 제외 표시를 수동 확인하고 근거가 없으면 승인하지 마세요.</p>'
    if(d.state==='검수')html+=form('drill/approve','실습 승인',(d.drawing?'<input type="hidden" name="revision" value="'+version(d)+'">'+field('basis','현장 확인 근거 (문서 번호 또는 검토 기록)')+'<label><input type="checkbox" required name="site">누락 표시, 작업 순서 및 허용 오차를 현장 근거와 대조했습니다.</label>':'')+'<label><input type="checkbox" required name="review">작업 지시와 순서, 오차 검토 완료</label>',d.id)
    else if(d.state==='승인')html+=form('drill/publish','실습 배포','',d.id)
    else for(const r of all('SELECT student,count(*) attempts,sum(hit) done FROM drill_events WHERE drill=? GROUP BY student',d.id))
     html+='<p>'+e(r.student)+' · '+r.done+'/'+points.length+' · 오답 '+(r.attempts-r.done)+'</p>'
   }else{
    if(!confirmed(d)){html+='<p>현장 기준 확인 대기</p></article>';continue}
    const {done,attempts}=progress(d.id,u.id)
    html+='<p>성공 '+done+'/'+points.length+' · 오답 '+(attempts-done)+'</p>'
    if(done===points.length)html+='<strong>실습 완료</strong>'
    else{
     const last=all('SELECT hit FROM drill_events WHERE drill=? AND student=? ORDER BY id DESC LIMIT 1',d.id,u.id)[0]
     html+='<p>'+(last?(last.hit?'정답입니다. ':'순서와 위치를 확인하고 다시 시도하세요. '):'')+(done+1)+'번째 작업점을 누르세요.</p>'+
      `<form method="post" data-drill="play" data-image="${d.drawing}" action="/drill/hit"><input type="hidden" name="n" value="${d.id}"><input type="hidden" name="step" value="${done}"><input type="hidden" name="x"><input type="hidden" name="y">${board}</form>`
    }
   }
   html+='</article>'
  }
  return html+'</section><script type="module" src="/drill.js"></script>'
 }
 function post(path,u,n,get,drawing=""){
  const integer=(v,max)=>{check(/^\d{1,4}$/.test(v)&&Number(v)<=max);return Number(v)}
  if(path==='/drill/new'||path==='/drill/revise'){
   check(!u.dept)
   check(!drawing||(owner(u)&&drawings.has(drawing)))
   const tol=integer(get('tol'),100)
   const points=get('source').split(/\r?\n/).map(line=>{
    const pair=line.split(',')
    check(pair.length===2)
    return pair.map(v=>integer(v.trim(),1000))
   })
   check(points.length<=30)
   if(path==='/drill/revise'){
    const d=all("SELECT * FROM drills WHERE id=? AND org=? AND state='검수'",n,u.org)[0]
    check(d&&(!d.drawing||(owner(u)&&drawings.has(d.drawing))))
    run('UPDATE drills SET points=?,tol=? WHERE id=?',JSON.stringify(points),tol,d.id)
    return
   }
   run("INSERT INTO drills VALUES(NULL,?,?,?,?,?,'검수',?)",u.org,get('dept'),get('title'),JSON.stringify(points),tol,drawing)
   return
  }
  const d=all('SELECT * FROM drills WHERE org=? AND id=?',u.org,n)[0]
  check(d&&(!d.drawing||(drawings.has(d.drawing)&&allowed(u,d.drawing))))
  if(path==='/drill/hit'){
   check(u.dept&&u.dept===d.dept&&d.state==='배포'&&confirmed(d))
   const {done}=progress(d.id,u.id),point=JSON.parse(d.points)[done]
   check(point&&String(done)===get('step'))
   const x=integer(get('x'),1000),y=integer(get('y'),1000)
   const hit=withinTolerance(point,x,y,d.tol)
   run('INSERT INTO drill_events VALUES(NULL,?,?,?,?,?,?,?)',d.id,u.id,done,x,y,Number(hit),Date.now())
   return
  }
  check(!u.dept)
  if(path==='/drill/approve'){
   check(d.state==='검수'&&get('review')==='on')
   if(d.drawing){
    const basis=get('basis')
    check(get('site')==='on'&&get('revision')===version(d)&&basis?.length>=4&&!/미확정|모름|추정|미정|없음|unknown|pending/i.test(basis))
    run('INSERT OR REPLACE INTO drill_checks VALUES(?,?,?,?,?)',d.id,version(d),u.id,basis,Date.now())
   }
  }else check(path==='/drill/publish'&&d.state==='승인'&&confirmed(d))
  run('UPDATE drills SET state=? WHERE id=?',d.state==='검수'?'승인':'배포',d.id)
 }
 return {display,post,allowed}
}
