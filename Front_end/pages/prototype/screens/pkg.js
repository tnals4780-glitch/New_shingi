// 결과물(오프라인 HTML 묶음) 안의 작업자 화면
// 기업이 받은 zip을 풀고 index.html을 열면 나오는 화면들이다. 로그인·서버 없이 동작하고,
// 학습 기록은 그 기기(브라우저)에만 저장된다. 시제품에서는 #/pkg 주소로 미리 본다.
//   PKG_HOME_01 강좌 목록 → (처음이면 사전 평가) → PKG_VIDEO_01 교육 영상 → PKG_GAME_01 미니게임
//   → PKG_QUIZ_01 퀴즈 → PKG_DONE_01 학습 완료 (퀴즈를 모두 맞혀야 다음 강좌가 열림)

function freshPkg() {
  return {
    watched: false,
    game: 0, picks: [[0, 1, 2], [], []], // 게임별로 누른 바 순서 (예시: 1게임에 3개 눌러 둠)
    gameScore: null,
    quiz: { mode: 'post', i: 2, ans: ['40 N·m', '토크 렌치', '토크 체결 후'], list: null, warn: '' },
    firstScore: null, wrong: null, retries: 0,
  }
}
let pkgState = freshPkg()
// 공용 기기에서도 기록이 섞이지 않게, 묶음을 처음 열면 학습자를 고르고 기록은 학습자별로 저장한다
// 학습 기록은 매뉴얼+판+사번으로 나눠 저장한다. 사번이 같으면 같은 사람으로 본다
let pkgLearner = { no: '2024001', name: '홍길동' }
const PKG_LEARNERS = [{ no: '2024001', name: '홍길동' }, { no: '2024015', name: '이영희' }, { no: '2023102', name: '박철수' }]
const PKG_INFO = { manual: '판넬 조립 작업지침서', rev: 'Rev.3', revised: '2026.11.20', made: '2026.12.18', missing: ['부스바 체결 5단계 · 커버 나사 조임 기준 (담당자 확인 중)'] }

function pkgHeader(where) {
  return `
    <header class="topbar">
      <a href="#/pkg" class="logo">판넬 조립 교육</a>
      <span class="where">${where}</span>
      <div class="spacer"></div>
      <span class="me">오프라인 · 이 기기에 저장</span>
      <a href="#/pkg/who" class="learner" id="learner" title="학습자 바꾸기">${esc(pkgLearner.no)} ${esc(pkgLearner.name)} · 바꾸기</a>
      ${themeToggle()}
    </header>`
}
function learnSteps(now) {
  const list = ['교육 영상', '미니게임', '퀴즈']
  return `<div class="learn-steps">${list.map((t, i) => `<span class="${i === now ? 'now' : i < now ? 'done' : ''}">${i + 1}. ${t}</span>`).join('')}</div>`
}
function shuffled(arr) { // 바 순서 섞기 (항상 같은 순서로 섞어 화면이 매번 같게)
  return arr.map((b, i) => [b, i]).sort((a, b) => ((a[1] * 7 + 3) % arr.length) - ((b[1] * 7 + 3) % arr.length))
}

