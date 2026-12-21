import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {drills} from './drills.mjs'
const db=new DatabaseSync(':memory:')
const all=(q,...args)=>db.prepare(q).all(...args)
const run=(q,...args)=>db.prepare(q).run(...args)
const d=drills({db,all,run,requireOk:assert.ok,e:String})
const admin={org:'a',dept:''},user={org:'a',dept:'b',id:'learner'}
const post=(op,u,body={})=>d.post('/drill/'+op,u,'1',key=>body[key])
const draft={dept:'b',title:'A 다음 H',source:'125,250\n875,750',tol:'20'}
assert.throws(()=>post('new',user,draft))
assert.throws(()=>post('new',admin,{...draft,source:'1001,0'}))
post('new',admin,draft)
assert.throws(()=>post('publish',admin))
assert.throws(()=>post('approve',{...admin,org:'z'},{review:'on'}))
post('approve',admin,{review:'on'})
const hit={step:'0',x:'145',y:'230'}
assert.throws(()=>post('hit',user,hit))
post('publish',admin)
assert.doesNotMatch(d.display(user),/125,250/)
assert.throws(()=>post('hit',{...user,dept:'x'},hit))
post('hit',user,{step:'0',x:'875',y:'750'})
post('hit',user,{...hit,x:'146'})
post('hit',user,hit)
assert.throws(()=>post('hit',user,hit))
post('hit',user,{step:'1',x:'875',y:'750'})
assert.match(d.display(user),/실습 완료/)
assert.deepEqual(all('SELECT hit FROM drill_events ORDER BY id').map(r=>r.hit),[0,0,1,1])

import {candidates} from './drawings.mjs'
import {passed,threshold} from './grades.mjs'
assert.equal(threshold(),80)
assert.equal(passed(2),false)
assert.equal(passed(3),true)
assert.equal(passed(1,33.3),true)
assert.equal(passed(1,33.4),false)
assert.deepEqual(candidates([{box:[-1,0,1,1]},{box:[0,0,.25,.5]},{box:[.1,.2,.1,.9]},{}]),[{index:2,x:125,y:250}])
assert.throws(()=>post('revise',admin,draft))
assert.throws(()=>post('revise',user,draft))

const site={...admin,id:'test-owner'}
process.env.DRAWING_ADMIN=site.id
const drawing=drills({db,all,run,requireOk:assert.ok,e:String,field:()=>'',form:(action,label,body)=>body,drawings:new Map([['example',{label:'합성 검수',points:[]}]])})
const attempt=(op,values)=>drawing.post('/drill/'+op,site,'2',k=>values[k],'example')
attempt('new',draft)
const approval=()=>({review:'on',site:'on',basis:'합성 검증 기록',revision:drawing.display(site).match(/name="revision" value="([a-f0-9]+)"/)[1]})
const old=approval()
assert.throws(()=>attempt('approve',{...old,basis:'현장 미확정'}))
assert.throws(()=>attempt('approve',{...old,site:undefined}))
attempt('revise',{...draft,tol:'25'})
assert.throws(()=>attempt('approve',old))
attempt('approve',approval())
assert.ok(!drawing.allowed(user,'example'))
attempt('publish',{})
assert.ok(drawing.allowed(user,'example'))
assert.ok(!drawing.allowed({...user,dept:'other'},'example'))
// 도면 자료를 연결하지 않으면 이전에 만든 도면 실습도 화면과 경로에 나오지 않는다
run("INSERT INTO drills VALUES(50,'a','b','이전 도면 실습','[[1,1]]',1,'배포','abc')")
const plain=drills({db,all,run,requireOk:assert.ok,e:String,form:(...a)=>a.join(' '),field:(...a)=>a.join(' ')})
for(const u of [admin,user,{org:'a',dept:'',id:'boss'}])assert.doesNotMatch(plain.display(u),/도면/)
for(const [op,u] of [['hit',user],['approve',admin],['publish',admin],['revise',admin]])assert.throws(()=>d.post('/drill/'+op,u,'50',k=>({step:'0',x:'1',y:'1',review:'on',source:'1,1',tol:'1'})[k]))
assert.match(plain.display(admin),/A 다음 H/)
db.close()