import {execFile} from 'node:child_process'
import {BACKGROUNDS,ACTIONS,PROPS,visualsOf,revisionOf,editable,sceneAlt} from './media.mjs'

export function hierarchy(text){
 const paths=new Map()
 for(const line of text.split('\n').filter(s=>s.trim())){
  const parts=line.split('/').map(s=>s.trim())
  if(parts.length>8)throw Error()
  parts.forEach((name,i)=>{
   const path=parts.slice(0,i+1).join(' / ')
   if(!name||name.length>64||paths.has(name)&&paths.get(name)!==path)throw Error()
   paths.set(name,path)
  })
 }
 if(!paths.size||paths.size>100)throw Error()
 return [...paths.values()]
}
export function mapMarkup(paths,dept,e){
 function branch(parent){
  const nodes=paths.filter(path=>path.split(' / ').slice(0,-1).join(' / ')===parent)
  if(!nodes.length)return ''
  return '<ul>'+nodes.map(path=>{
   const name=path.split(' / ').at(-1)
   return '<li><button type="button" title="'+e(path)+'" data-room="'+e(name)+'">'+e(name)+(name===dept?' · 내 부서':'')+'</button>'+branch(path)+'</li>'
  }).join('')+'</ul>'
 }
 return '<details id="map"><summary>조직 지도 · 공간 이동</summary><p>다른 부서는 공개 로비만 방문합니다. 이동 시 공개 설정이 해제됩니다.</p>'+branch('')+'</details>'
}
export function storyExample(source){
 const lines=source.split(/[\n]+/).map(s=>s.trim()).filter(Boolean)
 return [0,1,2].map(i=>{
  const quote=lines[i%lines.length].slice(0,48)
  return {caption:['어떤 업무 규칙을 확인해야 할까요?',quote,'매뉴얼을 확인했습니다. 이제 업무에 적용할게요.'][i],
   quote,prompt:['선배님, 어떤 지침을 따르면 되나요?','다음 중 매뉴얼에 적힌 지침을 알려주실래요?','마지막으로 어떤 내용을 기억할까요?'][i],
   replies:i===1?['규정을 확인하지 않아도 됩니다.',quote]:[quote,'이번에는 절차를 생략하세요.'],correct:i===1?1:0,feedback:'원문에서 확인한 내용입니다. '+quote}
 })
}
export function checkStory(items,source){
 if(items.length<3)throw Error()
 for(const {scene:s} of items.slice(0,3)){
  if(!s||![0,1].includes(s.correct)||!Array.isArray(s.replies)||s.replies.length!==2||new Set(s.replies).size!==2||
   ![s.caption,s.quote,s.prompt,...s.replies,s.feedback].every(t=>typeof t==='string'&&t.trim()&&t.length<=200&&!/[\x00-\x1f]/.test(t))||
   s.caption.length>66||!source.includes(s.quote))throw Error()
 }
}
// 새 역할극이 있는 과정은 이전 세 컷 대화를 내보내지 않는다. 자유 대화는 그대로 둔다
export function media(l,items,e,admin,old=true,stored=false){
 if(!items[0]?.scene)return ''
 const scenes=items.slice(0,3).map(item=>item.scene)
 const visuals=visualsOf(l),edit=admin&&editable(l)
 const captions=scenes.map((s,i)=>({...(old?s:{caption:s.caption}),visual:visuals[i]}))
 const pick=(name,label,list,value)=>`<label>${label}<select name="${name}">${list.map(x=>`<option${x===value?' selected':''}>${x}</option>`).join('')}</select></label>`
 const panels=scenes.map((s,i)=>`<figure><canvas width="800" height="450" role="img" aria-label="${e(sceneAlt(i,s,visuals[i]))}"></canvas><figcaption>${e(s.caption)}</figcaption>
 <small>근거 ${l.source.slice(0,l.source.indexOf(s.quote)).split('\n').length}행 · ${e(s.quote)}</small>
 ${admin&&old?'<p>역할극 · '+e(s.prompt)+'</p>'+e(s.replies.join(' / '))+'<p>권장 '+(s.correct+1)+' · '+e(s.feedback)+'</p>':''}${edit?`<form class="scene-edit" method="post" action="/media/scene"><input type="hidden" name="n" value="${l.n}"><input type="hidden" name="cut" value="${i}">${pick('bg','배경',BACKGROUNDS,visuals[i].bg)}${pick('action','동작',ACTIONS,visuals[i].action)}${pick('prop','소품',PROPS,visuals[i].prop)}<button>그림 바꾸기</button></form>`:''}</figure>`).join('')
 return `<details class="studio" data-n="${l.n}" data-revision="${admin?revisionOf(l):''}" data-scenes="${e(JSON.stringify(captions))}"><summary>세 컷 만화 · 음성 영상 · ${old?'역할극':'자유 대화'}</summary>
 <p>${l.mode.startsWith('로컬')?'로컬 AI 대본':'모의 대본 · 템플릿'} / 코드로 그린 그림 · Windows 로컬 음성</p>
 <div class="panels">${panels}</div>
 ${admin||!stored?'<button class="render" type="button">자막·음성 영상 만들기</button>':''}${admin?'<label>만들어 둔 WebM 저장 (20MB 이하)<input type="file" accept="video/webm,.webm"></label>':''}<p role="status"></p>
 <canvas hidden width="800" height="450"></canvas><video ${stored?`src="/media/video/${l.n}" preload="metadata"`:'hidden'} controls playsinline aria-label="자막이 들어간 교육 영상"></video>
 ${old?'<h3>대화 연습 · 동료에게 답하세요</h3><div class="dialog"></div>':''}
 <form class="coach" method="post"><h3>자유 대화</h3>
 <label>동료의 질문<select name="scene">${scenes.map((s,i)=>'<option value="'+i+'">'+e(s.prompt)+'</option>').join('')}</select></label>
 <label>내 답변 · 개인정보 입력 금지<input name="reply" required maxlength="256"></label><button>의견 받기</button>
 <div aria-live="polite"></div></form></details>`
}
const script=`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$voice=New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SelectVoice('Microsoft Heami Desktop')
$lines=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine())) | ConvertFrom-Json
foreach($line in $lines){
 $stream=New-Object IO.MemoryStream
 $voice.SetOutputToWaveStream($stream)
 $voice.Speak([string]$line)
 $voice.SetOutputToNull()
 [Console]::WriteLine([Convert]::ToBase64String($stream.ToArray()))
 $stream.Dispose()
}
$voice.Dispose()`
let running=0
export function speech(lines){
 if(running>=2)throw Error()
 running++
 return new Promise((resolve,reject)=>{
  const child=execFile('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:30000,maxBuffer:12*1024*1024},(err,out)=>{
   running--
   if(err)return reject(err)
   const wav=out.trim().split(/\r?\n/)
   if(wav.length!==3||wav.some(s=>!s.startsWith('UklGR')))return reject(Error())
   resolve(wav)
  })
  child.stdin.on('error',()=>{})
  child.stdin.end(Buffer.from(JSON.stringify(lines)).toString('base64')+'\n')
 })
}
