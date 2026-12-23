import assert from 'node:assert/strict'
import {multipleChoice,statement,ready,plan,plans,phrasesOf} from './questions.mjs'
import {compose,survey} from './coach.mjs'
import {validate} from './quiz.mjs'
import {checkStory} from './learning.mjs'
import {draft,templates} from './games.mjs'
import {build} from './roleplay.mjs'
const pick=async(_,p)=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.enum?.[0]??'']))
const has=(line,source,kind)=>plan(line,source,kind)
const middle='위치는 뒤판 가운데입니다.'
const locations='# 가 조립\n'+middle+'\n# 나 조립\n위치는 뒤판 중앙입니다.\n# 다 조립\n위치는 덮개입니다.\n# 라 조립\n위치는 받침대입니다.'
assert.ok(!has(middle,locations,'위치')?.alts.includes('뒤판 중앙'))
// 띄어쓰기가 달라도 같은 곳이다
assert.ok(!has(middle,locations.replace('뒤판 중앙','뒤판중앙'),'위치')?.alts.includes('뒤판중앙'))
assert.ok(!has('위치는 덮개왼쪽입니다.',locations.replace('뒤판 가운데','덮개왼쪽').replace('뒤판 중앙','덮개 좌측').replace('위치는 덮개입니다','위치는 손잡이입니다')+'\n# 마 조립\n위치는 바닥판입니다.','위치').alts.includes('덮개 좌측'))
for(const [kind,line] of [
 ['방향','덮개의 왼쪽과 반대쪽 홈을 모두 닦습니다.'],
 ['공구','공구는 렌치나 드라이버입니다.'],
 ['순서','가, 나, 다 순서로 또는 역순으로 조립합니다.']
])assert.ok(!has(line,'# 가 조립\n'+line,kind),line)
// 합성 자료. 실제 기업 자료의 문장이 아니다
const spots=['앞문 왼쪽 모서리','받침대 아래 홈','뒤판 가운데','손잡이 오른쪽 끝','윗덮개 안쪽 테두리']
const tools=['긴 육각 렌치','짧은 드라이버','고무망치','쪽집게','둥근 솔']
const manual=spots.map((p,i)=>'# '+'가나다라마'[i]+' 조립\n위치는 '+p+', 공구는 '+tools[i]+'입니다.\n'+'가나다라마'[i]+' 부품 '+(i+3)+'개를 끼웁니다.\n'+'가나다라마'[i]+' 덮개의 '+['왼쪽','오른쪽','위쪽','아래쪽','왼쪽'][i]+' 홈을 봅니다.').join('\n')

