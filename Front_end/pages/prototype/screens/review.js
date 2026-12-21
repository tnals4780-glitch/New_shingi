// CVT_REVIEW_01 내용 확인(검수): 확인이 필요한 항목만 원문과 대조해 교육에 쓸 값을 고른다
// 분류 4가지(값이 다름 · 값이 없음 · 뜻이 애매함 · 이름이 다름)는 접어 두고 개수만 보여 준다.
// 서버 연결 시(LIVE): 매뉴얼의 작업 단계 중 확인 필요 문구(issues)가 있는 것을 항목으로 만든다.
//   확인 = 고른 값을 그 단계에 넣고 해당 문구를 지운 뒤 PUT /api/manuals/{id}/review 로 저장.
//   남은 항목이 없으면 승인(approve)하고 POST /api/manuals/{id}/generate 로 콘텐츠를 만든다.
function freshReview() {
  return { index: 0, done: [], hold: [], choice: null, open: [], doc: null, error: '', busy: false, holding: false }
}
let reviewState = freshReview()

// 지금 보여 줄 항목 목록 (가짜 데이터 또는 서버 단계에서 만든 목록)
function reviewItems() {
  const doc = reviewState.doc
  if (!LIVE) return REVIEW_ITEMS
  if (!doc) return []
  const list = []
  doc.outline.forEach((step, stepIndex) => {
    step.issues.forEach((issue) => {
      const automatic = issue.startsWith('AI 검수: ')
      const page = (step.locator.match(/(\d+)쪽/) || [])[1]
      // 토크 문제는 규격 칸이 아니라 정리 내용의 "토크 …" 줄에서 값을 고른다 (공정표 단계)
      const torque = /토크/.test(issue) && (step.detail || '').match(/^토크\s+(.+)$/m)
      const field = !automatic && step.spec ? 'spec' : 'detail'
      let candidates, apply
      if (torque) {
        candidates = [[torque[1].trim(), '원문 표 토크 칸 그대로']]
        apply = (st, v) => { st.detail = st.detail.replace(/^토크\s+.+$/m, () => '토크 ' + v) }
      } else {
        candidates = [[step[field], field === 'spec' ? '정리한 규격' : '정리한 내용']]
        if (field === 'detail' && step.quote !== step.detail && step.quote.length <= 1600) candidates.push([step.quote, '원문 문장'])
        apply = (st, v) => { st[field] = v }
      }
      list.push({
        type: issueType(issue), title: `${stepIndex + 1}단계 · ${step.title}`, page, locator: step.locator,
        diff: issue, problem: issue, source: step.quote, candidates, stepIndex, issue, apply, automatic,
        held: (step.holds || {})[issue] || '', image: step.image || '',
      })
    })
  })
  return list
}

