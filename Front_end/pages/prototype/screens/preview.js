// CVT_PREVIEW_01 콘텐츠 미리보기: 자동으로 만든 영상·미니게임·퀴즈를 보고 자막을 고친다
// 서버 연결 시(LIVE): 이 매뉴얼로 만든 가장 최근 강좌(GET /api/courses → /api/courses/{id})를 보여 준다.
//   만드는 중이면 몇 초마다 다시 불러온다. 자막 고치기는 아직 저장 API가 없어 화면에서만 바뀐다.
function freshPreview() {
  return { tab: 'video', scene: LIVE ? 0 : 2, editing: false, captions: null, course: null, error: '', loaded: false, confirmed: false, confirming: false, why: '' }
}
let previewState = freshPreview()

// 화면에 쓸 영상 장면·게임·퀴즈 (가짜 데이터 또는 서버 강좌)
function previewData() {
  const c = previewState.course
  if (!LIVE) {
    return { scenes: VIDEO_STEPS, games: GAMES, quiz: QUIZ, video: null, items: null }
  }
  const b = c.body
  const steps = b.scenes?.length ? b.scenes : b.study_steps || []
  const byId = Object.fromEntries((b.cards || []).map((st) => [st.id, st]))
  return {
    scenes: steps.map((st, i) => ({ name: `${i + 1}단계 ${st.title}`, caption: st.detail })),
    games: b.cards && b.cards.length ? [{ title: '작업 순서 맞추기', bars: (b.order || []).map((id) => byId[id]?.title || id) }] : [],
    quiz: (b.quiz || []).map((q) => ({ q: q.prompt, a: q.choices[q.correct], step: `${q.step}단계` })),
    video: b.items?.video?.status === 'ready' ? Api.videoUrl(c.id) : null,
    items: b.items || null,
  }
}
const ITEM_STATUS = { ready: '완료', failed: '실패', generating: '만드는 중', pending: '대기' }

