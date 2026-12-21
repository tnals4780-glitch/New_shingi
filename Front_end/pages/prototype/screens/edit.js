// CVT_EDIT_01 직접 수정: 자동으로 만든 정리 내용·영상·미니게임·퀴즈를 사람이 직접 고친다
// 내용 확인의 "전체 내용 보기·수정"과 미리보기의 "수정"에서 들어온다.
// 맨 위 탭은 그대로 두고, 아래 목록·수정 칸만 바꿔 그린다(화면 전체를 다시 열지 않음).
// 고친 값은 저장 버튼 없이 뒤에서 자동 저장하고, 영상 자막을 고치면 그 장면 음성을 뒤에서 다시 만든다.
let editState = { tab: 'quiz', sel: 0, dirty: false, saved: '10:20', voice: '' }

function editLower() {
  const s = editState
  const field = (label, value, id = '') => `<label>${label}<input ${id ? `id="${id}"` : ''} value="${value}" /></label>`
  let list = []
  let editor = ''
  if (s.tab === 'quiz') {
    list = QUIZ.map((q, i) => `${i + 1}. ${q.q}`)
    const q = QUIZ[s.sel]
    editor = `
      ${field('문제', q.q)}
      <div class="label-s">보기 (정답 하나를 고르세요)</div>
      ${q.opts.map((o) => `
        <div class="opt-row"><input type="radio" name="ans" ${o === q.a ? 'checked' : ''} aria-label="정답" /><input value="${o}" aria-label="보기" /><button class="x" aria-label="보기 삭제">✕</button></div>`).join('')}
      <button class="link left">+ 보기 추가</button>
      ${field('해설', q.why)}
      <div class="row-between src"><span class="small">원문 근거: 부스바 체결 ${q.step} · 3쪽 표</span><button class="link">원문 보기</button></div>`
  } else if (s.tab === 'game') {
    list = GAMES.map((g, i) => `${i + 1}게임 · ${g.title}`)
    const g = GAMES[s.sel]
    editor = `
      ${field('게임 이름', g.title)}
      <div class="label-s">바 이름·사진·정답 순서 (위에서부터 정답 순서)</div>
      ${g.bars.map((b, i) => `
        <div class="opt-row"><span class="num">${i + 1}</span>${ph('사진', 'mini')}<input value="${b}" aria-label="바 이름" /><button class="x" aria-label="위로">↑</button><button class="x" aria-label="아래로">↓</button></div>`).join('')}
      <button class="link left">+ 바 추가</button>`
  } else if (s.tab === 'video') {
    list = VIDEO_STEPS.map((v) => v.name)
    const v = VIDEO_STEPS[s.sel]
    editor = `
      <div class="video small-video"><span class="marker">①</span><span class="muted">장면 미리보기</span></div>
      ${field('자막 (고치면 이 장면 음성만 다시 만듦)', v.caption)}
      ${field('정보 카드 문구', '토크 40 N·m · 토크 렌치 · M10 볼트 4개')}
      <div class="voice-state small" id="voice">${s.voice === 'make' ? '<span class="spin"></span> 이 장면 음성을 다시 만드는 중이에요. 다른 내용을 계속 고쳐도 돼요.' : s.voice === 'done' ? '✓ 이 장면 음성을 새로 만들었어요.' : '<span class="muted">자막을 고치면 이 장면 음성만 뒤에서 다시 만들어요.</span>'}</div>`
  } else {
    list = VIDEO_STEPS.map((v) => v.name)
    const v = VIDEO_STEPS[s.sel]
    editor = `
      ${field('단계 이름', v.name)}
      ${field('작업 내용', v.caption)}
      ${field('수치·공구·부품', '40 N·m · 토크 렌치 · M10 볼트')}
      <p class="muted small">문제없다고 본 항목도 여기서 고칠 수 있어요.</p>`
  }
  return `
    <ul class="review-list">
      ${list.map((t, i) => `<li><button class="item ${i === s.sel ? 'sel' : ''}" data-i="${i}">${t}</button></li>`).join('')}
      ${s.tab === 'quiz' ? '<li><button class="link left">+ 문제 추가</button></li><li class="muted small qset">사후 5 · 사전 5 · 다시 풀기 5 (강좌마다 15문항, 이보다 적게 지울 수 없음)</li>' : ''}
    </ul>
    <section class="card side" id="editor">
      ${editor}
      ${s.dirty ? EDIT_WARN : ''}
      <div class="grow"></div>
      <div class="row-between">
        <span class="muted small">고친 내용은 바로 자동 저장돼요.</span>
        <button class="btn" id="undo">↶ 되돌리기</button>
      </div>
    </section>`
}

