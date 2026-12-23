// 교육 만화의 그림 고르기와 WebM 영상 저장·재생
import {createHash} from 'node:crypto'
export const BACKGROUNDS=['사무실','작업장','창고','회의실','교육장']
export const ACTIONS=['설명','확인','조립','기록','멈춤']
export const PROPS=['공구','서류','상자','보호구','모니터']
export const MAX_VIDEO_BYTES=20*1024*1024
const BG_RULES=[
 ['교육장',['교육장','교육실','훈련장','안전교육','훈련']],
 ['회의실',['회의실','회의','안건','회의록']],
 ['창고',['창고','보관','적재','입출고','재고']],
 ['작업장',['작업장','조립','볼트','렌치','나사','공구','작업대']],
 ['사무실',['사무실','책상','데스크']],
]
const ACTION_RULES=[
 ['멈춤',['멈춤','멈추','중지','정지','비상정지','차단','위험']],
 ['조립',['조립','볼트','렌치','나사','설치','체결','드라이버','망치']],
 ['기록',['기록','작성','보고','공유','정리','메모','입력']],
 ['확인',['확인','점검','검사','검증','살피']],
 ['설명',['설명','안내','교육','질문','알려','배우']],
]
const PROP_RULES=[
 ['보호구',['보호구','안전모','장갑','헬멧','마스크','안전화','착용','고글']],
 ['모니터',['모니터','화면','스크린','디스플레이']],
 ['공구',['공구','렌치','볼트','나사','드라이버','망치','조립','작업대']],
 ['상자',['상자','박스','적재','카톤','포장']],
 ['서류',['서류','문서','보고서','매뉴얼','규칙','안건','노트','장부']],
]
// 원문 문장을 먼저 보고, 없으면 자막에서 찾는다
export function pickVisual(quote,caption=''){
 const find=(rules,fallback)=>[quote,caption].map(text=>rules.find(([,words])=>words.some(w=>text.includes(w)))?.[0]).find(Boolean)??fallback
 return {bg:find(BG_RULES,'사무실'),action:find(ACTION_RULES,'설명'),prop:find(PROP_RULES,'서류')}
}
export const known=v=>BACKGROUNDS.includes(v.bg)&&ACTIONS.includes(v.action)&&PROPS.includes(v.prop)
// 관리자가 정한 컷은 그 값을, 나머지는 문장에서 고른 값을 쓴다
export function visualsOf(lesson){
 const chosen=JSON.parse(lesson.visuals||'{}')
 return JSON.parse(lesson.items).slice(0,3).map(({scene},i)=>chosen[i]??pickVisual(scene?.quote??'',scene?.caption??''))
}
export const sceneAlt=(i,scene,v)=>`장면 ${i+1}: 배경 ${v.bg}, 동작 ${v.action}, 소품 ${v.prop}. ${scene.caption}`
// 영상이 어떤 내용과 그림으로 만들어졌는지 나타내는 값. 하나라도 바뀌면 이전 영상을 쓰지 않는다
export const revisionOf=lesson=>createHash('sha256').update(JSON.stringify([lesson.title,lesson.source,lesson.items,visualsOf(lesson)])).digest('hex')
export const editable=lesson=>['등록','검수','보류','승인'].includes(lesson.state)

// EBML 헤더의 DocType이 webm이고 바로 뒤에 Segment가 있는지 확인한다
function readVint(buf,pos){
 if(pos>=buf.length)return null
 const first=buf[pos]
 let len=1,mask=0x80
 while(len<=8&&!(first&mask)){len++;mask>>=1}
 if(len>8||pos+len>buf.length)return null
 let value=first&(mask-1)
 for(let i=1;i<len;i++)value=value*256+buf[pos+i]
 return {len,value}
}
export function isWebm(data){
 if(data.length<8||data.length>MAX_VIDEO_BYTES||data.readUInt32BE(0)!==0x1a45dfa3)return false
 const size=readVint(data,4)
 if(!size)return false
 let pos=4+size.len,docType=''
 const end=pos+size.value
 if(end+4>data.length)return false
 while(pos<end){
  let idLen=1,mask=0x80
  while(idLen<=4&&!(data[pos]&mask)){idLen++;mask>>=1}
  if(idLen>4||pos+idLen>end)return false
  const id=data.readUIntBE(pos,idLen),field=readVint(data,pos+idLen)
  if(!field)return false
  const from=pos+idLen+field.len
  pos=from+field.value
  if(pos>end)return false
  if(id===0x4282)docType=data.subarray(from,pos).toString('ascii')
 }
 return docType==='webm'&&data.readUInt32BE(end)===0x18538067
}

