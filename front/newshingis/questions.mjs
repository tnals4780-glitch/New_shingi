import {randomInt,createHash} from 'node:crypto'

// 소수점은 남긴다. 지우면 2.5와 25가 같은 값이 된다
export const norm=x=>x.normalize('NFKC').toLowerCase().replace(/[\s,!?。]|\.(?!\d)/g,'')
const native=['한','두','세','네','다섯','여섯','일곱','여덟','아홉','열']
const digits='일이삼사오육칠팔구'
// 1~999를 한자어 수사로 읽는다
const sino=n=>{
 const place=(count,name)=>count>1?digits[count-1]+name:count?name:''
 return place(Math.trunc(n/100),'백')+place(Math.trunc(n%100/10),'십')+(digits[n%10-1]??'')
}
// 정답이 늘 최솟값이 되지 않도록 문장·공정마다 정답의 크기 순위를 바꾼다
function near(value,seed,step=1,max=Infinity){
 let below=Math.min(createHash('sha256').update(seed).digest()[0]%4,Math.floor((value-1)/step))
 while(value+(3-below)*step>max)below++
 return [0,1,2,3].filter(i=>i!==below).map(i=>value+(i-below)*step)
}
const negated=/금지|불가|않|지\s?[말마]|못|안\s?[됩돼되된]/
// 뜻이 가까운 동작끼리는 서로의 오답이 되지 않는다. 확인·준비처럼 어디에나 맞는 동작은 오답으로 쓰지 않는다
const kin=['장착 조립 체결 고정 연결 설치 부착 교체','제거 분리 교체 폐기 절단','기록 등록 저장 보고 제출','보관 저장 정리 분류','검사 확인','운반','포장','세척','조정','도색'].map(g=>g.split(' '))
const wrongActions=['체결','조립','분리','제거','교체','폐기','절단','기록','제출','보관','분류','운반','포장','세척','조정','도색']
const near2=(a,b)=>kin.some(g=>g.includes(a)&&g.includes(b))
const order=text=>createHash('sha256').update(text).digest('hex')
// 횟수가 아닌 관용 표현
const idiom=/(?:다시|또)\s?한\s?번|한\s?번\s?더|한\s?번\s+(?:\S+\s?)?(?:보|봅|봐|볼|살펴)/g
function procedure(line,seed,source){
 if(/제외|또는|하거나|[,;]|[()]|\d+(?:EA|개|회)/i.test(line))return
 const actions=[...line.matchAll(/(?:^|\s)(검사|분류|기록|포장|장착|제거|확인|조립|분리|고정|체결|교체|세척|운반|제출|보고|보관|부착|조정|연결|설치|정리|준비|등록|저장)(?=하|한|할|해|한다|함(?![가-힣])|해야|합니다|하세요|시킨|시킬|을 |를 |[.!?]?$)/g)]
 if(actions.length!==1||!actions[0].index||line.slice(0,actions[0].index).replace(idiom,'').trim().length<3)return
 const text=actions[0][1]
 const alts=[]
 for(const v of wrongActions.toSorted((a,b)=>order(seed+a)<order(seed+b)?-1:1)){
  if(alts.length<3&&!line.includes(v)&&!source.includes(v)&&!near2(v,text)&&!alts.some(a=>near2(a,v)))alts.push(v)
 }
 if(alts.length===3)return {text,kind:'동작',pattern:/동작[은이가] ?무엇/,alts}
}
// 값의 일부(1,200의 200, 열 두 개의 두 개)나 단어의 일부(두 장소의 두 장)를 값으로 읽지 않는다
const part='(?<![\\d.,/]|\\d,\\s|(?:^|[^가-힣])제\\s?)'
const tail='(?=(?:을|를|이|가|은|는|의|와|과|로|도|만|씩|마다|에|에서|뿐|이고|이며|인데|입니다|이다|이에요|예요)?(?![가-힣]))'
const torque=new RegExp(part+'(?<![가-힣]|점\\s|(?:^|[^가-힣])[영공일이삼사오육칠팔구십백천]+\\s)([1-9]\\d{0,2}|[일이삼사오육칠팔구십백]+)((?:\\.\\d+|\\s?점\\s?[영공일이삼사오육칠팔구]+)?\\s*(?:뉴턴\\s?미터|N\\s?[·./]?\\s?m\\b))(?!\\s?까지)','gi')
const amount=new RegExp(part+'([1-9]\\d{0,3})(\\s*(?:EA\\b(?!\\s?까지)|개'+tail+'|회(?!로|의)'+tail+'))|(?<![가-힣]|(?:^|[^가-힣])(?:'+native.join('|')+'|스물|서른|마흔|쉰)\\s)(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)( ?(?:개|곳|군데|번(?!에)|장)'+tail+')','gi')
const bound=/이내|최소|최대|적어도|이상|이하|초과|미만|범위|[~±]|\d\s*[-–]\s*\d/
// 공구·위치 항목. 값이 나열되거나 다른 곳을 가리키면 정답을 하나로 정할 수 없다
const labeled=/(^|[\s,])(공구|위치)[은는]\s+([^,]+?)(?=(?:입니다|이다|이고|이며)?[.]?$|(?:이고|이며)?,\s*(?:[^\s,]+\s){0,2}[^\s,]+[은는]\s)/g
const vagueValue=/같은|동일|이전|앞서|위와|해당|또는|혹은|\S나\s|\s및\s|거나|그대로|\S[은는]\s|[()\[\]]/
const labels=(line,kind)=>[...line.matchAll(labeled)].filter(m=>m[2]===kind).map(m=>m[3].replace(/(?:입니다|이다|이고|이며)[.]?$/,'').trim())
const synonyms=[['좌측','왼쪽'],['우측','오른쪽'],['상단','위쪽'],['하단','아래쪽'],['중앙','가운데']]
const plain=v=>synonyms.reduce((s,[a,b])=>s.replaceAll(a,b),v)
const tokens=v=>new Set(plain(v).split(/\s+/))
// 한쪽의 말이 다른 쪽에 모두 들어 있으면 같은 곳을 넓게 또는 좁게 부른 것일 수 있다
const overlap=(a,b)=>{const [x,y]=[tokens(a),tokens(b)];return x.isSubsetOf(y)||y.isSubsetOf(x)||norm(plain(a)).includes(norm(plain(b)))||norm(plain(b)).includes(norm(plain(a)))}
const toolKin=['렌치 스패너 라쳇 소켓 복스 몽키','드라이버 비트 드릴 임팩트','망치 해머','니퍼 가위 칼 커터 톱','집게 펜치 플라이어 바이스','솔 붓 브러시','자 게이지 캘리퍼스'].map(g=>g.split(' '))
const commonTools=['드라이버','스패너','고무망치','니퍼','펜치','줄자','쇠톱','붓']
const sameTool=(a,b)=>overlap(a,b)||toolKin.some(g=>g.some(w=>a.includes(w))&&g.some(w=>b.includes(w)))
function choose(list,clash){
 const alts=[]
 for(const v of list)if(alts.length<3&&!alts.some(a=>clash(a,v)))alts.push(v)
 return alts.length===3?alts:null
}
const shuffled=(list,seed)=>[...new Set(list)].toSorted((a,b)=>order(seed+a)<order(seed+b)?-1:1)
function label(kind,line,seed,source,pool){
 const values=labels(line,kind)
 // 같은 범위 안에 다른 값이 또 있으면 정답이 하나가 아니다
 if(values.length!==1||vagueValue.test(values[0])||values[0].length>30||(source!==pool&&new Set(labelsOf(source)[kind]).size>1))return
 const text=values[0],clash=kind==='공구'?sameTool:overlap
 const others=shuffled(labelsOf(pool)[kind],seed).filter(v=>!vagueValue.test(v)&&v.length<=30)
 const extra=kind==='공구'?shuffled(commonTools,seed).filter(v=>!pool.includes(v)):[]
 const alts=choose([...others,...extra].filter(v=>!clash(v,text)&&(source===pool||!source.includes(v))),clash)
 if(alts)return {text,kind,pattern:kind==='공구'?/공구[는가] ?무엇/:/위치[는가] ?어디/,alts}
}
const ways=['왼쪽','오른쪽','위쪽','아래쪽']
function direction(line){
 if(/반대[편쪽]|양편/.test(line))return
 const found=line.match(/왼쪽|오른쪽|위쪽|아래쪽|앞쪽|뒤쪽|안쪽|바깥쪽|양쪽|[좌우]측|[상하]단|(?<![가-힣])(?:위|아래|왼|오른|좌|우|앞|뒤|가운데|중앙|대각선)(?=[에로의을를]?(?:\s|[,.]|$))/g)??[]
 if(found.length===1&&ways.includes(found[0])&&!/또는|혹은|거나/.test(line))return {text:found[0],kind:'방향',pattern:/방향[은이] ?(?:어디|어느 쪽)/,alts:ways.filter(w=>w!==found[0])}
}
// 원문이 'ㄱ, ㄴ, ㄷ 순서로'라고 밝힌 나열만 순서로 본다
const stepsOf=line=>{
 const end=line.search(/\s순(?:서로|으로)\s/)
 if(end<0)return []
 const list=line.slice(0,end).split(/,\s*/),from=list.findLastIndex(s=>/[고며면]$/.test(s))+1
 return list.slice(from).map(s=>s.trim())
}
function sequence(line,seed,pool){
 if(/역순|반대\s*순|또는|혹은|거나/.test(line))return
 const steps=stepsOf(line),text=steps.join(', ')
 if(steps.length<3||new Set(steps.map(norm)).size!==steps.length||!line.includes(text)||steps.some(s=>s.length>15||/\S[은는을를]$|\S[은는]\s|\s같은$|^같은|[()]/.test(s)))return
 const key=x=>x.map(norm).toSorted().join()
 if(listsOf(pool).some(o=>key(o)===key(steps)&&o.map(norm).join()!==steps.map(norm).join()))return
 const mixes=shuffled(Array.from({length:12},(_,i)=>shuffled(steps,seed+i).join(', ')),seed).filter(v=>v!==text)
 if(mixes.length>=3)return {text,kind:'순서',pattern:/순서[는가] ?무엇/,alts:mixes.slice(0,3)}
}
// 문장마다 자료 전체를 다시 나누지 않도록 최근 자료의 결과를 둔다
const memo=make=>{
 const kept=new Map()
 return source=>{
  if(!kept.has(source)){
   if(kept.size>=100)kept.clear()
   kept.set(source,make(source))
  }
  return kept.get(source)
 }
}
const sentences=memo(source=>source.split(/\n|(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean))
const listsOf=memo(source=>sentences(source).map(stepsOf).filter(s=>s.length))
const labelsOf=memo(source=>Object.fromEntries(['공구','위치'].map(k=>[k,sentences(source).flatMap(s=>labels(s,k))])))
// 문장과, 60자를 넘는 문장은 나눈 조각까지. 비교용으로 다듬어 둔다
const unitsOf=memo(source=>source.split(/\n|(?<=[.!?])\s+/).flatMap(s=>s.trim().length>60?[s,...pieces(s.trim()).parts.map(p=>p.text)]:[s]).map(norm))
export const kinds=['토크','수량','시점','식별 표기','동작','공구','위치','방향','순서']
// 종류를 정하지 않으면 이전과 같은 우선순위로 처음 맞는 값 하나를 고른다
function target(line,seed,source,kind,pool){
 if(negated.test(line))return
 if(kind==='공구'||kind==='위치')return label(kind,line,seed,source,pool)
 if(kind==='방향')return direction(line)
 if(kind==='순서')return sequence(line,seed,pool)
 const bounded=bound.test(line)
 const torques=[...line.matchAll(torque)]
 if((!kind||kind==='토크')&&torques.length===1&&!bounded){
  const [text,value,unit]=torques[0]
  const spoken=!/\d/.test(value)
  const n=spoken?Array.from({length:999},(_,i)=>i+1).find(i=>sino(i)===value):Number(value)
  if(n)return {text,kind:'토크',pattern:/토크[는가] ?(?:얼마|몇)/,alts:near(n,seed,n>=20?5:1,999).map(v=>(spoken?sino(v):v)+unit)}
 }
 const amounts=[...line.replace(idiom,m=>'·'.repeat(m.length)).matchAll(amount)]
 if((!kind||kind==='수량')&&amounts.length===1&&!bounded){
  const [text,value,unit,word,counter]=amounts[0]
  const alts=word?near(native.indexOf(word)+1,seed,1,10).map(v=>native[v-1]+counter):near(Number(value),seed).map(v=>v+unit)
  return {text,kind:'수량',pattern:/수량[은이가](?: )?(?:얼마|몇 개|몇 회|무엇)/,alts}
 }
 const dates=['당일','다음 날','이틀 뒤','사흘 뒤']
 const found=dates.filter(d=>line.includes(d))
 if((!kind||kind==='시점')&&found.length===1&&/제출|보고|신청|등록/.test(line))return {text:found[0],kind:'시점',pattern:/(?:시점|기한)[은이가] ?언제/,alts:dates.filter(d=>d!==found[0])}
 const code=line.match(/^([A-Za-z]+)\(([A-Za-z]+)(\d{1,6})\)/)
 if((!kind||kind==='식별 표기')&&code)return {text:code[0],kind:'식별 표기',pattern:/(?:표기|코드|기호)[는이가] ?무엇/,alts:near(Number(code[3])||1,seed).map(n=>code[1]+'('+code[2]+String(n).padStart(code[3].length,'0')+')')}
 if(!kind||kind==='동작')return procedure(line,seed,source)
}
const asked={'동작':'동작은 무엇인가요?','수량':'수량은 얼마인가요?','토크':'토크는 얼마인가요?','시점':'시점은 언제인가요?','식별 표기':'식별 표기는 무엇인가요?','공구':'공구는 무엇인가요?','위치':'위치는 어디인가요?','방향':'방향은 어느 쪽인가요?','순서':'순서는 무엇인가요?'}
const special={
 '수량':['원문에서 요구하는 수량은 얼마인가요?'],
 '식별 표기':['원문에서 사용한 식별 표기는 무엇인가요?'],
 '일치':['다음 중 매뉴얼 내용과 같은 설명은 무엇인가요?','매뉴얼에 적힌 그대로인 설명을 고르면 무엇인가요?','다음 설명 가운데 매뉴얼과 맞는 것은 무엇인가요?','값과 동작이 매뉴얼과 모두 같은 설명은 무엇인가요?'],
 '불일치':['다음 중 매뉴얼 내용과 다른 설명은 무엇인가요?','매뉴얼과 다르게 적힌 설명을 고르면 무엇인가요?','다음 설명 가운데 매뉴얼과 맞지 않는 것은 무엇인가요?','매뉴얼에 맞게 고쳐야 하는 설명은 무엇인가요?']
}
export const phrasesOf=kind=>[...(asked[kind]?['빈칸에 들어갈 ','원문에 명시된 ','빈칸에 맞는 ','매뉴얼에 적힌 ','빈칸에 알맞은 ','빈칸의 '].map(f=>f+asked[kind]):[]),...(special[kind]??[])]
const phrases=t=>phrasesOf(t.kind).filter(v=>t.masked.length+v.length<=63)
const tooLong=t=>t.masked.length>46||!phrases(t).length
const wide=['공구','위치','순서']
function direct(line,source,title='',kind,pool=source){
 const t=target(line,title+line,source,kind,pool)
 if(!t||line.split(t.text).length!==2||line.includes('___'))return
 const masked=line.replace(t.text,'___')
 const alternatives=t.alts.map(a=>line.replace(t.text,a))
 if(tooLong({...t,masked})||!/[가-힣]/.test(masked)||alternatives.some(s=>source.includes(s)))return
 if(new Set([line,...alternatives].map(norm)).size!==4)return
 // 오답 값과 무관하게, 같은 문맥에 다른 값이 든 문장이 있으면(더 긴 문장의 일부라도) 정답이 하나가 아니다
 const [pre,post]=masked.split('___').map(s=>norm(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
 const head=norm(masked.split('___')[0])
 const context=new RegExp((pre||'^')+(wide.includes(t.kind)?'(.{1,60}?)':'(.{1,12}?)')+(post||'$'),'g')
 // 값으로 끝나는 조각은 다른 문장 한가운데의 같은 항목과도 비교한다
 const inside=!post&&pre&&['토크','수량'].includes(t.kind)?new RegExp(pre+'([\\d.영공점일이삼사오육칠팔구십백한두세네다섯여곱덟아홉열]+(?:뉴턴미터|n[·./]?m|ea|개|곳|군데|회|번|장))','g'):null
 const self=norm(line)
 const sameContext=unitsOf(source).some(other=>{
  if(other===self||!other.includes(head))return false
  return [context,inside].some(rule=>rule&&[...other.matchAll(rule)].some(found=>found[1]!==norm(t.text)&&!(rule===context&&!post&&(inside||wide.includes(t.kind))&&found[1].startsWith(norm(t.text)))))
 })
 if(sameContext)return
 return {...t,masked,alternatives}
}
// '# 공정명' 줄로 나눈 구간. 문서 전체에서 겹치는 문장은 구간 안에서 유일할 때만 범위를 밝혀 묻는다
// 주어가 어느 공정인지 드러나지 않는 문장은 제목이 있어야만 묻는다
const vague=/^(?:(?:체결|조임|규정) ?)?(?:(?:토크|위치|공구|수량|개수|주의|볼트|너트|와셔|나사|부품|자재)\s?[는은와과:：]|(?:토크|수량)\s?[\d일이삼사오육칠팔구십백한두세네])/
const sectionsOf=memo(source=>{
 const all=[...source.matchAll(/^# (.*)\n?((?:(?!# ).*(?:\n|$))*)/gm)].map(m=>({title:m[1].trim(),body:m[2],at:m.index,end:m.index+m[0].length}))
 return all.filter(({title})=>title&&title.length<=20&&!/[\[\]]/.test(title)&&all.filter(s=>norm(s.title)===norm(title)).length===1)
})
// 앞에 대상이 없는 공구·위치 항목은 어느 작업의 것인지 알 수 없다
const loose=/(?:^|,)\s*(?:공구|위치)[은는]/
function find(line,source,kind){
 const whole=direct(line,source,'',kind)
 if(whole&&!vague.test(line)&&!(['공구','위치'].includes(whole.kind)&&loose.test(line)))return whole
 for(const {title,body} of sectionsOf(source)){
  if(!body.includes(line))continue
  const t=direct(line,body,title,kind,source)
  if(t)return {...t,scope:title}
 }
}
export const plans=(line,source)=>negated.test(line)?[]:kinds.map(k=>find(line,source,k)).filter(Boolean)
// 종류가 없는 이전 문항은 이전 규칙으로 먼저 찾는다
export const plan=(line,source,kind)=>kind?kinds.includes(kind)?find(line,source,kind):undefined:find(line,source)??kinds.values().map(k=>find(line,source,k)).find(Boolean)
const scope=t=>t.scope?'['+t.scope+'] ':''
// 60자를 넘는 문장을 절 경계에서 나눈다. 조각은 원문 그대로이며 at은 문장 안의 위치다
const condition=/(?<![전후측장표정단화도평외내옆앞뒷윗양])면(?=[\s,]|서|은)|때(?=[\s,]|에|는|마다)|경우|려면|도록|지만|는데|니까|므로|동안|[전후뒤]에?는?(?=[\s,])|없이|없는/
const verb='(?:하|되|이|시키|조이|끼우|맞추|넣|놓|두|올리|내리|돌리|잡|풀|빼|대|꽂|걸|뽑|밀|당기|열|닫|붙이|누르)'
const cutAt=new RegExp('(?<='+verb+'[고며]|니다|세요|시오|어요|아요|에요|예요)[,;]\\s*|;\\s*|(?<='+verb+'[고며])\\s(?!\\s*(?:있|나서|나면|나자|난|싶|계))|,\\s*(?=(?:[^\\s,]+\\s){0,2}[^\\s,]+[은는]\\s)','g')
const topic=/\S[은는](?=\s)/,subject=/\S[은는이가](?=\s)/
export function pieces(line){
 if(negated.test(line)||condition.test(line)||bound.test(line))return {parts:[],why:'조건·부정·한계 표현 포함'}
 const parts=[]
 let from=0
 for(const m of [...line.matchAll(cutAt),{index:line.length,0:''}]){
  const raw=line.slice(from,m.index),text=raw.trim()
  if(text)parts.push({text,at:from+raw.indexOf(text)})
  from=m.index+m[0].length
 }
 if(parts.length<2)return {parts:[],why:'나눌 곳 없음'}
 const led=topic.test(parts[0].text)
 // 가리키는 말로 시작하거나 앞 절의 주어에 기대는 조각은 단독으로 뜻이 통하지 않는다
 return {why:'나눈 조각에 물을 값 없음',parts:parts.filter(({text},i)=>text.length>=5&&text.length<=60&&/\S[은는이가을를](?=\s)/.test(text)&&!/^(?:그|이|저|이때|이를|이것[은을]|그리고|그다음|또한?|해당|따라서|여기|거기|나머지|각각|같은|역시|둘 다|모두)\s/.test(text)&&(i===0||!led||subject.test(text)))}
}
// 문항이 되지 못한 문장의 사유. 관리자에게 보여 준다
export function reason(line,source){
 if(negated.test(line))return '금지·부정 문장'
 const t=target(line,line,source)
 if(!t&&(labels(line,'공구').length||labels(line,'위치').length))return '공구·위치 값이 하나로 정해지지 않음'
 if(!t)return bound.test(line)?'최소·최대·범위 표현':'물을 값이 없거나 둘 이상'
 if(tooLong({...t,masked:line.replace(t.text,'___')}))return '문장이 길어 질문이 넘침'
 if(direct(line,source))return '공정 제목 필요'
 return '같은 문맥에 다른 값'
}
const lead=t=>scope(t)+'「'+t.masked+'」 '
const forms=/^(?:제출 |작업 |빈칸에 (?:들어갈|들어가는|맞는|알맞은) |빈칸의 |올바른 |정확한 )?(?:동작|수량|토크|시점|기한|식별 표기|표기|코드|기호|공구|위치|방향|순서)(?:은|는|이|가) ?(?:무엇|언제|몇 개|몇 회|얼마|어디|어느 쪽)(?:인가요|입니까|일까요|인가)\?$/
function flaw(q,t,line){
 if(!q)return '생성 실패'
 if(!q.endsWith('?'))return '서술문 반복'
 if(!t.pattern.test(q))return '질문 대상 불일치'
 const ok=forms.test(q)&&(!q.startsWith('제출 ')||line.includes('제출'))&&(!q.startsWith('작업 ')||line.includes('작업'))&&q.length+t.masked.length<=61&&!q.includes(t.text)
 return ok?'':'길이 또는 형식 오류'
}
// 한 과정에서 덜 쓴 문구를 먼저 내놓는다
const fresh=(list,used)=>{
 const least=Math.min(...list.map(v=>used.get(v)??0))
 return list.filter(v=>(used.get(v)??0)===least)
}
const count=(used,v)=>used.set(v,(used.get(v)??0)+1)
export async function multipleChoice(line,source,ask,kind,used=new Map()){
 const t=plan(line,source,kind)
 if(!t)return {q:'검수 보류 · 구분 가능한 단일 근거가 필요합니다.',choices:[],answer:'',origin:'보류',explain:'동작·수량·토크·시점·식별 표기·공구·위치·방향·순서 중 한 항목이 명확한 문장으로 다시 등록하세요. 같은 문장이 여러 공정에 있으면 ‘# 공정명’ 줄로 나누세요.'}
 const variants=fresh(phrases(t),used)
 const prompt='한국어 시험 문항 작성. 예시 1: 부품 ___개를 준비합니다. → 빈칸에 들어갈 수량은 얼마인가요? 예시 2: 서류는 ___ 제출합니다. → 제출 시점은 언제인가요? 예시 3: ___ 부품을 확인합니다. → 빈칸에 맞는 식별 표기는 무엇인가요?\n문장: '+JSON.stringify(t.masked)+'\n'+t.kind+' 질문만 한국어로 작성하세요. →'
 let question=''
 try{question=(await ask(prompt,{question:{type:'string'}},90)).question.trim().replace(/？$/,'?')}catch{}
 // 같은 모델에 자유 생성을 다시 시켜도 성공한 적이 없어 실패 유형을 알려 후보 선택으로 넘긴다
 const issue=flaw(question,t,line)
 let origin=issue?'규칙':'모델',suffix=issue?variants[0]:question
 if(issue&&variants.length>1){
  const {selected}=await ask(issue+' 방지. 원문 '+JSON.stringify(line)+' 에서 '+t.text+'을 가렸습니다. '+t.kind+'을 묻는 질문을 고르세요.',{selected:{type:'string',enum:variants}},80)
  if(variants.includes(selected)){
   origin='모델 선택'
   suffix=selected
  }
 }
 count(used,suffix)
 const choices=[...t.alternatives]
 choices.splice(randomInt(4),0,line)
 const explain=choices.map((s,i)=>s===line?(i+1)+'번 정답 · 원문 '+t.text:(i+1)+'번 오답 · '+t.alts[t.alternatives.indexOf(s)]+' ≠ 원문 '+t.text).join(' ')
 return {kind:t.kind,q:lead(t)+suffix,choices,answer:line,origin,explain,issue}
}
// 설명 고르기. 보기마다 근거 문장이 있고, 바꾼 보기는 빈칸 문항의 오답과 같은 규칙으로 만든다
const row=(source,at)=>source.slice(0,at).split('\n').length+'행'
function tagOf(line,at,source){
 const s=sectionsOf(source).find(s=>s.at<=at&&at<s.end)
 return s?'['+s.title+'] ':vague.test(line)?null:''
}
const telling=/\d|뉴턴|[왼오른위아래]쪽|(?:^|\s)(?:한|두|세|네|다섯|여섯) ?(?:개|곳|번|장)|(?:공구|위치|토크)[은는]/
// 원문 그대로 보기로 쓸 수 있는 문장. 앞 문장을 가리키거나 값이 없는 문장은 뺀다
export const quotable=(line,at,source)=>line.length>=10&&line.length<=60&&!/[고며로]$/.test(line)&&telling.test(line)&&!negated.test(line)&&!/^(?:그|이|저|이때|이를|이것|그리고|그다음|또|해당|따라서|여기|거기|나머지|각각|같은|다시)\s|같은|동일|이전|앞서/.test(line)&&tagOf(line,at,source)!==null
const changes=(line,at,source)=>{
 const tag=tagOf(line,at,source)
 return tag===null?[]:plans(line,source).flatMap(t=>t.alternatives.map((a,i)=>({said:tag+a,why:'‘'+t.alts[i]+'’ ≠ 원문 ‘'+t.text+'’'})))
}
const explained=(kind,choices,answer,parts,source)=>choices.map((c,i)=>{
 const p=parts.find(p=>p.said===c)
 return (i+1)+'번 '+(c===answer?'정답':'오답')+' · '+row(source,p.at)+' '+(changes(p.quote,p.at,source).find(v=>v.said===c)?.why??'원문과 같음')
}).join(' ')
// 일치는 첫 문장만 그대로 두고, 불일치는 첫 문장만 바꾼다
export function statement(kind,lines,source,used=new Map()){
 const parts=lines.map(({line,at},i)=>{
  const said=(kind==='일치')===(i===0)?tagOf(line,at,source)+line:changes(line,at,source).toSorted((a,b)=>order(a.said)<order(b.said)?-1:1)[0].said
  return {quote:line,at,said}
 })
 const [{quote,at,said:answer},...facts]=parts
 const choices=facts.map(f=>f.said)
 choices.splice(randomInt(4),0,answer)
 const options=fresh(phrasesOf(kind),used),q=options[0]
 count(used,q)
 return {kind,q,choices,answer,origin:'규칙',explain:explained(kind,choices,answer,parts,source),quote,at,facts}
}
function soundStatement(item,source){
 const {kind,q,choices,answer,quote,at,facts,explain}=item
 if(!phrasesOf(kind).includes(q)||facts?.length!==3||choices.length!==4||new Set(choices).size!==4)return false
 const parts=[{quote,at,said:answer},...facts]
 const right=parts.every((p,i)=>choices.includes(p.said)&&source.startsWith(p.quote,p.at)&&quotable(p.quote,p.at,source)&&((kind==='일치')===(i===0)?p.said===tagOf(p.quote,p.at,source)+p.quote:changes(p.quote,p.at,source).some(c=>c.said===p.said)))
 return right&&new Set(parts.map(p=>p.said)).size===4&&explain===explained(kind,choices,answer,parts,source)
}
// 이전 형식의 OX 문항에서 정답 X로 인정하는, 값만 바꾼 거짓 문장
export const falsehoods=(line,source)=>{
 const t=plan(line,source)
 return t?t.alternatives.map(a=>scope(t)+a):[]
}
export const minimum=3,maximum=20
export const multiple=items=>items.every(i=>i.choices?.length===4)
function sound(mc,source){
 if(mc.kind==='일치'||mc.kind==='불일치')return soundStatement(mc,source)
 const t=plan(mc.quote,source,mc.kind)
 return Boolean(t&&['규칙','모델','모델 선택'].includes(mc.origin)&&source.includes(mc.quote)&&(mc.at===undefined||source.startsWith(mc.quote,mc.at))&&mc.q.startsWith(lead(t))&&mc.answer===mc.quote&&mc.choices.length===4&&[mc.quote,...t.alternatives].every(v=>mc.choices.includes(v))&&t.alts.every(v=>mc.explain.includes(v)))
}
// 새 과정은 4지선다 3~20문항, 이전 과정은 객관식·OX·단답 세 문항이다
export function ready(items,source){
 if(items.length<minimum||items.length>maximum||new Set(items.map(i=>i.quote)).size!==items.length)return false
 // 설명 고르기의 보기로 쓴 문장을 다른 문항에서 또 물으면 답이 드러난다
 const spent=items.flatMap(i=>i.facts?[i.quote,...i.facts.map(f=>f.quote)]:[i.quote])
 if(new Set(spent).size!==spent.length)return false
 if(multiple(items))return items.every(i=>sound(i,source))
 const [mc,ox,short]=items
 return Boolean(items.length===3&&sound(mc,source)&&items.every(i=>source.includes(i.quote))&&(ox.answer==='O'?ox.q===ox.quote:ox.answer==='X'&&falsehoods(ox.quote,source).includes(ox.q))&&short.q.includes('___')&&!short.q.includes(short.answer)&&short.q.replace('___',short.answer)===short.quote)
}