Pages['/preview'] = {
  title: '미리보기',
  render() {
    const s = previewState
    if (LIVE && (!s.course || s.course.manual !== Store.job?.id)) {
      return `${header()}<main class="page">${steps(2)}<h1>미리보기</h1>
        <p class="sub" id="previewMsg">${s.error ? `<span class="error">${esc(s.error)}</span> <a href="#/review" class="link">내용 확인으로</a>` : '만든 콘텐츠를 불러오는 중…'}</p></main>`
    }
    const D = previewData()
    const VIDEO_STEPS = D.scenes, GAMES = D.games, QUIZ = D.quiz
    if (!s.captions) s.captions = VIDEO_STEPS.map((v) => v.caption)
    if (s.scene >= VIDEO_STEPS.length) s.scene = 0
    const job = Store.job || { name: LIVE ? '' : '판넬 조립 작업지침서' }
    const generating = LIVE && s.course.status === 'generating'
    const ready = LIVE && ['review','published'].includes(s.course.status) &&
      ['video','game','quiz'].every(kind => D.items?.[kind]?.status === 'ready')
    const itemNote = (kind) => (D.items && D.items[kind] && D.items[kind].status !== 'ready'
      ? `<div class="notice ${D.items[kind].status === 'failed' ? 'red' : 'blue'} small">${ITEM_STATUS[D.items[kind].status] || esc(D.items[kind].status)}${D.items[kind].error ? ' · ' + esc(D.items[kind].error) : ''}</div>` : '')

    const tabBtn = (id, label) => `<button class="${s.tab === id ? 'on' : ''}" data-tab="${id}">${label}</button>`
    let body = ''
    if (s.tab === 'video') {
      body = `
        <div class="card">
          ${itemNote('video')}
          <div class="row-between small"><strong>${esc(VIDEO_STEPS[s.scene]?.name || '')}</strong><span>${LIVE ? '' : '1분 12초'}</span></div>
          ${D.video
            ? `<video class="video" controls playsinline preload="metadata" src="${D.video}"></video>`
            : `<div class="video"><span class="marker">①</span><span class="muted">${LIVE ? '영상이 아직 없어요. 아래 장면별 자막만 먼저 보여 드려요.' : '영상 화면 (매뉴얼 그림 + 번호 표시 + 음성 해설)'}</span></div>`}
          ${LIVE ? `<p class="caption">${esc(s.captions[s.scene])}</p>` : s.editing
            ? `<div class="caption-edit"><input id="capInput" value="${esc(s.captions[s.scene])}" /><button class="btn primary" id="capSave">저장 (이 장면 음성만 다시 만들기)</button></div>`
            : `<button class="caption" id="capEdit">${esc(s.captions[s.scene])} ✎</button>`}
          <div class="scenes">${VIDEO_STEPS.map((v, i) => `<button class="${i <= s.scene ? 'on' : ''}" data-scene="${i}" title="${esc(v.name)}"></button>`).join('')}</div>
        </div>`
    } else if (s.tab === 'game') {
      body = `
        <div class="card">
          ${itemNote('game')}
          ${GAMES.map((g, i) => `<strong>${i + 1}게임 · ${esc(g.title)}</strong><ol class="preview-list">${g.bars.map((b) => `<li>${esc(b)}</li>`).join('')}</ol>`).join('')}
          <p class="muted small">작업자에게는 순서를 섞어서 보여 주고, 틀리면 이유를 알려 줘요.</p>
        </div>`
    } else {
      body = `
        <div class="card">
          ${itemNote('quiz')}
          ${QUIZ.map((q, i) => `<div class="preview-q"><strong>${i + 1}. ${esc(q.q)}</strong><div class="small">정답: ${esc(q.a)} · 근거: ${esc(q.step)}</div></div>`).join('')}
        </div>`
    }

    return `
      ${header()}
      <main class="page">
        ${steps(2)}
        <h1>미리보기</h1>
        <p class="sub">${esc(job.name)} · ${generating ? '교육 영상, 미니게임, 퀴즈를 만드는 중이에요. 잠시 뒤 자동으로 새로 고쳐요.' : '확인한 내용으로 교육 영상, 미니게임, 퀴즈를 자동으로 만들었어요.'}</p>
        <div class="publish">
          <section class="card gray">
            <div class="tabs">${tabBtn('video', '교육 영상')}${tabBtn('game', '미니게임')}${tabBtn('quiz', '퀴즈')}</div>
            ${body}
          </section>
          <aside class="side-col">
            <div class="card">
              <h2>만든 자료</h2>
              <div class="row-between"><span>▶ 교육 영상</span><span class="muted">${VIDEO_STEPS.length}장면${LIVE ? '' : ' · 1분 12초'}</span><a href="#/edit" class="link" data-edit="video">수정</a></div>
              <div class="row-between"><span>🎮 미니게임</span><span class="muted">순서 맞추기 ${GAMES.length}게임</span><a href="#/edit" class="link" data-edit="game">수정</a></div>
              <div class="row-between"><span>✎ 퀴즈</span><span class="muted">${QUIZ.length}문제</span><a href="#/edit" class="link" data-edit="quiz">수정</a></div>
            </div>
            <div class="card">
              <h2>받게 될 파일</h2>
              <p class="small">오프라인 HTML 묶음(zip) 하나. 사내 PC·태블릿에서 인터넷 없이 열 수 있어요.</p>
              ${LIVE ? (ready ? '<label><input type="checkbox" id="checked"> 영상·게임·퀴즈를 원문과 대조했습니다.</label>' : '<p>세 가지 자료가 모두 완성되어야 다운로드할 수 있습니다. 실패하면 내용 확인에서 다시 생성해 주세요.</p>') : '<a href="#/pkg" class="link">작업자 화면으로 열어 보기 ›</a>'}
              <p id="publish-error" role="alert"></p>
            </div>
            <div class="grow"></div>
            ${LIVE ? '' : `<div class="card checks" id="checks">
              <h2>자동 점검 ${s.confirmed ? '<span class="badge green">모두 통과</span>' : '<span class="badge orange">1개 걸림</span>'}</h2>
              <ul class="small check-list">
                <li>✓ 확인 항목 모두 처리 · 수치 항목 보류 없음</li>
                <li>✓ 화면 넘침 없음 · 음성·화면 맞음 · 퀴즈 근거 확인</li>
                ${s.confirmed ? `<li>✓ 원문과 다른 수정 값 확정함 (퀴즈 1번 45 N·m · 사유: ${esc(s.why)})</li>` : `<li class="bad">⚠ 원문과 다른 수정 값 1개 · 퀴즈 1번 정답 45 N·m (원문 40 N·m)
                  <div class="check-btns"><a href="#/edit" class="link" id="fixGo" data-edit="quiz">고치러 가기 ›</a><button class="link" id="confirmVal">원문과 다르지만 이 값으로 확정</button></div>
                  ${s.confirming ? '<div class="hold-box" id="whyBox"><input class="choice-input" id="confirmWhy" placeholder="확정 사유 (필수) 예: 12쪽 개정 표 기준" /><span class="muted small">사유·확정한 사람·일시는 결과물 안 검수기록.csv에 남아요.</span><button class="btn" id="confirmOk" disabled>이 값으로 확정</button></div>' : ''}</li>`}
              </ul>
            </div>`}
            <div class="bottom-btns side-btns">
              <a href="#/review" class="btn big" id="back">‹ 뒤로 가기</a>
              <button class="btn primary big" id="done" ${(LIVE ? ready && s.course.status === 'published' : s.confirmed) ? '' : 'disabled'}>${LIVE && s.course.status !== 'published' ? '승인·게시 후 다운로드로' : '다음 페이지 ›'}</button>
            </div>
          </aside>
        </div>
      </main>`
  },
  mount() {
    bindLogout()
    const s = previewState
    if (LIVE) {
      if (!Store.job || !Store.job.id) return go('/home')
      if (s.error && !s.course) return // 불러오기 실패 안내를 보여 주는 중
      if (!s.course || s.course.manual !== Store.job.id || s.course.status === 'generating') {
        if (s.course && s.course.manual !== Store.job.id) { Object.assign(s, freshPreview()); render(); return }
        loadCourse()
        if (!s.course) return
      }
    }
    document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { s.tab = b.dataset.tab; s.editing = false; render() }))
    document.querySelectorAll('[data-scene]').forEach((b) => (b.onclick = () => { s.scene = Number(b.dataset.scene); s.editing = false; render() }))
    const edit = document.getElementById('capEdit')
    if (edit) edit.onclick = () => { s.editing = true; render() }
    const save = document.getElementById('capSave')
    if (save) save.onclick = () => { s.captions[s.scene] = document.getElementById('capInput').value; s.editing = false; render() }
    document.querySelectorAll('[data-edit]').forEach((a) => (a.onclick = () => { editState.tab = a.dataset.edit; editState.sel = 0 }))
    const cv = document.getElementById('confirmVal')
    if (cv) cv.onclick = () => { s.confirming = !s.confirming; render() }
    const cw = document.getElementById('confirmWhy')
    if (cw) cw.oninput = () => { document.getElementById('confirmOk').disabled = !cw.value.trim() }
    const co = document.getElementById('confirmOk')
    if (co) co.onclick = () => { s.why = cw.value.trim(); s.confirmed = true; s.confirming = false; render() } // 사유·누른 사람·일시를 검수 기록에 남긴다
    const done = document.getElementById('done')
    const check = document.getElementById('checked')
    if (check && s.course.status === 'published') check.checked = true
    if (check) check.onchange = () => { done.disabled = !check.checked }
    done.onclick = async () => {
      if (!LIVE) return go('/download')
      done.disabled = true
      try {
        if (s.course.status !== 'published') await Api.publish(s.course.id)
        if (!done.isConnected) return
        s.course.status = 'published'
        go('/download')
      } catch (err) {
        if (done.isConnected) { document.getElementById('publish-error').textContent = err.message; done.disabled = false }
      }
    }
  },
}

// 서버에서 이 매뉴얼의 최신 강좌를 불러온다. 만드는 중이면 3초 뒤 다시.
let previewTimer = null
async function loadCourse() {
  const s = previewState
  clearTimeout(previewTimer)
  try {
    const list = await Api.courses()
    const row = list.find((c) => c.manual === Store.job.id)
    if (!row) throw new Error('아직 만든 콘텐츠가 없어요. 내용 확인에서 승인하고 콘텐츠를 만들어 주세요.')
    const fresh = row.status === 'generating' ? { ...row, body: s.course?.body || { study_steps: [], quiz: [], cards: [] } } : await Api.course(row.id)
    const changed = !s.course || s.course.id !== fresh.id || s.course.status !== fresh.status
    if (s !== previewState || location.hash !== '#/preview') return
    s.course = fresh
    s.error = ''
    if (changed) { s.captions = null; render() }
    clearTimeout(previewTimer)
    if (fresh.status === 'generating' && location.hash === '#/preview') previewTimer = setTimeout(loadCourse, 3000)
  } catch (err) {
    s.course = null
    s.error = err.message
    if (location.hash === '#/preview') render()
  }
}