const EDIT_WARN = '<div class="notice orange small" id="warn">원문 근거와 다른 값이에요. 저장은 됐고, 원문 보기로 근거를 확인해 주세요. 다운로드 전 자동 점검에서 다시 확인해요.</div>'
const editTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
let saveTimer = null
let voiceTimer = null

// 저장 상태 표시: 저장 중… → 저장됨
function setSave(state) {
  const el = document.getElementById('saveState')
  if (!el) return
  el.className = 'save-state small ' + state
  el.innerHTML = state === 'saving' ? '<span class="spin"></span> 저장 중…' : `✓ 모두 저장됨 · ${editState.saved}`
}

// 아래 칸만 다시 그리고 이벤트를 붙인다
function drawLower() {
  const s = editState
  const box = document.getElementById('editLower')
  if (!box) return
  box.innerHTML = editLower()
  box.querySelectorAll('.item').forEach((b) => (b.onclick = () => { s.sel = Number(b.dataset.i); s.dirty = false; s.voice = ''; drawLower() }))
  box.querySelectorAll('#editor input').forEach((el) => (el.oninput = el.onchange = () => {
    if (!s.dirty) { s.dirty = true; document.querySelector('#editor .grow').insertAdjacentHTML('beforebegin', EDIT_WARN) }
    setSave('saving')
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => { s.saved = editTime(); setSave('saved') }, 900)
    if (s.tab === 'video' && el.closest('label') && el.closest('label').textContent.includes('자막')) {
      s.voice = 'make'
      const v = document.getElementById('voice')
      if (v) v.innerHTML = '<span class="spin"></span> 이 장면 음성을 다시 만드는 중이에요. 다른 내용을 계속 고쳐도 돼요.'
      clearTimeout(voiceTimer)
      voiceTimer = setTimeout(() => { s.voice = 'done'; const v2 = document.getElementById('voice'); if (v2) v2.innerHTML = '✓ 이 장면 음성을 새로 만들었어요.' }, 3000)
    }
  }))
  document.getElementById('undo').onclick = () => { s.dirty = false; s.voice = ''; drawLower(); setSave('saving'); setTimeout(() => { s.saved = editTime(); setSave('saved') }, 600) }
}

Pages['/edit'] = {
  title: '직접 수정',
  render() {
    if (LIVE) return reviewEditor()
    const s = editState
    const tabs = [['text', '정리 내용'], ['video', '교육 영상'], ['game', '미니게임'], ['quiz', '퀴즈']]
    return `
      ${header()}
      <main class="page">
        ${mockBanner('직접 수정 저장')}
        ${steps(s.tab === 'text' ? 1 : 2)}
        <div class="title-row">
          <div>
            <h1>직접 수정</h1>
            <p class="sub">자동으로 만든 내용을 직접 고쳐요. 고친 내용은 바로 자동 저장되고, 원문 근거와 다르면 알려 드려요.</p>
          </div>
          <a href="#/${s.tab === 'text' ? 'review' : 'preview'}" class="btn">‹ ${s.tab === 'text' ? '내용 확인' : '미리보기'}로 돌아가기</a>
        </div>
        <div class="tabs-row">
          <div class="tabs">${tabs.map(([id, label]) => `<button class="${s.tab === id ? 'on' : ''}" data-tab="${id}">${label}</button>`).join('')}</div>
          <span class="save-state small saved" id="saveState">✓ 모두 저장됨 · ${s.saved}</span>
        </div>
        <div class="edit" id="editLower"></div>
      </main>`
  },
  mount() {
    bindLogout()
    if (LIVE) return bindReviewEditor()
    const s = editState
    // 탭을 눌러도 화면 전체가 아니라 아래 칸만 바꾼다
    document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
      s.tab = b.dataset.tab; s.sel = 0; s.dirty = false; s.voice = ''
      document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b))
      drawLower()
    }))
    drawLower()
  },
}

