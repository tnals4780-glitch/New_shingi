import assert from 'node:assert/strict'
import {multipleChoice,ready,plan,pieces} from './questions.mjs'
import {excluded} from './drawings.mjs'
import {compose,survey} from './coach.mjs'
import {validate} from './quiz.mjs'
import {checkStory} from './learning.mjs'
const first='연결 나사 3EA 조립합니다.'
const source=[first,'전원을 먼저 확인합니다.','상태를 기록합니다.'].join('\n')
const model=async()=>({question:'빈칸에 들어갈 수량은 얼마인가요?'})
const mc={...await multipleChoice(first,source,model),quote:first}
assert.equal(mc.origin,'모델')
assert.equal(new Set(mc.choices).size,4)
assert.equal(mc.choices.filter(c=>source.includes(c)).length,1)
assert.equal(mc.explain.match(/오답/g).length,3)
const items=[mc,{q:'전원을 먼저 확인합니다.',quote:'전원을 먼저 확인합니다.',answer:'O'},{q:'___ 기록합니다.',quote:'상태를 기록합니다.',answer:'상태를'}]
assert.ok(ready(items,source))
assert.ok(!ready(items,source.replace('3EA','9EA')))
assert.ok(!ready([{...mc,explain:''},...items.slice(1)],source))
assert.ok(!ready([{...mc,choices:Array(4).fill(first)},...items.slice(1)],source))
assert.ok(!plan(first,source+'\n연결 나사 17EA 조립합니다.'))
assert.ok(!plan(first,source+'\n연결  나사 17EA 조립합니다!'))
assert.ok(!plan('나사 3EA 이상 확인합니다.',source))
assert.equal((await multipleChoice('설명만 있습니다.',source,model)).origin,'보류')
assert.equal((await multipleChoice(first,source,async()=>({question:'시점은 언제인가요?',selected:''}))).origin,'규칙')
assert.equal((await multipleChoice(first,source,async()=>({question:'문장 복사',selected:'빈칸에 들어갈 수량은 얼마인가요?'}))).origin,'모델 선택')
assert.deepEqual(excluded([{box:[-.01,0,.5,.5]},{box:[0,-.1,.5,.5]},{box:[0,0,.5,1.1]}]),['1번 왼쪽 경계 밖','2번 위쪽 경계 밖','3번 아래쪽 경계 밖'])
// 토크·한글 수사
assert.equal(plan('토크는 이십삼 뉴턴미터, 표시는 파란색입니다.','# 덮개 체결\n토크는 이십삼 뉴턴미터, 표시는 파란색입니다.').text,'이십삼 뉴턴미터')
assert.equal(plan('나사를 23 N·m 로 체결합니다.','').kind,'토크')
assert.equal(plan('나사를 2.5 N·m 로 체결합니다.','').text,'2.5 N·m')
const spoken=plan('토크는 십이 점 오 뉴턴미터, 표시는 파란색입니다.','# 덮개 체결\n토크는 십이 점 오 뉴턴미터, 표시는 파란색입니다.')
assert.ok(!plan('토크는 십이 점 오 뉴턴미터, 표시는 파란색입니다.',''))
assert.equal(spoken.text,'십이 점 오 뉴턴미터')
assert.ok(spoken.alts.every(a=>a.endsWith(' 점 오 뉴턴미터')&&a!==spoken.text))
assert.ok(!plan('덮개 토크는 영 점 오 뉴턴미터, 표시는 파란색입니다.',''))
let used=0
assert.equal((await multipleChoice('가'.repeat(36)+' 볼트 네 개를 끼웁니다.','가'.repeat(36)+' 볼트 네 개를 끼웁니다.',async()=>{used++;return {}})).origin,'보류')
assert.equal(used,0)
for(const s of ['세 장치를 봅니다.','세 번호를 봅니다.','세 개월 뒤에 봅니다.','나사를 한 번에 끼웁니다.'])assert.ok(!plan(s,''))
assert.ok(!plan('토크는 이십 뉴턴미터 이상입니다.',''))
assert.equal(plan('덮개에 볼트 네 개를 끼웁니다.','').text,'네 개')
assert.ok(!plan('덮개에 볼트 열두 개를 끼웁니다.',''))
assert.ok(!plan('볼트 네 개와 너트 두 개를 끼웁니다.',''))
// 정답이 항상 최솟값이면 찍어서 맞힐 수 있다
const ranks=new Set([...'가나다라마바사아자차카타'].map(w=>{
 const t=plan(w+' 부품 7개를 끼웁니다.','')
 assert.equal(new Set([t.text,...t.alts]).size,4)
 return t.alts.filter(a=>parseInt(a)<7).length
}))
assert.equal(ranks.size,4)
assert.ok(plan('부품 1개를 끼웁니다.','').alts.every(a=>parseInt(a)>0))
// 금지문의 동작은 정답으로 묻지 않는다
for(const s of ['전원부 덮개를 분리하면 안 됩니다.','전원부 덮개를 분리하지 마세요.'])assert.ok(!plan(s,''))
// 범위 제목: 문서 전체에서 겹쳐도 해당 공정 안에서 유일하면 범위를 밝혀 묻는다
const scoped='# 1공정\n연결 나사 3EA 조립합니다.\n전원을 먼저 확인합니다.\n# 2공정\n연결 나사 5EA 조립합니다.\n상태를 기록합니다.'
assert.ok(!plan(first,scoped.replace(/# .*\n/g,'')))
assert.equal(plan(first,scoped).scope,'1공정')
assert.ok(!plan(first,scoped.replace('2공정','1공정')))
assert.ok(!plan(first,scoped.replace('전원을 먼저 확인합니다.','연결 나사 9EA 조립합니다.')))
const sc={...await multipleChoice(first,scoped,model),quote:first}
assert.ok(sc.q.startsWith('[1공정] 「'))
assert.ok(ready([sc,...items.slice(1)],scoped))
assert.ok(!ready([{...sc,q:sc.q.replace('[1공정] ','')},...items.slice(1)],scoped))
// 자유 생성 실패 유형을 기록하고 후보 선택으로 넘어간다
let n=0
const second=await multipleChoice(first,source,async()=>n++?{selected:'원문에서 요구하는 수량은 얼마인가요?'}:{question:'연결 나사 조립합니다.'})
assert.deepEqual([second.origin,second.issue,n],['모델 선택','서술문 반복',2])
// 오답 값에 우연히 걸리지 않아도 긴 문장 속 같은 문맥은 충돌이다
for(const v of [1,2,4,5,9,40])assert.ok(!plan(first,source+'\n연결 나사 '+v+'EA 조립합니다 그리고 점검표를 봅니다.'))
assert.ok(!plan('AB(C1) 나사','AB(C1) 나사\nAB(C9) 나사 7EA'))
assert.ok(plan('AB(C1) 나사','AB(C1) 나사\nAB(C1) 나사 7EA'))
// 같은 문장이 여러 공정에 반복돼도 정답 순위가 한쪽으로 몰리지 않는다
const repeated=[...'가나다라마바사아자차카타'].map(w=>'# '+w+'공정\n토크는 이십삼 뉴턴미터, 표시는 파란색입니다.')
assert.equal(new Set(repeated.map(s=>plan('토크는 이십삼 뉴턴미터, 표시는 파란색입니다.',s).alts.join())).size,4)
// 값이나 단어의 일부만 가리면 뜻이 깨진 문항이 된다
for(const s of ['부품 1,200개를 준비합니다.','토크를 1,200 N·m 로 맞춥니다.','볼트 1/2개를 씁니다.','부품 3, 4개를 꺼냅니다.','볼트 열 두 개를 끼웁니다.','볼트 두 세 개를 끼웁니다.',
 '두 장소를 살핍니다.','세 장면이고 다음을 봅니다.','두 번째 볼트를 조입니다.','세 개선안을 봅니다.','제2 회의실에서 모입니다.','제3회 교육을 엽니다.','3회차 교육을 엽니다.','공구를 보관함에 넣습니다.'])assert.ok(!plan(s,''),s)
assert.equal(plan('과제 3개를 풉니다.','').text,'3개')
assert.equal(plan('연결 나사는 두 개인데 짧습니다.','').text,'두 개')
// 한계 표현은 다른 값도 성립할 수 있고 금지문의 값은 요구하는 값이 아니다
for(const s of ['볼트를 최소 3개 준비합니다.','재시도는 최대 3회 합니다.','재시도는 3회 이내로 합니다.','재시도는 3회까지 합니다.','볼트를 적어도 3개 씁니다.','볼트를 23 N·m까지 조입니다.',
 '볼트 3개를 한꺼번에 넣지 마세요.','보고서는 당일 제출하지 않습니다.','전원부 덮개를 분리하지 말고 기다립니다.','전원부 덮개를 분리하면 안됩니다.'])assert.ok(!plan(s,''),s)
// 소수점을 지우면 2.5와 25가 같은 값이 되어 충돌을 놓친다
assert.ok(!plan('나사를 2.5 N·m 로 체결합니다.','나사를 2.5 N·m 로 체결합니다.\n나사를 25 N·m 로 체결합니다.','토크'))
// 한 문장 안에서 두 번째로 나온 다른 값도 충돌이다
assert.ok(!plan(first,source+'\n연결 나사 3EA 조립합니다 그리고 연결 나사 5EA 조립합니다.'))
// 대상이 없는 값은 제목이 있어야 묻는다
for(const s of ['토크: 23 N·m','체결 토크는 23 N·m 입니다.','토크 23 N·m 로 체결합니다.','수량: 3EA']){
 assert.ok(!plan(s,s),s)
 assert.equal(plan(s,'# 덮개 체결\n'+s).scope,'덮개 체결')
}
assert.ok(plan('공구 3개를 준비합니다.',''))
assert.ok(!plan('볼트는 네 개',''))
assert.equal(plan('볼트는 네 개','# 덮개\n볼트는 네 개').scope,'덮개')
// 띄어 쓴 토크는 값을 자르지 않고 동작만 묻는다
assert.equal(plan('나사를 이십 삼 뉴턴미터로 체결합니다.','').kind,'동작')
// 관용 표현은 수량이 아니다. 같은 문장의 다른 수량은 물을 수 있다
for(const s of ['다시 한 번 확인합니다.','이 내용을 한 번 더 봅니다.','볼트를 또 한 번 봅니다.','점검표를 한 번 읽어 보세요.'])assert.ok(!plan(s,''),s)
assert.equal(plan('볼트 3개를 다시 한 번 조입니다.','').text,'3개')
assert.equal(plan('레버를 한 번 당깁니다.','').text,'한 번')
// 동작 오답은 고르게 나오고 정답과 뜻이 가까운 말, 원문에 나온 동작은 쓰지 않는다
const used2={}
for(const w of '가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허고노')for(const v of ['분리','체결','확인']){
 const t=plan(w+' 부품을 천천히 '+v+'합니다.','')
 assert.equal(new Set(t.alts).size,3)
 for(const a of t.alts)used2[a]=(used2[a]||0)+1
 if(v==='분리')assert.ok(!t.alts.some(a=>['제거','교체','폐기','절단'].includes(a)))
 if(v==='체결')assert.ok(!t.alts.some(a=>['장착','조립','고정','연결','설치','부착','교체'].includes(a)))
}
assert.ok(Object.keys(used2).length>=10)
assert.ok(Math.max(...Object.values(used2))<=90*.45,JSON.stringify(used2))
const doc='가 부품을 천천히 분리합니다.\n상자를 운반합니다.\n천을 세척합니다.'
assert.ok(!plan('가 부품을 천천히 분리합니다.',doc).alts.some(a=>doc.includes(a)))
// 새 과정: 통과한 문장 수만큼 4지선다, 나머지는 사유와 함께 보류
const pick=async(_,p)=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.enum?.[0]??'']))
const manual='# 1. 덮개 체결 공정\n연결 나사 3EA 조립합니다.\n덮개 볼트 네 개를 끼웁니다. 사고 보고서는 당일 제출합니다.\n받침대 볼트를 23 N·m 로 조입니다.\n고객 정보는 외부에 공유하지 않습니다.\n볼트를 최소 3개 준비합니다.\n회의록은 팀장이 봅니다.\n연결 나사 3EA 조립합니다.\n'+'가'.repeat(61)
const {planned,held}=survey(manual)
assert.equal(planned.length,4)
assert.deepEqual(held.map(h=>h.reason),['금지·부정 문장','최소·최대·범위 표현','물을 값이 없거나 둘 이상','중복 문장','60자 초과 · 나눌 곳 없음'])
const set=await compose(manual,pick)
assert.equal(set.length,4)
assert.ok(set.every(q=>q.choices.length===4&&q.answer===q.quote))
assert.deepEqual(set.map(q=>Boolean(q.scene)),[true,true,true,false])
assert.ok(ready(set,manual))
validate(set,manual)
checkStory(set,manual)
// 학습용 장면이 시험 질문을 미리 보여 주지 않는다
assert.ok(!JSON.stringify(set.map(q=>q.scene)).includes('___'))
assert.ok(!ready(set.slice(0,2),manual))
assert.throws(()=>validate(set.slice(0,2),manual))
assert.ok(!ready([...set.slice(0,3),set[0]],manual))
assert.ok(!ready([...set.slice(0,3),{...set[3],answer:set[3].choices.find(c=>c!==set[3].answer)}],manual))
assert.deepEqual(await compose('연결 나사 3EA 조립합니다.\n덮개 볼트 네 개를 끼웁니다.\n담당자를 찾습니다.',()=>{throw Error('모델 호출 불필요')}),[])
const many=Array.from({length:30},(_,i)=>'제품 '+String.fromCharCode(44032+i*588)+' 부품 7개를 끼웁니다. 덮개 '+String.fromCharCode(44032+i*588)+'를 분리합니다.').join('\n')
assert.equal((await compose(many,pick)).length,20)
assert.equal(survey('토크: 23 N·m').held[0].reason,'공정 제목 필요')
assert.equal(survey('연결 나사 3EA 조립합니다.\n연결 나사 5EA 조립합니다.').held[1].reason,'같은 문맥에 다른 값')
// 60자를 넘는 문장은 뜻이 통하는 절에서만 나누고 원문 위치를 남긴다
const pad='바깥쪽에서 보이는 순서대로 '
const long1='전면 덮개 볼트 네 개를 '+pad+'끼우고, 받침대 나사 6개를 '+pad+'차례로 조립합니다.'
assert.ok(long1.length>60)
assert.equal(pieces(long1).parts.length,2)
const s1='머리말입니다.\n'+long1
const cutset=survey(s1)
assert.deepEqual(cutset.planned.map(p=>[p.part,s1.startsWith(p.line,p.at)]),[[true,true],[true,true]])
// 주제와 값이 짝을 이룬 나열
const long2='덮개 볼트는 네 개, 조임 토크는 이십삼 뉴턴미터, 사용하는 공구는 '+pad+pad+'놓아둔 렌치입니다.'
assert.ok(long2.length>60)
assert.deepEqual(pieces(long2).parts.slice(0,2).map(p=>p.text),['덮개 볼트는 네 개','조임 토크는 이십삼 뉴턴미터'])
assert.equal(survey(long2).planned.length,1) // 토크는 공정 제목이 없으면 보류
assert.equal(survey('# 덮개\n'+long2).planned.length,2)
// 조건·부정·한계가 떨어져 나가거나 주어가 사라지면 나누지 않는다
for(const s of [
 '온도가 높아지면 전원부 덮개 볼트 네 개를 '+pad+'끼우고, 받침대 나사 6개를 '+pad+'조립합니다.',
 '전면 덮개 볼트 네 개를 '+pad+'끼우고, 받침대 나사 6개를 '+pad+pad+'조립하지 않습니다.',
 '전면 덮개 볼트를 최소 네 개 '+pad+'끼우고, 받침대 나사 6개를 '+pad+pad+'조립합니다.',
 '볼트, 너트, 와셔, 고무링, 받침대, 연결 막대, 덮개, 손잡이, 나사, 고정쇠, 케이블, 단자, 표시 라벨 3개를 준비합니다.',
 '창고, 사무실, 작업장, 휴게실, 회의실, 교육장, 정비실, 자재실, 세척실, 포장실, 검사실, 시험실, 안내실 3곳을 봅니다.']){
 assert.ok(s.length>60,s)
 assert.equal(survey(s).planned.length,0,s)
}
const topic='담당 작업자는 전면 덮개를 '+pad+'분리하고, 받침대 나사 6개를 '+pad+pad+'조립합니다.'
assert.ok(topic.length>60)
assert.ok(!survey(topic).planned.some(p=>p.line.includes('나사 6개')))
// 나눈 조각도 다른 긴 문장 속 값과 충돌하면 보류한다
assert.ok(!survey(long2+'\n덮개 볼트는 다섯 개, 조임 토크는 이십오 뉴턴미터, 사용하는 공구는 '+pad+pad+'놓아둔 렌치입니다.').planned.length)
assert.ok(!survey('# 덮개\n'+long2+'\n조임 토크는 이십오 뉴턴미터로 바뀌었고 이 값은 '+pad+pad+pad+'적어 둡니다.').planned.some(p=>p.line.includes('토크')))
const parts=await compose(s1+'\n연결 나사 3EA 조립합니다.',pick)
assert.equal(parts.length,3)
assert.ok(ready(parts,s1+'\n연결 나사 3EA 조립합니다.'))
assert.ok(!ready([{...parts[0],at:0},...parts.slice(1)],s1+'\n연결 나사 3EA 조립합니다.'))