// PKG_HOME_01 강좌 목록: 순서가 보이도록 세로 단계 목록으로 놓는다.
// 끝낸 강좌·잠긴 강좌는 얇은 한 줄, 지금 할 강좌 하나만 크게 펼쳐 "이어 보기"를 둔다.
Pages['/pkg'] = {
  title: '강좌 목록',
  render() {
    const done = COURSES.filter((c) => c.state === 'done').length
    const row = (c, i) => {
      if (c.state === 'doing') {
        return `
          <li class="cstep now">
            <span class="cnum">${i + 1}</span>
            <div class="cbody">
              <span class="badge blue">지금 할 강좌</span>
              <div class="cnow">
                ${ph('공정 사진', 'thumb')}
                <div class="grow">
                  <h2>${c.name}</h2>
                  <div class="mini-steps"><span class="done">✓ 교육 영상</span><span class="now">● 미니게임 1/3</span><span>○ 퀴즈</span></div>
                </div>
                <a href="#/pkg/game" class="btn primary big" id="resume">이어 보기</a>
              </div>
            </div>
          </li>`
      }
      if (c.state === 'done') {
        return `<li class="cstep done"><span class="cnum">✓</span><div class="cbody crow"><strong>${i + 1}. ${c.name}</strong><span class="muted small">${c.label}</span><span class="grow"></span><a href="#/pkg/video" class="link">다시 보기</a></div></li>`
      }
      return `<li class="cstep lock"><span class="cnum">🔒</span><div class="cbody crow"><strong>${i + 1}. ${c.name}</strong><span class="grow"></span><span class="small">앞 강좌를 마치면 열려요</span></div></li>`
    }
    return `
      ${pkgHeader('강좌 목록')}
      <main class="page worker">
        <div class="pkg-list">
          <div class="pkg-title"><h1>판넬 조립 교육</h1>
          <p class="muted small ver">${PKG_INFO.manual} · ${PKG_INFO.rev} · 개정 ${PKG_INFO.revised} · 만든 날 ${PKG_INFO.made}</p>
          <p class="sub">위에서부터 순서대로 배워요. 강좌마다 교육 영상 → 미니게임 → 퀴즈 순서예요.</p></div>
          ${PKG_INFO.missing.length ? `<div class="notice orange small missing">확인 중이라 빠진 내용 ${PKG_INFO.missing.length}개: ${PKG_INFO.missing.join(', ')}</div>` : ''}
          <div class="overall"><div class="row-between"><strong>${done} / ${COURSES.length} 강좌 완료</strong><span class="muted small">퀴즈를 모두 맞히면 다음 강좌가 열려요</span></div>
            <div class="bar"><div data-w="${(done / COURSES.length) * 100}%"></div></div></div>
          <ol class="csteps">${COURSES.map(row).join('')}</ol>
          <p class="muted small note">학습 기록은 이 기기에 매뉴얼·판·사번별로 저장돼요. 다른 기기에서는 처음부터 시작해요. · <a href="#/pkg/pretest">사전 평가 화면 보기</a></p>
        </div>
      </main>`
  },
}

// PKG_VIDEO_01 교육 영상
Pages['/pkg/video'] = {
  title: '교육 영상',
  render() {
    const s = pkgState
    const fill = s.watched ? 100 : 55
    const ticks = [20, 40, 60, 80]
    return `
      ${pkgHeader('부스바 체결')}
      <main class="page worker">
        ${learnSteps(0)}
        <div class="course">
          <section>
            <div class="player" id="player">
              <span class="corner">3단계 토크 체결 · ${s.watched ? '끝' : '0:41 / 1:12'}</span>
              <span class="marker">①</span>
              ${s.watched ? '<div class="play">↺</div>' : ''}
              <div class="subtitle">토크 렌치를 40 N·m로 맞추고, ①번 볼트부터 조입니다.</div>
            </div>
            <div class="progress">
              <div class="track"><div class="fill" data-w="${fill}%"></div>${ticks.map((t) => `<span class="tick ${s.watched || t <= fill ? '' : 'later'}" data-left="${t}%"></span>`).join('')}</div>
              <div class="row-between small"><span>노란 표시 = 작업 단계 경계 (${s.watched ? '눌러서 이동' : '본 구간까지 눌러서 이동'}) · 자막 켬</span><span>3 / 5단계</span></div>
            </div>
          </section>
          <aside class="info-cards">
            ${INFO_CARDS.map(([k, v]) => `<div class="info"><span class="muted small">${k}</span><strong class="big-text">${v}</strong></div>`).join('')}
            <div class="info warn"><span class="small">주의</span><strong>조인 볼트는 다시 조이지 않아요</strong></div>
          </aside>
        </div>
        <div class="bottom-btns">
          <button class="btn big" id="replay">처음부터 다시 보기</button>
          <button class="btn primary big" id="next" ${s.watched ? '' : 'disabled'}>미니게임으로</button>
        </div>
        ${s.watched ? '' : '<p class="hint center">영상을 끝까지 보면 미니게임 버튼이 켜져요. (시제품: 영상을 누르면 끝까지 본 것으로 처리)</p>'}
      </main>`
  },
  mount() {
    const s = pkgState
    document.getElementById('player').onclick = () => { s.watched = true; render() }
    document.getElementById('replay').onclick = () => { s.watched = false; render() }
    document.getElementById('next').onclick = () => go('/pkg/game')
  },
}