export function videos({db,run,all,requireOk:check}){
 db.exec('CREATE TABLE IF NOT EXISTS videos(n INTEGER PRIMARY KEY,revision TEXT NOT NULL,data BLOB NOT NULL)')
 if(!all('PRAGMA table_info(lessons)').some(c=>c.name==='visuals'))db.exec("ALTER TABLE lessons ADD COLUMN visuals TEXT NOT NULL DEFAULT ''")
 const owned=(u,n)=>all('SELECT * FROM lessons WHERE n=? AND org=?',n,u.org)[0]
 // length만 읽으면 영상 본문은 메모리에 올라오지 않는다
 const saved=l=>all('SELECT length(data) AS size FROM videos WHERE n=? AND revision=?',l.n,revisionOf(l))[0]?.size??0
 function play(req,res,u,n){
  const l=owned(u,n)
  check(l&&(!u.dept||l.dept===u.dept&&l.state==='배포'))
  const size=saved(l)
  check(size)
  let start=0,end=size-1
  const range=req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  if(req.headers.range){
   const [from,to]=range?[range[1],range[2]]:['','']
   if(from!==''){start=Number(from);if(to!=='')end=Math.min(end,Number(to))}
   else start=to===''?size:Math.max(0,size-Number(to))
   if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return}
  }
  // 요청한 구간만 꺼내 영상 전체를 서버 메모리에 올리지 않는다
  const {part}=all('SELECT substr(data,?,?) AS part FROM videos WHERE n=?',start+1,end-start+1,l.n)[0]
  res.writeHead(range?206:200,{'Content-Type':'video/webm','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Accept-Ranges':'bytes','Content-Length':part.length,...(range&&{'Content-Range':`bytes ${start}-${end}/${size}`})}).end(part)
 }
 async function save(req,res,current,query){
  res.setHeader('Connection','close') // 거절한 요청의 남은 본문을 계속 받지 않는다
  const n=query.get('n'),fresh=()=>{
   const u=current(),l=u&&!u.dept&&owned(u,n)
   // 다른 탭에서 내용이나 그림이 바뀐 뒤라면 옛 화면으로 만든 영상이다
   check(l&&revisionOf(l)===query.get('revision'))
   return l
  }
  fresh()
  check(/^video\/webm(?:\s*;|$)/i.test(req.headers['content-type']??''))
  const large=()=>res.writeHead(413).end('<p>영상이 20MB를 넘습니다.</p>')
  // 크기를 밝힌 요청은 본문을 받기 전에, 밝히지 않은 요청은 한도를 넘는 순간 끊는다
  if(Number(req.headers['content-length'])>MAX_VIDEO_BYTES)return large()
  const chunks=[]
  let total=0
  for await(const chunk of req.iterator({destroyOnReturn:false})){
   total+=chunk.length
   if(total>MAX_VIDEO_BYTES)return large()
   chunks.push(chunk)
  }
  const data=Buffer.concat(chunks)
  check(isWebm(data))
  const l=fresh()
  run('INSERT OR REPLACE INTO videos VALUES(?,?,?)',l.n,query.get('revision'),data)
  res.end('<p>영상을 저장했습니다.</p>')
 }
 function scene(u,n,get){
  const l=!u.dept&&owned(u,n),cut=get('cut'),v={bg:get('bg'),action:get('action'),prop:get('prop')}
  check(l&&editable(l)&&['0','1','2'].includes(cut)&&JSON.parse(l.items)[cut]?.scene&&known(v))
  run('UPDATE lessons SET visuals=? WHERE n=?',JSON.stringify({...JSON.parse(l.visuals||'{}'),[cut]:v}),l.n)
  drop()
 }
 // 다시 쓸 수 없는 영상은 지워 DB가 계속 커지지 않게 한다
 function drop(){
  for(const {n} of all('SELECT n FROM videos')){
   const l=all('SELECT * FROM lessons WHERE n=?',n)[0]
   if(!l||l.state==='구판'||!saved(l))run('DELETE FROM videos WHERE n=?',n)
  }
 }
 return {saved,play,save,scene,drop}
}
