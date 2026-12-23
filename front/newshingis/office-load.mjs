// 가상 오피스 동시 접속 부하 측정과 회사·부서 간 섞임, 위치 공개 철회 확인
import {spawn, execFile} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, rmSync, existsSync, readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createServer as createNetServer} from 'node:net'
import {promisify} from 'node:util'

const PW='loadtest-passphrase-123'
const LEVELS=[10,30,50],DURATION=Number(process.env.LOAD_SECONDS||30)*1000,POLL=600,CHAT_GAP=700,CYCLE=9600
const users=[]
const groups=[['orgA','가상회사A','교육'],['orgA','가상회사A','개발'],['orgB','가상회사B','교육'],['orgB','가상회사B','개발']]
for(let i=0;i<50;i++){
 const [org,company,dept]=groups[i%groups.length]
 users.push({id:'load'+String(i+1).padStart(2,'0'),org,company,dept,index:i})
}
const byId=new Map(users.map(u=>[u.id,u]))

function freePort(){
 return new Promise((resolve,reject)=>{
  const s=createNetServer()
  s.unref()
  s.on('error',reject)
  s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port))})
 })
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))

async function main(){
 const port=await freePort()
 const origin='http://127.0.0.1:'+port
 const dir=mkdtempSync(join(tmpdir(),'oq-load-')),file=join(dir,'load.db')
 let server=null
 const serve=async()=>{
  const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),DB:file,SETUP_KEY:'load',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(code=>{throw Error('서버가 시작 전에 종료했습니다: '+code)})])
  return child
 }
 const stopServer=async()=>{
  if(!server||server.exitCode!==null)return
  const gone=once(server,'exit')
  server.kill()
  await gone
  server=null
 }
 const results=[]
 try{
  server=await serve()
  await stopServer()
  const db=new DatabaseSync(file)
  const insert=db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)')
  for(const u of users)insert.run(u.id,u.org,u.company,u.dept,'loadsalt',scryptSync(PW,'loadsalt',64))
  db.close()
  server=await serve()

  const login=async u=>{
   const r=await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id:u.id,pw:PW})})
   if(r.status!==303)throw Error('로그인 실패 '+u.id+' '+r.status)
   const cookie=r.headers.get('set-cookie')?.split(';')[0]
   if(!cookie)throw Error('세션 쿠키 없음 '+u.id)
   u.cookie=cookie
  }
  await Promise.all(users.map(login))
  // 회사·부서 조합마다 절반쯤만 옷차림 공개를 켠다
  for(const u of users.filter(u=>u.index%8<4)){
   const r=await fetch(origin+'/growth/avatar',{method:'POST',headers:{origin,cookie:u.cookie},redirect:'manual',body:new URLSearchParams({color:'blue',share:'on'})})
   if(r.status!==303)throw Error('옷차림 공개 실패 '+u.id+' '+r.status)
   u.wears=true
  }

  const enter=async u=>{
   const r=await fetch(origin+'/office',{headers:{cookie:u.cookie}})
   if(!r.ok)throw Error('오피스 입장 실패 '+u.id+' '+r.status)
   const html=await r.text()
   const m=html.match(/<main id="office" data-ticket="([a-f0-9]+)" data-dept="([^"]*)"/)
   if(!m)throw Error('오피스 티켓 없음 '+u.id)
   u.ticket=m[1]
  }

  const memory=async()=>{
   const pid=server.pid
   try{
    if(process.platform==='win32'){
     const {stdout}=await promisify(execFile)('powershell',['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${pid}).WorkingSet64`])
     return Number(stdout.trim())/1048576
    }
    if(existsSync('/proc/'+pid+'/status')){
     const line=readFileSync('/proc/'+pid+'/status','utf8').split('\n').find(l=>l.startsWith('VmRSS:'))
     return Number(line.split(/\s+/)[1])/1024
    }
   }catch{}
   return NaN
  }

  function desired(index,elapsed){
   const t=((elapsed+index*2377)%CYCLE+CYCLE)%CYCLE
   if(t<4800)return {visible:true,share:true}
   if(t<6900)return {visible:true,share:false}
   if(t<8400)return {visible:false,share:false}
   return {visible:true,share:true}
  }

  for(const count of LEVELS){
   const active=users.slice(0,count)
   await Promise.all(active.map(enter))
   const stats={requests:0,failures:0,latencies:[],crossLocation:0,crossChat:0,afterVisibleWithdraw:0,afterShareWithdraw:0,profile:0,worn:0}
   const start=performance.now()
   const runners=active.map(u=>{
    const state={confVisible:false,confShare:false,xWithdrawnAt:null,visibleOffAt:null,visiblePendingFrom:null,sharePendingFrom:null}
    u.state=state
    let stopped=false,busy=false,queue='',seq=0
    const chatGap=1300+(u.index%5)*150
    const poll=async()=>{
     if(stopped||busy)return
     busy=true
     const reqStart=performance.now()
     const elapsed=reqStart-start
     const want=desired(u.index,elapsed)
     const pos=((elapsed*16/1000+u.index*137)%(2*1540))
     const x=30+Math.round(pos<=1540?pos:2*1540-pos)
     const pendingVisible=want.visible&&!state.confVisible
     const pendingShare=want.share&&!state.confShare
     if(pendingVisible)state.visiblePendingFrom=reqStart
     if(pendingShare)state.sharePendingFrom=reqStart
     const data=new URLSearchParams({ticket:u.ticket})
     if(want.visible){
      data.set('visible','1')
      if(want.share){data.set('share','1');data.set('x',String(x))}
     }
     const sending=queue
     if(sending){data.set('message',sending);queue=''}
     let ok=false
     try{
      const r=await fetch(origin+'/sync',{method:'POST',headers:{origin,cookie:u.cookie},body:data,signal:AbortSignal.timeout(3000)})
      if(!r.ok)throw Error('HTTP '+r.status)
      const json=await r.json()
      if(!Array.isArray(json.online)||!Array.isArray(json.messages))throw Error('응답 형식')
      const end=performance.now()
      for(const p of json.online){
       const owner=byId.get(p.id)
       if(!owner||owner.org!==u.org||owner.dept!==u.dept){stats.crossLocation++;continue}
       // 허용한 항목 밖의 값, 켜지 않은 사람의 옷차림, 위치 없이 보낸 옷차림은 모두 누출이다
       if(p.avatar)stats.worn++
       if(Object.keys(p).some(k=>!['id','x','avatar'].includes(k))||p.avatar&&(!owner.wears||p.x==null||Object.keys(p.avatar).some(k=>!['color','hat','glasses','cape'].includes(k))))stats.profile++
       const os=owner.state
       if(!os)continue
       const visibleOff=os.visibleOffAt!=null&&reqStart>os.visibleOffAt&&!(os.visiblePendingFrom!=null&&reqStart>=os.visiblePendingFrom)
       if(visibleOff){stats.afterVisibleWithdraw++;continue}
       const shareOff=os.xWithdrawnAt!=null&&reqStart>os.xWithdrawnAt&&!(os.sharePendingFrom!=null&&reqStart>=os.sharePendingFrom)
       if(shareOff&&p.x!=null)stats.afterShareWithdraw++
      }
      for(const m of json.messages){
       const owner=byId.get(m.id)
       if(!owner||owner.org!==u.org||owner.dept!==u.dept)stats.crossChat++
      }
      const prevVisible=state.confVisible,prevShare=state.confShare
      if(!want.share&&prevShare)state.xWithdrawnAt=end
      if(!want.visible&&prevVisible)state.visibleOffAt=end
      if(want.share){state.xWithdrawnAt=null;state.sharePendingFrom=null}
      if(want.visible){state.visibleOffAt=null;state.visiblePendingFrom=null}
      if(!want.share)state.sharePendingFrom=null
      if(!want.visible)state.visiblePendingFrom=null
      state.confVisible=want.visible
      state.confShare=want.share
      ok=true
     }catch{
      if(pendingVisible)state.visiblePendingFrom=null
      if(pendingShare)state.sharePendingFrom=null
     }finally{
      const latency=performance.now()-reqStart
      stats.requests++
      stats.latencies.push(latency)
      if(!ok)stats.failures++
      busy=false
      if(queue&&!stopped)poll()
     }
    }
    const pollTimer=setInterval(()=>{if(!stopped)poll()},POLL)
    const chatTimer=setInterval(()=>{
     if(stopped||busy)return
     seq++
     queue=u.id+':'+seq
     poll()
    },chatGap)
    poll()
    return async()=>{
     stopped=true
     clearInterval(pollTimer)
     clearInterval(chatTimer)
     while(busy)await sleep(5)
    }
   })
   await sleep(DURATION)
   await Promise.all(runners.map(stop=>stop()))
   const rss=await memory()
   const sorted=stats.latencies.toSorted((a,b)=>a-b)
   const pct=p=>sorted.length?sorted[Math.min(sorted.length-1,Math.ceil(p*sorted.length)-1)]:0
   const median=sorted.length?(sorted.length%2?sorted[(sorted.length-1)/2]:(sorted[sorted.length/2-1]+sorted[sorted.length/2])/2):0
   results.push({count,requests:stats.requests,failures:stats.failures,median,p95:pct(.95),max:sorted.at(-1)??0,rss,...stats})
  }

  const columns=[
   ['동시 접속','count'],['요청 수','requests'],['실패 수','failures'],['중앙값(ms)','median'],['95%(ms)','p95'],['최대(ms)','max'],['서버 메모리(MB)','rss']
  ]
  console.log('\n[부하 측정 결과]')
  console.log(columns.map(([h])=>h).join(' | '))
  for(const r of results)console.log(columns.map(([,k])=>k==='count'||k==='requests'||k==='failures'?String(r[k]):Number(r[k]).toFixed(1)).join(' | '))

  const leakColumns=[['동시 접속','count'],['타사·타부서 위치','crossLocation'],['타사·타부서 채팅','crossChat'],['공개 철회 후 접속 노출','afterVisibleWithdraw'],['위치 공유 철회 후 위치 노출','afterShareWithdraw'],['비공개 옷차림·단계 노출','profile'],['(참고) 정상 공개된 옷차림','worn']]
  console.log('\n[섞임·철회 노출 횟수]')
  console.log(leakColumns.map(([h])=>h).join(' | '))
  for(const r of results)console.log(leakColumns.map(([,k])=>String(r[k])).join(' | '))

  const leaked=results.some(r=>r.crossLocation||r.crossChat||r.afterVisibleWithdraw||r.afterShareWithdraw||r.profile||!r.worn)
  if(leaked)process.exitCode=1
 }finally{
  await stopServer()
  rmSync(dir,{recursive:true,force:true})
 }
}

main().catch(err=>{
 console.error(err?.stack||err)
 process.exitCode=1
})
