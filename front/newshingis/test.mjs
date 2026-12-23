import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {validate,generate,extract} from './quiz.mjs'
import {hierarchy,checkStory} from './learning.mjs'
import {summary,week} from './metrics.mjs'
const synthetic=Array.from({length:5},()=>({pre:1,post:3,later:2}))
assert.doesNotMatch(summary(synthetic,6),/%/)
assert.doesNotMatch(summary(synthetic.slice(1),1),/%/)
assert.match(summary(synthetic,5),/33.3% → 100.0% → 66.7%/)
assert.deepEqual(hierarchy('본사/개발/플랫폼\n본사/교육'),['본사','본사 / 개발','본사 / 개발 / 플랫폼','본사 / 교육'])
assert.throws(()=>hierarchy('본사/개발/본사'))
const preload=`
let now=1800000000000
Date.now=()=>now
process.on('message',t=>{now=t;process.send(t)})
globalThis.fetch=async(url,options)=>{
 const {prompt}=JSON.parse(options.body)
 if(url!=='http://127.0.0.1:11434/api/generate'||!prompt.includes('"lines":["보고는 당일 합니다."]'))throw Error()
 return Response.json({response:JSON.stringify({index:0,answer:prompt.includes('까지')?'내일':'당일'})})
}`
const child=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(preload),'server.mjs'],{env:{...process.env,PORT:'3299',DB:':memory:',SETUP_KEY:'test',LOCAL_MODEL:'mock'},stdio:['ignore','pipe','inherit','ipc']})
try{
await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
const origin='http://127.0.0.1:3299',pw='example-passphrase'
function client(){
 let cookie=''
 return async(path='',data={},expected=path?303:200)=>{
 const r=await fetch(origin+'/'+path,{headers:{origin,cookie},redirect:'manual',...(path&&path!=='office'?{method:'POST',body:new URLSearchParams(data)}:{})})
 assert.equal(r.status,expected,path)
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
 return r.text()
 }
}
const a=client(),b=client(),c=client(),d=client()
for(const [user,id] of [[a,'admin'],[b,'other']])await user('create',{id,pw,key:'test',company:'same'})
const dept='교육'
const other=client(),peer=client()
async function join(admin,user,id){
 await admin('invite',{id,dept})
 const code=(await admin()).match(/[a-f0-9]{48}/)[0]
 await user('join',{id,pw,code})
}
await join(b,other,'otherstaff')
await join(a,peer,'peer')
await a('invite',{id:'cancelled',dept})
const cancelled=(await a()).match(/[a-f0-9]{48}/)[0]
await b('cancel',{n:cancelled},400)
await a('cancel',{n:cancelled})
await c('join',{id:'cancelled',pw,code:cancelled},400)
for(const [user,id,team] of [[c,'kim',dept],[d,'park','개발']]){
 await a('invite',{id,dept:team})
 const code=(await a()).match(/[a-f0-9]{48}/)[0]
 await user('join',{id:'wrong',pw,code},400)
 await user('join',{id,pw,code})
 await user('join',{id,pw,code},400)
}
await c('logout')
await c('login',{id:'kim',pw})
await c('chart',{tree:'임의'},400)
await a('chart',{tree:'본사//교육'},400)
await a('chart',{tree:'본사 / 교육\n본사 / 연구 / 개발'})
assert.match(await c('office',{},200),/본사 \/ 연구 \/ 개발/)
assert.doesNotMatch(await other('office',{},200),/본사/)
const source='보고는 당일 합니다.',doc={dept,title:'규칙',source},n=1
await a('new',doc)
await b('mock',{n},400)
await c('mock',{n},400)
await a('ai',{n},400)
await a('mock',{n})
const generated=await generate(source)
const lines=JSON.stringify(generated.map(item=>item.scene.caption))
checkStory(generated,source)
generated[0].scene.quote='출처에 없는 문장'
assert.throws(()=>checkStory(generated,source))
await c('voice',{n,lines},400)
await b('voice',{n,lines},400)
assert.doesNotMatch(await c(),/규칙/)
await a('publish',{n},400)
await a('approve',{n,review:'on'},400)
const revision=(await a()).match(/revision value=([a-f0-9]+)/)[1]
await a('approve',{n,review:'on',revision})
await a('publish',{n})
await d('voice',{n,lines},400)
await other('voice',{n,lines},400)
await c('voice',{n,lines:'[]'},400)
assert.match(await c(),/세 컷 만화/)
for(const u of [b,d])assert.doesNotMatch(await u(),/규칙/)
const answers={n,a0:source,a1:'O',a2:'보고는'}
await d('submit',answers,400)
await c('submit',answers,400)
const ask=user=>user('ask',{question:'보고는 언제?'},200)
assert.match(await ask(c),/로컬 AI 발췌 답변 · 당일/)
assert.match(await c('ask',{question:'보고는 언제까지?'},200),/검증 실패 · 원문 검색/)
assert.deepEqual(await extract('언제?',[source],'mock',async()=>({index:0,answer:'당일'})),{index:0,answer:'당일'})
await assert.rejects(extract('언제?',[source],'mock',async()=>({index:0,answer:'내일'})))
await assert.rejects(extract('언제?',[source],'mock',async()=>({index:9,answer:'당일'})))
await a('office',{},400)
async function room(user){
 const ticket=(await user('office',{},200)).match(/data-ticket="(\w+)"/)[1]
 return async(data={},status=200)=>{
  const text=await user('sync',{ticket,...data},status)
  if(status===200)return JSON.parse(text)
 }
}
const kim=await room(c), observer=await room(peer)
await kim({share:1,x:100})
assert.deepEqual((await observer()).online,[])
await kim({visible:1,x:100})
assert.deepEqual((await observer()).online,[{id:'kim'}])
await kim({visible:1,share:1,x:500,message:'부서 대화'})
assert.deepEqual((await observer()).online,[{id:'kim',x:500}])
assert.equal((await observer()).messages[0].message,'부서 대화')
for(const outsider of [other,d]){
 const read=await room(outsider)
 assert.deepEqual(await read({dept,org:'same'}),{online:[],messages:[]})
}
const timeoutAck=once(child,'message')
child.send(1800000005000)
await timeoutAck
assert.deepEqual((await observer()).online,[])
await kim({leave:1})
await kim({visible:1},400)
assert.match(await ask(c),/1행 — 보고는 당일/)
await c('post',{message:'<b>비공개 게시글</b>',dept:'개발'})
assert.match(await peer(),/&lt;b&gt;비공개/)
for(const outsider of [other,d]){
 assert.match(await ask(outsider),/일치하는 근거가 없습니다/)
 assert.doesNotMatch(await outsider(),/비공개 게시글|보고는 당일/)
}
await a('post',{message:'invalid'},400)
await c('play',{n:1,choice:2},400)
await c('play',{n:0,choice:10},400)
for(const [n,choice] of [1,2,0].entries()){
 await c('play',{n,choice})
 await c('play',{n,choice},400)
}
assert.match(await c(),/도전 완료/)
await d('pre',answers,400)
await c('start',{n,kind:'pre'})
assert.doesNotMatch(await c(),/세 컷 만화|<pre>/)
await c('ask',{question:'보고는 언제?'},400)
await c('pre',{...answers,a2:'틀림'})
await c('pre',answers,400)
await d('coach',{n,scene:0,reply:'테스트'},400)
await other('coach',{n,scene:0,reply:'테스트'},400)
assert.match(await c('coach',{n,scene:0,reply:'테스트'},200),/원문 대조/)
await c('start',{n,kind:'submit'})
await c('submit',answers)
await c('later',answers,400)
await c('start',{n,kind:'later'},400)
const clockAck=once(child,'message')
child.send(1800000005000+week)
await clockAck
for(const [user,id] of [[a,'admin'],[c,'kim']])await user('login',{id,pw})
await c('start',{n,kind:'later'})
assert.doesNotMatch(await c(),/정답 |출처/)
await c('later',answers)
await c('later',answers,400)
assert.match(await c(),/사전 2\/3 · 지연 3\/3/)
assert.match(await a(),/비공개 · 5명 미만/)
assert.match(await c(),/내 경험치 60 XP/)
assert.match(await a(),/kim · 이수/)
await c('submit',answers,400)
await a('new',doc)
assert.doesNotMatch(await c(),/규칙/)
await c('submit',answers,400)
assert.match(await ask(c),/일치하는 근거가 없습니다/)
for(const passmark of ['0','100.1','66.71','NaN',''])await a('new',{...doc,passmark},400)
for(const [number,limit,outcome] of [[3,'66.7','이수'],[4,'66.8','미이수']]){
 const course={n:number}
 await a('new',{...doc,passmark:limit})
 await a('mock',course)
 const hash=(await a()).match(/revision value=([a-f0-9]+)/)[1]
 await a('approve',{...course,review:'on',revision:hash})
 await a('publish',course)
 await c('start',{...course,kind:'submit'})
 await c('submit',{...answers,...course,a2:'틀림'})
 assert.ok((await c()).includes('2/3 · '+outcome+' · 정답률 66.7%'))
 assert.ok((await a()).includes('kim · '+outcome))
}

await c('voice',{n,lines},400)
await a('disable',{n:'kim'})
// 회수된 계정은 이어 쓰지 못하고 데모 관리자 화면으로 돌아간다
const away=await c()
assert.ok(away.includes('데모 회사 · 관리자 · manager')&&!away.includes('kim'))
const items=await generate(source)
assert.throws(()=>validate(items,'다른 내용'))
const codes=[]
for(const id of ['early','exact','late']){
 await a('invite',{id,dept})
 const html=await a()
 codes.push([id,html.match(new RegExp(id+' ([a-f0-9]{48})'))[1]])
}
for(const [i,[id,code]] of codes.entries()){
 const ack=once(child,'message')
 child.send(1800000005000+week+86400000+i-1)
 await ack
 await client()('join',{id,pw,code},i===0?303:400)
}
console.log('PASS including expiration -1/0/+1 ms')
}finally{child.kill()}
