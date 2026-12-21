// 경험치 단계 계산, 배지 6종 지급(중복 방지), 가상 오피스 캐릭터 꾸미기(단계별 해금)

export const xpForLevel=level=>level>1?50*level*(level-1):0

export function levelFromXp(rawXp){
 const xp=Number.isFinite(Number(rawXp))?Math.max(0,Math.floor(Number(rawXp))):0
 let level=1
 while(xp>=xpForLevel(level+1))level++
 const floor=xpForLevel(level),next=xpForLevel(level+1)
 const into=xp-floor,span=next-floor,remaining=next-xp
 const percent=Math.round(into*1000/span)/10
 return {level,xp,floor,next,into,span,remaining,percent}
}

export const BADGES=[
 {id:'first_lesson',name:'첫 교육 이수',desc:'교육 과정 1개를 이수했습니다.'},
 {id:'three_lessons',name:'교육 3개 이수',desc:'교육 과정 3개를 이수했습니다.'},
 {id:'first_post',name:'첫 게시글',desc:'부서 게시판에 첫 글을 남겼습니다.'},
 {id:'first_game_hit',name:'상황 게임 첫 정답',desc:'상황 도전에서 처음으로 정답을 맞혔습니다.'},
 {id:'level_5',name:'5단계 도달',desc:'경험치 5단계(1000 XP)에 도달했습니다.'},
 {id:'first_drill',name:'실습 첫 완료',desc:'작업점 실습을 처음으로 완료했습니다. (배지 전용)'},
]

export const AVATAR_COLORS={
 blue:{id:'blue',label:'기본 파랑',level:1},
 teal:{id:'teal',label:'청록',level:2},
 coral:{id:'coral',label:'코랄',level:2},
}

export const AVATAR_PROPS=[
 {id:'hat',label:'모자',level:3},
 {id:'glasses',label:'안경',level:4},
 {id:'cape',label:'망토',level:5},
]