// PKG_GAME_01 미니게임: 바를 맞는 순서대로 누른다. 다시 누르면 취소. 게임마다 채점하지 않고 마지막에 제출
Pages['/pkg/game'] = {
  title: '미니게임',
  render() {
    const s = pkgState
    const g = GAMES[s.game]
    const picks = s.picks[s.game]
    const last = s.game === GAMES.length - 1
    return `
      ${pkgHeader('부스바 체결')}
      <main class="page worker">
        ${learnSteps(1)}
        <div class="title-row">
          <div><h1>${s.game + 1}게임 · ${g.title}</h1><p class="sub">작업 순서대로 눌러 주세요. 잘못 눌렀으면 다시 누르면 취소돼요.</p></div>
          <div class="dots">${GAMES.map((_, i) => `<button class="${i === s.game ? 'now' : s.picks[i].length === GAMES[i].bars.length ? 'done' : ''}" data-g="${i}" aria-label="${i + 1}게임"></button>`).join('')}<span class="small">${s.game + 1} / ${GAMES.length}게임</span></div>
        </div>
        <div class="bars">
          ${shuffled(g.bars).map(([b, i]) => {
            const n = picks.indexOf(i)
            return `<button class="game-card ${n >= 0 ? 'picked' : ''}" data-b="${i}">${ph('작업 사진', 'mini')}<span class="grow">${b}</span>${n >= 0 ? `<span class="num">${n + 1}</span>` : '<span class="num empty"></span>'}</button>`
          }).join('')}
        </div>
        ${s.warn ? `<div class="notice orange small">${s.warn}</div>` : ''}
        <div class="bottom-btns">
          <button class="btn big" id="prev" ${s.game === 0 ? 'disabled' : ''}>‹ 이전 게임</button>
          <button class="btn primary big" id="next">${last ? '제출하기' : '다음 게임 ›'}</button>
        </div>
      </main>`
  },
  mount() {
    const s = pkgState
    s.warn = ''
    document.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { s.game = Number(b.dataset.g); render() }))
    document.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => {
      const p = s.picks[s.game]
      const i = Number(b.dataset.b)
      const at = p.indexOf(i)
      if (at >= 0) p.splice(at, 1) // 다시 누르면 취소, 뒤 번호는 당겨진다
      else p.push(i)
      render()
    }))
    document.getElementById('prev').onclick = () => { s.game -= 1; render() }
    document.getElementById('next').onclick = () => {
      if (s.game < GAMES.length - 1) { s.game += 1; return render() }
      const empty = GAMES.map((g, i) => (s.picks[i].length < g.bars.length ? i + 1 : 0)).filter(Boolean)
      if (empty.length) { s.warn = `${empty.join(', ')}게임에 번호를 다 붙이지 않았어요.`; return render() }
      s.gameScore = GAMES.filter((g, i) => s.picks[i].every((v, k) => v === k)).length
      s.quiz = { mode: 'post', i: 0, ans: [], list: null, warn: '' }
      go('/pkg/quiz')
    }
  },
}

