// CVT_HOME_01 변환 작업 홈
// 상태 8가지: 대기 중 · 변환 중 · 변환 실패 · 확인할 항목 n개 · 생성 중 · 미리보기 중 · 다운로드 대기 · 다운로드함
// 작업마다 "삭제" 버튼 → 확인 창 → 원본 PDF와 만든 자료를 서버에서 바로 지운다.
// 서버에 연결하면(LIVE) GET /api/manuals 목록을 보여 준다. 삭제 API는 아직 없어 서버 화면에는 삭제 버튼을 두지 않는다.
const homeState = { deleted: [], asking: null, done: '' }
Pages['/home'] = {
  title: '변환 작업',
  render() {
    // 상태별로 이어서 갈 화면과 버튼 (변환 중에는 이어서 갈 화면이 없다)
    const next = { failed: '/upload', review: '/review', preview: '/preview', ready: '/download', downloaded: '/download' }
    const tone = { waiting: 'blue', making: 'blue', converting: 'blue', failed: 'red', review: 'yellow', preview: 'purple', ready: 'green', downloaded: 'gray' }
    const btn = { failed: '다시 올리기', review: '이어서 하기', preview: '이어서 하기', ready: '다운로드', downloaded: '다시 받기' }
    const jobs = LIVE ? [] : SAMPLE_JOBS.filter((j) => !homeState.deleted.includes(j.id))
    const ask = LIVE ? null : SAMPLE_JOBS.find((j) => j.id === homeState.asking)
    return `
      ${header()}
      <main class="page">
        <div class="title-row">
          <div>
            <h1>변환 작업</h1>
            <p class="sub">작업지침서 PDF를 올리면 교육 영상·미니게임·퀴즈가 든 오프라인 HTML 묶음으로 바꿔 드려요.</p>
          </div>
          <a href="#/upload" class="btn primary big">+ 새 매뉴얼 변환</a>
        </div>
        ${noStoreBanner()}
        ${homeState.done ? `<div class="notice green small" role="status">${homeState.done}</div>` : ''}
        ${LIVE ? '<ul class="list" id="jobs"><li class="list-row muted">불러오는 중…</li></ul>' : jobs.length ? `<ul class="list">
          ${jobs.map((j) => `
            <li class="list-row job-${j.status}">
              <span class="doc-icon">📄</span>
              <div class="grow"><strong>${j.name}</strong><div class="muted">${j.rev} · ${j.date}</div>
                ${j.status === 'converting' ? '<div class="mini-bar"><div data-w="45%"></div></div>' : j.status === 'making' ? '<div class="mini-bar"><div data-w="60%"></div></div>' : ''}
                ${j.note ? `<div class="muted small job-note">${j.note}</div>` : ''}</div>
              <span class="badge ${tone[j.status]}">${j.label}</span>
              ${btn[j.status] ? `<a href="#${next[j.status]}" class="btn ${['ready', 'downloaded'].includes(j.status) ? '' : 'primary'}">${btn[j.status]}</a>` : `<span class="btn ghost-wait" aria-disabled="true">${j.status === 'waiting' ? '대기 중…' : j.status === 'making' ? '생성 중…' : '변환 중…'}</span>`}
              <button class="link del" data-id="${j.id}" aria-label="${j.name} 삭제">삭제</button>
            </li>`).join('')}
        </ul>` : `<div class="empty card"><strong>아직 변환한 매뉴얼이 없어요</strong><p class="muted">PDF를 올리면 여기에서 진행 상태를 볼 수 있어요.</p><a href="#/upload" class="btn primary">+ 새 매뉴얼 변환</a></div>`}
        <p class="muted small">${LIVE ? '작업은 사내 서버에 보관됩니다.' : `받은 작업은 받은 날부터 7일, 받지 않은 작업(실패·확인 중 포함)은 올린 날부터 7일 뒤 서버에서 지워지고 목록에서 사라져요. "다시 받기"를 해도 기간은 늘어나지 않아요.${LIVE ? '' : ' 기다리지 않고 지우려면 "삭제"를 누르세요.'}`}</p>
      </main>
      ${ask ? `
      <div class="modal-back" role="dialog" aria-modal="true" aria-labelledby="delTitle">
        <div class="modal">
          <h2 id="delTitle">이 작업을 삭제할까요?</h2>
          <p><strong>${ask.name}</strong> (${ask.rev})</p>
          <p class="muted">${['converting', 'waiting', 'making'].includes(ask.status) ? '처리를 멈추고 ' : ''}올린 PDF와 만든 자료(영상·미니게임·퀴즈)를 서버에서 바로 지워요. 지운 뒤에는 되돌리거나 다시 받을 수 없어요.</p>
          <div class="modal-btns"><button class="btn" id="delCancel">취소</button><button class="btn danger" id="delOk">삭제</button></div>
        </div>
      </div>` : ''}`
  },
  async mount() {
    bindLogout()
    const rerender = () => {
      document.getElementById('app').innerHTML = Pages['/home'].render()
      document.querySelectorAll('[data-w]').forEach((el) => (el.style.width = el.dataset.w))
      Pages['/home'].mount()
    }
    document.querySelectorAll('.del').forEach((b) => (b.onclick = () => { homeState.asking = b.dataset.id; homeState.done = ''; rerender() }))
    const c = document.getElementById('delCancel'); if (c) { c.onclick = () => { homeState.asking = null; rerender() }; c.focus() }
    const ok = document.getElementById('delOk')
    if (ok) ok.onclick = () => {
      const j = SAMPLE_JOBS.find((x) => x.id === homeState.asking)
      homeState.deleted.push(j.id); homeState.asking = null; homeState.done = `"${j.name}" 작업을 삭제했어요.`; rerender()
    }
    if (!LIVE) return
    // 실제 목록: GET /api/manuals
    const box = document.getElementById('jobs')
    try {
      const rows = await Api.manuals()
      if (!document.body.contains(box)) return
      box.innerHTML = rows.length ? rows.map((m) => {
        const st = MANUAL_STATUS[m.status] || { label: esc(m.status), tone: 'gray', next: '/review', btn: '열기' }
        return `
          <li class="list-row">
            <span class="doc-icon">📄</span>
            <div class="grow"><strong>${esc(m.process)}</strong><div class="muted">${esc(m.version)} · ${m.revision_date ? '개정일 ' + esc(m.revision_date) : ymd(m.created)} · ${esc(m.filename)}</div></div>
            <span class="badge ${st.tone}">${st.label}</span>
            <a href="#${st.next}" class="btn ${st.next === '/upload' ? '' : 'primary'}" data-id="${esc(m.id)}">${st.btn}</a>
          </li>`
      }).join('') : '<li class="list-row muted">아직 올린 매뉴얼이 없어요. 오른쪽 위 버튼으로 시작해 주세요.</li>'
      box.querySelectorAll('[data-id]').forEach((a) => {
        const m = rows.find((r) => r.id === a.dataset.id)
        a.onclick = () => {
          Store.job = { id: m.id, name: m.process, rev: m.version }
          reviewState = freshReview()
          previewState = freshPreview()
        }
      })
    } catch (err) {
      box.innerHTML = `<li class="list-row"><span class="error">${esc(err.message)}</span></li>`
    }
  },
}
