import {paint} from './art.js'

function dialogue(box,scenes,index=0){
 box.replaceChildren()
 const s=scenes[index]
 const line=document.createElement('p')
 line.textContent=s?'동료 · '+s.prompt:'역할극 완료 · 아래 교육 문제에 도전하세요.'
 box.append(line)
 const button=(text,click)=>{
  const b=document.createElement('button')
  b.type='button'
  b.textContent=text
  b.onclick=click
  box.append(b)
 }
 if(!s)return button('다시 연습',()=>dialogue(box,scenes))
 s.replies.forEach((reply,i)=>button(reply,()=>{
  const correct=i===s.correct
  box.replaceChildren(line)
  const feedback=document.createElement('p')
  feedback.textContent='나 · '+reply+' / 동료 · '+(correct?s.feedback:'원문을 다시 확인해 보세요. '+s.quote)
  box.append(feedback)
  button(correct?'다음 대화':'다시 답하기',()=>dialogue(box,scenes,index+Number(correct)))
 }))
}
function frame(ctx,index,progress,text,visual){
 paint(ctx,index,progress,visual)
 ctx.fillStyle='#10213bed'
 ctx.fillRect(0,335,800,115)
 ctx.font='bold 26px "Malgun Gothic", sans-serif'
 ctx.textAlign='center'
 ctx.fillStyle='#ffffff'
 const lines=['']
 for(const ch of text){
  if(ctx.measureText(lines.at(-1)+ch).width>750)lines.push('')
  lines[lines.length-1]+=ch
 }
 lines.forEach((line,i)=>ctx.fillText(line,400,402+32*(i-(lines.length-1)/2),750))
}
// 관리자가 만든 영상을 저장한다. 화면을 연 뒤 내용이나 그림이 바뀌었으면 서버가 거절한다
async function store(box,blob){
 const status=box.querySelector('[role=status]')
 if(blob.size>20*1024*1024){status.textContent='영상 저장 실패 · 20MB를 넘습니다.';return false}
 status.textContent='영상 저장 중…'
 const r=await fetch('/media/video?'+new URLSearchParams({n:box.dataset.n,revision:box.dataset.revision}),{method:'POST',headers:{'content-type':'video/webm'},body:blob}).catch(()=>null)
 status.textContent=r?.ok?'영상 저장 완료 · 배포하면 학습자가 바로 볼 수 있습니다.':'영상 저장 실패 · WebM 파일인지 확인하고, 내용이나 그림이 바뀌었으면 새로 고친 뒤 다시 만드세요.'
 return Boolean(r?.ok)
}
async function render(box,scenes){
 const control=box.querySelector('.render'),status=box.querySelector('[role=status]')
 const canvas=box.querySelector(':scope > canvas'),video=box.querySelector('video')
 const ctx=canvas.getContext('2d')
 const lines=scenes.map(s=>s.caption)
 let sound,stream,recorder
 control.disabled=true
 try{
  sound=new AudioContext()
  await sound.resume()
  status.textContent='한국어 음성 합성 중…'
  const r=await fetch('/voice',{method:'POST',body:new URLSearchParams({n:box.dataset.n,lines:JSON.stringify(lines)})})
  if(!r.ok)throw Error()
  const audio=await Promise.all((await r.json()).map(wav=>sound.decodeAudioData(Uint8Array.from(atob(wav),c=>c.charCodeAt(0)).buffer)))
  const output=sound.createMediaStreamDestination()
  canvas.hidden=false
  video.hidden=true
  stream=canvas.captureStream(24)
  stream.addTrack(output.stream.getAudioTracks()[0])
  recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus'})
  const chunks=[]
  recorder.ondataavailable=e=>chunks.push(e.data)
  const done=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=reject})
  frame(ctx,0,0,lines[0],scenes[0].visual)
  recorder.start()
  for(const [i,clip] of audio.entries()){
   status.textContent='영상 제작 중 · '+(i+1)+'/3 · 이 탭을 열어 두세요.'
   const source=sound.createBufferSource()
   source.buffer=clip
   source.connect(output)
   const start=sound.currentTime
   source.start(start+0.15)
   await new Promise((resolve,reject)=>{
    function animate(){
     try{
      const progress=Math.min(1,(sound.currentTime-start)/(clip.duration+0.65))
      frame(ctx,i,progress,lines[i],scenes[i].visual)
      if(progress<1)requestAnimationFrame(animate)
      else resolve()
     }catch(err){reject(err)}
    }
    animate()
   })
  }
  recorder.stop()
  await done
  if(video.src)URL.revokeObjectURL(video.src)
  const blob=new Blob(chunks,{type:'video/webm'})
  video.src=URL.createObjectURL(blob)
  video.hidden=false
  status.textContent='영상 준비 완료 · 재생을 눌러 자막과 음성을 확인하세요.'
  if(box.dataset.revision)await store(box,blob)
 }catch{
  status.textContent='영상 제작 실패 · 승인 상태, Chrome 녹화 지원과 서버의 한국어 Heami 음성을 확인하세요.'
 }finally{
  canvas.hidden=true
  if(recorder?.state==='recording')recorder.stop()
  stream?.getTracks().forEach(t=>t.stop())
  await sound?.close()
  control.disabled=false
 }
}
for(const box of document.querySelectorAll('.studio')){
 const scenes=JSON.parse(box.dataset.scenes)
 box.querySelectorAll('figure canvas').forEach((canvas,i)=>paint(canvas.getContext('2d'),i,0.5,scenes[i].visual))
 const dialog=box.querySelector('.dialog')
 if(dialog)dialogue(dialog,scenes)
 const coach=box.querySelector('.coach')
 coach.onsubmit=async event=>{
  event.preventDefault()
  const data=new URLSearchParams(new FormData(coach))
  data.set('n',box.dataset.n)
  const log=coach.querySelector('div'),button=coach.querySelector('button')
  button.disabled=true
  const line=document.createElement('p')
  line.textContent='의견 준비 중…'
  log.append(line)
  try{
   const response=await fetch('/coach',{method:'POST',body:data})
   if(!response.ok)throw Error()
   const {text,mode,quote}=await response.json()
   line.textContent='나 · '+data.get('reply')+' / '+mode+' · '+text+' / 근거 · '+quote
  }catch{line.textContent='대화를 불러오지 못했습니다. 배포 상태를 확인하세요.'}
  finally{button.disabled=false}
 }
 const make=box.querySelector('.render'),file=box.querySelector('input[type=file]')
 if(make)make.onclick=()=>render(box,scenes)
 if(file)file.onchange=async()=>{
  const picked=file.files[0],video=box.querySelector('video')
  if(picked&&await store(box,picked)){
   video.src=URL.createObjectURL(picked)
   video.hidden=false
  }
  file.value=''
 }
}
for(const input of document.querySelectorAll('input[data-fill]')){
 const area=input.form.querySelector('textarea[name=source]')
 const label=input.closest('label')
 const panel=document.createElement('div')
 panel.className='extract'
 panel.hidden=true
 label.insertAdjacentElement('afterend',panel)
 area.oninput=()=>{if(area.value.length<=8000)area.setCustomValidity('')}
 let run=0
 const message=text=>{
  panel.hidden=false
  panel.replaceChildren()
  const line=document.createElement('p')
  line.setAttribute('role','status')
  line.textContent=text
  panel.append(line)
  return line
 }
 const show=data=>{
  panel.hidden=false
  panel.replaceChildren()
  const warnings=data.warnings??[],parts=data.pages??[]
  // 한 번에 등록할 수 있으면 전체를 먼저 고른다. 일부만 불러왔을 때는 그 사실을 알린다
  const all=parts.map(p=>p.text).filter(Boolean).join('\n')
  const pages=parts.length>1&&all.length<=8000?[{label:'전체 '+parts.length+'개 구역',text:all},...parts]:parts
  if(warnings.length){
   const ul=document.createElement('ul')
   for(const w of warnings){const li=document.createElement('li');li.textContent=w;ul.append(li)}
   panel.append(ul)
  }
  if(!pages.length){message('뽑은 글이 없습니다.');return}
  const select=document.createElement('select')
  pages.forEach((p,i)=>{
   const o=document.createElement('option')
   o.value=String(i)
   o.textContent=`${p.label} (${p.text.length}자)`
   select.append(o)
  })
  const pick=document.createElement('label')
  pick.textContent='쪽/구역 선택 '
  pick.append(select)
  panel.append(pick)
  const status=document.createElement('p')
  status.setAttribute('role','status')
  panel.append(status)
  select.onchange=()=>{
   const p=pages[Number(select.value)]
   area.value=p.text
   const over=p.text.length>8000
   const notice=over?`${p.label}은 ${p.text.length}자로 8000자를 넘습니다. 다른 쪽·구역을 고르거나 문서를 나눠 등록하세요.`:`${p.label}의 글을 불러왔습니다. ${parts.includes(p)&&parts.length>1?'전체 '+parts.length+'개 가운데 하나입니다. 나머지는 따로 등록하세요. ':''}내용을 확인·수정한 뒤 등록 버튼을 눌러야 등록됩니다.`
   area.setCustomValidity(over?notice:'')
   status.textContent=notice
  }
  select.onchange()
 }
 input.onchange=async()=>{
  const my=++run,file=input.files[0]
  area.setCustomValidity('')
  if(!file){panel.hidden=true;panel.replaceChildren();return}
  const name=file.name.toLowerCase(),ext=name.includes('.')?name.slice(name.lastIndexOf('.')):''
  if(ext==='.txt'||ext==='.md'){
   const text=await file.text()
   if(my!==run)return
   if(text.length>8000){
    area.value=''
    area.setCustomValidity('8000자를 넘습니다. 문서를 나눠 등록하세요.')
    message('8000자를 넘습니다. 문서를 나눠 등록하세요.')
    return
   }
   area.value=text
   message('파일의 글을 불러왔습니다. 내용을 확인·수정한 뒤 등록 버튼을 눌러야 등록됩니다.')
   return
  }
  if(!['.pdf','.hwpx','.hwp'].includes(ext)){
   area.value=''
   message('지원하지 않는 파일 형식입니다. .txt, .md, .pdf, .hwpx, .hwp 파일만 올릴 수 있습니다.')
   return
  }
  if(file.size>20*1024*1024){
   area.value=''
   message('파일이 20MB를 넘습니다.')
   return
  }
  message('파일에서 글을 읽는 중…')
  const r=await fetch('/doc/extract?'+new URLSearchParams({name:file.name}),{method:'POST',headers:{'content-type':'application/octet-stream'},body:file}).catch(()=>null)
  if(my!==run)return
  const data=await r?.json().catch(()=>null)
  if(!r?.ok||!data?.pages){
   area.value=''
   message('파일을 읽지 못했습니다. '+(data?.error??'관리자 권한과 파일 형식을 확인하세요.'))
   return
  }
  show(data)
 }
}