// 공구·위치: 어느 공정인지 밝혀 묻고 오답은 다른 값이다
const row='위치는 앞문 왼쪽 모서리, 공구는 긴 육각 렌치입니다.'
for(const [kind,text] of [['위치','앞문 왼쪽 모서리'],['공구','긴 육각 렌치']]){
 const t=has(row,manual,kind)
 assert.equal(t.text,text)
 assert.equal(t.scope,'가 조립')
 assert.equal(new Set([t.text,...t.alts]).size,4)
 assert.ok(t.alternatives.every(a=>!manual.includes(a)))
}
assert.ok(has(row,manual,'위치').alts.every(a=>spots.includes(a)),'오답 위치는 같은 자료의 다른 위치')
assert.ok(!has(row,row,'위치'),'공정 제목이 없으면 어디의 위치인지 알 수 없다')
assert.ok(!has('위치는 뒤판 가운데입니다.','# 가 조립\n위치는 뒤판 가운데입니다.','위치'),'다른 위치 세 개가 없으면 묻지 않는다')
// 한 공정에 값이 둘이면 정답이 하나가 아니다
assert.ok(!has(row,manual.replace('가 부품 3개를','위치는 뒤판 구석입니다.\n가 부품 3개를'),'위치'))
assert.ok(!has('위치는 앞 단계와 같은 곳입니다.',manual.replace(row,'위치는 앞 단계와 같은 곳입니다.'),'위치'),'다른 곳을 가리키는 값')
assert.ok(!has('위치는 앞문, 뒤판, 손잡이입니다.',manual.replace(row,'위치는 앞문, 뒤판, 손잡이입니다.'),'위치'),'값이 나열되면 묻지 않는다')
assert.ok(!has('공구는 렌치 또는 드라이버입니다.',manual.replace(row,'공구는 렌치 또는 드라이버입니다.'),'공구'))
// 뜻이 겹치는 위치는 오답이 될 수 없다
assert.ok(!has('위치는 뒤판 가운데입니다.',manual.replace('받침대 아래 홈','뒤판 가운데 홈').replace('위치는 뒤판 가운데, 공구는 고무망치입니다.','위치는 뒤판 가운데입니다.'),'위치')?.alts.includes('뒤판 가운데 홈'))
// 같은 종류의 공구는 오답이 아니다
const wrench='# 덮개\n공구는 몽키 렌치입니다.'
assert.ok(has('공구는 몽키 렌치입니다.',wrench,'공구').alts.every(a=>!/렌치|스패너/.test(a)))
// 방향: 방향이 하나일 때만
assert.equal(has('덮개의 왼쪽 홈을 봅니다.','덮개의 왼쪽 홈을 봅니다.','방향').text,'왼쪽')
for(const s of ['덮개의 왼쪽 위 홈을 봅니다.','왼쪽에서 오른쪽으로 닦습니다.','좌측 덮개의 위쪽을 봅니다.','왼쪽을 보지 않습니다.','왼쪽 또는 가운데를 봅니다.'])assert.ok(!has(s,s,'방향'),s)
assert.ok(!has('덮개의 왼쪽 홈을 봅니다.','덮개의 왼쪽 홈을 봅니다.\n덮개의 오른쪽 홈을 봅니다.','방향'))
// 순서: 원문이 순서라고 밝힌 나열만
const seq='전원 끄기, 덮개 열기, 필터 교체, 덮개 닫기 순서로 진행합니다.'
const o=has(seq,seq,'순서')
assert.equal(o.text,'전원 끄기, 덮개 열기, 필터 교체, 덮개 닫기')
assert.ok(o.alts.every(a=>a!==o.text&&a.split(', ').toSorted().join()===o.text.split(', ').toSorted().join()))
for(const s of ['전원 끄기, 덮개 열기, 필터 교체를 진행합니다.','전원, 덮개, 필터를 같은 순서로 봅니다.','전원, 덮개 순서로 봅니다.','전원, 덮개, 전원 순서로 봅니다.','전원, 덮개, 필터 순서로 보지 않습니다.'])assert.ok(!has(s,s,'순서'),s)
assert.ok(!has(seq,seq+'\n덮개 열기, 전원 끄기, 필터 교체, 덮개 닫기 순서로 정리합니다.','순서'),'같은 단계의 다른 순서가 있다')

