// Volatile room state. No location history or database writes.
const chat=[]
function prune(now){
 while(chat.length&&chat[0].expires<=now)chat.shift()
}
export function sweep(sessions,now=Date.now()){
 prune(now)
 for(const session of sessions.values()){
  if(session.presence?.expires<=now)delete session.presence
 }
}
export function sync(sessions,sid,u,body,wear=()=>undefined,now=Date.now()){
 const session=sessions.get(sid)
 if(!session.room||session.room!==body.ticket||!u.dept)throw Error()
 sweep(sessions,now)
 if(body.leave==='1'){
  delete session.room
  delete session.presence
  return {}
 }
 const {org,dept,id}=u
 const same=p=>p.org===org&&p.dept===dept
 if(body.visible==='1'){
  const p={org,dept,id,expires:now+5000}
  if(body.share==='1'){
   const x=Number(body.x)
   if(!Number.isInteger(x)||x<30||x>1570)throw Error()
   p.x=x
   p.avatar=wear()
  }
  session.presence=p
 }else delete session.presence
 const message=body.message?.trim()
 if(message){
  if(message.length>200||session.nextChat>now)throw Error()
  session.nextChat=now+700
  chat.push({org,dept,id,message,expires:now+300000})
 }
 const online=new Map()
 for(const s of sessions.values()){
  const p=s.presence
  if(s.until>now&&p&&same(p)&&p.id!==id)online.set(p.id,{id:p.id,x:p.x,avatar:p.avatar})
 }
 return {online:[...online.values()],messages:chat.filter(same).slice(-20).map(({id,message})=>({id,message}))}
}
export function office(u,ticket,e,map,avatar){
 const avatarAttr=avatar?` data-avatar="${e(JSON.stringify(avatar))}"`:''
 return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>OfficeQuest · 부서 공간</title><link rel="stylesheet" href="/style.css">
 <main id="office" data-ticket="${ticket}" data-dept="${e(u.dept)}"${avatarAttr}>
 <nav><a href="/">← 일반 모드</a><strong id="roomName">${e(u.dept)} · 부서 공간</strong></nav>
 ${map}<canvas width="960" height="320" aria-label="가상 사무실"></canvas>
 <div class="pad"><button id="left">◀ 왼쪽</button><button id="action">안내</button><button id="right">오른쪽 ▶</button></div>
 <p id="guide">안내 로봇 · 방향키 또는 이동 버튼을 누르고 오른쪽으로 가세요. 교육장과 게시판 앞에서 Enter로 입장합니다.</p>
 <p><a href="/#training">교육장</a> · <a href="/#board">게시판</a> · <span id="connection">연결 중</span></p>
 <section id="private"><h2>부서에서 만나요</h2>
 <label><input type="checkbox" id="visible" autocomplete="off">접속 공개</label>
 <label><input type="checkbox" id="share" autocomplete="off" disabled>위치도 공개</label>
 <p id="people"></p>
 <small>나를 제외한 공개 인원만 표시합니다. 채팅에는 공개 설정과 관계없이 아이디가 표시됩니다. 최근 5분간 최대 20개를 보여줍니다.</small>
 <div id="messages" aria-live="polite"></div>
 <form id="chat" method="post"><input aria-label="부서 메시지" placeholder="부서 메시지" maxlength="200" required><button>보내기</button></form>
 </section></main><script type="module" src="/office.js"></script></html>`
}