export function growth({db,run,all,e,form,requireOk:check,cleared,tries,scenarios,arcade}){
 db.exec(`
  CREATE TABLE IF NOT EXISTS badges(
   id TEXT,
   badge TEXT,
   earned INTEGER,
   PRIMARY KEY(id,badge)
  );
  CREATE TABLE IF NOT EXISTS avatars(
   id TEXT PRIMARY KEY,
   color TEXT NOT NULL DEFAULT 'blue',
   hat INTEGER NOT NULL DEFAULT 0,
   glasses INTEGER NOT NULL DEFAULT 0,
   cape INTEGER NOT NULL DEFAULT 0,
   share INTEGER NOT NULL DEFAULT 0
  );
 `)

 function records(u){
  const plays=all('SELECT stage,choice FROM plays WHERE id=? ORDER BY stage',u.id)
  const scenarioHits=plays.filter(p=>scenarios[p.stage]?.correct===p.choice).length
  const completed=all('SELECT * FROM lessons WHERE org=? AND n IN (SELECT n FROM scores WHERE id=?)',u.org,u.id)
   .filter(l=>cleared(tries(l.n,u.id),l)).length
  const gameXp=arcade.xp(u)
  const xp=completed*30+scenarioHits*10+gameXp
  return {completed,scenarioHits,gameXp,xp}
 }

 function status(u){
  const rec=records(u)
  return {...rec,...levelFromXp(rec.xp)}
 }

 // 저장된 기록에서 배지를 계산하고 PRIMARY KEY(id, badge) + INSERT OR IGNORE로 중복 지급을 막는다
 function badges(u){
  const s=status(u)
  const hasPost=all('SELECT 1 FROM posts WHERE org=? AND dept=? AND author=? LIMIT 1',u.org,u.dept,u.id).length>0
  const hasGameHit=s.scenarioHits>0||s.gameXp>0
  const hasDrill=all('SELECT id,points FROM drills WHERE org=?',u.org).some(d=>{
   const pts=JSON.parse(d.points)
   if(!pts.length)return false
   const done=all('SELECT coalesce(sum(hit),0) AS total FROM drill_events WHERE drill=? AND student=?',d.id,u.id)[0].total
   return done>=pts.length
  })
  const qualifying={
   first_lesson:s.completed>=1,
   three_lessons:s.completed>=3,
   first_post:hasPost,
   first_game_hit:hasGameHit,
   level_5:s.level>=5,
   first_drill:hasDrill,
  }
  const now=Date.now()
  for(const b of BADGES){
   if(qualifying[b.id])run('INSERT OR IGNORE INTO badges(id,badge,earned) VALUES(?,?,?)',u.id,b.id,now)
  }
  const owned=new Set(all('SELECT badge FROM badges WHERE id=?',u.id).map(r=>r.badge))
  return BADGES.map(b=>({...b,earned:owned.has(b.id)}))
 }

 function avatar(u){
  const {level}=status(u)
  const row=all('SELECT color,hat,glasses,cape FROM avatars WHERE id=?',u.id)[0]
  const color=row?.color&&Object.hasOwn(AVATAR_COLORS,row.color)&&level>=AVATAR_COLORS[row.color].level?row.color:'blue'
  return {
   color,
   hat:Boolean(row?.hat&&level>=3),
   glasses:Boolean(row?.glasses&&level>=4),
   cape:Boolean(row?.cape&&level>=5),
  }
 }

 const sharing=u=>all('SELECT 1 FROM avatars WHERE id=? AND share=1',u.id).length>0
 // 본인이 켠 경우에만 동료에게 보낼 옷차림. 단계와 경험치는 넣지 않는다
 const shown=u=>sharing(u)?avatar(u):undefined

 function display(u){
  if(!u?.dept)return ''
  const s=status(u)
  const list=badges(u)
  const earnedCount=list.filter(b=>b.earned).length
  const cur=avatar(u)
  const colorFields=Object.values(AVATAR_COLORS).map(c=>{
   const unlocked=s.level>=c.level
   const lock=unlocked?'':` (${c.level}단계 해금)`
   return `<label><input type="radio" name="color" value="${c.id}"${cur.color===c.id?' checked':''}${unlocked?'':' disabled'}>${e(c.label+lock)}</label>`
  }).join('')
  const propFields=AVATAR_PROPS.map(p=>{
   const unlocked=s.level>=p.level
   const lock=unlocked?'':` (${p.level}단계 해금)`
   return `<label><input type="checkbox" name="${p.id}" value="on"${cur[p.id]?' checked':''}${unlocked?'':' disabled'}>${e(p.label+lock)}</label>`
  }).join('')
  const badgeItems=list.map(b=>`<li data-earned="${b.earned?'1':'0'}"><strong>${e(b.name)}</strong><span>${b.earned?'획득':'미획득'}</span><small>${e(b.desc)}</small></li>`).join('')
  return `<section class="growth"><h2>내 경험치 ${s.xp} XP</h2>`+
   `<small>교육 이수 +30 · 상황 정답 +10 · 실습은 배지만 부여</small>`+
   `<p><strong>${s.level}단계</strong> · 다음 단계(${s.level+1}단계)까지 ${s.remaining} XP</p>`+
   `<progress value="${s.into}" max="${s.span}" aria-label="다음 단계 진행도">${s.percent}%</progress>`+
   `<small>${s.into} / ${s.span} XP (${s.percent}%)</small>`+
   `<details open><summary>배지 ${earnedCount}/${BADGES.length}</summary><ul class="badges">${badgeItems}</ul></details>`+
   `<details><summary>가상 오피스 캐릭터 꾸미기</summary><p>고른 모습은 저장됩니다. 아래 선택을 켜기 전에는 나에게만 보입니다.</p>`+
   form('growth/avatar','모습 저장',`<fieldset><legend>의상 색상</legend>${colorFields}</fieldset><fieldset><legend>소품</legend>${propFields}</fieldset><fieldset><legend>공개</legend><label><input type="checkbox" name="share" value="on"${sharing(u)?' checked':''}>같은 부서 동료에게 내 모습 보이기</label><small>가상 오피스에서 위치를 공개한 동안에만 보입니다. 단계와 경험치는 보내지 않지만 옷차림으로 단계를 짐작할 수 있습니다.</small></fieldset>`)+
   `</details></section>`
 }

 function post(path,u,body){
  check(path==='/growth/avatar'&&u?.dept)
  const color=body?.color?.trim()
  check(color&&Object.hasOwn(AVATAR_COLORS,color))
  const {level}=status(u)
  check(level>=AVATAR_COLORS[color].level)
  const flag=(name,minLevel)=>{
   const raw=body[name]
   const on=raw==='on'||raw==='1'
   check(raw===undefined||raw===''||raw==='0'||raw==='off'||on)
   if(on)check(level>=minLevel)
   return Number(on)
  }
  const hat=flag('hat',3)
  const glasses=flag('glasses',4)
  const cape=flag('cape',5)
  const share=flag('share',1)
  run('INSERT OR REPLACE INTO avatars(id,color,hat,glasses,cape,share) VALUES(?,?,?,?,?,?)',u.id,color,hat,glasses,cape,share)
 }

 return {status,badges,avatar,shown,display,post}
}
