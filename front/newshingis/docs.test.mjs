// docs.mjs: 합성 PDF·HWPX·HWP 추출, 표·여러 구역·한글, 손상·압축 폭탄·암호·형식 위조, 관리자 업로드와 수동 등록
import assert from 'node:assert/strict'
import {request,createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scryptSync} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {deflateRawSync} from 'node:zlib'
import {
 extract,MAX_UPLOAD_BYTES,MAX_UNZIPPED_BYTES,MAX_ZIP_ENTRIES,MAX_TEXT_LENGTH,EXTRACT_TIMEOUT_MS,ACCEPT
} from './docs.mjs'

assert.equal(MAX_UPLOAD_BYTES,20*1024*1024)
assert.equal(MAX_UNZIPPED_BYTES,50*1024*1024)
assert.equal(MAX_ZIP_ENTRIES,2000)
assert.equal(MAX_TEXT_LENGTH,8000)
assert.equal(EXTRACT_TIMEOUT_MS,10000)
assert.deepEqual(ACCEPT,['.pdf','.hwpx','.hwp'])

// ---------- 합성 PDF 만들기 ----------
function buildPdf(objs){
 let out='%PDF-1.4\n';const offsets=[]
 for(let i=1;i<objs.length;i++){
  offsets[i]=Buffer.byteLength(out,'latin1')
  out+=i+' 0 obj\n'+objs[i]+'\nendobj\n'
 }
 const xref=Buffer.byteLength(out,'latin1')
 out+='xref\n0 '+objs.length+'\n0000000000 65535 f \n'
 for(let i=1;i<objs.length;i++)out+=String(offsets[i]).padStart(10,'0')+' 00000 n \n'
 out+='trailer\n<< /Size '+objs.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
 return Buffer.from(out,'latin1')
}
const pdfEscape=s=>s.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)')
function makePdf(pages,probe){
 const objs=[null]
 objs[1]='<< /Type /Catalog /Pages 2 0 R >>'
 objs[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
 const kids=[]
 pages.forEach((text,i)=>{
  const pageId=4+2*i,contentId=5+2*i
  kids.push(pageId+' 0 R')
  const stream=text?('BT /F1 12 Tf 20 100 Td ('+pdfEscape(text)+') Tj ET'):''
  objs[pageId]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 3 0 R >> >> /Contents '+contentId+' 0 R >>'
  objs[contentId]='<< /Length '+Buffer.byteLength(stream,'latin1')+' >>\nstream\n'+stream+'\nendstream'
 })
 objs[2]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+pages.length+' >>'
 if(probe){
  objs[1]=objs[1].replace(' >>',` /OpenAction << /S /JavaScript /JS (${pdfEscape("app.launchURL('"+probe+"/script')")}) >> >>`)
  objs[4]=objs[4].replace('/Type /Page',`/Type /Page /Annots [6 0 R 7 0 R]`)
  objs[6]=`<< /Type /Annot /Subtype /Link /Rect [10 10 100 30] /A << /S /URI /URI (${probe}/link) >> >>`
  objs[7]='<< /Type /Annot /Subtype /FreeText /Rect [10 45 180 70] /Contents (Check the switch) /DA (/Helvetica 12 Tf 0 g) >>'
 }
 return buildPdf(objs)
}
function makeKoreanPdf(){
 const objs=[null]
 objs[1]='<< /Type /Catalog /Pages 2 0 R >>'
 objs[2]='<< /Type /Pages /Kids [3 0 R] /Count 1 >>'
 objs[3]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'
 objs[4]='<< /Type /Font /Subtype /Type0 /BaseFont /HYSMyeongJo-Medium /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>'
 const content='BT /F1 12 Tf 20 100 Td <00010002> Tj ET'
 objs[5]='<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream'
 objs[6]='<< /Type /Font /Subtype /CIDFontType2 /BaseFont /HYSMyeongJo-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 8 0 R /DW 1000 >>'
 const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfchar\n<0001> <D55C>\nendbfchar\n1 beginbfchar\n<0002> <AE00>\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'
 objs[7]='<< /Length '+cmap.length+' >>\nstream\n'+cmap+'\nendstream'
 objs[8]='<< /Type /FontDescriptor /FontName /HYSMyeongJo-Medium /Flags 4 /FontBBox [0 -200 1000 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 800 /StemV 80 >>'
 return buildPdf(objs)
}

// ---------- 합성 ZIP / HWPX 만들기 ----------
function makeZip(entries){
 const locals=[],central=[];let offset=0
 for(const e of entries){
  const name=Buffer.from(e.name,'utf8')
  const raw=Buffer.isBuffer(e.data)?e.data:Buffer.from(String(e.data),'utf8')
  const method=e.method??8
  const comp=e.compressed??(method===8?deflateRawSync(raw):raw)
  const usize=e.usize??raw.length,csize=e.csize??comp.length
  const flags=(e.flags??0)|0x800
  const local=Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(flags,6);local.writeUInt16LE(method,8)
  local.writeUInt32LE(e.crc??0,14);local.writeUInt32LE(csize,18);local.writeUInt32LE(usize,22)
  local.writeUInt16LE(name.length,26);local.writeUInt16LE(0,28)
  locals.push(local,name,comp)
  const cen=Buffer.alloc(46)
  cen.writeUInt32LE(0x02014b50,0);cen.writeUInt16LE(20,4);cen.writeUInt16LE(20,6);cen.writeUInt16LE(flags,8);cen.writeUInt16LE(method,10)
  cen.writeUInt32LE(e.crc??0,16);cen.writeUInt32LE(csize,20);cen.writeUInt32LE(usize,24)
  cen.writeUInt16LE(name.length,28);cen.writeUInt16LE(0,30);cen.writeUInt16LE(0,32);cen.writeUInt16LE(0,34);cen.writeUInt16LE(0,36)
  cen.writeUInt32LE(0,38);cen.writeUInt32LE(offset,42)
  central.push(cen,name)
  offset+=local.length+name.length+comp.length
 }
 const cd=Buffer.concat(central),eocd=Buffer.alloc(22)
 eocd.writeUInt32LE(0x06054b50,0);eocd.writeUInt16LE(entries.length,8);eocd.writeUInt16LE(entries.length,10)
 eocd.writeUInt32LE(cd.length,12);eocd.writeUInt32LE(offset,16)
 return Buffer.concat([...locals,cd,eocd])
}
const hwpxXml=body=>'<?xml version="1.0" encoding="UTF-8"?>\n<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">'+body+'</hs:sec>'
function makeHwpx(sections,extra=[]){
 return makeZip([
  {name:'mimetype',data:Buffer.from('application/hwp+zip'),method:0},
  ...sections.map((xml,i)=>({name:'Contents/section'+i+'.xml',data:Buffer.from(xml,'utf8')})),
  ...extra
 ])
}
const p=text=>'<hs:p><hp:run><hp:t>'+text+'</hp:t></hp:run></hs:p>'

// ---------- 합성 HWP 5.x(OLE) 만들기 ----------
const NOSTREAM=0xffffffff,ENDOFCHAIN=0xfffffffe,FATSECT=0xfffffffd,FREESECT=0xffffffff
function makeCfb(streams,{sectorSize=512,cutoff=4096}={}){
 const miniSize=64,entriesPerFat=sectorSize/4
 const entries=[{name:'Root Entry',type:5,left:NOSTREAM,right:NOSTREAM,child:NOSTREAM,start:ENDOFCHAIN,size:0}]
 const dirs=new Map([['',entries[0]]])
 const addChild=(parent,idx)=>{
  if(parent.child===NOSTREAM){parent.child=idx;return}
  let cur=entries[parent.child]
  while(cur.right!==NOSTREAM)cur=entries[cur.right]
  cur.right=idx
 }
 const ensureDir=path=>{
  if(dirs.has(path))return dirs.get(path)
  const parent=ensureDir(path.split('/').slice(0,-1).join('/'))
  const e={name:path.split('/').at(-1),type:1,left:NOSTREAM,right:NOSTREAM,child:NOSTREAM,start:0,size:0}
  const idx=entries.length;entries.push(e);dirs.set(path,e);addChild(parent,idx)
  return e
 }
 for(const s of streams){
  const parts=s.path.split('/'),name=parts.pop()
  const parent=ensureDir(parts.join('/'))
  const e={name,type:2,left:NOSTREAM,right:NOSTREAM,child:NOSTREAM,start:ENDOFCHAIN,size:s.data.length,data:s.data}
  const idx=entries.length;entries.push(e);addChild(parent,idx)
 }
 const miniFAT=[],miniChunks=[]
 for(const e of entries.filter(e=>e.type===2)){
  if(!e.data.length){e.start=ENDOFCHAIN;continue}
  if(e.data.length<cutoff){
   e.mini=true;e.start=miniFAT.length
   const n=Math.ceil(e.data.length/miniSize)
   for(let k=0;k<n;k++){
    miniFAT.push(k<n-1?e.start+k+1:ENDOFCHAIN)
    const chunk=Buffer.alloc(miniSize)
    e.data.copy(chunk,0,Math.min(e.data.length,k*miniSize),(k+1)*miniSize)
    miniChunks.push(chunk)
   }
  }
 }
 const miniStreamData=Buffer.concat(miniChunks)
 const dataBuffers=[],nextIdx=[]
 const allocBuf=buf=>{
  const start=dataBuffers.length,n=Math.ceil(buf.length/sectorSize)
  for(let k=0;k<n;k++){
   const sec=Buffer.alloc(sectorSize)
   buf.copy(sec,0,k*sectorSize,Math.min(buf.length,(k+1)*sectorSize))
   dataBuffers.push(sec);nextIdx.push(k<n-1?start+k+1:ENDOFCHAIN)
  }
  return start
 }
 for(const e of entries.filter(e=>e.type===2&&!e.mini&&e.data.length))e._dataIdx=allocBuf(e.data)
 const root=entries[0]
 let rootMiniIdx=-1
 if(miniStreamData.length){rootMiniIdx=allocBuf(miniStreamData);root.size=miniStreamData.length}
 let miniFatIdx=-1
 if(miniFAT.length){const b=Buffer.alloc(miniFAT.length*4);miniFAT.forEach((v,i)=>b.writeUInt32LE(v>>>0,i*4));miniFatIdx=allocBuf(b)}
 const dirSectorCount=Math.ceil(entries.length*128/sectorSize),dirStartIdx=dataBuffers.length
 for(let k=0;k<dirSectorCount;k++){dataBuffers.push(null);nextIdx.push(k<dirSectorCount-1?dirStartIdx+k+1:ENDOFCHAIN)}
 let F=1
 while(dataBuffers.length+F>F*entriesPerFat)F++
 const fat=Array(F*entriesPerFat).fill(FREESECT)
 for(let i=0;i<F;i++)fat[i]=FATSECT
 for(let d=0;d<dataBuffers.length;d++)fat[F+d]=nextIdx[d]===ENDOFCHAIN?ENDOFCHAIN:F+nextIdx[d]
 for(const e of entries.filter(e=>e.type===2)){
  if(!e.data.length){e.start=ENDOFCHAIN;continue}
  if(e.mini)e.start=miniFATStart(e)
  else e.start=F+e._dataIdx
 }
 function miniFATStart(e){return e.start}
 root.start=rootMiniIdx>=0?F+rootMiniIdx:ENDOFCHAIN
 const firstMiniFat=miniFatIdx>=0?F+miniFatIdx:ENDOFCHAIN,numMiniFat=miniFAT.length?Math.ceil(miniFAT.length*4/sectorSize):0
 const firstDir=F+dirStartIdx
 const dirBuf=Buffer.alloc(dirSectorCount*sectorSize)
 entries.forEach((e,i)=>{
  const b=dirBuf.subarray(i*128,(i+1)*128)
  const nm=Buffer.from(e.name+'\0','utf16le')
  nm.copy(b,0)
  b.writeUInt16LE(nm.length,64);b.writeUInt8(e.type,66);b.writeUInt8(1,67)
  b.writeUInt32LE(e.left,68);b.writeUInt32LE(e.right,72);b.writeUInt32LE(e.child,76)
  b.writeUInt32LE(e.start>>>0,116);b.writeUInt32LE(e.size>>>0,120);b.writeUInt32LE(0,124)
 })
 for(let k=0;k<dirSectorCount;k++)dataBuffers[dirStartIdx+k]=Buffer.from(dirBuf.subarray(k*sectorSize,(k+1)*sectorSize))
 const fatBuf=Buffer.alloc(F*sectorSize)
 for(let i=0;i<fat.length;i++)fatBuf.writeUInt32LE(fat[i]>>>0,i*4)
 const head=Buffer.alloc(sectorSize)
 Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]).copy(head,0)
 head.writeUInt16LE(0x3e,24);head.writeUInt16LE(3,26);head.writeUInt16LE(0xfffe,28)
 head.writeUInt16LE(9,30);head.writeUInt16LE(6,32)
 head.writeUInt32LE(0,40);head.writeUInt32LE(F,44);head.writeUInt32LE(firstDir,48)
 head.writeUInt32LE(cutoff,56);head.writeUInt32LE(firstMiniFat,60);head.writeUInt32LE(numMiniFat,64)
 head.writeUInt32LE(ENDOFCHAIN,68);head.writeUInt32LE(0,72)
 for(let i=0;i<109;i++)head.writeUInt32LE(i<F?i:FREESECT,76+i*4)
 const fatSectors=[]
 for(let i=0;i<F;i++)fatSectors.push(fatBuf.subarray(i*sectorSize,(i+1)*sectorSize))
 return Buffer.concat([head,...fatSectors,...dataBuffers])
}
function hwpRec(tag,level,payload){
 const size=payload.length
 let head
 if(size<0xfff){
  head=Buffer.alloc(4);head.writeUInt32LE(((tag&0x3ff)|((level&0x3ff)<<10)|((size&0xfff)<<20))>>>0,0)
 }else{
  head=Buffer.alloc(8);head.writeUInt32LE(((tag&0x3ff)|((level&0x3ff)<<10)|(0xfff<<20))>>>0,0);head.writeUInt32LE(size,4)
 }
 return Buffer.concat([head,payload])
}
// 실제 문서와 같은 번호를 쓴다: 문단 머리 66, 글 67. 탭은 글자 여덟 개 자리의 조판 부호다
function hwpPara(text,level){
 const units=[...text].flatMap(ch=>ch==='\t'?[9,0x4141,0x4242,0,0,0,0,9]:ch==='\v'?[11,0x6c62,0x7462,0,0,0,0,11]:[ch.charCodeAt(0)])
 const payload=Buffer.alloc((units.length+1)*2)
 units.forEach((u,i)=>payload.writeUInt16LE(u,i*2))
 payload.writeUInt16LE(0x000d,units.length*2)
 return [hwpRec(0x42,level,Buffer.alloc(22)),hwpRec(0x43,level+1,payload)]
}
function hwpTable(rows,level){
 const cells=rows.flatMap((r,y)=>r.flatMap((text,x)=>{
  const head=Buffer.alloc(34)
  head.writeUInt16LE(1,0);head.writeUInt16LE(x,8);head.writeUInt16LE(y,10)
  return [hwpRec(0x48,level+1,head),...[text].flat().flatMap(t=>hwpPara(t,level+1))]
 }))
 return [hwpRec(0x47,level,Buffer.from(' lbt')),hwpRec(0x4d,level+1,Buffer.alloc(22)),...cells]
}
function hwpSection(paras,compressed){
 const recs=[]
 for(const text of paras){
  recs.push(...hwpPara(text,0))
 }
 const data=Buffer.concat(recs)
 return compressed?deflateRawSync(data):data
}
function makeHwp(sections,{flags=1}={}){
 const compressed=Boolean(flags&1)
 const header=Buffer.alloc(256)
 Buffer.from('HWP Document File','latin1').copy(header,0)
 header.writeUInt32LE(0x05000000,32)
 header.writeUInt32LE(flags,36)
 return makeCfb([
  {path:'FileHeader',data:header},
  ...sections.map((paras,i)=>({path:'BodyText/Section'+i,data:Buffer.isBuffer(paras)?paras:hwpSection(paras,compressed)}))
 ])
}