// 설명 고르기: 정답 하나, 근거 네 문장, 나머지는 원문과 확실히 같거나 다르다
const facts=survey(manual).planned
for(const kind of ['일치','불일치']){
 const seen=new Set()
 for(let i=0;i<60;i++){
  const item=statement(kind,facts.slice(0,4),manual)
  seen.add(item.choices.indexOf(item.answer))
  assert.equal(new Set(item.choices).size,4)
  const plain=item.choices.map(c=>c.replace(/^\[[^\]]*\] /,''))
  assert.equal(plain.filter(c=>manual.includes(c)).length,kind==='일치'?1:3)
  assert.equal(manual.includes(item.answer.replace(/^\[[^\]]*\] /,'')),kind==='일치')
  assert.equal(item.facts.length,3)
  assert.ok(manual.startsWith(item.quote,item.at)&&item.facts.every(f=>manual.startsWith(f.quote,f.at)))
  assert.ok(!item.q.includes(item.answer))
 }
 assert.equal(seen.size,4,'정답 위치가 고르다')
}
// 검수는 새 유형을 원문에서 다시 계산해 확인한다
const set=await compose(manual,pick)
assert.ok(ready(set,manual))
validate(set,manual)
checkStory(set,manual)
const swap=(kind,change)=>ready(set.map(i=>i.kind===kind?{...i,...change(i)}:i),manual)
for(const kind of ['일치','불일치']){
 assert.ok(set.some(i=>i.kind===kind),kind)
 assert.ok(!swap(kind,i=>({answer:i.choices.find(c=>c!==i.answer)})))
 assert.ok(!swap(kind,i=>({choices:[...i.choices.filter(c=>c!==i.answer),'지어낸 설명입니다.']})))
 assert.ok(!swap(kind,()=>({explain:'맞습니다.'})))
 assert.ok(!swap(kind,()=>({q:'정답을 고르세요?'})))
 assert.ok(!swap(kind,i=>({facts:i.facts.slice(1)})))
}
assert.ok(!swap('위치',i=>({kind:'공구'})))
assert.ok(!ready(set,manual.replace('앞문 왼쪽 모서리','앞문 구석')))
// 한 문장은 한 문항에만 쓴다. 설명 고르기의 보기가 빈칸 문항의 정답을 알려 주지 않는다
const used=set.flatMap(i=>[i,...(i.facts??[])].map(f=>f.at))
assert.equal(new Set(used).size,used.length)
const blank=set.find(i=>!i.facts),told=set.find(i=>i.kind==='불일치')
assert.ok(!ready(set.map(i=>i===told?{...i,...statement('불일치',[facts.find(f=>f.at===told.at),...told.facts.slice(1).map(f=>({line:f.quote,at:f.at})),{line:blank.quote,at:blank.at}],manual)}:i),manual))

// 섞기: 같은 유형이 절반을 넘지 않고 문구가 반복되지 않는다
const share=items=>Math.max(...Object.values(Object.groupBy(items,i=>i.kind)).map(v=>v.length))/items.length
const words=items=>items.map(i=>i.q.replace(/^(?:\[[^\]]*\] )?(?:「[^」]*」 )?/,''))
assert.ok(share(set)<=.5&&new Set(set.map(i=>i.kind)).size>=5)
assert.ok(new Set(words(set)).size>=set.length*.7,'문구가 다양하다')
const same=Array.from({length:30},(_,i)=>'제품 '+String.fromCharCode(44032+i*588)+' 부품 '+(i%9+2)+'개를 끼웁니다.').join('\n')
const only=await compose(same,pick)
assert.ok(only.length>=10&&only.length<=20&&share(only)<=.5&&ready(only,same))
// 절반 규칙을 지키면 세 문항이 안 되는 짧은 자료는 최소 문항만 만든다
assert.equal((await compose(same.split('\n').slice(0,3).join('\n'),pick)).length,3)

// 문구 가짓수
for(const kind of ['동작','수량','토크','시점','식별 표기','공구','위치','방향','순서','일치','불일치'])assert.ok(new Set(phrasesOf(kind)).size>=4,kind)
const game=await draft(manual,pick)
assert.ok(templates.length>=8)
assert.equal(new Set(game.items.map(i=>i.situation)).size,Math.min(templates.length,game.items.length))
const lines=['가','나','다','라','마','바'].flatMap(x=>build(same.replaceAll('제품','제품 '+x)).map(t=>t.line.replace(/‘[^’]*’/,'')))
assert.ok(new Set(lines).size>=8)
for(const x of ['가','나','다'])assert.equal(new Set(build(same.replaceAll('제품','제품 '+x)).map(t=>t.line.replace(/‘[^’]*’/,''))).size,5,'한 역할극 안에서 대사가 겹치지 않는다')

// 이전에 저장된 문항(유형 표시 없음)은 그대로 인정한다
const old='연결 나사 3EA 조립합니다.\n덮개 볼트 네 개를 끼웁니다.\n받침대 볼트를 23 N·m 로 조입니다.'
const stored=await Promise.all(old.split('\n').map(async line=>{const {kind,...i}=await multipleChoice(line,old,pick);return {...i,quote:line}}))
assert.ok(ready(stored,old))
assert.ok(plans(old.split('\n')[2],old).length>=1)
