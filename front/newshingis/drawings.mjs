import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {join,dirname,basename} from 'node:path'

export function candidates(marks){
 if(!Array.isArray(marks))return []
 return marks.flatMap((m,index)=>{
  const b=m?.box
  if(!Array.isArray(b)||b.length!==4||!b.every(v=>Number.isFinite(v)&&v>=0&&v<=1))return []
  const [x,y,r,bottom]=b
  if(x>=r||y>=bottom)return []
  return [{index:index+1,x:Math.round((x+r)*500),y:Math.round((y+bottom)*500)}]
 })
}
const hash=data=>createHash('sha256').update(data).digest('hex')
export function excluded(marks){
 if(!Array.isArray(marks))return ['표시 목록 없음']
 const valid=new Set(candidates(marks).map(m=>m.index))
 return marks.flatMap((m,i)=>{
  if(valid.has(i+1))return []
  const b=m?.box
  const cause=Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)?
   ['왼쪽','위쪽','오른쪽','아래쪽'].filter((_,j)=>b[j]<0||b[j]>1).join('·'):''
  return [(i+1)+'번 '+(cause?cause+' 경계 밖':'좌표 형식 또는 순서 오류')]
 })
}
export function catalog(file){
 const result=new Map()
 if(!file)return result
 const root=dirname(file),json=readFileSync(file),source=hash(json)
 const pages=JSON.parse(json.toString('utf8').replace(/^\uFEFF/,'')).pages
 const paths=new Map()
 for(const dir of readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory())){
  const folder=join(root,dir.name)
  for(const f of readdirSync(folder,{withFileTypes:true})){
   if(!f.isFile()||!/[.]jpe?g$/i.test(f.name))continue
   paths.set(f.name,paths.has(f.name)?null:join(folder,f.name))
  }
 }
 for(const p of pages){
  if(!Number.isSafeInteger(p.page)||!Array.isArray(p.images))continue
  p.images.forEach((i,index)=>{
   const path=paths.get(i.file)
   if(!path||basename(path)!==i.file)return
   const data=readFileSync(path)
   if(data.length>16e6||data.readUIntBE(0,3)!==0xffd8ff)return
   const digest=hash(data),key=hash([source,p.page,index,digest].join('/'))
   const points=candidates(i.marks)
   const skipped=excluded(i.marks)
   const label=source.slice(0,10)+' · '+p.page+'쪽 그림 '+(index+1)+' · 후보 '+points.length+(skipped.length?' · 수동 검토 '+skipped.join(', '):'')
   result.set(key,{label,points,read(){
    const bytes=readFileSync(path)
    if(hash(bytes)!==digest)throw Error('drawing changed')
    return bytes
   }})
  })
 }
 return result
}