// ---------- PDF 추출 ----------
{
 const pdf=makePdf(['Page one text','Page two text'])
 const {pages,warnings}=await extract('manual.pdf',pdf)
 assert.equal(pages.length,2)
 assert.equal(pages[0].label,'1쪽')
 assert.match(pages[0].text,/Page one text/)
 assert.equal(pages[1].label,'2쪽')
 assert.match(pages[1].text,/Page two text/)
 assert.deepEqual(warnings,[])

 // 한 낱말이 두 조각으로 나뉘어 있어도 빈칸을 끼워 넣지 않는다
 const broken=Buffer.from(makePdf(['Tighten']).toString('latin1').replace('(Tighten) Tj','(Tig) Tj (hten) Tj'),'latin1')
 assert.equal((await extract('split.pdf',broken)).pages[0].text,'Tighten')
 const korean=await extract('korean.pdf',makeKoreanPdf())
 assert.match(korean.pages[0].text,/한글/)

 const partial=await extract('mixed.pdf',makePdf(['Text page',null]))
 assert.equal(partial.pages.length,2)
 assert.deepEqual(partial.warnings,['2쪽에서 글자를 찾지 못했습니다.'])

 await assert.rejects(()=>extract('scan.pdf',makePdf([null])),/글자를 읽을 수 없습니다.*스캔/)
 await assert.rejects(()=>extract('broken.pdf',Buffer.from('%PDF-1.4\nnot really a pdf')),/손상|읽을 수 없/)
 await assert.rejects(()=>extract('fake.pdf',makeZip([{name:'a.txt',data:'hello'}])),/형식/)
}

