// 매뉴얼 기반 상황 게임. 선택지와 결과는 원문에서 규칙으로 만들고 모델은 상황 문구만 맡는다
import {createHash,randomInt} from 'node:crypto'
import {plan,norm} from './questions.mjs'
import {survey} from './coach.mjs'
import {stem} from './know.mjs'
const digest=x=>createHash('sha256').update(x).digest('hex')
const flips=[[/하지 ?않습니다/,'합니다'],[/하지 ?않는다/,'한다'],[/하지 ?마세요/,'하세요'],[/하지 ?마십시오/,'하십시오'],[/하지 ?말아야 합니다/,'해야 합니다'],[/하면 안 ?됩니다/,'해도 됩니다'],[/하면 안 ?된다/,'해도 된다']]
// 금지문을 정확히 뒤집은 문장. 부정이 하나이고 행동을 금지할 때만 만든다
export function opposite(line){
 if((line.match(/않|말아|마세|마십|못|금지|불가|안 ?[됩된]/g)||[]).length!==1||/(?:필요|중요|가능|해당|위험|충분|안전|동일|적합)하(?:지|면)/.test(line))return ''
 const rule=flips.find(([from])=>new RegExp(from.source+'[.!]?$').test(line))
 return rule?line.replace(rule[0],rule[1]):''
}
// 매뉴얼에 없으면 쓸 수 없는 사고·피해·처벌 표현
const harm=/사고|부상|다치|다쳤|다칠|다친|사망|숨지|숨졌|화재|불이 나|감전|폭발|파손|고장|손상|골절|화상|누전|누출|유출|추락|끼임|정전|오작동|불량|리콜|벌금|과태료|징계|해고|손해|소송|배상|처벌|병원|응급|위험|피해/g
export function shape(quote,source){
 const t=plan(quote,source)
 if(t)return {secret:t.text,scope:t.scope,wrong:t.alternatives.map((text,i)=>({text,why:'매뉴얼 ‘'+t.text+'’ · 선택 ‘'+t.alts[i]+'’. 매뉴얼과 다른 선택입니다.'}))}
 const other=opposite(quote)
 if(other&&!source.split(/\n|(?<=[.!?])\s+/).some(s=>norm(s)===norm(other)))return {secret:quote,wrong:[{text:other,why:'매뉴얼에서 하지 않도록 정한 행동입니다.'}]}
}
export function issues(item,source){
 const found=[],known=source+' '+item.choices.join(' ')
 for(const text of [item.situation,...item.results]){
  for(const n of text.match(/\d+(?:[.,]\d+)*/g)||[])if(!known.includes(n))found.push('매뉴얼에 없는 숫자 '+n)
  for(const w of text.match(harm)||[])if(!source.includes(w))found.push('매뉴얼에 없는 사고·피해 표현 ‘'+w+'’')
 }
 const s=shape(item.quote,source)
 if(s&&norm(item.situation).includes(norm(s.secret)))found.push('상황 문구에 정답이 드러남')
 return [...new Set(found)]
}
function sound(item,source){
 const s=shape(item.quote,source)
 if(!s||!source.startsWith(item.quote,item.at)||item.choices[item.answer]!==item.quote)return false
 const expected=[item.quote,...s.wrong.map(w=>w.text)]
 return item.choices.length===expected.length&&expected.every(c=>item.choices.includes(c))&&item.results.length===expected.length&&[item.situation,...item.results].every(t=>typeof t==='string'&&t.trim()&&t.length<=256)
}
export const playable=(items,source)=>items.length>0&&items.every(i=>sound(i,source)&&!issues(i,source).length)
export const templates=['동료들이 작업 방법을 서로 다르게 기억하고 있습니다. 어느 쪽을 따를까요?','신입 사원이 이 업무를 어떻게 하는지 묻습니다. 무엇이라고 알려 줄까요?','교대 전에 업무 내용을 다시 맞춰 봅니다. 어느 쪽이 매뉴얼과 같은가요?',
 '작업 메모마다 적힌 내용이 다릅니다. 매뉴얼에 맞는 메모는 어느 것인가요?','다른 부서에서 우리 작업 방법을 물어 왔습니다. 어떻게 답하면 될까요?','작업 안내문을 새로 쓰려고 합니다. 어떤 문장을 적어야 할까요?','오랜만에 이 업무를 맡았습니다. 어떤 내용을 기준으로 삼아야 할까요?','동료가 내 설명이 맞는지 확인해 달라고 합니다. 맞는 설명은 어느 것인가요?','회의에서 작업 기준을 하나로 정하려고 합니다. 어느 쪽을 고를까요?','교육 자료에 넣을 문장을 고르고 있습니다. 매뉴얼과 같은 문장은 어느 것인가요?']
