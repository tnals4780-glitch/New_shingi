import assert from 'node:assert/strict'
import {draft,opposite,issues,playable} from './games.mjs'
const pick=async(_,p)=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.enum?.[0]??'']))
// 금지문은 정확히 반대 뜻이 되는 경우에만 쓴다
assert.equal(opposite('고객 정보는 외부에 공유하지 않습니다.'),'고객 정보는 외부에 공유합니다.')
assert.equal(opposite('덮개를 임의로 분리하지 마세요.'),'덮개를 임의로 분리하세요.')
assert.equal(opposite('덮개를 임의로 분리하면 안 됩니다.'),'덮개를 임의로 분리해도 됩니다.')
for(const s of ['승인은 필요하지 않습니다.','안전모를 벗지 않습니다.','공유하지 않으면 보관하지 않습니다.','나사를 조입니다.'])assert.equal(opposite(s),'',s)
const manual='연결 나사 3EA 조립합니다.\n고객 정보는 외부에 공유하지 않습니다.\n사고 보고서는 당일 제출합니다.\n회의록은 팀장이 봅니다.\n안전모를 벗지 않습니다.'
const {items,held}=await draft(manual,pick)
assert.equal(items.length,3)
assert.deepEqual(held.map(h=>h.line),['회의록은 팀장이 봅니다.','안전모를 벗지 않습니다.'])
assert.deepEqual(items.map(i=>i.choices.length),[4,2,4])
for(const i of items){
 assert.equal(i.choices[i.answer],i.quote)
 assert.equal(i.results.length,i.choices.length)
 assert.ok(!i.situation.includes('3EA')&&!i.situation.includes('당일'))
 assert.equal(manual.slice(i.at,i.at+i.quote.length),i.quote)
}
assert.ok(playable(items,manual))
assert.ok(!playable([],manual))
assert.ok(!playable(items,manual.replace('3EA','9EA')))
assert.ok(!playable([{...items[0],answer:(items[0].answer+1)%4}],manual))
assert.ok(!playable([{...items[0],choices:['a','b','c','d']}],manual))
// 매뉴얼에 없는 숫자나 사고·피해는 근거 없음으로 잡는다
const edit=(k,v)=>({...items[0],...(k==='situation'?{situation:v}:{results:items[0].results.with(0,v)})})
assert.deepEqual(issues(items[0],manual),[])
assert.match(issues(edit('results','잘못 조립하면 화재가 납니다.'),manual).join(),/화재/)
assert.match(issues(edit('results','어기면 벌금 500만원입니다.'),manual).join(),/500/)
assert.match(issues(edit('situation','동료가 다쳤습니다. 어떻게 할까요?'),manual).join(),/다쳤/)
assert.match(issues(edit('situation','연결 나사 3EA가 맞나요?'),manual).join(),/정답/)
assert.deepEqual(issues(edit('results','잘못 조립하면 화재가 납니다.'),manual+'\n잘못 조립하면 화재가 납니다.'),[])
assert.ok(!playable([edit('results','잘못 조립하면 화재가 납니다.')],manual))
// 모델이 지어낸 상황은 버린다
const invented=await draft(manual,async(_,p)=>p.situation?{situation:'작업장에서 폭발이 나서 병원에 갔습니다. 어떻게 할까요?'}:pick(_,p))
assert.ok(invented.items.every(i=>i.origin==='모델 선택'&&!/폭발|병원/.test(i.situation)))
const grounded=await draft(manual,async(_,p)=>p.situation?{situation:'연결 나사를 조립합니다. 어떻게 할까요?'}:pick(_,p))
assert.equal(grounded.items[0].origin,'모델')
assert.equal(grounded.items[1].origin,'모델 선택')
