// 매뉴얼 파일(PDF·HWPX·HWP)에서 등록용 글을 뽑는다
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {inflateRawSync} from 'node:zlib'

export const MAX_UPLOAD_BYTES=20*1024*1024
export const MAX_UNZIPPED_BYTES=50*1024*1024
export const MAX_ZIP_ENTRIES=2000
export const MAX_TEXT_LENGTH=8000
export const EXTRACT_TIMEOUT_MS=10000
export const MAX_ACTIVE=2
// 작업 스레드의 힙 제한은 압축을 푼 버퍼를 세지 않으므로 서버 전체 메모리로 지켜본다
const MEMORY_ROOM=700*1024*1024
export const ACCEPT=['.pdf','.hwpx','.hwp']

class ExtractError extends Error{}
const fail=message=>{throw new ExtractError(message)}
const corrupt=label=>new ExtractError(label+' 파일이 손상되었거나 지원하지 않는 형식입니다.')
const extOf=name=>{
 const base=String(name??'').split(/[\\/]/).pop().toLowerCase()
 const i=base.lastIndexOf('.')
 return i<0?'':base.slice(i)
}
const utf8=b=>b.toString('utf8').replace(/^\uFEFF/,'')

export async function extract(name,data){
 if(typeof name!=='string'||!name)throw new ExtractError('파일 이름이 없습니다.')
 const kind=extOf(name)
 if(!ACCEPT.includes(kind))throw new ExtractError('지원하지 않는 파일 형식입니다. PDF, HWPX, HWP 파일만 올릴 수 있습니다.')
 if(!(data instanceof Uint8Array))throw new ExtractError('파일 내용을 읽지 못했습니다.')
 const buf=Buffer.isBuffer(data)?data:Buffer.from(data.buffer,data.byteOffset,data.byteLength)
 if(!buf.length)throw new ExtractError('빈 파일입니다.')
 if(buf.length>MAX_UPLOAD_BYTES)throw new ExtractError('파일이 20MB를 넘습니다.')
 return runWorker(name,buf)
}

function runWorker(name,buf){
 return new Promise((resolve,reject)=>{
  let settled=false,timer=null,watch=null
  const before=process.memoryUsage.rss()
  const copy=new Uint8Array(buf)
  const worker=new Worker(new URL(import.meta.url),{
   workerData:{name,data:copy},
   transferList:[copy.buffer],
   execArgv:[],
   stdout:true,
   stderr:true,
   resourceLimits:{maxOldGenerationSizeMb:512}
  })
  worker.stdout?.resume()
  worker.stderr?.resume()
  const finish=(fn,value)=>{
   if(settled)return
   settled=true
   clearTimeout(timer)
   clearInterval(watch)
   // 스레드가 완전히 끝난 뒤 돌려줘야 동시 처리 수가 실제와 맞는다
   worker.terminate().catch(()=>{}).then(()=>fn(value))
  }
  timer=setTimeout(()=>finish(reject,new ExtractError('처리 시간이 10초를 넘어 중단했습니다.')),EXTRACT_TIMEOUT_MS)
  watch=setInterval(()=>{if(process.memoryUsage.rss()-before>MEMORY_ROOM)finish(reject,new ExtractError('파일을 푸는 데 메모리가 너무 많이 들어 중단했습니다.'))},100)
  worker.on('message',m=>m?.ok?finish(resolve,m.result):finish(reject,new ExtractError(m?.error||'파일을 읽지 못했습니다.')))
  worker.on('error',()=>finish(reject,new ExtractError('파일을 처리하지 못했습니다. 손상되었거나 지원하지 않는 파일입니다.')))
  worker.on('exit',()=>{if(!settled)finish(reject,new ExtractError('파일을 처리하지 못했습니다. 손상되었거나 지원하지 않는 파일입니다.'))})
 })
}