// ---------- HWPX 추출 ----------
{
 let hits=0
 const probe=createServer((req,res)=>{hits++;res.end()})
 probe.listen(0,'127.0.0.1')
 await once(probe,'listening')
 try{
  const file=makePdf(['Manual'], 'http://127.0.0.1:'+probe.address().port)
  const result=await extract('actions.pdf',file)
  assert.equal(hits,0)
  assert.equal(result.pages[0].text,'Manual')
  assert.match(result.warnings.join(' '),/주석/)
 }finally{probe.close()}
 const gap=makeHwpx([hwpxXml(p('첫 구역'))],[{name:'Contents/section2.xml',data:hwpxXml(p('셋째 구역'))}])
 assert.match((await extract('gap.hwpx',gap)).warnings.join(' '),/누락/)
}
{
 const body='<hs:p><hp:run><hp:t>첫 문단입니다.</hp:t></hp:run></hs:p>'+
  '<hs:tbl>'+
  '<hs:tr><hs:tc><hp:p><hp:run><hp:t>셀 A1</hp:t></hp:run></hp:p></hs:tc><hs:tc><hp:p><hp:run><hp:t>셀 B1</hp:t></hp:run></hp:p></hs:tc></hs:tr>'+
  '<hs:tr><hs:tc><hp:p><hp:run><hp:t>셀 A2</hp:t></hp:run></hp:p></hs:tc><hs:tc><hp:p><hp:run><hp:t>셀 B2</hp:t></hp:run></hp:p></hs:tc></hs:tr>'+
  '</hs:tbl>'+
  '<hs:p><hp:run><hp:t>표 뒤 &amp; 마지막</hp:t></hp:run></hs:p>'
 const hwpx=makeHwpx([hwpxXml(body),hwpxXml(p('둘째 구역 글.'))])
 const {pages,warnings}=await extract('guide.hwpx',hwpx)
 assert.equal(pages.length,2)
 assert.equal(pages[0].label,'구역 1')
 assert.equal(pages[1].label,'구역 2')
 assert.deepEqual(pages[0].text.split('\n'),['첫 문단입니다.','셀 A1\t셀 B1','셀 A2\t셀 B2','표 뒤 & 마지막'])
 assert.equal(pages[1].text,'둘째 구역 글.')
 assert.deepEqual(warnings,[])

 // 글 가운데의 줄바꿈·탭·빈칸 부호, 문단 속 표의 순서, 겹친 표, 그림 경고
 const inner='<hp:tbl><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>안쪽</hp:t></hp:run></hp:p></hp:subList></hp:tc></hp:tr></hp:tbl>'
 const mixed=await extract('mixed.hwpx',makeHwpx([hwpxXml('<hp:p><hp:run><hp:t>한 줄<hp:lineBreak/>두<hp:tab width="4"/>줄<hp:fwSpace/>끝</hp:t></hp:run></hp:p>'+
  '<hp:p><hp:run><hp:t>표 앞</hp:t><hp:tbl><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>바깥</hp:t>'+inner+'</hp:run></hp:p></hp:subList></hp:tc><hp:tc><hp:subList>'+p('옆 칸')+'</hp:subList></hp:tc></hp:tr></hp:tbl><hp:t>표 뒤</hp:t><hp:pic></hp:pic></hp:run></hp:p>')]))
 assert.deepEqual(mixed.pages[0].text.split('\n'),['한 줄','두\t줄 끝','표 앞','바깥 안쪽\t옆 칸','표 뒤'])
 assert.match(mixed.warnings.join(),/그림·수식이 1개/)

 // 빈 구역은 경고
 const empty=await extract('empty.hwpx',makeHwpx([hwpxXml(p('글 있음')),hwpxXml('')]))
 assert.deepEqual(empty.warnings,['구역 2에서 글을 찾지 못했습니다.'])

 // 형식 위조·암호 ZIP·손상·압축 폭탄·항목 수 제한
 await assert.rejects(()=>extract('wrong.hwpx',makeZip([{name:'mimetype',data:'application/zip',method:0},{name:'Contents/section0.xml',data:hwpxXml(p('x'))}])),/형식/)
 await assert.rejects(()=>extract('nosection.hwpx',makeZip([{name:'mimetype',data:'application/hwp+zip',method:0}])),/구역/)
 await assert.rejects(()=>extract('enc.hwpx',makeHwpx([hwpxXml(p('x'))],[{name:'secret.txt',data:'abc',flags:1}])) ,/암호/)
 await assert.rejects(()=>extract('broken.hwpx',hwpx.subarray(0,hwpx.length-30)),/손상/)
 const badXml='<?xml version="1.0"?><hs:sec xmlns:hs="x"><hs:p><hp:t>열림</hs:p></hs:sec>'
 await assert.rejects(()=>extract('badxml.hwpx',makeHwpx([badXml])),/손상/)
 const declaredBomb=makeHwpx([hwpxXml(p('ok'))],[{name:'big.bin',data:Buffer.alloc(16),usize:60*1024*1024}])
 await assert.rejects(()=>extract('declared.hwpx',declaredBomb),/50MB/)
 const bigRaw=deflateRawSync(Buffer.alloc(55*1024*1024))
 const actualBomb=makeHwpx([hwpxXml(p('ok'))],[{name:'bomb.bin',data:Buffer.alloc(0),compressed:bigRaw,method:8,usize:1000}])
 await assert.rejects(()=>extract('bomb.hwpx',actualBomb),/50MB/)
 const many=Array.from({length:MAX_ZIP_ENTRIES+1},(_,i)=>({name:'f'+i+'.txt',data:'x'}))
 await assert.rejects(()=>extract('many.hwpx',makeZip(many)),/2000/)
}

