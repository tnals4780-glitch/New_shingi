// CVT_PREVIEW_01 콘텐츠 미리보기: 자동으로 만든 영상·미니게임·퀴즈를 보고 자막을 고친다
let previewState = { tab: 'video', scene: 2, editing: false, captions: null }

Pages['/preview'] = {
  title: '미리보기',
  render() {
    const s = previewState
    if (!s.captions) s.captions = VIDEO_STEPS.map((v) => v.caption)
    const job = Store.job || { name: '판넬 조립 작업지침서' }

    const tabBtn = (id, label) => `<button class="${s.tab === id ? 'on' : ''}" data-tab="${id}">${label}</button>`
    let body = ''
    if (s.tab === 'video') {
      body = `
        <div class="card">
          <div class="row-between small"><strong>${VIDEO_STEPS[s.scene].name}</strong><span>1분 12초</span></div>
          <div class="video"><span class="marker">①</span><span class="muted">영상 화면 (매뉴얼 그림 + 번호 표시 + 음성 해설)</span></div>
          ${s.editing
            ? `<div class="caption-edit"><input id="capInput" value="${s.captions[s.scene]}" /><button class="btn primary" id="capSave">저장 (이 장면 음성만 다시 만들기)</button></div>`
            : `<button class="caption" id="capEdit">${s.captions[s.scene]} ✎</button>`}
          <div class="scenes">${VIDEO_STEPS.map((v, i) => `<button class="${i <= s.scene ? 'on' : ''}" data-scene="${i}" title="${v.name}"></button>`).join('')}</div>
        </div>`
    } else if (s.tab === 'game') {
      body = `
        <div class="card">
          <strong>작업 순서 맞추기</strong>
          <ol class="preview-list">${GAME_STEPS.map((g) => `<li>${g}</li>`).join('')}</ol>
          <p class="muted small">작업자에게는 순서를 섞어서 보여 주고, 틀리면 이유를 알려 줘요.</p>
        </div>`
    } else {
      body = `
        <div class="card">
          ${QUIZ.map((q, i) => `<div class="preview-q"><strong>${i + 1}. ${q.q}</strong><div class="small">정답: ${q.a} · 근거: ${q.step}</div></div>`).join('')}
        </div>`
    }

    return `
      ${header()}
      <main class="page">
        ${steps(2)}
        <h1>미리보기</h1>
        <p class="sub">${job.name} · 확인한 내용으로 교육 영상, 미니게임, 퀴즈를 자동으로 만들었어요.</p>
        <div class="publish">
          <section class="card gray">
            <div class="tabs">${tabBtn('video', '교육 영상')}${tabBtn('game', '미니게임')}${tabBtn('quiz', '퀴즈')}</div>
            ${body}
          </section>
          <aside class="side-col">
            <div class="card">
              <h2>만든 자료</h2>
              <div class="row-between"><span>▶ 교육 영상</span><span class="muted">5장면 · 1분 12초</span></div>
              <div class="row-between"><span>🎮 미니게임</span><span class="muted">작업 순서 맞추기</span></div>
              <div class="row-between"><span>✎ 퀴즈</span><span class="muted">${QUIZ.length}문제</span></div>
            </div>
            <div class="card">
              <h2>받게 될 파일</h2>
              <p class="small">오프라인 HTML 묶음(zip) 하나. 사내 PC·태블릿에서 인터넷 없이 열 수 있어요.</p>
            </div>
            <div class="grow"></div>
            <p class="muted small">✓ 확인 항목 모두 처리 · ✓ 음성 준비됨 · ✓ 퀴즈 근거 확인</p>
            <button class="btn primary big" id="done">다운로드 준비하기</button>
          </aside>
        </div>
      </main>`
  },
  mount() {
    bindLogout()
    const s = previewState
    document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { s.tab = b.dataset.tab; s.editing = false; render() }))
    document.querySelectorAll('[data-scene]').forEach((b) => (b.onclick = () => { s.scene = Number(b.dataset.scene); s.editing = false; render() }))
    const edit = document.getElementById('capEdit')
    if (edit) edit.onclick = () => { s.editing = true; render() }
    const save = document.getElementById('capSave')
    if (save) save.onclick = () => { s.captions[s.scene] = document.getElementById('capInput').value; s.editing = false; render() }
    document.getElementById('done').onclick = () => go('/download')
  },
}