async function extractFile(name,buf){
 const kind=extOf(name)
 if(kind==='.pdf'){
  if(buf.length<5||buf.subarray(0,5).toString('latin1')!=='%PDF-')fail('확장자와 실제 파일 형식이 다릅니다. PDF 파일이 아닙니다.')
  return extractPdf(buf)
 }
 if(kind==='.hwpx'){
  if(buf.length<4||buf.readUInt32LE(0)!==0x04034b50)fail('확장자와 실제 파일 형식이 다릅니다. HWPX(ZIP) 파일이 아닙니다.')
  return extractHwpx(buf)
 }
 if(kind==='.hwp'){
  if(buf.length<8||!buf.subarray(0,8).equals(OLE_SIG))fail('확장자와 실제 파일 형식이 다릅니다. HWP(OLE) 파일이 아닙니다.')
  return extractHwp(buf)
 }
 fail('지원하지 않는 파일 형식입니다.')
}

// ---------- PDF: pdfjs-dist로 글자만 읽는다 ----------
async function extractPdf(buf){
 let task=null
 try{
  const pdfjs=await import('./.runtime/node_modules/pdfjs-dist/legacy/build/pdf.mjs')
  const base=new URL('./.runtime/node_modules/pdfjs-dist/',import.meta.url).href
  task=pdfjs.getDocument({
   data:new Uint8Array(buf),
   useSystemFonts:false,
   disableFontFace:true,
   isEvalSupported:false,
   useWorkerFetch:false,
   verbosity:0,
   standardFontDataUrl:base+'standard_fonts/',
   cMapUrl:base+'cmaps/',
   cMapPacked:true,
   wasmUrl:base+'wasm/',
   iccUrl:base+'iccs/'
  })
  const doc=await task.promise
  const pages=[],warnings=[]
  for(let n=1;n<=doc.numPages;n++){
   const page=await doc.getPage(n)
   const content=await page.getTextContent()
   const text=pdfText(content.items)
   const label=n+'쪽'
   const annotations=await page.getAnnotations()
   if(annotations.some(a=>a.contentsObj?.str?.trim()||a.fieldValue))
    warnings.push(label+'의 주석·입력란 글은 본문에 포함되지 않을 수 있습니다. 원본과 비교하세요.')
   const odd=(text.match(/[\uE000-\uF8FF\uFFFD]/g)??[]).length
   if(odd)warnings.push(label+'에 읽을 수 없는 글자가 '+odd+'개 있습니다. 원본과 비교하세요.')
   if(!text.trim())warnings.push(label+'에서 글자를 찾지 못했습니다.')
   pages.push({label,text})
   page.cleanup?.()
  }
  const total=pages.map(p=>p.text).join('').replace(/\s/g,'').length
  if(total<2)fail('PDF에서 글자를 읽을 수 없습니다. 스캔한 PDF는 문자 인식(OCR)을 지원하지 않습니다.')
  return {pages,warnings}
 }catch(err){
  if(err instanceof ExtractError)throw err
  if(err?.name==='PasswordException'||/password|암호/i.test(String(err?.message||'')))fail('암호가 설정된 PDF 문서는 등록할 수 없습니다.')
  if(/InvalidPDF|MissingPDF|UnexpectedResponse|FormatError/i.test(String(err?.name||err?.message||'')))fail('PDF 파일이 손상되었습니다.')
  fail('PDF 파일을 읽을 수 없습니다. 손상되었거나 지원하지 않는 파일입니다.')
 }finally{
  try{await task?.destroy()}catch{}
 }
}
function pdfText(items){
 let out=''
 for(const item of items){
  if(typeof item.str!=='string')continue
  // 띄어 쓴 자리는 pdf.js가 빈칸 조각으로 준다. 조각마다 빈칸을 넣으면 낱말이 끊어진다
  out+=item.str
  if(item.hasEOL)out+='\n'
 }
 return out
  // Wingdings·Symbol 글꼴의 글머리표
  .replace(/[\uF06C\uF06E\uF09F\uF0A7\uF0B7]/g,'•')
  .replace(/\r\n?/g,'\n')
  .split('\n')
  .map(line=>line.replace(/[ \t]+/g,' ').trim())
  .filter(Boolean)
  .join('\n')
}

