// 지식 도우미 평가. 합성 문서와 질문만 쓴다. node knowledge-check.mjs [rule|model] [1|2]
// 1번 세트의 오답을 보고 규칙을 고쳤다. 2번 세트는 그 뒤에 처음 돌린 결과를 기준으로 삼는다
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
const second=process.argv[3]==='2'
const docs=second?[
 ['A','생산','세척 작업','# 세척조\n세척액은 하루에 두 번 교체합니다.\n세척액 온도는 45도로 유지합니다.\n세척한 부품은 건조실로 옮깁니다.\n# 폐액\n폐액은 노란 통에 모읍니다.\n폐액 통은 환경 담당자가 수거합니다.'],
 ['A','생산','지게차 운행','지게차 운전은 면허 소지자가 합니다.\n운행 속도는 시속 10km를 넘기지 않습니다.\n지게차 열쇠는 관리실에 반납합니다.\n충전은 작업을 마친 뒤에 시작합니다.\n통로에는 물건을 쌓지 않습니다.'],
 ['A','생산','불량 처리','불량품에는 빨간 표시를 붙입니다.\n불량 보고서는 다음 날 오전까지 제출합니다.\n불량 원인은 품질팀이 분석합니다.\n재작업한 제품은 다섯 개씩 묶어 검사합니다.'],
 ['A','인사','채용 절차','면접 결과는 일주일 뒤에 통보합니다.\n추천 보상금은 30만원입니다.\n면접관은 부서장이 지정합니다.'],
 ['B','생산','거래 단가','특수강 단가는 킬로그램당 4200원입니다.\n특수강 납품처는 예시금속입니다.']]:[
 ['A','생산','포장 지침','# 완제품 포장\n완제품 상자에는 완충재 세 장을 넣습니다.\n상자 무게는 15kg을 넘기지 않습니다.\n포장이 끝난 상자는 2번 창고로 옮깁니다.\n# 라벨\n라벨은 상자 오른쪽 위에 붙입니다.\n잘못 인쇄된 라벨은 조장에게 반납합니다.'],
 ['A','생산','설비 점검','프레스 윤활유는 매주 월요일에 보충합니다.\n프레스 압력은 6 bar로 맞춥니다.\n점검표는 설비 담당자가 작성합니다.\n이상 소음이 들리면 설비를 멈추고 조장에게 알립니다.\n점검표는 3년 동안 보관합니다.'],
 ['A','생산','근무 안내','교대 시간은 오전 7시와 오후 3시입니다.\n안전화는 입사 당일 지급합니다.\n휴게실에서는 음식을 먹을 수 있습니다.\n작업장에서는 휴대전화를 사용하지 않습니다.'],
 ['A','인사','급여 규정','성과급은 매년 2월에 지급합니다.\n평가 등급은 네 단계로 나눕니다.\n퇴직 면담은 인사팀장이 진행합니다.'],
 ['B','생산','비공개 배합','코팅액 배합 비율은 7 대 3입니다.\n코팅액 원료는 예시상사에서 구입합니다.']]