// PKG_QUIZ_01 퀴즈 (사전 평가에도 같은 화면). 보기는 선택만, 마지막에 제출해 한 번에 채점
Pages['/pkg/quiz'] = {
  title: '퀴즈',
  render() {
    const s = pkgState
    const qz = s.quiz
    const list = qz.list || QUIZ.map((_, i) => i) // 다시 풀기면 틀린 문제만
    const q = (qz.mode === 'retry' ? RETRY_QUIZ : QUIZ)[list[qz.i]] // 다시 풀기는 같은 단계의 다른 문제
    const last = qz.i === list.length - 1
    const title = qz.mode === 'pre' ? '사전 평가' : qz.mode === 'retry' ? '틀린 문제 다시 풀기 (같은 단계 다른 문제)' : '퀴즈'
    return `
      ${pkgHeader('부스바 체결')}
      <main class="page worker">
        ${qz.mode === 'pre' ? '<div class="learn-steps"><span class="now">사전 평가</span></div>' : learnSteps(2)}
        <div class="quiz card">
          <div class="row-between"><strong>${title}</strong>
            <div class="dots">${list.map((_, k) => `<button class="${k === qz.i ? 'now' : qz.ans[k] ? 'done' : ''}" data-k="${k}" aria-label="${k + 1}번 문제"></button>`).join('')}<span class="small">${qz.i + 1} / ${list.length}</span></div>
          </div>
          <h2 class="q">${qz.i + 1}. ${q.q}</h2>
          <div class="options">${q.opts.map((o) => `<button class="option ${qz.ans[qz.i] === o ? 'sel' : ''}" data-o="${o}">${o}</button>`).join('')}</div>
          ${qz.warn ? `<div class="notice orange small">${qz.warn}</div>` : ''}
        </div>
        <div class="bottom-btns">
          <button class="btn big" id="prev" ${qz.i === 0 ? 'disabled' : ''}>‹ 이전 문제</button>
          <button class="btn primary big" id="next">${last ? '제출하기' : '다음 문제 ›'}</button>
        </div>
        <p class="hint center">보기를 누르면 선택만 돼요. 채점과 해설은 제출한 뒤 학습 완료에서 봐요.</p>
      </main>`
  },
  mount() {
    const s = pkgState
    const qz = s.quiz
    const list = qz.list || QUIZ.map((_, i) => i)
    document.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { qz.i = Number(b.dataset.k); qz.warn = ''; render() }))
    document.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { qz.ans[qz.i] = b.dataset.o; render() }))
    document.getElementById('prev').onclick = () => { qz.i -= 1; qz.warn = ''; render() }
    document.getElementById('next').onclick = () => {
      if (qz.i < list.length - 1) { qz.i += 1; qz.warn = ''; return render() }
      const empty = list.map((_, k) => (qz.ans[k] ? 0 : k + 1)).filter(Boolean)
      if (empty.length) { qz.warn = `${empty.join(', ')}번 문제를 아직 풀지 않았어요.`; return render() }
      if (qz.mode === 'pre') { s.watched = false; return go('/pkg/video') } // 사전 평가는 점수만 기록
      const bank = qz.mode === 'retry' ? RETRY_QUIZ : QUIZ
      const wrong = list.filter((qi, k) => bank[qi].a !== qz.ans[k])
      if (qz.mode === 'retry') s.retries += 1
      if (s.firstScore === null) s.firstScore = QUIZ.length - wrong.length // 점수는 첫 제출 기준
      s.wrong = wrong
      go('/pkg/done')
    }
  },
}

// 사전 평가: 처음 여는 강좌에서 퀴즈 화면을 그대로 쓴다 (다시 풀기 없이 점수만 기록)
Pages['/pkg/pretest'] = {
  title: '사전 평가',
  render() {
    if (pkgState.quiz.mode !== 'pre') pkgState.quiz = { mode: 'pre', i: 0, ans: [], list: null, warn: '' }
    return Pages['/pkg/quiz'].render()
  },
  mount() { Pages['/pkg/quiz'].mount() },
}