// ---------- ZIP: 내장 zlib만 쓴다 ----------
const EOCD=0x06054b50,CENTRAL=0x02014b50,LOCAL=0x04034b50
function readZip(buf){
 if(buf.length<22)throw corrupt('HWPX')
 let eocd=-1
 for(let i=buf.length-22;i>=Math.max(0,buf.length-65557);i--)if(buf.readUInt32LE(i)===EOCD){eocd=i;break}
 if(eocd<0)throw corrupt('HWPX')
 const disk=buf.readUInt16LE(eocd+4),cdDisk=buf.readUInt16LE(eocd+6)
 const onDisk=buf.readUInt16LE(eocd+8),total=buf.readUInt16LE(eocd+10)
 const cdSize=buf.readUInt32LE(eocd+12),cdOff=buf.readUInt32LE(eocd+16)
 if(total===0xFFFF||cdOff===0xFFFFFFFF||cdSize===0xFFFFFFFF)fail('ZIP64 형식의 압축 파일은 지원하지 않습니다.')
 if(disk!==0||cdDisk!==0||onDisk!==total)throw corrupt('HWPX')
 if(total>MAX_ZIP_ENTRIES)fail('압축 파일의 항목 수가 2000개를 넘어 거절합니다.')
 if(cdOff+cdSize>eocd)throw corrupt('HWPX')
 let pos=cdOff,declared=0
 const list=[]
 for(let i=0;i<total;i++){
  if(pos+46>buf.length||buf.readUInt32LE(pos)!==CENTRAL)throw corrupt('HWPX')
  const flags=buf.readUInt16LE(pos+8),method=buf.readUInt16LE(pos+10)
  const csize=buf.readUInt32LE(pos+20),usize=buf.readUInt32LE(pos+24)
  const nlen=buf.readUInt16LE(pos+28),elen=buf.readUInt16LE(pos+30),clen=buf.readUInt16LE(pos+32)
  const local=buf.readUInt32LE(pos+42)
  if(pos+46+nlen+elen+clen>buf.length)throw corrupt('HWPX')
  if(csize===0xFFFFFFFF||usize===0xFFFFFFFF||local===0xFFFFFFFF)fail('ZIP64 형식의 압축 파일은 지원하지 않습니다.')
  if(flags&1)fail('암호가 걸린 압축 파일은 열 수 없습니다.')
  const name=buf.subarray(pos+46,pos+46+nlen).toString(flags&0x800?'utf8':'latin1')
  declared+=usize
  if(declared>MAX_UNZIPPED_BYTES)fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
  list.push({name,method,csize,usize,local})
  pos+=46+nlen+elen+clen
 }
 const files=new Map()
 let actual=0
 for(const e of list){
  if(e.name.endsWith('/'))continue
  if(e.local+30>buf.length||buf.readUInt32LE(e.local)!==LOCAL)throw corrupt('HWPX')
  const nlen=buf.readUInt16LE(e.local+26),elen=buf.readUInt16LE(e.local+28)
  const start=e.local+30+nlen+elen
  if(start>buf.length||start+e.csize>buf.length)throw corrupt('HWPX')
  const raw=buf.subarray(start,start+e.csize)
  let data
  const room=MAX_UNZIPPED_BYTES-actual
  if(e.method===0){
   if(e.csize!==e.usize)throw corrupt('HWPX')
   data=raw
  }else if(e.method===8){
   try{data=inflateRawSync(raw,{maxOutputLength:Math.max(1,room)})}
   catch(err){
    if(err?.code==='ERR_BUFFER_TOO_LARGE'||/maxOutputLength/i.test(String(err?.message||'')))fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
    throw corrupt('HWPX')
   }
  }else fail('지원하지 않는 압축 방식이 포함되어 있습니다.')
  if(data.length!==e.usize)throw corrupt('HWPX')
  actual+=data.length
  if(actual>MAX_UNZIPPED_BYTES)fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
  files.set(e.name,data)
 }
 return files
}