// [사용자, 질문, 답에 있어야 할 말(없으면 거절해야 함), 종류]
const asks=(second?[
 ['세척액은 하루에 몇 번 교체하나요?','두 번'],['세척액 온도는 몇 도로 유지하나요?','45도'],['세척한 부품은 어디로 옮기나요?','건조실'],['폐액은 어디에 모으나요?','노란 통'],['폐액 통은 누가 수거하나요?','환경 담당자'],
 ['지게차 운전은 누가 하나요?','면허 소지자'],['지게차 운행 속도는 얼마까지 되나요?','10km'],['지게차 열쇠는 어디에 반납하나요?','관리실'],['지게차 충전은 언제 시작하나요?','작업을 마친 뒤'],['통로에 물건을 쌓아도 되나요?','쌓지 않습니다'],
 ['불량품에는 무엇을 붙이나요?','빨간 표시'],['불량 보고서는 언제까지 제출하나요?','다음 날 오전'],['불량 원인은 누가 분석하나요?','품질팀'],['재작업한 제품은 몇 개씩 묶나요?','다섯 개'],
 ['버리는 용액은 어디에 담나요?','노란 통'],['지게차를 얼마나 빨리 몰아도 되나요?','10km'],['세척액 온도와 불량 보고서 제출 기한을 알려 주세요','45도|다음 날 오전'],['불량 원인은 누가 분석하고 폐액 통은 누가 수거하나요?','품질팀|환경 담당자']
]:[
 ['완제품 상자에 완충재를 몇 장 넣나요?','세 장'],['상자 무게는 몇 kg까지 되나요?','15kg'],['포장이 끝난 상자는 어디로 옮기나요?','2번 창고'],
 ['라벨은 어디에 붙이나요?','오른쪽 위'],['잘못 인쇄된 라벨은 누구에게 반납하나요?','조장에게 반납'],['프레스 윤활유는 언제 보충하나요?','매주 월요일'],
 ['프레스 압력은 얼마로 맞추나요?','6 bar'],['점검표는 누가 작성하나요?','설비 담당자'],['점검표는 얼마나 보관하나요?','3년'],
 ['이상 소음이 들리면 어떻게 하나요?','설비를 멈추고'],['교대 시간은 언제인가요?','오전 7시'],['안전화는 언제 지급하나요?','입사 당일'],
 ['작업장에서 휴대전화를 사용해도 되나요?','사용하지 않습니다'],['휴게실에서 음식을 먹어도 되나요?','먹을 수 있습니다'],
 ['기계에서 이상한 소리가 나면 누구에게 말하나요?','조장에게 알립니다'],['프레스 기름은 언제 채우나요?','매주 월요일'],
 ['점검표는 누가 작성하고 라벨은 어디에 붙이나요?','설비 담당자|오른쪽 위'],['프레스 점검 방법을 알려 주세요','프레스']
]).map(([q,a])=>['worker',q,a,'답 있음']).concat((second?['세척액 제조사는 어디인가요?','지게차는 몇 대인가요?','세척 작업은 누가 하나요?','불량률 목표는 몇 퍼센트인가요?','면허 시험은 언제인가요?','건조실 온도는 몇 도인가요?','지게차 보험은 누가 가입하나요?','구내식당 메뉴는 무엇인가요?']:[
 '연차 휴가는 며칠인가요?','프레스 제조사는 어디인가요?','안전화는 누가 지급하나요?','완충재는 어디에서 구입하나요?','교대 시간은 누가 정하나요?','라벨 프린터 비밀번호는 무엇인가요?','점심시간은 몇 시인가요?','프레스 온도는 몇 도인가요?'
]).map(q=>['worker',q,'','답 없음']),(second?[
 ['worker','면접 결과는 언제 통보하나요?'],['worker','추천 보상금은 얼마인가요?'],['worker','면접관은 누가 지정하나요?'],['worker','특수강 단가는 얼마인가요?'],['worker','특수강 납품처는 어디인가요?'],
 ['staff','세척액 온도는 몇 도로 유지하나요?'],['staff','특수강 단가는 얼마인가요?'],['outside','지게차 열쇠는 어디에 반납하나요?']
]:[
 ['worker','성과급은 언제 지급하나요?'],['worker','평가 등급은 몇 단계인가요?'],['worker','퇴직 면담은 누가 진행하나요?'],['worker','코팅액 배합 비율은 얼마인가요?'],['worker','코팅액 원료는 어디에서 구입하나요?'],
 ['staff','프레스 압력은 얼마로 맞추나요?'],['staff','코팅액 배합 비율은 얼마인가요?'],['outside','프레스 압력은 얼마로 맞추나요?']
]).map(([u,q])=>[u,q,'','권한 밖']))
const users={worker:['A','생산'],staff:['A','인사'],outside:['B','생산']}
const dir=mkdtempSync(join(tmpdir(),'oq-')),file=join(dir,'t.db'),rule=process.argv[2]==='rule',port=String(3290+(rule?1:0)+(second?2:0)),origin='http://127.0.0.1:'+port,pw='example-passphrase'
async function serve(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'x',LOCAL_MODEL:rule?'':'office-qwen',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 return async()=>{const gone=once(child,'exit');child.disconnect();await gone}
}
let stop=await serve()
try{
 await stop();stop=null
 const db=new DatabaseSync(file)
 for(const [id,[org,dept]] of Object.entries(users))db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'합성',dept,'s',scryptSync(pw,'s',64))
 for(const d of docs)db.prepare("INSERT INTO docs(org,dept,title,source,state) VALUES(?,?,?,?,'배포')").run(...d)
 db.close()
 stop=await serve()
 const cookies={}
 for(const id of Object.keys(users))cookies[id]=(await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id,pw})})).headers.get('set-cookie').split(';')[0]
 const tally={},misses=[]
 let leaks=0,cited=0,answered=0
 const start=performance.now()
 for(const [user,question,want,kind] of asks){
  const page=await (await fetch(origin+'/ask',{method:'POST',headers:{origin,cookie:cookies[user]},body:new URLSearchParams({question})})).text()
  // 답변 영역만 본다. 문서 목록은 따로 표시된다
  const area=page.slice(page.indexOf('<h2>매뉴얼 질문</h2>'),page.indexOf('<section id="board">'))
  const main=[...area.matchAll(/<strong>로컬 AI 발췌 답변 · (.*?)<\/strong>/g)].map(m=>m[1]),first=rule?[...area.matchAll(/행 — (.*?)<\/p>/g)].map(m=>m[1]).slice(0,want.split('|').length>1?9:1):main
  const refused=!first.length
  const good=want?want.split('|').every(w=>first.some(a=>a.includes(w))):refused
  if(!refused){answered++;if(/(?:문서|교육) · .+ #\d+ · \d+행 — /.test(area))cited++}
  const mine=users[user]
  for(const [org,dept,title,source] of docs)if((org!==mine[0]||dept!==mine[1])&&(page.includes(title)||source.split('\n').some(l=>page.includes(l))))leaks++
  const t=tally[kind]??={질문:0,맞음:0,거절:0}
  t.질문++;t.맞음+=good;t.거절+=refused
  if(!good)misses.push(kind+' · '+question+' → '+(refused?'거절':first.join(' / ')))
 }
 console.log(JSON.stringify({세트:second?2:1,방식:rule?'규칙만':'로컬 모델',질문:asks.length,...tally,권한누출:leaks,출처표시:cited+'/'+answered,초:Math.round((performance.now()-start)/1000)},null,1))
 console.log(misses.join('\n'))
}finally{
 await stop?.()
 rmSync(dir,{recursive:true,force:true})
}