// PKG_DONE_01 학습 완료: 점수 발표·해설 보기·틀린 문제만 다시 풀기. 모두 맞혀야 다음 강좌가 열린다
Pages['/pkg/done'] = {
  title: '학습 완료',
  render() {
    const s = pkgState
    const wrong = s.wrong || [3] // 바로 열었을 때 보여 줄 예시: 4번 문제를 틀림
    const first = s.firstScore ?? 4
    const game = s.gameScore ?? 2
    const pass = wrong.length === 0
    return `
      ${pkgHeader('부스바 체결')}
      <main class="page worker">
        <div class="done-head">
          <div class="big-icon ${pass ? '' : 'warn'}">${pass ? '✓' : '!'}</div>
          <div><h1>${pass ? '부스바 체결을 마쳤어요' : `틀린 문제 ${wrong.length}개만 다시 풀면 끝나요`}</h1>
          <p class="sub">${pass ? '다음 강좌가 열렸어요.' : '퀴즈를 모두 맞혀야 다음 강좌가 열려요.'}</p></div>
        </div>
        <div class="result-cards">
          <div class="card"><span class="muted small">미니게임 (참고)</span><strong class="huge">${game} / ${GAMES.length}</strong><span class="small">게임 맞힘</span></div>
          <div class="card"><span class="muted small">퀴즈 (첫 제출 점수)</span><strong class="huge">${first} / ${QUIZ.length}</strong>
            <button class="link left" id="why">${pass ? '해설 보기 ▾' : '관련 영상 구간 보기 ▾'}</button>
            <div id="whyBox" hidden>${pass
              ? QUIZ.map((q, i) => `<p class="small">✓ ${i + 1}. ${q.q} → <b>${q.a}</b><br><span class="muted">${q.why} · 영상 ${q.step} 다시 보기</span></p>`).join('')
              : wrong.map((i) => `<p class="small">✕ ${i + 1}. ${QUIZ[i].q}<br><span class="muted">영상 ${QUIZ[i].step} 다시 보기 · 정답·해설은 모두 맞힌 뒤 보여요</span></p>`).join('')}</div>
          </div>
        </div>
        <div class="card">
          <strong>꼭 기억할 것</strong>
          <ol class="small"><li>M10 볼트는 토크 렌치로 40 N·m</li><li>①번 볼트부터 대각선 순서로 조이기</li><li>조인 볼트는 다시 조이지 않고 마킹</li></ol>
        </div>
        <div class="bottom-btns">
          ${pass ? '' : `<button class="btn big" id="retry">틀린 문제 다시 풀기 (${wrong.length}개)</button>`}
          <button class="btn primary big" id="nextCourse" ${pass ? '' : 'disabled'}>${pass ? '다음 강좌: 접지선 연결 ›' : '🔒 다음 강좌'}</button>
        </div>
        <div class="export-row"><button class="btn" id="export">학습 결과 내보내기 (CSV)</button><span class="muted small">사번·이름·매뉴얼·판·강좌·사전/사후 점수·다시 푼 횟수·완료 일시를 파일로 저장해 담당자에게 내요.</span></div>
        ${pass ? '' : '<p class="hint center">퀴즈를 모두 맞히면 다음 강좌 버튼이 켜져요.</p>'}
      </main>`
  },
  mount() {
    const s = pkgState
    const wrong = s.wrong || [3]
    document.getElementById('why').onclick = () => { const b = document.getElementById('whyBox'); b.hidden = !b.hidden }
    const retry = document.getElementById('retry')
    if (retry) retry.onclick = () => {
      if (s.firstScore === null) s.firstScore = 4
      s.quiz = { mode: 'retry', i: 0, ans: [], list: wrong, warn: '' } // 같은 단계의 다른 문제로 낸다
      go('/pkg/quiz')
    }
    document.getElementById('nextCourse').onclick = () => { pkgState = freshPkg(); go('/pkg') }
    document.getElementById('export').onclick = () => {
      const csv = '\ufeff사번,이름,매뉴얼,판,강좌,사전 평가,사후 첫 점수,다시 푼 횟수,완료,완료 일시,기기\n' + `${pkgLearner.no},${pkgLearner.name},${PKG_INFO.manual},${PKG_INFO.rev},부스바 체결,3/5,${s.firstScore ?? 4}/5,${s.retries},${(s.wrong || [3]).length ? '아니오' : '예'},${new Date().toLocaleString('ko-KR')},${navigator.platform}\n`
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'wisync_learning_result.csv'
      document.body.appendChild(a); a.click(); a.remove()
    }
  },
}

// 학습자 고르기: 묶음을 처음 열면 나온다. 공용 기기에서 기록을 나눠 저장하기 위한 화면
Pages['/pkg/who'] = {
  title: '학습자 고르기',
  render() {
    return `
      ${pkgHeader('학습자 고르기')}
      <main class="page worker narrow">
        <h1>누가 배우나요?</h1>
        <p class="sub">사번과 이름으로 기록을 나눠요. 고르면 그 사람의 기록으로 이어서 배워요.</p>
        <div class="who-list">${PKG_LEARNERS.map((n, i) => `<button class="option ${n.no === pkgLearner.no ? 'sel' : ''}" data-n="${i}">${esc(n.no)} · ${esc(n.name)}</button>`).join('')}</div>
        <strong class="small">새 학습자</strong>
        <div class="two"><label>사번 (필수)<input id="newNo" placeholder="예: 2024001" inputmode="numeric" /></label><label>이름 (필수)<input id="newName" placeholder="홍길동" /></label></div>
        <div class="error" id="error"></div>
        <div class="bottom-btns"><button class="btn primary big" id="go">이 이름으로 시작</button></div>
      </main>`
  },
  mount() {
    document.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { pkgLearner = PKG_LEARNERS[Number(b.dataset.n)]; render() }))
    document.getElementById('go').onclick = () => {
      const no = document.getElementById('newNo').value.trim(), name = document.getElementById('newName').value.trim()
      if (no || name) {
        if (!no || !name) return (document.getElementById('error').textContent = '사번과 이름을 모두 넣어 주세요.')
        const old = PKG_LEARNERS.find((x) => x.no === no)
        pkgLearner = old || { no, name }; if (!old) PKG_LEARNERS.push(pkgLearner)
      }
      go('/pkg')
    }
  },
}
