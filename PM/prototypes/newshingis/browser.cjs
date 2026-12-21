const {chromium}=require('./.runtime/node_modules/playwright-core')
const port=process.env.CHECK_PORT||'3281',base='http://127.0.0.1:'+port
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const assert=require('node:assert/strict')
// 합성 PDF와 HWPX. 실제 자료를 쓰지 않는다
function pdfFile(lines){
 const hex=s=>[...s].map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('')
 const used=[...new Set(lines.join(''))]
 const stream=s=>'<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream'
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type0 /BaseFont /Sample /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>',
  stream('BT /F1 12 Tf 40 700 Td '+lines.map(l=>'<'+hex(l)+'> Tj 0 -30 Td').join(' ')+' ET'),
  '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Sample /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /FontDescriptor 8 0 R >>',
  stream('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Sample def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'+used.map(c=>'1 beginbfchar\n<'+hex(c)+'> <'+hex(c)+'>\nendbfchar').join('\n')+'\nendcmap\nend\nend'),
  '<< /Type /FontDescriptor /FontName /Sample /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 800 /StemV 80 >>']
 let out='%PDF-1.4\n'
 const at=objs.map((o,i)=>{const pos=out.length;out+=(i+1)+' 0 obj\n'+o+'\nendobj\n';return pos}),start=out.length
 out+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+at.map(p=>String(p).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF'
 return Buffer.from(out,'latin1')
}
function hwpxFile(lines){
 const files=[['mimetype','application/hwp+zip'],['Contents/section0.xml','<hs:sec xmlns:hs="s" xmlns:hp="p">'+lines.map(l=>'<hp:p><hp:run><hp:t>'+l+'</hp:t></hp:run></hp:p>').join('')+'</hs:sec>']]
 const body=[],dir=[]
 let at=0
 for(const [name,text] of files){
  const n=Buffer.from(name),d=Buffer.from(text),h=Buffer.alloc(30),c=Buffer.alloc(46)
  h.writeUInt32LE(0x04034b50,0);h.writeUInt32LE(d.length,18);h.writeUInt32LE(d.length,22);h.writeUInt16LE(n.length,26)
  c.writeUInt32LE(0x02014b50,0);c.writeUInt32LE(d.length,20);c.writeUInt32LE(d.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(at,42)
  body.push(h,n,d);dir.push(c,n);at+=30+n.length+d.length
 }
 const list=Buffer.concat(dir),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(2,8);end.writeUInt16LE(2,10);end.writeUInt32LE(list.length,12);end.writeUInt32LE(at,16)
 return Buffer.concat([...body,list,end])
}
async function main(){
 const real=process.env.OQ_REAL==='1'
 if(process.env.OQ_SCREEN)require('node:fs').mkdirSync('demo',{recursive:true})
 const drawing=process.env.CHECK_DRAWING==='1'
 if(drawing&&(!process.env.DRAWING_JSON||process.env.OQ_SCREEN))throw Error('local drawing check requires input and no captures')
 const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,DRAWING_JSON:drawing?process.env.DRAWING_JSON:'',DRAWING_ADMIN:drawing?'manager':'',LOCAL_MODEL:real?'office-qwen':'',DB:':memory:',PORT:port,SETUP_KEY:'demo'},stdio:['ignore','pipe','inherit','ipc']})
 let browser
 try{
 await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('startup')})])
 browser=await chromium.launch({channel:'chrome',headless:true})
 console.log('Chrome',browser.version())
 async function open(width){
  const p=await browser.newPage({viewport:{width,height:850},hasTouch:width<500})
  p.setDefaultTimeout(3000)
  if(drawing)await p.route(url=>url.origin!==base,r=>r.abort())
  await p.goto(base+'/')
  return p
 }
 const a=await open(1280),c=await open(375)
 async function submit(p,path,values={}){
  const form=p.locator('form[action="/'+path+'"]').first()
  for(const [k,v] of Object.entries(values)){
   const el=form.locator('[name="'+k+'"]')
   if(v===true)await el.check()
   else if(k==='choice')await el.nth(v).check()
   else if(/^a\d+$/.test(k)&&await el.first().getAttribute('type')==='radio')await form.locator('[name="'+k+'"][value="'+v+'"]').check()
   else await el.fill(v)
  }
  await Promise.all([p.waitForEvent('load',{timeout:60000}),form.locator('button').click({timeout:60000})])
  assert.equal(new URL(p.url()).pathname,path==='ask'?'/ask':'/')
  await layout(p)
 }
 async function layout(p){
  assert.ok(await p.evaluate(()=>document.styleSheets.length>0&&document.documentElement.scrollWidth<=innerWidth&&document.querySelector('main').offsetWidth>0),'layout '+p.viewportSize().width)
 }
 async function shot(p,name,target='article'){
  await p.locator('header').evaluate(el=>el.hidden=true)
  await p.locator(target).first().screenshot({path:'demo/'+name+'.png'})
  await p.locator('header').evaluate(el=>el.hidden=false)
 }
 // 이동한 뒤 해당 영역이 화면 안에 있어야 한다
 async function inView(p,target){
  const top=(await p.locator(target).first().boundingBox()).y
  assert.ok(top>=0&&top<400,target+' 위치 '+top)
 }
 const pw='Synthetic-Test-123',dept='교육',id='employee',source=real?'사고 보고서는 당일 제출합니다.\n연결 나사 3EA 조립합니다.\n덮개 볼트 네 개를 끼웁니다.\n받침대 볼트를 23 N·m 로 조입니다.\n전원부 덮개를 천천히 분리합니다.\n고객 정보는 외부에 공유하지 않습니다.\n상태를 다시 한 번 살핍니다.':'보고는 당일 합니다.'
 await layout(c)
 await submit(a,'create',{id:'manager',pw,company:'가상 회사',key:'demo'})
 await a.locator('details > summary').first().click()
 await submit(a,'chart',{tree:'본사 / 인재개발 / 교육\n본사 / 기술 / 개발'})
 await submit(a,'invite',{dept,id})
 const code=await a.locator('form[action="/cancel"] input').inputValue()
 await submit(c,'join',{id,pw,code})
 await submit(c,'logout')
 await submit(c,'login',{id,pw})
 await a.locator('.drills summary').click()
 let coords=[[.125,.25],[.875,.75]]
 if(drawing){
  const select=a.locator('select[name=drawing]')
  const chosen=await select.evaluate(el=>{
   for(const opt of el.options){
    const p=JSON.parse(opt.dataset.marks||'[]').filter(m=>m.x>30&&m.y>30&&m.x<970&&m.y<970)
    if(p.length>1&&Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y)>100)return opt.value
   }
  })
  assert.ok(chosen)
  const url=base+'/drawing/'+chosen
  assert.equal((await c.request.get(url)).status(),400)
  await select.selectOption(chosen)
  await a.waitForFunction(()=>document.querySelector('[data-drill=edit] canvas').photo?.complete)
  const raw=await a.locator('[data-drill=edit] textarea').inputValue()
  const marks=raw.split('\n').map(l=>l.split(',').map(Number)).filter(p=>p.every(x=>x>30&&x<970))
  coords=marks.slice(0,2).reverse().map(p=>p.map(x=>x/1000))
 }
 await submit(a,'drill/new',{dept,title:'순서 실습',source:coords.map(p=>p.map(x=>Math.round(x*1000)).join(',')).join('\n'),tol:'20'})
 if(process.env.OQ_SCREEN)await a.locator('form[action="/drill/revise"]').screenshot({path:'demo/drill.png'})
 await submit(a,'drill/revise',{tol:'18'})
 if(drawing){
  const approval=a.locator('form[action="/drill/approve"]')
  const response=await a.request.post(base+'/drill/approve',{headers:{Origin:base},form:{n:await approval.locator('[name=n]').inputValue(),review:'on',revision:await approval.locator('[name=revision]').inputValue()}})
  assert.equal(response.status(),400)
  await a.getByText(/현장 순서·허용 오차 미확정/).waitFor()
  assert.equal(await a.locator('form[action="/drill/publish"]').count(),0)
  console.log('PASS private drawing review, no field confirmation, approval blocked')
  return
 }
 await submit(a,'drill/approve',{review:true})
 await submit(a,'drill/publish')
 await c.reload()
 for(const [i,[x,y]] of [coords[1],...coords].entries()){
  await c.setViewportSize({width:[375,1280,375][i],height:850})
  const board=c.locator('.drills canvas'),box=await board.boundingBox()
  await Promise.all([c.waitForEvent('load'),board.click({position:{x:x*box.width,y:y*box.height}})])
 }
 await c.getByText('실습 완료',{exact:true}).waitFor()
 await a.reload()
 await a.getByText('employee · 2/2 · 오답 1').waitFor()

 await submit(a,'new',{dept,title:'보고 규칙',source})
 await submit(a,real?'ai':'mock')
 if(real){
  await a.getByText(/4지선다 5문항/).waitFor()
  await a.getByText(/보류된 문장 2개/).waitFor()
  if(process.env.OQ_SCREEN)await shot(a,'questions')
 }
 // 셋째 컷의 그림을 바꾼 뒤 영상을 만들어 저장한다
 await a.locator('.studio summary').click()
 const cut=a.locator('.scene-edit').nth(2)
 await cut.locator('[name=bg]').selectOption('창고')
 await cut.locator('[name=action]').selectOption('확인')
 await cut.locator('[name=prop]').selectOption('상자')
 await Promise.all([a.waitForEvent('load'),cut.locator('button').click()])
 await a.locator('.studio summary').click()
 assert.match(await a.locator('.studio figure canvas').nth(2).getAttribute('aria-label'),/배경 창고, 동작 확인, 소품 상자/)
 await a.locator('.render').click()
 await a.locator('video').waitFor({timeout:55000})
 await a.getByText(/영상 저장 완료/).waitFor({timeout:10000})
 const video=a.locator('video')
 await video.evaluate(v=>v.play())
 await a.waitForFunction(()=>document.querySelector('video').currentTime>0.7)
 const decoded=await video.evaluate(v=>[v.videoWidth,v.videoHeight,v.webkitAudioDecodedByteCount,v.webkitVideoDecodedByteCount])
 console.log('WebM decoded',decoded)
 assert.ok(decoded[0]===800&&decoded[1]===450&&decoded[2]>0&&decoded[3]>0)
 await video.evaluate(v=>v.pause())
 if(process.env.OQ_SCREEN){
  const download=a.waitForEvent('download')
  await video.evaluate(v=>{
   const link=document.createElement('a')
   link.href=v.src
   link.download='lesson.webm'
   link.click()
  })
  await (await download).saveAs('demo/lesson.webm')
  await a.locator('header').evaluate(el=>el.hidden=true)
  await video.evaluate(v=>v.controls=false)
  await a.locator('.studio').screenshot({path:'demo/studio.png'})
  await video.evaluate(v=>v.controls=true)
  await a.locator('header').evaluate(el=>el.hidden=false)
 }
 await submit(a,'approve',{review:true})
 await submit(a,'publish')
 await c.reload()
 if(!drawing){
  // 도면 자료를 연결하지 않으면 화면과 경로에 도면 기능이 없다
  for(const p of [a,c])assert.ok(!(await p.content()).includes('도면'),'도면 문구')
  for(const p of [a,c])assert.equal((await p.request.get(base+'/drawing/x')).status(),400)
 }
 if(real){
  const known=source.split('\n'),role=c.locator('.roleplay')
  for(const width of [1280,375]){
   await c.setViewportSize({width,height:850})
   if(process.env.OQ_SCREEN)await shot(c,'roleplay-start-'+width,'.roleplay')
   await submit(c,'roleplay/start')
   await inView(c,'.roleplay')
   for(let i=0;i<5;i++){
    const body=await (await c.request.get(base+'/')).text(),shown=await role.innerText()
    assert.ok(!/<pre>|data-scenes|근거 (?:·|\d+행)|출처 \d+행|<\/p>정답 /.test(body)&&!known.some(s=>body.split(s).length>shown.split(s).length),'역할극 진행 중 근거')
    await role.getByText((i+1)+'/5 진행 중').waitFor()
    if(process.env.OQ_SCREEN&&i===2)await shot(c,'roleplay-'+width,'.roleplay')
    const labels=await role.locator('form[action="/roleplay/answer"] label').allInnerTexts()
    const right=labels.findIndex(t=>known.includes(t.trim()))
    assert.ok(right>=0&&!known.includes(labels[1-right].trim()))
    await submit(c,'roleplay/answer',{choice:width===375&&i===1?1-right:right})
   }
   await role.getByText('최근 결과 · '+(width===375?4:5)+'/5').waitFor()
   assert.equal(await role.getByText(/^근거 · /).count(),5)
   if(process.env.OQ_SCREEN)await shot(c,'roleplay-result-'+width,'.roleplay')
  }
  await role.getByText('기록 · 1회 5/5 · 2회 4/5').waitFor()
  await submit(c,'roleplay/start')
  await submit(c,'roleplay/stop')
  await c.getByText('기록 · 1회 5/5 · 2회 4/5').waitFor()
 }
 await c.locator('.studio summary').click()
 // 학습자는 만들지 않고 저장된 영상을 바로 본다
 assert.equal(await c.locator('.render').count(),0)
 assert.equal(await c.locator('.scene-edit').count(),0)
 const lesson=c.locator('.studio video')
 assert.equal(await lesson.getAttribute('src'),'/media/video/1')
 await lesson.evaluate(v=>v.play())
 await c.waitForFunction(()=>document.querySelector('.studio video').currentTime>4,null,{timeout:15000})
 assert.equal(await lesson.evaluate(v=>v.videoWidth),800)
 await lesson.evaluate(v=>v.pause())
 for(const width of [1280,375]){
  await c.setViewportSize({width,height:850})
  await layout(c)
  if(process.env.OQ_SCREEN)await shot(c,'media-'+width,'.studio')
 }
 if(!real){
 const dialog=c.locator('.dialog')
 await dialog.locator('button').last().click()
 await dialog.getByText('다시 답하기').click()
 for(const i of [0,1,0]){
  await dialog.locator('button').nth(i).click()
  await dialog.getByText('다음 대화').click()
 }
 await dialog.getByText(/역할극 완료/).waitFor()
 }
 await c.fill('.coach input','사고 보고서는 내일 제출하겠습니다.')
 await c.click('.coach button')
 await c.locator('.coach div').getByText(real?/AI 핵심어/:/원문 대조/).waitFor({timeout:30000})
 if(process.env.OQ_SCREEN)await c.locator('.coach').screenshot({path:'demo/coach.png'})
 await c.locator('.studio summary').click()
 await c.getByText('선택 · 학습 전 진단').click()
 const lines=source.split('\n')
 const exam=real?Object.fromEntries(lines.slice(0,5).map((s,i)=>['a'+i,s])):{a0:source,a1:'O',a2:'보고는'}
 async function begin(kind){
  const button=c.locator('form[action="/start"]').filter({has:c.locator('[value="'+kind+'"]')}).locator('button')
  await Promise.all([c.waitForEvent('load'),button.click()])
  const body=await (await c.request.get(base+'/')).text()
  assert.ok(!/<pre>|data-scenes|출처|정답/.test(body)&&(!real||!body.includes(lines[5])),'응시 중 원문')
  assert.equal(await c.locator('.studio').count(),0)
  for(const width of [1280,375]){
   await c.setViewportSize({width,height:850})
   await layout(c)
   if(process.env.OQ_SCREEN&&kind==='submit')await c.screenshot({path:'demo/exam-'+width+'.png',fullPage:true})
  }
 }
 await begin('pre')
 const wrong=real?await c.locator('[name=a2]').evaluateAll((els,right)=>els.find(el=>el.value!==right).value,exam.a2):'모름'
 await submit(c,'pre',{...exam,a2:wrong})
 if(process.env.OQ_SCREEN)await c.screenshot({path:'demo/mobile.png'})
 const seenOrder=()=>c.locator('[name=a0]').evaluateAll(els=>els.map(el=>el.value))
 await begin('submit')
 const firstOrder=await seenOrder()
 const wrong3=real?await c.locator('[name=a3]').evaluateAll((els,right)=>els.find(el=>el.value!==right).value,exam.a3):''
 await submit(c,'submit',{...exam,a2:wrong,...(real?{a3:wrong3}:{})})
 await c.getByText(/· 미이수 · 정답률/).waitFor()
 await begin('submit')
 if(real)assert.notDeepEqual(await seenOrder(),firstOrder)
 await submit(c,'submit',exam)
 await c.getByText(real?/1회 3\/5 미이수 · 2회 5\/5 이수/:/1회 2\/3 미이수 · 2회 3\/3 이수/).waitFor()
 await c.getByText(real?/5\/5 · 이수/:/3\/3 · 이수/).waitFor()
 await c.getByText(real?lines[5]:/출처 1행/).first().waitFor()
 if(process.env.OQ_SCREEN)await shot(c,'result')
 await a.reload()
 await a.getByText('employee · 이수').waitFor()
 await a.getByText('교육 이수 현황').waitFor()
 if(process.env.OQ_SCREEN)await a.screenshot({path:'demo/desktop.png'})
 await submit(c,'ask',{question:real?'사고 보고서는 언제 제출하나요?':'보고는 언제?'})
 await c.getByText(real?/발췌 답변 · 사고 보고서/:/1행 — 보고는/).waitFor()
 await submit(c,'post',{title:'교육 후기',message:'오늘 교육 완료\n다음 주에 다시 봅니다.'})
 await inView(c,'#board')
 await submit(c,'post',{title:'자재 문의',message:'받침대 재고를 확인해 주세요.'})
 await a.goto(base+'/')
 await a.locator('#board').getByRole('link',{name:'교육 후기'}).click()
 await a.waitForURL(/post=/)
 await submit(a,'board/pin')
 const board=c.locator('#board')
 for(const width of [1280,375]){
  await c.setViewportSize({width,height:850})
  await c.goto(base+'/')
  await layout(c)
  assert.match(await board.locator('article').first().innerText(),/\[공지\] 교육 후기/)
  if(process.env.OQ_SCREEN)await shot(c,'board-'+width,'#board')
  await board.getByRole('link',{name:'교육 후기'}).click()
  await c.waitForURL(/post=/)
  await inView(c,'#board')
  await submit(c,'board/comment',{message:width+' 화면에서 남긴 댓글'})
  await board.getByText(width+' 화면에서 남긴 댓글').waitFor()
  await inView(c,'#board')
  if(process.env.OQ_SCREEN)await shot(c,'board-detail-'+width,'#board')
  await board.getByRole('link',{name:'목록으로'}).click()
  await c.waitForURL(base+'/#board')
  await board.locator('[type=search]').fill('재고')
  await Promise.all([c.waitForURL(/q=/),board.getByRole('button',{name:'검색'}).click()])
  await board.getByText(/글 1개/).waitFor()
  await inView(c,'#board')
 }
 await c.goto(base+'/')
 for(const choice of [1,2,0])await submit(c,'play',{choice})
 await c.getByText('내 경험치 60 XP').waitFor()
 if(real){
  // 시험과 별도로 문서를 등록하고, 그 문서로 상황 게임을 만든다
  const guide='# 자재 창고\n자재 상자는 당일 등록합니다.\n받침대에 고리 네 개를 끼웁니다.\n창고 열쇠는 외부에 대여하지 않습니다.\n창고 문은 경비원이 잠급니다.'
  const entry=a.locator('form[action="/doc/new"]')
  await entry.locator('input[type=file]').setInputFiles({name:'guide.txt',mimeType:'text/plain',buffer:Buffer.from(guide)})
  await a.waitForFunction(()=>document.querySelector('form[action="/doc/new"] textarea').value.includes('경비원'))
  await submit(a,'doc/new',{dept,title:'창고 안내'})
  await submit(c,'ask',{question:'창고 문은 누가 잠그나요?'})
  await c.getByText(/등록된 문서로는 알 수 없습니다/).waitFor()
  await submit(a,'doc/publish',{review:true})
  for(const width of [1280,375]){
   await c.setViewportSize({width,height:850})
   await submit(c,'ask',{question:'자재 상자는 언제 등록하고 창고 문은 누가 잠그나요?'})
   await c.getByText(/발췌 답변 · 자재 상자는 당일/).waitFor()
   await c.getByText(/문서 · 창고 안내 #1 · 5행/).waitFor()
   if(process.env.OQ_SCREEN)await shot(c,'ask-'+width,'section:has(form[action="/ask"])')
  }
  await submit(c,'ask',{question:'주차장 이용 요금은 얼마인가요?'})
  await c.getByText(/등록된 문서로는 알 수 없습니다/).waitFor()
  await a.locator('select[name=manual]').selectOption('d1')
  await submit(a,'game/new')
  await a.getByText(/창고 안내 · 상황 3개/).waitFor()
  const edit=a.locator('form[action="/game/revise"]').first(),kept=await edit.locator('[name=r0]').inputValue()
  await submit(a,'game/revise',{r0:'어기면 화재가 납니다.'})
  await a.getByText(/매뉴얼에 없는 사고·피해 표현/).waitFor()
  assert.equal(await a.locator('form[action="/game/approve"]').count(),0)
  await submit(a,'game/revise',{r0:kept})
  if(process.env.OQ_SCREEN)await shot(a,'game-review','.game')
  await submit(a,'game/approve',{review:true})
  await submit(a,'game/publish')
  await c.goto(base+'/')
  for(const [i,width] of [1280,375,375].entries()){
   await c.setViewportSize({width,height:850})
   await layout(c)
   const play=c.locator('form[action="/game/play"]'),right=['자재 상자는 당일 등록합니다.','받침대에 고리 네 개를 끼웁니다.','창고 열쇠는 외부에 대여하지 않습니다.'][i]
   const label=play.locator('label').filter(i===1?{hasNotText:right}:{hasText:right}).first()
   if(process.env.OQ_SCREEN&&i<2)await shot(c,'game-'+width,'#games')
   await label.locator('input').check()
   await Promise.all([c.waitForEvent('load'),play.locator('button').click()])
  }
  await c.locator('#games').getByText('도전 완료').waitFor()
  await c.locator("#games").getByText(/매뉴얼과 다른 선택입니다/).waitFor()
  await c.getByText('내 경험치 80 XP').waitFor()
  if(process.env.OQ_SCREEN)await shot(c,'game-result','#games')
 }
 if(real){
  // 두 번째 과정을 이수해 2단계가 되면 색상이 열린다
  const pack='포장 상자 두 개를 준비합니다.\n포장 기록은 매일 제출합니다.\n완충재를 상자에 고정합니다.'
  await submit(a,'new',{dept,title:'포장 규칙',source:pack})
  await submit(a,'ai')
  await submit(a,'approve',{review:true})
  await submit(a,'publish')
  await c.reload()
  assert.ok(await c.locator('.growth input[value=teal]').isDisabled())
  await c.locator('article',{hasText:'포장 규칙'}).locator('form[action="/start"]:has([value=submit]) button').click()
  await c.locator('form[action="/submit"]').waitFor()
  await submit(c,'submit',Object.fromEntries(pack.split('\n').map((s,i)=>['a'+i,s])))
  await c.getByText('내 경험치 110 XP').waitFor()
  await c.locator('.growth').getByText('2단계',{exact:true}).waitFor()
 }
 for(const width of [1280,375]){
  await c.setViewportSize({width,height:850})
  await c.locator('.growth summary').last().click()
  assert.equal(await c.isChecked('.growth [name=share]'),width===375)
  if(real)await c.check('.growth [value=teal]')
  assert.ok(await c.locator('.growth [name=cape]').isDisabled())
  await c.locator('.growth').getByText(/옷차림으로 단계를 짐작/).waitFor()
  await layout(c)
  if(process.env.OQ_SCREEN)await shot(c,'growth-'+width,'.growth')
  await submit(c,'growth/avatar',{share:true})
 }
 const b=await open(1200)
 await submit(a,'invite',{dept,id:'colleague'})
 await submit(b,'join',{id:'colleague',pw,code:await a.locator('form[action="/cancel"] input').inputValue()})
 async function enter(p){
  await p.locator('a[href="/office"]').click()
  await p.getByText('연결됨').waitFor()
  await layout(p)
  assert.equal(await p.isChecked('#visible'),false)
 }
 await Promise.all([enter(b),enter(c)])
 await b.locator('#map summary').click()
 if(process.env.OQ_SCREEN)await b.screenshot({path:'demo/map.png'})
 await b.locator('[data-room="개발"]').click()
 assert.ok(await b.locator('#private').isHidden())
 await b.getByRole('button',{name:'내 부서 복귀'}).click()
 assert.ok(await b.locator('#private').isVisible())
 await b.getByText(/공개 인원 없음/).waitFor({timeout:6500})
 await c.check('#visible')
 await b.locator('#people').getByText(/employee/).waitFor()
 await c.check('#share')
 await b.fill('#chat input','교육장에서 만나요')
 await b.click('#chat button')
 await c.getByText(/colleague · 교육장에서/).waitFor()
 await b.keyboard.down('ArrowRight')
 await b.waitForFunction(()=>document.getElementById('action').textContent==='교육장 입장')
 await b.keyboard.up('ArrowRight')
 await b.locator('nav').scrollIntoViewIfNeeded()
 const touch=await c.context().newCDPSession(c)
 const rect=await c.locator('#right').boundingBox()
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+20,y:rect.y+20}]})
 await c.getByRole('button',{name:'교육장 입장'}).waitFor({timeout:7000})
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 const update=await b.waitForResponse(async r=>r.url().endsWith('/sync')&&(await r.json()).online.some(p=>p.x>=565&&p.x<=775))
 assert.ok(update.ok())
 const employee=(await update.json()).online.find(p=>p.id==='employee')
 assert.deepEqual(Object.keys(employee).sort(),['avatar','id','x'])
 assert.deepEqual(employee.avatar,{color:real?'teal':'blue',hat:false,glasses:false,cape:false})
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+20,y:rect.y+20}]})
 await b.waitForResponse(async r=>r.url().endsWith('/sync')&&(await r.json()).online.some(p=>p.x>=690&&p.x<=900))
 if(process.env.OQ_SCREEN)await b.screenshot({path:'demo/office-desktop.png',fullPage:true})
 await c.getByRole('button',{name:'게시판 입장'}).waitFor({timeout:9000})
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 if(process.env.OQ_SCREEN){
  await c.screenshot({path:'demo/office-mobile.png',fullPage:true})
 }
 await c.uncheck('#share')
 await b.waitForResponse(async r=>r.url().endsWith('/sync')&&(await r.json()).online.some(p=>p.id==='employee'&&!('x' in p)))
 await c.uncheck('#visible')
 await b.getByText(/공개 인원 없음/).waitFor({timeout:6500})
 assert.equal(await c.isChecked('#share'),false)
 await c.check('#visible')
 await b.locator('#people').getByText(/employee/).waitFor()
 await c.locator('#action').click()
 await c.waitForURL('**/#board')
 await c.getByText(/오늘 교육 완료/).first().waitFor()
 await b.getByText(/공개 인원 없음/).waitFor({timeout:6500})
 await b.keyboard.press('Enter')
 await b.waitForURL('**/#training')
 await b.getByText(/보고 규칙/).first().waitFor()
 if(real){
  await submit(a,'new',{dept,title:'보류 검증',source:'확인 후 진행합니다.\n담당자를 찾습니다.\n자료를 읽습니다.'})
  await submit(a,'ai')
  await a.getByText(/보류 · 로컬 AI/).first().waitFor()
  for(const op of ['approve','publish']){
   assert.equal(await a.locator('form[action="/'+op+'"]').count(),0)
   const response=await a.request.post(base+'/'+op,{headers:{Origin:base},form:{n:'3',review:'on'}})
   assert.equal(response.status(),400)
  }
  console.log('PASS held course blocked')
  // 파일에서 글을 뽑아 고치고, 과정을 만들어 배포하고 응시한다
  for(const [width,file,make,lines] of [
   [1280,'윤활.pdf',pdfFile,['윤활유 통 두 개를 준비합니다.','남은 윤활유는 당일 등록합니다.','받침 나사를 23 N·m 로 조입니다.']],
   [375,'청소.hwpx',hwpxFile,['청소 솔 세 개를 꺼냅니다.','청소 기록은 다음 날 제출합니다.','거름망의 왼쪽 홈을 닦습니다.']]]){
   for(const p of [a,c]){await p.setViewportSize({width,height:850});await p.goto(base+'/')}
   const entry=a.locator('form[action="/new"]'),area=entry.locator('textarea[name=source]')
   await entry.locator('input[type=file]').setInputFiles({name:file,mimeType:'application/octet-stream',buffer:make(lines)})
   await entry.getByText(/글을 불러왔습니다/).waitFor({timeout:12000})
   assert.deepEqual((await area.inputValue()).split('\n'),lines)
   await layout(a)
   if(process.env.OQ_SCREEN)await entry.screenshot({path:'demo/file-'+width+'.png'})
   const added='덮개 고리 네 개를 끼웁니다.',title=file.split('.')[0]+' 안내'
   await submit(a,'new',{dept,title,source:[...lines,added].join('\n')})
   await submit(a,'ai')
   const made=a.locator('article',{hasText:title})
   await made.getByText(/4지선다 \d문항/).first().waitFor()
   await submit(a,'approve',{review:true})
   await submit(a,'publish')
   await c.reload()
   await c.locator('article',{hasText:title}).locator('form[action="/start"]:has([value=submit]) button').click()
   const paper=c.locator('form[action="/submit"]')
   await paper.waitFor()
   await layout(c)
   const values=await paper.locator('[type=radio]').evaluateAll(els=>els.map(el=>[el.name,el.value]))
   const answers=Object.fromEntries(values.filter(([,v])=>[...lines,added].includes(v)))
   assert.ok(Object.keys(answers).length>=3)
   await submit(c,'submit',answers)
   await c.locator('article',{hasText:title}).getByText(new RegExp(Object.keys(answers).length+'/'+Object.keys(answers).length+' · 이수')).waitFor()
  }
  console.log('PASS file upload to exam')
 }
 console.log('PASS desktop 1280 mobile 375')
 }finally{if(server.connected)server.disconnect();await browser?.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1})