// ---------- HWPX: ZIP 안의 Contents/section*.xml ----------
function extractHwpx(buf){
 const files=readZip(buf)
 const mime=files.get('mimetype')
 if(!mime||utf8(mime).trim()!=='application/hwp+zip')fail('확장자와 실제 파일 형식이 다릅니다. HWPX 파일이 아닙니다.')
 const sections=[...files.keys()]
  .map(name=>{const m=/^Contents\/section(\d+)\.xml$/.exec(name);return m?{name,n:Number(m[1])}:null})
  .filter(Boolean).sort((a,b)=>a.n-b.n)
 if(!sections.length)fail('HWPX 파일에 본문 구역이 없습니다.')
 const pages=[],warnings=[]
 if(sections.some((s,i)=>s.n!==i))warnings.push('본문 구역 번호가 연속되지 않습니다. 누락된 내용이 있는지 원본과 비교하세요.')
 for(const s of sections){
  let text,lost
  try{({text,lost}=parseHwpxSection(utf8(files.get(s.name))))}
  catch(err){
   if(err instanceof ExtractError)throw err
   throw corrupt('HWPX')
  }
  const label='구역 '+(s.n+1)
  if(!text.trim())warnings.push(label+'에서 글을 찾지 못했습니다.')
  if(lost)warnings.push(missing(label,lost))
  pages.push({label,text})
 }
 return {pages,warnings}
}
const localName=name=>{const i=name.indexOf(':');return i<0?name:name.slice(i+1)}
function decodeXml(text){
 return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,(m,e)=>{
  if(e==='amp')return '&'
  if(e==='lt')return '<'
  if(e==='gt')return '>'
  if(e==='quot')return '"'
  if(e==='apos')return "'"
  const code=e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):parseInt(e.slice(1),10)
  if(!Number.isFinite(code)||code<0||code>0x10ffff)return ''
  try{return String.fromCodePoint(code)}catch{return ''}
 })
}
const plainLines=text=>text.replace(/\r\n?/g,'\n').split('\n').map(l=>l.replace(/[ \t]+$/,'')).filter(l=>l.trim())
const missing=(label,n)=>label+'에 그림·수식이 '+n+'개 있습니다. 그 안의 글은 뽑지 못하니 원본과 비교하세요.'
function parseHwpxSection(xml){
 if(xml.length>MAX_UNZIPPED_BYTES)fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
 const out=[],stack=[],tables=[],paras=[]
 let i=0,inText=0,rootSeen=false,lost=0
 const append=text=>{if(inText&&paras.length)paras[paras.length-1]+=text}
 const emit=text=>{
  const cell=tables.at(-1)?.cell
  if(cell)cell.paras.push(text)
  else out.push(text)
 }
 // 글 가운데 표나 글상자가 나오면 앞의 글을 먼저 내보내 순서를 지킨다
 const flush=()=>{if(paras.at(-1)){emit(paras.at(-1));paras[paras.length-1]=''}}
 while(i<xml.length){
  const lt=xml.indexOf('<',i)
  if(lt<0){if(inText)append(decodeXml(xml.slice(i)));i=xml.length;break}
  if(lt>i&&inText)append(decodeXml(xml.slice(i,lt)))
  if(xml.startsWith('<!--',lt)){const end=xml.indexOf('-->',lt+4);if(end<0)throw corrupt('HWPX');i=end+3;continue}
  if(xml.startsWith('<![CDATA[',lt)){const end=xml.indexOf(']]>',lt+9);if(end<0)throw corrupt('HWPX');if(inText)append(xml.slice(lt+9,end));i=end+3;continue}
  if(xml.startsWith('<?',lt)){const end=xml.indexOf('?>',lt+2);if(end<0)throw corrupt('HWPX');i=end+2;continue}
  if(xml.startsWith('<!',lt)){
   let j=lt+2,depth=0
   while(j<xml.length){const c=xml[j];if(c==='[')depth++;else if(c===']')depth--;else if(c==='>'&&depth<=0)break;j++}
   if(j>=xml.length)throw corrupt('HWPX')
   i=j+1;continue
  }
  let j=lt+1,quote=0
  while(j<xml.length){
   const c=xml[j]
   if(quote){if(c===quote)quote=0}
   else if(c==='"'||c==="'")quote=c
   else if(c==='>')break
   j++
  }
  if(j>=xml.length)throw corrupt('HWPX')
  const raw=xml.slice(lt+1,j).trim()
  i=j+1
  if(!raw)throw corrupt('HWPX')
  const closing=raw[0]==='/'
  const selfClose=!closing&&raw.endsWith('/')
  const body=raw.replace(/^\//,'').replace(/\/$/,'').trim()
  const name=body.split(/\s+/)[0]
  if(!name||!/^[A-Za-z_][\w:.-]*$/.test(name))throw corrupt('HWPX')
  const local=localName(name)
  if(closing){
   if(stack.pop()!==name)throw corrupt('HWPX')
   if(local==='t')inText=Math.max(0,inText-1)
   else if(local==='p')emit(paras.pop()??'')
   else if(local==='tc'){
    const tbl=tables[tables.length-1]
    if(!tbl||!tbl.cell||!tbl.row)throw corrupt('HWPX')
    tbl.row.push(tbl.cell.paras.join(' ').replace(/\s+/g,' ').trim())
    tbl.cell=null
   }else if(local==='tr'){
    const tbl=tables[tables.length-1]
    if(!tbl||!tbl.row)throw corrupt('HWPX')
    tbl.rows.push(tbl.row.join('\t'))
    tbl.row=null
   }else if(local==='tbl')for(const line of tables.pop().rows)emit(line)
  }else{
   if(!rootSeen){rootSeen=true;if(local!=='sec')fail('HWPX 본문 구조가 아닙니다.')}
   if(!selfClose)stack.push(name)
   if(local==='t'){if(!selfClose)inText++}
   else if(local==='lineBreak')append('\n')
   else if(local==='tab')append('\t')
   else if(local==='nbSpace'||local==='fwSpace')append(' ')
   else if(local==='hyphen')append('-')
   else if(local==='pic'||local==='equation'){flush();lost++}
   else if(local==='p'){if(!selfClose){flush();paras.push('')}}
   else if(local==='tbl'){if(!selfClose){flush();tables.push({row:null,cell:null,rows:[]})}}
   else if(local==='tr'){const tbl=tables[tables.length-1];if(tbl)tbl.row=[]}
   else if(local==='tc'){const tbl=tables[tables.length-1];if(tbl)tbl.cell={paras:[]}}
  }
 }
 if(stack.length||inText||paras.length)throw corrupt('HWPX')
 return {text:out.flatMap(plainLines).join('\n'),lost}
}

// ---------- HWP 5.x: OLE 복합 문서 ----------
const OLE_SIG=Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])
const NOSTREAM=0xffffffff,ENDOFCHAIN=0xfffffffe,FATSECT=0xfffffffd,FREESECT=0xffffffff
function readCfb(buf){
 if(buf.length<512||!buf.subarray(0,8).equals(OLE_SIG))fail('확장자와 실제 파일 형식이 다릅니다. HWP(OLE) 파일이 아닙니다.')
 const sectorShift=buf.readUInt16LE(30),miniShift=buf.readUInt16LE(32)
 if(sectorShift!==9&&sectorShift!==12)throw corrupt('HWP')
 if(miniShift!==6)throw corrupt('HWP')
 const sectorSize=1<<sectorShift,miniSize=1<<miniShift
 const numFat=buf.readUInt32LE(44),firstDir=buf.readUInt32LE(48),cutoff=buf.readUInt32LE(56)
 const firstMiniFat=buf.readUInt32LE(60),firstDifat=buf.readUInt32LE(68),numDifat=buf.readUInt32LE(72)
 const maxSectors=Math.ceil(buf.length/sectorSize)
 const offsetOf=id=>{if(id>=0xfffffffa)return -1;const off=(id+1)*sectorSize;return off+sectorSize<=buf.length?off:-1}
 const sector=id=>{const off=offsetOf(id);if(off<0)throw corrupt('HWP');return buf.subarray(off,off+sectorSize)}
 if(numFat>maxSectors||numDifat>maxSectors)throw corrupt('HWP')
 const fatIds=[]
 for(let i=0;i<109&&fatIds.length<numFat;i++){const id=buf.readUInt32LE(76+i*4);if(id!==FREESECT&&id!==ENDOFCHAIN)fatIds.push(id)}
 let difat=firstDifat,seenDifat=new Set()
 for(let n=0;n<numDifat&&difat!==ENDOFCHAIN&&difat!==FREESECT;n++){
  if(difat>=0xfffffffa||seenDifat.has(difat))throw corrupt('HWP')
  seenDifat.add(difat)
  const sec=sector(difat),slots=sectorSize/4-1
  for(let i=0;i<slots&&fatIds.length<numFat;i++){
   const id=sec.readUInt32LE(i*4)
   if(id!==FREESECT&&id!==ENDOFCHAIN)fatIds.push(id)
  }
  difat=sec.readUInt32LE(slots*4)
 }
 if(fatIds.length<numFat)throw corrupt('HWP')
 const fat=[]
 for(let i=0;i<numFat;i++){
  if(fatIds[i]>=maxSectors)throw corrupt('HWP')
  const sec=sector(fatIds[i])
  for(let k=0;k<sectorSize/4;k++)fat.push(sec.readUInt32LE(k*4))
 }
 const chain=(start,table,limit)=>{
  const list=[],seen=new Set()
  let id=start
  while(id!==ENDOFCHAIN){
   if(id>=0xfffffffa||id>=table.length||seen.has(id))throw corrupt('HWP')
   seen.add(id);list.push(id)
   if(list.length>limit)throw corrupt('HWP')
   id=table[id]
  }
  return list
 }
 const readRegular=(start,size)=>{
  if(!size)return Buffer.alloc(0)
  if(size>MAX_UNZIPPED_BYTES)fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
  const need=Math.ceil(size/sectorSize)
  const ids=chain(start,fat,maxSectors)
  if(ids.length<need)throw corrupt('HWP')
  const parts=[]
  for(let i=0;i<need;i++)parts.push(sector(ids[i]))
  return Buffer.concat(parts).subarray(0,size)
 }
 const dirIds=chain(firstDir,fat,maxSectors)
 const dirData=Buffer.concat(dirIds.map(id=>sector(id)))
 const entries=[]
 for(let pos=0;pos+128<=dirData.length;pos+=128){
  const e=dirData.subarray(pos,pos+128)
  const type=e.readUInt8(66)
  const nameLen=e.readUInt16LE(64)
  if(type===0){entries.push({type:0});continue}
  if(nameLen<2||nameLen>64)throw corrupt('HWP')
  const name=e.subarray(0,nameLen-2).toString('utf16le')
  // 512바이트 섹터 문서는 크기의 윗자리에 뜻 없는 값이 들어 있을 수 있다
  const size=e.readUInt32LE(120)+(sectorShift===9?0:e.readUInt32LE(124)*2**32)
  entries.push({type,name,left:e.readUInt32LE(68),right:e.readUInt32LE(72),child:e.readUInt32LE(76),start:e.readUInt32LE(116),size})
 }
 const root=entries.find(e=>e.type===5)
 if(!root)throw corrupt('HWP')
 let miniStream=null,miniFAT=null
 const getMiniStream=()=>{if(miniStream===null)miniStream=root.size?readRegular(root.start,root.size):Buffer.alloc(0);return miniStream}
 const getMiniFAT=()=>{
  if(miniFAT)return miniFAT
  miniFAT=[]
  if(firstMiniFat===ENDOFCHAIN||firstMiniFat===FREESECT)return miniFAT
  const ids=chain(firstMiniFat,fat,maxSectors)
  for(const id of ids){const sec=sector(id);for(let k=0;k<sectorSize/4;k++)miniFAT.push(sec.readUInt32LE(k*4))}
  return miniFAT
 }
 const readMini=(start,size)=>{
  if(!size)return Buffer.alloc(0)
  const need=Math.ceil(size/miniSize),table=getMiniFAT(),stream=getMiniStream(),ids=chain(start,table,Math.ceil(MAX_UNZIPPED_BYTES/miniSize))
  if(ids.length<need)throw corrupt('HWP')
  const parts=[]
  for(let i=0;i<need;i++){
   const off=ids[i]*miniSize
   if(off+miniSize>stream.length)throw corrupt('HWP')
   parts.push(stream.subarray(off,off+miniSize))
  }
  return Buffer.concat(parts).subarray(0,size)
 }
 const readStream=e=>{
  if(e.type===2&&e.size<cutoff)return readMini(e.start,e.size)
  return readRegular(e.start,e.size)
 }
 // 여러 항목이 같은 내용을 가리키면 작은 파일도 크게 불어난다. 본문만 읽고 합계를 제한한다
 const map=new Map(),pending=[[root.child,'']],seen=new Set()
 let read=0
 while(pending.length){
  const [id,parent]=pending.pop()
  if(id===NOSTREAM)continue
  if(id>=entries.length||seen.has(id))throw corrupt('HWP')
  seen.add(id)
  const e=entries[id]
  if(!e||e.type===0)continue
  if(e.left!==NOSTREAM)pending.push([e.left,parent])
  if(e.right!==NOSTREAM)pending.push([e.right,parent])
  const path=parent?parent+'/'+e.name:e.name
  if(e.type===1){if(e.child!==NOSTREAM)pending.push([e.child,path])}
  else if(e.type===2&&/^(?:FileHeader|BodyText\/Section\d+)$/.test(path)){
   read+=e.size
   if(read>MAX_UNZIPPED_BYTES)fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
   map.set(path,readStream(e))
  }
 }
 return map
}
function decodeHwpText(data){
 let out=''
 for(let i=0;i+1<data.length;i+=2){
  const ch=data.readUInt16LE(i)
  if(ch>=0x20){out+=String.fromCharCode(ch);continue}
  if(ch===0x0a||ch===0x0d)out+='\n'
  else if(ch===0x18)out+='-'
  else if(ch===0x1e||ch===0x1f)out+=' '
  // 나머지 1~23번은 글자 여덟 개 자리를 쓰는 조판 부호다. 탭도 여기에 든다
  else if(ch>=0x01&&ch<=0x17){if(ch===0x09)out+='\t';i+=14}
 }
 return out
}
function parseHwpSection(data){
 // 기록을 깊이에 따라 묶는다. 표와 글상자의 글은 그것을 품은 문단 아래에 있다
 const root={tag:0,kids:[]},path=[root]
 let pos=0,lost=0
 while(pos<data.length){
  if(data.length-pos<4)throw corrupt('HWP')
  const head=data.readUInt32LE(pos);pos+=4
  const tag=head&0x3ff,level=(head>>>10)&0x3ff
  let size=(head>>>20)&0xfff
  if(size===0xfff){
   if(pos+4>data.length)throw corrupt('HWP')
   size=data.readUInt32LE(pos);pos+=4
  }
  if(pos+size>data.length||level>200)throw corrupt('HWP')
  const node={tag,data:data.subarray(pos,pos+size),kids:[]}
  path.length=Math.min(path.length,level+1)
  path.at(-1).kids.push(node)
  path.push(node)
  pos+=size
 }
 const TEXT=0x43,CONTROL=0x47,LIST=0x48,TABLE=0x4d,PICTURE=0x55,EQUATION=0x58
 const read=node=>{
  if(node.tag===TEXT)return plainLines(decodeHwpText(node.data))
  if(node.tag===PICTURE||node.tag===EQUATION)lost++
  if(node.tag!==CONTROL||!node.kids.some(k=>k.tag===TABLE))return node.kids.flatMap(read)
  // 표: 칸 머리에 적힌 행 번호로 묶어 한 행을 한 줄로 만든다
  const rows=new Map()
  let cell=null
  for(const k of node.kids){
   if(k.tag===LIST){
    if(k.data.length<12){cell=null;continue}
    const n=k.data.readUInt16LE(10)
    if(!rows.has(n))rows.set(n,[])
    rows.get(n).push(cell=[])
   }
   const lines=read(k)
   if(cell)cell.push(...lines)
   else if(lines.length)rows.set(-1-rows.size,[lines])
  }
  return [...rows.values()].map(cells=>cells.map(c=>c.join(' ').replace(/\s+/g,' ').trim()).join('\t')).filter(l=>l.trim())
 }
 return {text:read(root).join('\n'),lost}
}
function extractHwp(buf){
 const files=readCfb(buf)
 const header=files.get('FileHeader')
 if(!header||header.length<256||header.subarray(0,17).toString('latin1')!=='HWP Document File')fail('확장자와 실제 파일 형식이 다릅니다. HWP 파일이 아닙니다.')
 const flags=header.readUInt32LE(36)
 if(flags&0x2)fail('암호가 설정된 HWP 문서는 등록할 수 없습니다.')
 if(flags&0x4)fail('배포용 HWP 문서는 등록할 수 없습니다.')
 const compressed=Boolean(flags&0x1)
 const sections=[...files.keys()]
  .map(name=>{const m=/^BodyText\/Section(\d+)$/.exec(name);return m?{name,n:Number(m[1])}:null})
  .filter(Boolean).sort((a,b)=>a.n-b.n)
 if(!sections.length)fail('HWP 문서에 본문 구역이 없습니다.')
 const pages=[],warnings=[]
 if(sections.some((s,i)=>s.n!==i))warnings.push('본문 구역 번호가 연속되지 않습니다. 누락된 내용이 있는지 원본과 비교하세요.')
 let total=0
 for(const s of sections){
  const raw=files.get(s.name)
  let data=raw
  if(compressed){
   const room=MAX_UNZIPPED_BYTES-total
   try{data=inflateRawSync(raw,{maxOutputLength:Math.max(1,room)})}
   catch(err){
    if(err?.code==='ERR_BUFFER_TOO_LARGE'||/maxOutputLength/i.test(String(err?.message||'')))fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
    throw corrupt('HWP')
   }
  }
  total+=data.length
  if(total>MAX_UNZIPPED_BYTES)fail('압축을 푼 크기가 50MB를 넘어 거절합니다.')
  const label='구역 '+(s.n+1)
  let text,lost
  try{({text,lost}=parseHwpSection(data))}catch(err){if(err instanceof ExtractError)throw err;throw corrupt('HWP')}
  if(!text.trim())warnings.push(label+'에서 글을 찾지 못했습니다.')
  if(lost)warnings.push(missing(label,lost))
  pages.push({label,text})
 }
 return {pages,warnings}
}
// 등록 한도를 넘는 구역은 줄 경계에서 나눈다. 빠지는 글은 없다
function split({label,text}){
 const parts=[]
 let now=''
 for(let line of text.split('\n')){
  while(line.length>MAX_TEXT_LENGTH){
   if(now){parts.push(now);now=''}
   parts.push(line.slice(0,MAX_TEXT_LENGTH));line=line.slice(MAX_TEXT_LENGTH)
  }
  if(now&&now.length+1+line.length>MAX_TEXT_LENGTH){parts.push(now);now=''}
  now+=(now?'\n':'')+line
 }
 parts.push(now)
 return parts.length<2?[{label,text}]:parts.map((t,i)=>({label:label+' ('+(i+1)+'/'+parts.length+')',text:t}))
}

