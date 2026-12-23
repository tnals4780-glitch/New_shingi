// 지식 도우미: 권한이 있는 배포 문서에서 근거 문장을 찾는다. 근거가 약하면 답하지 않는다
const filler=/^(?:무엇|무슨|뭐|언제|누가|누구|누구에게|어디|어떻게|왜|몇|며칠|얼마|얼마나|어떤|어느|알려|알려줘|알려주|주세요|말해|궁금|있|없|하|해|되|돼|할|수|것|좀|대해|관련|그리고|때|이|그|저|및)$/
const ending='하고 했습니까 합니까 했나요 하나요 하는가 하는지 하려면 합니다 하세요 됩니까 되나요 됩니다 인가요 입니까 입니다 이나요 습니까 해야 하면 하는 하고 해도 되는 나요 까요 는지 니까 어도 아도 워도 어야 아야 으면 해 하 한 할 돼 죠 요'.split(' ')
const particle='에서는 에게서 으로는 에서 에게 까지 부터 으로 로 은 는 이 가 을 를 의 에 도 만 과 와 께'.split(' ')
// 어미와 조사를 떼어 낸다. 한 글자만 남은 동사 어간(넣나요의 넣)은 찾을 말에서 빠진다
export function stem(word){
 let w=word
 for(const list of [ending,ending,particle]){
  const cut=(long,left)=>list.find(t=>w.endsWith(t)&&(long?t.length>1:true)&&w.length-t.length>=left)
  const tail=list.find(t=>w.endsWith(t)&&filler.test(w.slice(0,-t.length)))??(list===ending?cut(true,2)??cut(true,1)??cut(false,2):cut(false,2))
  if(tail)w=w.slice(0,-tail.length)
 }
 return w
}
const words=text=>text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+(?:[.·/][\p{L}\p{N}]+)*/gu)??[]
const terms=text=>[...new Set(words(text).map(stem))].filter(w=>w.length>=2&&!filler.test(w))
// 활용형(조이나요·조입니다)을 맞추려고 자모로 풀어 비교한다
const loose=text=>text.normalize('NFKC').toLowerCase().normalize('NFD')
// 묻는 종류의 값이 문장에 없으면 근거가 아니다
const kinds=[
 [/언제|며칠|기한|몇\s?(?:시|일|분|월)/,/당일|다음 날|이틀|사흘|나흘|일주일|매일|매주|매월|매년|분기|오전|오후|즉시|\d+\s?(?:시|분|일|월|년|주)|요일|[가-힣](?:전|후|뒤)에?[\s.]|\s(?:전|후|뒤)에?[\s.]|까지|때\s/],
 [/누가|누구|담당자/,/[가-힣]*(?:장|자|원|팀|님|과|부서|실|관리인)(?:이|가|은|는|에게|께|의)\s|담당|책임/],
 [/몇|얼마|수량|개수/,/\d|(?:^|\s)(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?(?:개|번|곳|군데|장|명|회|시간|달)|[일이삼사오육칠팔구십백]+\s?(?:뉴턴|퍼센트|도)|이틀|사흘|나흘/],
 [/어디/,/에서|[가-힣]에\s|에게|[가-힣]+(?:함|실|곳|장|층)(?:으로|로|에|입니다)|[가-힣](?:으로|로)\s/]
]
export function passages(docs){
 const rows=[]
 for(const {source,...doc} of docs){
  let heading=''
  source.split('\n').forEach((line,i)=>{
   if(line.startsWith('# ')){heading=line.slice(2).trim();return}
   for(const text of line.split(/(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean))rows.push({...doc,line:i+1,heading,text})
  })
 }
 return rows
}
const enough=.6
export function find(rows,question){
 const wanted=terms(question)
 if(!wanted.length||!rows.length)return []
 const bodies=rows.map(r=>[loose(r.text),loose(r.title+' '+r.heading)])
 const weight=wanted.map(t=>{
  const key=loose(t)
  return Math.log(1+rows.length/(.5+bodies.filter(b=>b.some(x=>x.includes(key))).length))
 })
 const total=weight.reduce((a,b)=>a+b,0),checks=kinds.filter(([ask])=>ask.test(question))
 const hits=[]
 rows.forEach((row,i)=>{
  const [body,context]=bodies[i]
  if(!wanted.some(t=>body.includes(loose(t)))||!checks.every(([,value])=>value.test(row.text)))return
  const score=wanted.reduce((sum,t,j)=>sum+([body,context].some(x=>x.includes(loose(t)))?weight[j]:0),0)/total
  if(score>=enough)hits.push({...row,score})
 })
 hits.sort((a,b)=>b.score-a.score)
 return hits.filter(h=>h.score>=hits[0].score-.25).slice(0,5)
}
// 한 번에 여러 가지를 물으면 나눈다. 나눈 쪽마다 묻는 말과 찾을 말이 있거나 찾을 말이 두 개는 있어야 한다
export function split(question){
 const parts=question.split(/[,?]\s*|\s그리고\s|(?<=하고)\s|(?<=[가-힣])[와과]\s/).map(s=>s.trim()).filter(Boolean)
 return parts.length>1&&parts.every(p=>terms(p).length>=(kinds.some(([ask])=>ask.test(p))?1:2))?parts:[question]
}
export function know({db,run,all,e,form,field,requireOk:check,extract}){
 db.exec(`CREATE TABLE IF NOT EXISTS docs(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,source TEXT,state TEXT);
 CREATE INDEX IF NOT EXISTS doc_scope ON docs(org,dept,state)`)
 const reachable=u=>passages([
  ...all("SELECT n,title,source FROM lessons WHERE org=? AND dept=? AND state='배포' ORDER BY n",u.org,u.dept).map(d=>({...d,kind:'교육'})),
  ...all("SELECT n,title,source FROM docs WHERE org=? AND dept=? AND state='배포' ORDER BY n",u.org,u.dept).map(d=>({...d,kind:'문서'}))])
 const search=(u,question)=>{const rows=reachable(u);return split(question).map(part=>({part,hits:find(rows,part)}))}
 const cite=h=>'<p>'+e(h.kind+' · '+h.title+' #'+h.n+' · '+h.line+'행 — '+h.text)+'</p>'
 async function reply({part,hits},many){
  const head=many?'<h3>'+e(part)+'</h3>':''
  if(!hits.length)return head+'<p>일치하는 근거가 없습니다. 등록된 문서로는 알 수 없습니다.</p>'
  let mode='모델 미설정 · 원문 검색'
  const evidence='<p>근거 '+hits.length+'개'+(hits.length>1?' · 내용이 서로 다르면 담당자에게 확인하세요.':'')+'</p>'+hits.map(cite).join('')
  if(process.env.LOCAL_MODEL){
   try{
    // 모델은 점수가 거의 같은 근거 중에서만 고른다
    const near=hits.filter(h=>h.score>=hits[0].score-.05)
    const result=await extract(part,near.map(h=>h.text),process.env.LOCAL_MODEL)
    if(!result)return head+'<p>로컬 AI · 답변 근거가 부족합니다.</p>'
    return head+'<strong>로컬 AI 발췌 답변 · '+e(result.answer)+'</strong>'+evidence
   }catch{mode='모델 연결 또는 검증 실패 · 원문 검색'}
  }
  return head+mode+evidence
 }
 async function answer(u,question){
  const found=search(u,question)
  let html=''
  for(const part of found)html+=await reply(part,found.length>1)
  return html
 }
 function display(u){
  const admin=!u.dept
  const rows=admin?all("SELECT * FROM docs WHERE org=? AND state<>'구판' ORDER BY n DESC",u.org):all("SELECT * FROM docs WHERE org=? AND dept=? AND state='배포' ORDER BY n DESC",u.org,u.dept)
  if(!admin&&!rows.length)return ''
  let html='<section class="docs"><h2>지식 문서</h2>'
  if(admin)html+='<p>시험 과정과 별도로 질문 답변에만 쓰는 문서입니다. 배포해야 해당 부서에서 찾을 수 있습니다.</p>'+form('doc/new','문서 등록',field('dept','부서명')+field('title','제목')+'<label>텍스트·PDF·HWPX·HWP 파일 불러오기 (.txt, .md, .pdf, .hwpx, .hwp)<input type="file" data-fill accept=".txt,.md,.pdf,.hwpx,.hwp,text/plain"></label><label>본문 · 8000자 이내<textarea required name="source" maxlength="8000"></textarea></label>')
  for(const d of rows){
   html+='<article><h3>'+e((admin?d.dept+' · ':'')+d.title+' #'+d.n)+(admin?' · '+d.state:'')+'</h3><details><summary>본문</summary><pre>'+e(d.source)+'</pre></details>'
   if(admin)html+=d.state==='배포'?form('doc/stop','배포 중지','',d.n):form('doc/publish','부서 배포','<label><input type="checkbox" required name="review">부서와 본문을 확인했습니다.</label>',d.n)
   html+='</article>'
  }
  return html+'</section>'
 }
 function post(path,u,n,get){
  check(!u.dept)
  if(path==='/doc/new')return run("INSERT INTO docs(org,dept,title,source,state) VALUES(?,?,?,?,'등록')",u.org,get('dept'),get('title'),get('source').replaceAll('\r',''))
  const d=all('SELECT * FROM docs WHERE org=? AND n=?',u.org,n)[0]
  check(d)
  if(path==='/doc/publish'){
   check(['등록','중지'].includes(d.state)&&get('review')==='on')
   run("UPDATE docs SET state='구판' WHERE org=? AND dept=? AND title=? AND state='배포'",u.org,d.dept,d.title)
   run("UPDATE docs SET state='배포' WHERE n=?",d.n)
  }else{
   check(path==='/doc/stop'&&d.state==='배포')
   run("UPDATE docs SET state='중지' WHERE n=?",d.n)
  }
 }
 return {answer,search,display,post}
}
