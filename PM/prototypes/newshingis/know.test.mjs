import assert from 'node:assert/strict'
import {passages,find,split} from './know.mjs'
const docs=[
 {kind:'교육',n:1,title:'보고 규칙',source:'# 사고 보고\n사고 보고서는 당일 제출합니다.\n회의록은 팀장이 검토합니다.\n고객 정보는 외부에 공유하지 않습니다.'},
 {kind:'문서',n:2,title:'덮개 조립',source:'덮개 볼트는 네 개를 끼웁니다. 받침대 볼트를 23 N·m 로 조입니다.\n공구는 보관함에 넣습니다.\n작업이 끝나면 전원을 확인합니다.'}]
const rows=passages(docs)
assert.equal(rows.length,7)
assert.deepEqual([rows[0].line,rows[0].title,rows[0].kind],[2,'보고 규칙','교육'])
assert.equal(rows.at(-1).line,3)
const top=q=>find(rows,q)[0]?.text
for(const [q,a] of [
 ['사고 보고서는 언제 제출하나요?','사고 보고서는 당일 제출합니다.'],
 ['회의록은 누가 검토하나요?','회의록은 팀장이 검토합니다.'],
 ['덮개 볼트는 몇 개 끼우나요?','덮개 볼트는 네 개를 끼웁니다.'],
 ['받침대 볼트는 얼마로 조이나요?','받침대 볼트를 23 N·m 로 조입니다.'],
 ['공구는 어디에 넣나요?','공구는 보관함에 넣습니다.'],
 ['고객 정보를 외부에 공유해도 되나요?','고객 정보는 외부에 공유하지 않습니다.']])assert.equal(top(q),a,q)
assert.equal(top('공구를 보관함에 넣어도 되나요?'),'공구는 보관함에 넣습니다.')
{const r=passages([{kind:'문서',n:1,title:'점검',source:'점검표는 담당자가 작성합니다.\n라벨은 상자 위에 붙입니다.\n상자는 창고로 옮깁니다.'}])
 assert.deepEqual(split('점검표는 누가 작성하고 라벨은 어디에 붙이나요?').map(p=>find(r,p)[0]?.line),[1,2])
 assert.equal(find(r,'상자는 어디로 옮기나요?')[0]?.line,3)}
// 근거가 없거나 묻는 종류의 값이 없으면 답하지 않는다
for(const q of ['연차 휴가는 며칠인가요?','회의록은 언제 검토하나요?','사고 보고서 양식은 어디에 있나요?','고객 정보는 누가 관리하나요?','볼트 구매처는 어디인가요?','???','무엇인가요?'])assert.equal(top(q),undefined,q)
assert.equal(find([], '사고 보고서는 언제 제출하나요?').length,0)
// 두 가지를 한꺼번에 물으면 나눠 찾는다
assert.deepEqual(split('사고 보고서는 언제 제출하고 회의록은 누가 검토하나요?'),['사고 보고서는 언제 제출하고','회의록은 누가 검토하나요'])
assert.equal(split('볼트와 나사는?').length,1)
// 같은 질문에 답이 되는 근거가 여러 문서에 있으면 모두 찾는다
const both=passages([...docs,{kind:'문서',n:3,title:'야간 규칙',source:'사고 보고서는 다음 날 제출합니다.'}])
assert.deepEqual(find(both,'사고 보고서는 언제 제출하나요?').map(h=>h.n).sort(),[1,3])