Pages['/review'] = {
  title: '내용 확인',
  render() {
    const s = reviewState
    if (LIVE && !s.doc) return loadingReview()
    const ITEMS = reviewItems()
    if (!ITEMS.length) return emptyReview()
    if (s.index >= ITEMS.length) s.index = 0
    // 서버에 저장된 보류(holds)는 다시 열어도 보류로 보인다
    if (LIVE) s.hold = ITEMS.map((r, i) => (r.held ? i : -1)).filter((i) => i >= 0)
    const item = ITEMS[s.index]
    const left = ITEMS.length - s.done.length - s.hold.length
    const keep = LIVE
      ? `${leftLabel(s.doc)}${s.doc.can_extend && s.doc.days_left <= 1 ? ' · <button class="link" id="extend">7일 연장</button>' : ''}`
      : s.extended ? '8일 뒤 자동 삭제' : '<b class="del-soon">내일 자동 삭제</b> · <button class="link" id="extend">7일 연장</button>'
    // 쪽 그림을 만들 수 없는 원문(TXT 등)은 이 단계에 연결한 사진을 대신 보여 준다
    const picture = !LIVE ? ph('작업 그림', 'tall')
      : item.image ? `<div class="source-view"><img class="page-image" src="${Api.photo(s.doc.id, item.image)}" alt="${esc(item.title)} 작업 사진" /></div>`
      : '<p class="muted small">이 원문에는 쪽 그림이 없어요. PDF로 올리거나 "전체 내용 보기·수정"에서 이 단계에 사진을 연결하면 여기에 보여요.</p>'
    const cur = item.type
    const group = (g) => {
      const items = ITEMS.map((r, i) => [r, i]).filter(([r]) => r.type === g.type)
      const open = g.type === cur || s.open.includes(g.type)
      return `
        <li class="group">
          <button class="group-head ${open ? 'open' : ''}" data-g="${g.type}">
            <span class="badge ${g.tone}">${g.type}</span><span class="muted small">${g.hint}</span>
            <span class="grow"></span><b>${items.length}</b><span class="chev">${open ? '▴' : '▾'}</span>
          </button>
          ${open ? `<ul class="review-list">${items.map(([r, i]) => `
            <li><button class="item ${i === s.index ? 'sel' : ''} ${s.done.includes(i) ? 'checked' : ''}" data-i="${i}">
              <div>${s.done.includes(i) ? '✓ ' : s.hold.includes(i) ? '보류 · ' : ''}${esc(r.title)}</div>
              <div class="diff">${esc(r.diff)}</div>
            </button></li>`).join('')}</ul>` : ''}
        </li>`
    }
    return `
      ${header()}
      <main class="page">
        ${steps(1)}
        <div class="title-row">
          <div>
            <h1>내용 확인</h1>
            <p class="sub">확인이 필요한 항목만 골라 보여 드려요. 원문과 비교해 맞는 값을 눌러 주세요.</p>
          </div>
          <div class="title-side"><strong id="left">남은 항목 ${left}개</strong><span class="small keep" id="keep">${keep}</span><a href="#/edit" class="btn" id="all">전체 내용 보기·수정</a></div>
        </div>
        <div class="review">
          <ul class="groups">${REVIEW_GROUPS.map(group).join('')}</ul>
          <section class="card source">
            <div class="source-head">
              <strong class="small">${LIVE ? `원문 ${esc(item.locator)}` : `원문 ${item.page}쪽`}</strong>
              ${LIVE && item.page && /\.pdf$/i.test(s.doc.filename)
                ? `<a class="link small" href="${Api.pageImage(s.doc.id, item.page)}" target="_blank" rel="noopener">원문 크게 보기 ↗</a>` : ''}
            </div>
            ${LIVE && item.page && /\.pdf$/i.test(s.doc.filename)
              ? `<div class="source-view"><img class="page-image" src="${Api.pageImage(s.doc.id, item.page)}" alt="원문 ${item.page}쪽" /></div>
                 <div class="highlight">${esc(item.source)}</div>`
              : `<div class="paper">
              <div class="line w60"></div><div class="line"></div><div class="line w80"></div>
              ${picture}
              <div class="highlight">${esc(item.source)}</div>
              <div class="line w70"></div>
            </div>`}
          </section>
          <section class="card side">
            <h2>${esc(item.title)}</h2>
            <div class="notice orange">${LIVE ? esc(item.problem) : `${item.problem}<br><b>${item.diff}</b>`}</div>
            ${s.error ? `<div class="error">${esc(s.error)}</div>` : ''}
            <strong class="small">${item.automatic ? '원문과 비교한 뒤 기존 내용을 유지하거나 수정하세요' : '교육에 쓸 값을 눌러 주세요'}</strong>
            ${item.candidates.map(([v, from]) => `
              <button class="choice ${s.choice === v ? 'sel' : ''}" data-v="${esc(v)}">
                <span class="choice-value">${esc(v) || '(비어 있음)'}</span><span class="muted small">${from}</span>
              </button>`).join('')}
            <input class="choice-input" id="typed" placeholder="직접 입력" />
            <button class="link" id="hold">정할 수 없어요 · 보류(사유 적기)</button>
            ${s.holding ? `<div class="hold-box"><input class="choice-input" id="holdWhy" placeholder="보류 사유 (필수) 예: 현장 담당자 확인 필요" />
              ${/토크|규격|길이|N·m|mm|M\d/.test(item.title + item.diff) ? '<div class="notice orange small">수치 항목이에요. 보류로 남기면 미리보기 자동 점검을 통과하지 못해 다운로드할 수 없어요.</div>' : '<div class="muted small">보류한 내용은 강좌에 넣지 않고, 작업자 화면에 "확인 중이라 빠진 내용"으로 알려요.</div>'}
              <button class="btn" id="holdOk" disabled>보류하기</button></div>` : ''}
            <div class="grow"></div>
            <button class="btn primary big" id="next" ${s.choice !== null && !s.busy ? '' : 'disabled'}>${s.busy ? '저장하는 중…' : item.automatic ? '원문 대조 확인 저장' : '확인하고 다음 항목'}</button>
          </section>
        </div>
      </main>`
  },
  mount() {
    bindLogout()
    const s = reviewState
    // 다시 그려도 화면 스크롤과 왼쪽 목록 스크롤 위치를 그대로 둔다 (항목을 눌러도 맨 위로 튀지 않게)
    const rerender = () => {
      const y = window.scrollY
      const list = document.querySelector('.review .groups')
      s.listScroll = list ? list.scrollTop : s.listScroll
      render()
      window.scrollTo(0, y)
    }
    const groups = document.querySelector('.review .groups')
    if (groups) {
      groups.scrollTop = s.listScroll || 0
      groups.onscroll = () => { s.listScroll = groups.scrollTop }
    }
    if (LIVE) {
      // 처음 들어오면 매뉴얼을 불러온다
      if (!Store.job || !Store.job.id) return go('/home')
      if (!s.doc || s.doc.id !== Store.job.id) {
        Object.assign(s, freshReview())
        Api.manual(Store.job.id).then((doc) => { s.doc = doc; rerender() })
          .catch((err) => { s.doc = null; showReviewError(err) })
        return
      }
      bindApprove()
      if (!reviewItems().length) return
    }
    const ITEMS = reviewItems()
    const nextItem = () => {
      s.choice = null; s.holding = false
      const remain = ITEMS.findIndex((_, i) => !s.done.includes(i) && !s.hold.includes(i))
      if (remain === -1 && LIVE) {
        s.index = 0
        s.error = '남은 항목은 모두 보류했어요. 보류를 풀려면 목록에서 항목을 눌러 확인해 주세요.'
        s.hold = []
        rerender()
      } else if (remain === -1) {
        // 다 확인하면 처음 상태로 되돌려 두고 미리보기로 (영상·게임·퀴즈 자동 생성)
        reviewState = { index: 0, done: [], hold: [], choice: null, open: [], holding: false, extended: s.extended }
        go('/preview')
      } else {
        s.index = remain
        rerender()
      }
    }

    document.querySelectorAll('.group-head').forEach((el) => {
      el.onclick = () => {
        const g = el.dataset.g
        s.open = s.open.includes(g) ? s.open.filter((x) => x !== g) : [...s.open, g]
        rerender()
      }
    })
    document.querySelectorAll('.item').forEach((el) => {
      el.onclick = () => {
        const i = Number(el.dataset.i)
        if (!s.done.includes(i)) { s.index = i; s.choice = null; s.holding = false; rerender() }
      }
    })
    document.querySelectorAll('.choice').forEach((el) => {
      el.onclick = () => { s.choice = el.dataset.v; rerender() }
    })
    document.getElementById('typed').oninput = (e) => {
      s.choice = e.target.value || null
      document.getElementById('next').disabled = s.choice === null
      document.querySelectorAll('.choice').forEach((c) => c.classList.remove('sel'))
    }
    const ex = document.getElementById('extend')
    if (ex) ex.onclick = async () => {
      if (!LIVE) { s.extended = true; rerender(); return }
      ex.disabled = true
      try { s.doc = await Api.extend(s.doc.id); s.error = '' } catch (err) { s.error = err.message }
      rerender()
    }
    document.getElementById('all').onclick = () => { editState.tab = 'text'; editState.sel = 0 }
    // 보류: 사유를 적어야 보류할 수 있다. 수치 항목은 보류하면 다운로드가 막힌다고 함께 알린다 (서버 연결 시엔 화면에서만 보류)
    document.getElementById('hold').onclick = () => { s.holding = !s.holding; rerender() }
    const why = document.getElementById('holdWhy')
    if (why) why.oninput = () => { document.getElementById('holdOk').disabled = !why.value.trim() }
    const hok = document.getElementById('holdOk')
    if (hok) hok.onclick = async () => {
      if (!LIVE) { s.hold.push(s.index); nextItem(); return }
      // 서버에 보류 사유를 저장한다(단계의 holds). 보류가 남아 있으면 승인할 수 없다.
      const item = ITEMS[s.index]
      const steps = s.doc.outline.map((st) => ({ ...st, holds: { ...(st.holds || {}) } }))
      steps[item.stepIndex].holds[item.issue] = why.value.trim().slice(0, 500)
      s.busy = true; s.error = ''; rerender()
      try {
        s.doc = await Api.review(s.doc.id, steps, s.doc.revision)
        s.busy = false; s.holding = false
        const next = reviewItems().findIndex((r) => !r.held)
        if (next === -1) s.error = '남은 항목은 모두 보류했어요. 보류를 풀려면 목록에서 항목을 눌러 확인해 주세요.'
        else s.index = next
      } catch (err) { s.busy = false; s.error = friendlyError(err.message) }
      rerender()
    }
    document.getElementById('next').onclick = async () => {
      if (!LIVE) { s.done.push(s.index); nextItem(); return }
      // 고른 값을 단계에 넣고, 이 확인 문구를 지운 뒤 저장
      const item = ITEMS[s.index]
      const steps = s.doc.outline.map((st) => ({ ...st, issues: [...st.issues] }))
      const step = steps[item.stepIndex]
      item.apply(step, s.choice)
      step.issues = step.issues.filter((t) => t !== item.issue)
      if (step.holds && step.holds[item.issue] !== undefined) { step.holds = { ...step.holds }; delete step.holds[item.issue] }
      s.busy = true; s.error = ''; rerender()
      try {
        s.doc = await Api.review(s.doc.id, steps, s.doc.revision)
        // 서버가 다시 계산해 같은 문구를 붙이면 그대로 남는다 → 안내
        const back = s.doc.outline[item.stepIndex]?.issues.includes(item.issue)
        Object.assign(s, { done: [], choice: null, index: 0, busy: false,
          error: back ? '서버 점검에서 같은 문제가 다시 나왔어요. 원문과 맞는 값인지 다시 확인해 주세요.' : '' })
      } catch (err) {
        s.busy = false; s.error = friendlyError(err.message)
      }
      rerender()
    }
  },
}

