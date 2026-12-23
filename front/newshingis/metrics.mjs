import {passed} from './grades.mjs'
export const week=7*86400000
export function threshold(value){
 const n=Number(value)
 return Number.isSafeInteger(n)&&n>=5?n:5
}
export function summary(rows,minimum,total=3){
 const limit=threshold(minimum)
 const paired=rows.filter(r=>r.pre!=null&&r.post!=null)
 const delayed=paired.filter(r=>r.later!=null)
 function average(group,key){return (group.reduce((sum,row)=>sum+row[key],0)*100/(total*group.length)).toFixed(1)+'%'}
 const hidden='비공개 · '+limit+'명 미만'
 return '<h3>학습 비교 · 동일 문항</h3><p>사전 → 직후 · '+(paired.length<limit?hidden:
  paired.length+'명 · '+average(paired,'pre')+' → '+average(paired,'post'))+
  '</p><p>사전 → 직후 → 7일 이후 · '+(delayed.length<limit?hidden:
  delayed.length+'명 · '+average(delayed,'pre')+' → '+average(delayed,'post')+' → '+average(delayed,'later'))+'</p>'
}
const share=(k,n)=>k+'/'+n+'건 ('+(n?k*100/n:0).toFixed(1)+'%)'
// 이수 요약. 최소 인원 미만인 부서는 숨기고, 전체에서 빼서 숨긴 부서를 알아낼 수 있으면 전체도 숨긴다
export function overview(staff,lessons,scores,minimum,e=x=>x){
 const limit=threshold(minimum),live=lessons.filter(l=>l.state==='배포'),active=staff.filter(v=>v.active)
 const groups=[...new Set(active.map(v=>v.dept))].sort().map(dept=>{
  const people=active.filter(v=>v.dept===dept),ids=new Set(people.map(v=>v.id)),courses=live.filter(l=>l.dept===dept)
  const taken=courses.flatMap(l=>[...Map.groupBy(scores.filter(s=>s.n===l.n&&ids.has(s.id)),s=>s.id).values()].map(tries=>tries.some(s=>passed(s.score,l.passmark,JSON.parse(l.items).length))))
  return {dept,size:people.length,target:people.length*courses.length,taken:taken.length,done:taken.filter(Boolean).length}
 })
 const sum=k=>groups.reduce((n,g)=>n+g[k],0),hidden=groups.filter(g=>g.size<limit).reduce((n,g)=>n+g.size,0)
 const row=(name,g,show)=>'<p>'+name+' · '+(show?g.size+'명 · 이수 '+share(g.done,g.target)+' · 미이수 '+(g.taken-g.done)+' · 미응시 '+(g.target-g.taken):'비공개 · '+limit+'명 미만'+(g.size>=limit?' 부서가 드러날 수 있음':''))+'</p>'
 return '<section><h2>교육 이수 현황</h2><small>배포 중인 과정 × 재직 인원 기준입니다.</small>'+row('전체',{size:sum('size'),target:sum('target'),taken:sum('taken'),done:sum('done')},sum('size')>=limit&&(!hidden||hidden>=limit))+groups.map(g=>row(e(g.dept),g,g.size>=limit)).join('')+'</section>'
}
// marks는 응시자마다 문항별 정오를 1과 0으로 적은 문자열이다
export function misses(count,marks,minimum){
 const limit=threshold(minimum)
 if(marks.length<limit)return '<h3>문항별 오답률</h3><p>비공개 · '+limit+'명 미만</p>'
 return '<h3>문항별 오답률</h3>'+Array.from({length:count},(_,i)=>{
  const wrong=marks.filter(m=>m[i]==='0').length
  return '<p>'+(i+1)+'번 오답 '+wrong+'/'+marks.length+' ('+(wrong*100/marks.length).toFixed(1)+'%)</p>'
 }).join('')
}