// ---------- HWP 5.x 추출 ----------
{
 const compressed=makeHwp([['첫 문단입니다.','둘째 문단입니다.'],['둘째 구역 글.']],{flags:1})
 const skipped=Buffer.from(compressed)
 skipped.set(Buffer.from('Section2','utf16le'),skipped.indexOf(Buffer.from('Section1','utf16le')))
 assert.match((await extract('gap.hwp',skipped)).warnings.join(' '),/누락/)
 const {pages,warnings}=await extract('old.hwp',compressed)
 assert.equal(pages.length,2)
 assert.equal(pages[0].label,'구역 1')
 assert.equal(pages[0].text,'첫 문단입니다.\n둘째 문단입니다.')
 assert.equal(pages[1].text,'둘째 구역 글.')
 assert.deepEqual(warnings,[])

 // 탭 부호의 나머지 자리가 글자로 새지 않고, 표는 앞뒤 문단 사이에서 행마다 한 줄이 된다
 const rows=Buffer.concat([...hwpPara('앞\t문단',0),...hwpPara('표 앞\v',0),...hwpTable([['부품','수량'],[['긴','볼트'],'3개']],1),...hwpPara('뒤 문단',0),hwpRec(0x47,1,Buffer.from(' osg')),hwpRec(0x55,2,Buffer.alloc(8))])
 const table=await extract('table.hwp',makeHwp([rows],{flags:0}))
 assert.deepEqual(table.pages[0].text.split('\n'),['앞\t문단','표 앞','부품\t수량','긴 볼트\t3개','뒤 문단'])
 assert.match(table.warnings.join(),/구역 1에 그림·수식이 1개/)
 // 여러 항목이 같은 큰 내용을 가리켜도 합계로 막는다
 const shared=makeCfb([{path:'FileHeader',data:(()=>{const h=Buffer.alloc(256);h.write('HWP Document File');return h})()},...Array.from({length:12},(_,i)=>({path:'BodyText/Section'+i,data:i?Buffer.alloc(4096):Buffer.alloc(6*1024*1024)}))])
 let first=-1
 for(let at=shared.indexOf(Buffer.from('Section0','utf16le'));at>=0;at=shared.indexOf(Buffer.from('Section','utf16le'),at+2)){
  if(first<0)first=at
  else{shared.writeUInt32LE(shared.readUInt32LE(first+116),at+116);shared.writeUInt32LE(6*1024*1024,at+120)}
 }
 await assert.rejects(()=>extract('shared.hwp',shared),/50MB/)
 // 등록 한도를 넘는 구역은 줄 경계에서 나누고 한 글자도 잃지 않는다
 const rowsOf=Array.from({length:900},(_,i)=>i+'번째 줄에 적힌 설명입니다.')
 const parts=(await extract('long.hwp',makeHwp([rowsOf]))).pages
 assert.ok(parts.length>1&&parts.every(p=>p.text.length<=MAX_TEXT_LENGTH))
 assert.equal(parts[0].label,'구역 1 (1/'+parts.length+')')
 assert.equal(parts.map(p=>p.text).join('\n'),rowsOf.join('\n'))

 // 비압축 + 큰 구역(일반 섹터) 확인
 const long='나'.repeat(5000)
 const plain=makeHwp([[long]],{flags:0})
 const big=await extract('plain.hwp',plain)
 assert.equal(big.pages[0].text,long)

 // 암호·배포용 거절
 await assert.rejects(()=>extract('pw.hwp',makeHwp([['비밀']],{flags:3})),/암호/)
 await assert.rejects(()=>extract('dist.hwp',makeHwp([['배포']],{flags:5})),/배포용/)

 // 손상·형식 위조·끝나지 않는 FAT 사슬
 await assert.rejects(()=>extract('cut.hwp',compressed.subarray(0,700)),/손상|형식/)
 await assert.rejects(()=>extract('fake.hwp',makePdf(['hello'])),/형식/)
 await assert.rejects(()=>extract('fake2.hwp',makeZip([{name:'a',data:'b'}])),/형식/)
 const loop=Buffer.from(compressed)
 const fatSector=loop.readUInt32LE(76),numFat=loop.readUInt32LE(44)
 loop.writeUInt32LE(numFat,(fatSector+1)*512+numFat*4)
 await assert.rejects(()=>extract('loop.hwp',loop),/손상|형식/)
 // 본문 구역이 없는 OLE
 const header=Buffer.alloc(256)
 Buffer.from('HWP Document File','latin1').copy(header,0)
 await assert.rejects(()=>extract('empty.hwp',makeCfb([{path:'FileHeader',data:header}])),/구역/)
}