// 서버 오류 문구의 영어 항목 이름을 우리말로 (예: "spec 항목에 원문 근거가 없습니다" → "규격 칸에…")
function friendlyError(message) {
  const names = { spec: '규격', part: '부품', tool: '공구', condition: '적용 조건', direction: '방향', caution: '주의사항' }
  return String(message).replace(/\b(spec|part|tool|condition|direction|caution) 항목/g, (_, k) => `${names[k]} 칸`)
}
// ---- 서버 연결용 보조 화면 ----
function loadingReview() {
  return `${header()}<main class="page">${steps(1)}<h1>내용 확인</h1><p class="sub" id="reviewMsg">매뉴얼을 불러오는 중…</p></main>`
}

function showReviewError(err) {
  const el = document.getElementById('reviewMsg')
  if (el) el.innerHTML = `<span class="error">${esc(err.message)}</span> <a href="#/home" class="link">변환 작업으로</a>`
}

// 확인할 항목이 없을 때: 승인하고 콘텐츠 만들기
function emptyReview() {
  const s = reviewState
  const doc = s.doc
  return `
    ${header()}
    <main class="page narrow">
      ${steps(1)}
      <h1>내용 확인</h1>
      <p class="sub">${esc(doc.process)} · ${esc(doc.version)} · 작업 단계 ${doc.outline.length}개</p>
      ${doc.error ? `<div class="notice orange">${esc(doc.error)}</div>` : ''}
      ${doc.mode === 'demo' ? '<p class="muted">시연 모드입니다. AI 자동 대조 없이 담당자가 원문을 확인합니다.</p>' : ''}
      <div class="notice green">원문과 작업 단계를 대조한 뒤 승인하세요. 승인하면 검수 결과를 JSON으로 저장하고 콘텐츠 생성을 시작합니다.</div>
      <ol class="preview-list">${doc.outline.map((st) => `<li><strong>${esc(st.title)}</strong> <span class="muted small">${esc(st.locator)}</span><p>${esc(st.quote)}</p></li>`).join('')}</ol>
      ${doc.analysis_available ? `<a class="link" href="${Api.analysis(doc.id)}">승인본 JSON 다운로드</a>` : ''}
      ${s.error ? `<div class="error">${esc(s.error)}</div>` : ''}
      <div class="bottom-btns">
        <a href="#/edit" class="btn big">전체 내용 보기·수정</a>
        <button class="btn primary big" id="approve" ${s.busy || !doc.outline.length ? 'disabled' : ''}>${s.busy ? '만드는 중…' : (doc.status === 'approved' ? '콘텐츠 다시 만들기' : '승인하고 콘텐츠 만들기')}</button>
      </div>
    </main>`
}

function bindApprove() {
  const btn = document.getElementById('approve')
  if (!btn) return
  const s = reviewState
  btn.onclick = async () => {
    s.busy = true; s.error = ''; render()
    try {
      if (s.doc.status !== 'approved') s.doc = await Api.review(s.doc.id, s.doc.outline, s.doc.revision, true)
      await Api.generate(s.doc.id)
      s.busy = false
      previewState = freshPreview()
      go('/preview')
    } catch (err) {
      s.busy = false; s.error = err.message; render()
    }
  }
}
