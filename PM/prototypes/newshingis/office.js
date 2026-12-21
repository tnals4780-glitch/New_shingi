import {draw} from './room.js'
const by=id=>document.getElementById(id)
const {dept,ticket,avatar}=by('office').dataset
const myAvatar=(()=>{try{return JSON.parse(avatar||'{}')}catch{return {}}})()
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
const visible=by('visible'),share=by('share'),chat=by('chat'),input=chat.querySelector('input')
let x=110,dir=0,peers=[],last=0,active=true,busy=false,revision=0
let queue='',history='',painted=''
let room=dept
by('map').onclick=event=>{
 const target=event.target.dataset.room
 if(!target)return
 room=target
 visible.checked=share.checked=false
 share.disabled=true
 queue=input.value=''
 clearRemote()
 revision++
 poll()
 by('private').hidden=room!==dept
 by('connection').parentElement.hidden=room!==dept
 by('roomName').textContent=room+(room===dept?' · 부서 공간':' · 공개 로비')
 by('map').open=false
 x=110
 dir=0
 by('guide').textContent=room===dept?'안내 로봇 · 교육장과 게시판은 오른쪽에 있습니다.':'안내 로봇 · 공개 로비입니다. 부서 자료와 채팅은 내 부서에서 이용하세요.'
}
function destination(){
 if(room!==dept)return 'home'
 return Math.abs(x-670)<105?'training':Math.abs(x-1300)<105?'board':''
}
function enter(){
 if(room!==dept){by('map').querySelectorAll('button').forEach(b=>{if(b.dataset.room===dept)b.click()});return}
 const target=destination()
 if(target)location.assign('/#'+target)
 else by('guide').textContent='안내 로봇 · '+(x<565?'오른쪽 교육장에서 배포된 교육에 참여하세요.':x<1195?'왼쪽은 교육장, 오른쪽은 부서 게시판입니다.':'왼쪽으로 돌아가면 게시판과 교육장이 있어요.')
}
by('action').onclick=enter
for(const [id,d] of [['left',-1],['right',1]]){
 const button=by(id)
 button.onpointerdown=event=>{
  button.setPointerCapture(event.pointerId)
  dir=d
 }
 button.onlostpointercapture=button.onpointercancel=()=>dir=0
}
addEventListener('keydown',event=>{
 if(event.target.matches('input,button,a')&&event.key==='Enter'||event.target===input)return
 if(event.key==='Enter')enter()
 if(['ArrowLeft','ArrowRight'].includes(event.key)){
  event.preventDefault()
  dir=event.key==='ArrowLeft'?-1:1
 }
})
addEventListener('keyup',event=>{if(event.key.startsWith('Arrow'))dir=0})
addEventListener('blur',()=>dir=0)
function resize(){
 painted=''
 canvas.width=Math.max(360,Math.min(960,Math.round(canvas.getBoundingClientRect().width)))
}
new ResizeObserver(resize).observe(canvas)
function frame(t){
 x=Math.max(30,Math.min(1570,x+dir*Math.min(50,t-last)*0.32))
 last=t
 const text=({home:'내 부서 복귀',training:'교육장 입장',board:'게시판 입장'})[destination()]||'안내'
 if(by('action').textContent!==text)by('action').textContent=text
 const key=JSON.stringify([room,canvas.width,Math.round(x),peers,myAvatar])
 if(painted!==key){
  draw(ctx,Math.round(x),peers,room,myAvatar)
  painted=key
 }
 requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
function clearRemote(){
 peers=[]
 by('people').textContent=''
 by('messages').replaceChildren()
 history=''
}
async function poll(){
 if(!active||busy)return
 busy=true
 const version=revision
 const data=new URLSearchParams({ticket})
 if(visible.checked){
  data.set('visible','1')
  if(share.checked){
   data.set('share','1')
   data.set('x',Math.round(x))
  }
 }
 const sending=queue
 if(sending)data.set('message',sending)
 queue=''
 try{
  const r=await fetch('/sync',{method:'POST',body:data,signal:AbortSignal.timeout(3000)})
  if(!r.ok)throw Error()
  const {online,messages}=await r.json()
  if(!active||version!==revision||room!==dept)return
  peers=online.filter(p=>p.x!=null)
  by('people').textContent='접속 중 · '+(online.map(p=>p.id).join(', ')||'공개 인원 없음')
  if(history!==JSON.stringify(messages)){
   history=JSON.stringify(messages)
   by('messages').replaceChildren(...messages.map(m=>{
    const p=document.createElement('p')
    p.textContent=m.id+' · '+m.message
    return p
   }))
  }
  if(sending&&input.value===sending)input.value=''
  by('connection').textContent='연결됨'
 }catch{
  clearRemote()
  by('connection').textContent='연결 또는 전송 실패 · 필요시 다시 입장하세요'
 }finally{
  busy=false
  if(version!==revision||queue)poll()
 }
}
visible.checked=share.checked=false
visible.onchange=share.onchange=()=>{
 share.disabled=!visible.checked
 if(share.disabled)share.checked=false
 revision++
 poll()
}
chat.onsubmit=event=>{
 event.preventDefault()
 if(!input.value.trim())return
 queue=input.value
 chat.querySelector('button').disabled=true
 setTimeout(()=>chat.querySelector('button').disabled=false,1000)
 poll()
}
addEventListener('pagehide',()=>{
 active=false
 clearRemote()
 navigator.sendBeacon('/sync',new URLSearchParams({ticket,leave:'1'}))
})
addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
poll()
setInterval(()=>{if(room===dept)poll()},600)