const common=/^(?:어떻게|어느|무엇|쪽|할까|맞을까|맞|동료|신입|사원|업무|작업|지금|당신|매뉴얼|묻|이때|따를까|좋을까|있|하|해|할|합니다|입니다|이라고|알려|줄까)/
// 모델이 쓴 상황은 원문에 나온 말과 일반적인 연결 표현만 썼을 때 받아들인다
function faithful(text,quote,secret){
 return text.length>=10&&text.length<=100&&text.endsWith('?')&&!norm(text).includes(norm(secret))&&(text.match(/[가-힣A-Za-z0-9]+/g)||[]).every(w=>quote.includes(stem(w))||common.test(w))
}
export const most=10
// 문제로 만들 수 있는 문장과 보류된 문장. 역할극도 함께 쓴다
export function material(source){
 const {planned,held}=survey(source),left=[],usable=[...planned]
 let cursor=0
 for(const h of held){
  const at=source.indexOf(h.line,cursor)
  if(at<0||h.reason!=='금지·부정 문장'||!shape(h.line,source))left.push(h)
  else{usable.push({line:h.line,at});cursor=at+h.line.length}
 }
 return {usable:usable.sort((a,b)=>a.at-b.at),left}
}
export async function draft(source,call){
 const {usable,left}=material(source)
 const n=Math.min(most,usable.length),items=[]
 let rest=[...templates]
 for(const {line:quote,at} of Array.from({length:n},(_,i)=>usable[Math.floor(i*usable.length/n)])){
  const s=shape(quote,source),masked=quote.replace(s.secret,'___')
  let situation='',origin='모델'
  try{situation=(await call('직장 교육용 상황 질문을 한국어 한 문장으로 쓰세요. 주어진 말만 쓰고 사고나 숫자를 지어내지 마세요. 예시: 부품을 조립합니다. 어떻게 할까요?\n업무: '+JSON.stringify(masked==='___'?quote:masked),{situation:{type:'string'}},80)).situation.trim()}catch{}
  if(!faithful(situation,quote,s.secret)){
   origin='모델 선택'
   const {picked}=await call('다음 업무 지침을 묻기에 알맞은 상황을 고르세요. 지침: '+JSON.stringify(quote),{picked:{type:'string',enum:rest}},80)
   situation=rest.includes(picked)?picked:rest[0]
   // 같은 게임에서 상황 문구가 반복되지 않게 한다
   rest=rest.filter(t=>t!==situation)
   if(!rest.length)rest=[...templates]
  }
  const options=s.wrong.map(w=>({...w}))
  const answer=randomInt(options.length+1)
  options.splice(answer,0,{text:quote,why:'매뉴얼과 같은 선택입니다.'})
  items.push({quote,at,scope:s.scope||'',situation,origin,choices:options.map(o=>o.text),results:options.map(o=>o.why),answer})
 }
 return {items,held:left}
}
export function games({db,run,all,e,form,field,requireOk:check,model}){
 db.exec(`CREATE TABLE IF NOT EXISTS games(n INTEGER PRIMARY KEY,org TEXT,dept TEXT,title TEXT,manual TEXT,source TEXT,items TEXT,held TEXT,state TEXT);
 CREATE TABLE IF NOT EXISTS game_plays(game INTEGER,item INTEGER,id TEXT,choice INTEGER,hit INTEGER,quote TEXT,PRIMARY KEY(game,item,id));
 CREATE INDEX IF NOT EXISTS game_scope ON games(org,dept,state)`)
 function manual(org,ref){
  const m=/^([ld])(\d{1,9})$/.exec(ref)
  check(m)
  return all('SELECT n,dept,title,source,state FROM '+(m[1]==='l'?'lessons':'docs')+" WHERE org=? AND n=? AND state<>'구판'",org,m[2])[0]
 }
 // 근거 매뉴얼이 배포 중이고 내용이 그대로일 때만 학습자에게 보인다
 const live=g=>{const m=manual(g.org,g.manual);return m?.state==='배포'&&m.dept===g.dept&&m.source===g.source}
 // 같은 매뉴얼 문장은 문제를 다시 만들어도 한 번만 보상한다
 const xp=u=>all('SELECT count(DISTINCT quote) AS total FROM game_plays WHERE id=? AND hit=1',u.id)[0].total*10
 const where=(g,i)=>'근거 · '+g.title+' '+g.source.slice(0,i.at).split('\n').length+'행 · '+i.quote
 const ask=i=>(i.scope?'['+i.scope+'] ':'')+i.situation
 function display(u){
  const admin=!u.dept
  if(!admin){
   const rows=all("SELECT * FROM games WHERE org=? AND dept=? AND state='배포' ORDER BY n",u.org,u.dept).filter(live)
   if(!rows.length)return ''
   let html='<section id="games"><h2>상황 도전 · 우리 부서 매뉴얼</h2><p>정답 문장마다 한 번 +10 XP. 매뉴얼에 없는 결과나 사고는 다루지 않습니다.</p>'
   for(const g of rows){
    const items=JSON.parse(g.items),done=new Map(all('SELECT * FROM game_plays WHERE game=? AND id=?',g.n,u.id).map(p=>[p.item,p]))
    html+='<article><h3>'+e(g.title)+' · '+done.size+'/'+items.length+'</h3>'
    items.forEach((item,i)=>{
     const p=done.get(i)
     if(p)html+='<p><strong>'+(p.hit?'매뉴얼과 같음':'매뉴얼과 다름')+'</strong> · '+e(ask(item))+'</p><p>내 선택 · '+e(item.choices[p.choice])+'</p><p>'+e(item.results[p.choice])+'</p><p>'+e(where(g,item))+'</p>'
    })
    const next=items.findIndex((_,i)=>!done.has(i))
    html+=next<0?'<p>도전 완료</p>':form('game/play','선택 확정','<input type="hidden" name="item" value="'+next+'"><fieldset><legend>'+(next+1)+'. '+e(ask(items[next]))+'</legend>'+items[next].choices.map((c,i)=>'<label><input type="radio" required name="choice" value="'+i+'">'+e(c)+'</label>').join('')+'</fieldset>',g.n)
    html+='</article>'
   }
   return html+'</section>'
  }
  const options=[['l','lessons','교육'],['d','docs','문서']].flatMap(([k,table,name])=>all('SELECT n,dept,title,state FROM '+table+" WHERE org=? AND state<>'구판' ORDER BY n DESC",u.org).map(m=>'<option value="'+k+m.n+'">'+e(name+' · '+m.dept+' · '+m.title+' #'+m.n+' ('+m.state+')')+'</option>'))
  let html='<section id="games"><h2>상황 게임 만들기</h2><p>매뉴얼에서 확인되는 값과 금지 행동만 문제로 만듭니다. 매뉴얼을 배포해야 게임도 배포할 수 있습니다.</p>'+(options.length?form('game/new','로컬 AI로 만들기','<label>매뉴얼<select name="manual" required>'+options.join('')+'</select></label>'):'<p>먼저 매뉴얼이나 문서를 등록하세요.</p>')
  for(const g of all('SELECT * FROM games WHERE org=? ORDER BY n DESC',u.org)){
   const items=JSON.parse(g.items),held=JSON.parse(g.held),editing=['검수','보류'].includes(g.state)
   html+='<article class="game"><h3>'+e(g.dept+' · '+g.title+' · 상황 '+items.length+'개 #'+g.n)+'</h3><p>'+g.state+(g.state==='배포'&&!live(g)?' · 매뉴얼이 배포 중이 아니거나 바뀌어 학습자에게 보이지 않습니다.':'')+'</p>'
   if(held.length)html+='<details><summary>보류된 문장 '+held.length+'개</summary>'+held.map(h=>'<p>'+e(h.reason+' · '+h.line)+'</p>').join('')+'</details>'
   items.forEach((item,i)=>{
    const problems=issues(item,g.source)
    html+='<h4>'+(i+1)+'번 · '+e(item.origin)+'</h4><p>'+e(where(g,item))+'</p>'+(problems.length?'<p><strong>보류 · '+e(problems.join(', '))+'</strong></p>':'')
    if(editing)html+=form('game/revise','수정 저장','<input type="hidden" name="item" value="'+i+'"><label>상황<textarea required name="situation" maxlength="256">'+e(item.situation)+'</textarea></label>'+item.choices.map((c,j)=>'<label>'+(j===item.answer?'권장 · ':'')+e(c)+'<textarea required name="r'+j+'" maxlength="256">'+e(item.results[j])+'</textarea></label>').join(''),g.n)+form('game/remove','이 상황 빼기','<input type="hidden" name="item" value="'+i+'">',g.n)
    else html+='<p>'+e(ask(item))+'</p>'+item.choices.map((c,j)=>'<p>'+(j===item.answer?'권장 · ':'')+e(c+' → '+item.results[j])+'</p>').join('')
   })
   if(g.state==='검수')html+=form('game/approve','상황 승인','<input type="hidden" name="revision" value="'+digest(g.items)+'"><label><input type="checkbox" required name="review">상황, 선택 결과, 근거 문장을 확인했습니다.</label>',g.n)
   if(g.state==='승인')html+=form('game/publish','상황 배포','',g.n)
   if(g.state==='배포')html+=form('game/stop','배포 중지','',g.n)
   html+='</article>'
  }
  return html+'</section>'
 }
 async function post(path,u,n,get,still){
  if(path==='/game/play'){
   check(u.dept)
   const g=all("SELECT * FROM games WHERE org=? AND dept=? AND n=? AND state='배포'",u.org,u.dept,n)[0]
   check(g&&live(g))
   const items=JSON.parse(g.items),i=get('item'),choice=get('choice')
   const next=all('SELECT count(*) AS total FROM game_plays WHERE game=? AND id=?',g.n,u.id)[0].total
   check(i===String(next)&&items[next]?.choices.some((_,j)=>String(j)===choice))
   return run('INSERT INTO game_plays VALUES(?,?,?,?,?,?)',g.n,next,u.id,Number(choice),Number(Number(choice)===items[next].answer),norm(items[next].quote))
  }
  check(!u.dept)
  if(path==='/game/new'){
   const ref=get('manual'),m=manual(u.org,ref)
   check(m&&model())
   const {items,held}=await draft(m.source,(await import('./local.mjs')).local)
   check(still()&&manual(u.org,ref)?.source===m.source)
   return run('INSERT INTO games(org,dept,title,manual,source,items,held,state) VALUES(?,?,?,?,?,?,?,?)',u.org,m.dept,m.title,ref,m.source,JSON.stringify(items),JSON.stringify(held),playable(items,m.source)?'검수':'보류')
  }
  const g=all('SELECT * FROM games WHERE org=? AND n=?',u.org,n)[0]
  check(g)
  const items=JSON.parse(g.items)
  const save=(state,list=items)=>check(run('UPDATE games SET items=?,state=? WHERE n=? AND items=? AND state=?',JSON.stringify(list),state,g.n,g.items,g.state).changes)
  if(path==='/game/revise'||path==='/game/remove'){
   check(['검수','보류'].includes(g.state)&&/^\d+$/.test(get('item')))
   const i=Number(get('item')),item=items[i]
   check(item)
   if(path==='/game/remove')items.splice(i,1)
   else items[i]={...item,situation:get('situation'),results:item.results.map((_,j)=>get('r'+j)),origin:'관리자 수정'}
   save(playable(items,g.source)?'검수':'보류')
  }else if(path==='/game/approve'){
   check(g.state==='검수'&&get('review')==='on'&&get('revision')===digest(g.items)&&playable(items,g.source))
   save('승인')
  }else if(path==='/game/publish'){
   check(g.state==='승인'&&playable(items,g.source)&&live(g))
   save('배포')
  }else{
   check(path==='/game/stop'&&g.state==='배포')
   save('중지')
  }
 }
 return {display,post,xp}
}