// ---------- 서버 연결: 관리자 파일 업로드 받아 글만 돌려준다 ----------
let active=0
export async function upload(req,res,query){
 const name=query?.get?.('name')??''
 let sent=false,mine=false
 const send=(status,body)=>{
  if(sent)return
  sent=true
  try{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(body))}catch{}
 }
 try{
  res.setHeader('Connection','close')
  if(!ACCEPT.includes(extOf(name)))return send(400,{error:'지원하지 않는 파일 형식입니다. PDF, HWPX, HWP 파일만 올릴 수 있습니다.'})
  if(Number(req.headers['content-length'])>MAX_UPLOAD_BYTES)return send(413,{error:'파일이 20MB를 넘습니다.'})
  if(active>=MAX_ACTIVE)return send(503,{error:'다른 파일을 처리하고 있습니다. 잠시 뒤 다시 올려 주세요.'})
  active++
  mine=true
  const chunks=[]
  let total=0
  for await(const chunk of req.iterator({destroyOnReturn:false})){
   total+=chunk.length
   if(total>MAX_UPLOAD_BYTES)return send(413,{error:'파일이 20MB를 넘습니다.'})
   chunks.push(chunk)
  }
  if(sent)return
  const result=await extract(name,Buffer.concat(chunks))
  send(200,result)
 }catch(err){
  send(400,{error:err instanceof ExtractError?err.message:'파일을 읽지 못했습니다. 손상되었거나 지원하지 않는 파일입니다.'})
 }finally{if(mine)active--}
}

if(!isMainThread){
 setImmediate(async()=>{
  try{
   const result=await extractFile(workerData.name,Buffer.from(workerData.data))
   result.pages=result.pages.flatMap(split)
   parentPort.postMessage({ok:true,result})
  }catch(err){
   parentPort.postMessage({ok:false,error:err instanceof ExtractError?err.message:'파일을 처리하지 못했습니다. 손상되었거나 지원하지 않는 파일입니다.'})
  }
 })
}
