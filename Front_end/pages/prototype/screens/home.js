// CVT_HOME_01 변환 작업 홈
Pages['/home'] = {
  title: '변환 작업',
  render() {
    // 상태별로 이어서 갈 화면
    const next = { review: '/review', preview: '/preview', ready: '/download', downloaded: '/download' }
    const tone = { review: 'yellow', preview: 'gray', ready: 'green', downloaded: 'gray' }
    const btn = { review: '이어서 하기', preview: '이어서 하기', ready: '다운로드', downloaded: '다시 받기' }
    return `
      ${header()}
      <main class="page">
        <div class="title-row">
          <div>
            <h1>변환 작업</h1>
            <p class="sub">${LIVE ? '작업지침서를 올리고 검수해 교육 영상·미니게임·퀴즈를 만드세요.' : '작업지침서 PDF를 올리면 교육 영상·미니게임·퀴즈가 든 오프라인 HTML 묶음으로 바꿔 드려요.'}</p>
          </div>
          <a href="#/upload" class="btn primary big">+ 새 매뉴얼 변환</a>
        </div>
        ${LIVE ? '' : noStoreBanner()}
        <ul class="list" id="jobs">
          ${LIVE ? '<li class="list-row muted">불러오는 중…</li>' : SAMPLE_JOBS.map((j) => `
            <li class="list-row">
              <span class="doc-icon">📄</span>
              <div class="grow"><strong>${j.name}</strong><div class="muted">${j.rev} · ${j.date}</div></div>
              <span class="badge ${tone[j.status]}">${j.label}</span>
              <a href="#${next[j.status]}" class="btn ${j.status === 'ready' || j.status === 'downloaded' ? '' : 'primary'}">${btn[j.status]}</a>
            </li>`).join('')}
        </ul>
        ${LIVE ? '' : '<p class="muted small">다운로드한 작업도 7일 동안은 남아 있어 다시 받을 수 있어요. 그 뒤에는 서버에서 지워지고 목록에서 사라져요.</p>'}
      </main>`
  },
  async mount() {
    bindLogout()
    if (!LIVE) return
    // 실제 목록: GET /api/manuals
    const box = document.getElementById('jobs')
    try {
      const rows = await Api.manuals()
      if (!document.body.contains(box)) return
      box.innerHTML = rows.length ? rows.map((m) => {
        const st = MANUAL_STATUS[m.status] || { label: m.status, tone: 'gray', next: '/review', btn: '열기' }
        return `
          <li class="list-row">
            <span class="doc-icon">📄</span>
            <div class="grow"><strong>${esc(m.process)}</strong><div class="muted">${esc(m.version)} · ${ymd(m.created)} · ${esc(m.filename)}</div></div>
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