// ---------- 공통 제한 ----------
await assert.rejects(()=>extract('manual.txt',Buffer.from('hello')),/지원하지 않는/)
await assert.rejects(()=>extract('manual.exe',Buffer.from('hello')),/지원하지 않는/)
await assert.rejects(()=>extract('empty.pdf',Buffer.alloc(0)),/빈 파일/)
await assert.rejects(()=>extract('large.pdf',Buffer.alloc(MAX_UPLOAD_BYTES+1)),/20MB/)

// ---------- 서버 연결: 관리자만, 자동 등록 없음, 확인 후 등록, 글자 수 제한 ----------
const pw='example-passphrase'
const port='3290',origin='http://127.0.0.1:'+port
const dir=mkdtempSync(join(tmpdir(),'oq-docs-')),file=join(dir,'t.db')
async function serve(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:port,DB:file,SETUP_KEY:'test',LOCAL_MODEL:'',DRAWING_JSON:''},stdio:['ignore','pipe','inherit','ipc']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup')})])
 return async()=>{const gone=once(child,'exit');child.kill();await gone}
}
let stop=await serve()
await stop()
{
 const db=new DatabaseSync(file)
 for(const [id,org,dept] of [['boss','A',''],['kim','A','교육'],['other','B','']])db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1)').run(id,org,'회사',dept,'salt',scryptSync(pw,'salt',64))
 db.close()
}
stop=await serve()
try{
 const login=async id=>{
  const r=await fetch(origin+'/login',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({id,pw})})
  assert.equal(r.status,303)
  const cookie=r.headers.get('set-cookie').split(';')[0]
  return {
   cookie,
   req:async(to='',data={},expected=to?303:200)=>{
    const r=await fetch(origin+'/'+to,{headers:{origin,cookie},redirect:'manual',...(to?{method:'POST',body:new URLSearchParams(data)}:{})})
    assert.equal(r.status,expected,to+' '+r.status)
    return r.text()
   },
   upload:async(name,body,headers={})=>fetch(origin+'/doc/extract?name='+encodeURIComponent(name),{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream',...headers},body})
  }
 }
 const [boss,kim]=await Promise.all(['boss','kim'].map(login))
 const pdf=makePdf(['Manual first paragraph.','Manual second paragraph.'])
 const counts=()=>{const db=new DatabaseSync(file);try{return {docs:db.prepare('SELECT count(*) AS n FROM docs').get().n,lessons:db.prepare('SELECT count(*) AS n FROM lessons').get().n}}finally{db.close()}}

 // 권한: 미로그인·학습자 거절
 assert.equal((await fetch(origin+'/doc/extract?name=a.pdf',{method:'POST',headers:{origin,'content-type':'application/octet-stream'},body:pdf})).status,400)
 assert.equal((await kim.upload('manual.pdf',pdf)).status,400)
 // 관리자 추출 성공, 원본은 저장하지 않고 자동 등록하지 않는다
 const up=await boss.upload('manual.pdf',pdf)
 assert.equal(up.status,200)
 assert.match(up.headers.get('content-type'),/application\/json/)
 const got=await up.json()
 assert.equal(got.pages.length,2)
 assert.match(got.pages[0].text,/Manual first paragraph/)
 assert.deepEqual(got.warnings,[])
 assert.deepEqual(counts(),{docs:0,lessons:0})
 // 형식 위조 거절
 const spoof=await boss.upload('manual.pdf',makeZip([{name:'a.txt',data:'x'}]))
 assert.equal(spoof.status,400)
 assert.match((await spoof.json()).error,/형식/)
 // 20MB 제한: 크기를 밝힌 요청은 본문 없이 바로 413
 const status=await new Promise((resolve,reject)=>{
  const r=request(origin+'/doc/extract?name=big.pdf',{method:'POST',headers:{origin,cookie:boss.cookie,'content-type':'application/octet-stream','content-length':MAX_UPLOAD_BYTES+1}},res=>{clearTimeout(timer);resolve(res.statusCode);r.destroy()})
  const timer=setTimeout(()=>{r.destroy();reject(Error('본문을 계속 기다림'))},5000)
  r.on('error',()=>{})
  r.flushHeaders()
 })
 assert.equal(status,413)

 // 동시에 올리면 두 개까지만 받고, 끝난 뒤에는 다시 받는다
 {
  const open=Array.from({length:2},()=>{
   const r=request(origin+'/doc/extract?name=slow.pdf',{method:'POST',headers:{origin,cookie:boss.cookie,'content-type':'application/octet-stream','content-length':pdf.length}})
   r.on('error',()=>{})
   r.write(pdf.subarray(0,10))
   return r
  })
  await new Promise(done=>setTimeout(done,200))
  const busy=await boss.upload('manual.pdf',pdf)
  assert.equal(busy.status,503)
  assert.match((await busy.json()).error,/잠시 뒤/)
  open[0].destroy()
  const answer=once(open[1],'response')
  open[1].end(pdf.subarray(10))
  const [r]=await answer
  assert.equal(r.statusCode,200)
  r.resume()
  await new Promise(done=>setTimeout(done,200))
  assert.equal((await boss.upload('manual.pdf',pdf)).status,200)
 }
 // 크기를 밝히지 않아도 20MB에서 멈춘다
 {
  const code=await new Promise((resolve,reject)=>{
   const r=request(origin+'/doc/extract?name=big.pdf',{method:'POST',headers:{origin,cookie:boss.cookie,'content-type':'application/octet-stream'}},res=>{resolve(res.statusCode);r.destroy()})
   const block=Buffer.alloc(1024*1024);let sent=0
   const push=()=>{while(!r.destroyed&&sent<60)if(sent++,!r.write(block))return r.once('drain',push)}
   r.on('error',()=>{});push()
   setTimeout(()=>reject(Error('멈추지 않음')),8000).unref()
  })
  assert.equal(code,413)
 }

 // 확인 후 지식 문서로 등록: 편집 가능한 본문을 그대로 보내야 등록된다
 const text=got.pages[0].text
 await boss.req('doc/new',{dept:'교육',title:'PDF 매뉴얼',source:text})
 assert.deepEqual(counts(),{docs:1,lessons:0})
 {
  const db=new DatabaseSync(file)
  const row=db.prepare('SELECT title,source FROM docs').get()
  assert.equal(row.title,'PDF 매뉴얼')
  assert.equal(row.source,text)
  db.close()
 }
 // 글자 수 제한을 넘으면 자르지 않고 거절한다
 await boss.req('doc/new',{dept:'교육',title:'긴 문서',source:'가'.repeat(MAX_TEXT_LENGTH+1)},400)
 await boss.req('new',{dept:'교육',title:'긴 과정',source:'가'.repeat(MAX_TEXT_LENGTH+1),passmark:'80'},400)
 assert.deepEqual(counts(),{docs:1,lessons:0})
 // 같은 추출 글로 과정 등록 가능
 await boss.req('new',{dept:'교육',title:'PDF 과정',source:text,passmark:'80'})
 assert.deepEqual(counts(),{docs:1,lessons:1})
 {
  const db=new DatabaseSync(file)
  const row=db.prepare('SELECT title,source FROM lessons').get()
  assert.equal(row.title,'PDF 과정')
  assert.equal(row.source,text)
  db.close()
 }
 const other=await login('other')
 assert.doesNotMatch(await other.req(),/PDF 과정|PDF 매뉴얼|Manual first paragraph/)
 const db=new DatabaseSync(file)
 db.exec("UPDATE lessons SET state='배포',items='[]'; INSERT INTO exams SELECT 'kim',n,'submit' FROM lessons")
 db.close()
 assert.equal((await kim.upload('exam.pdf',pdf)).status,400)
}finally{
 await stop()
 rmSync(dir,{recursive:true,force:true})
}
console.log('docs tests ok')