let editorIndex = 0
function reviewEditor() {
  const doc = reviewState.doc
  if (!doc || doc.id !== Store.job?.id) return loadingReview()
  if (!doc.outline[editorIndex]) editorIndex = 0
  const step = doc.outline[editorIndex]
  if (!step) return header() + '<p>수정할 단계가 없습니다. 원문을 확인해 다시 올려 주세요.</p>'
  const fields = {title:'작업 제목', detail:'작업 설명', part:'부품', tool:'공구', spec:'규격', condition:'적용 조건', caution:'주의사항', direction:'방향', quote:'원문 근거'}
  return `${header()}<main class="page">${steps(1)}<h1>전체 내용 보기·수정</h1>
    <p class="sub">${esc(doc.process)} · ${esc(doc.version)} · 저장하면 기존 콘텐츠는 재승인이 필요합니다.</p>
    <div class="two"><section class="card form">
      <label>작업 단계<select id="step-select">${doc.outline.map((row,i) =>
        `<option value="${i}" ${i===editorIndex?'selected':''}>${i+1}. ${esc(row.title)}</option>`).join('')}</select></label>
      <form id="step-editor" class="form">
        ${Object.entries(fields).map(([key,label]) => `<label>${label}<textarea name="${key}" ${['title','detail','quote'].includes(key)?'required':''}>${esc(step[key])}</textarea></label>`).join('')}
        <label><input type="checkbox" name="ordered" ${step.ordered?'checked':''}>작업 순서 확인</label>
        ${step.issues.length ? `<p class="notice orange">${step.issues.map(esc).join('<br>')}</p>
          <label><input type="checkbox" name="resolved">원문과 대조해 위 항목을 모두 해결했습니다</label>` : ''}
        <button class="btn primary">검토 저장</button><p role="status" id="edit-message"></p>
      </form></section>
      <section class="card"><h2>${esc(step.locator)}</h2><p>${esc(doc.sections.find(row=>row.locator===step.locator)?.text)}</p></section></div>
    <a class="btn" href="#/review">내용 확인으로 돌아가기</a></main>`
}

function bindReviewEditor() {
  const doc = reviewState.doc
  if (!doc || doc.id !== Store.job?.id) return go('/review')
  const form = document.getElementById('step-editor')
  if (!form) return
  const picker = document.getElementById('step-select')
  let dirty = false
  form.oninput = () => { dirty = true }
  picker.onchange = () => {
    if (dirty && !confirm('저장하지 않은 수정을 취소할까요?')) { picker.value = editorIndex; return }
    editorIndex = Number(picker.value)
    render()
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const steps = structuredClone(doc.outline)
    const step = steps[editorIndex]
    const {ordered, resolved, ...values} = Object.fromEntries(new FormData(form))
    Object.assign(step, values, {ordered: Boolean(ordered)})
    if (resolved) { step.issues = []; step.holds = {} }
    picker.disabled = event.submitter.disabled = true
    try {
      const saved = await Api.review(doc.id, steps, doc.revision)
      if (!form.isConnected) return
      reviewState = {...freshReview(), doc: saved}
      previewState = freshPreview()
      render()
      document.getElementById('edit-message').textContent = '검토 내용을 저장했습니다.'
    } catch (err) {
      form.querySelector('[role=status]').textContent = err.message
      picker.disabled = event.submitter.disabled = false
    }
  }
}
