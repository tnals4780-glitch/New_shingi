// CVT_DOWNLOAD_01 다운로드·삭제: 결과물을 받으면 우리 서버의 원본·결과물을 지운다
let downloadState = { deleted: false }

Pages['/download'] = {
  title: '다운로드',
  render() {
    const job = Store.job || { name: '판넬 조립 작업지침서', rev: 'Rev.3' }
    const fileName = `${job.name}_${job.rev}_교육콘텐츠.zip`
    if (downloadState.deleted) {
      return `
        ${header()}
        <main class="page narrow">
          ${steps(4)}
          <div class="done-box">
            <div class="big-icon">✓</div>
            <h1>다운로드하고 삭제했어요</h1>
            <p class="sub">올린 매뉴얼과 만든 결과물은 WI-Sync 서버에서 모두 지웠어요. 받은 파일은 회사에서 보관해 주세요.</p>
            <div class="card left">
              <div class="row-between"><span>원본 PDF</span><span class="badge gray">삭제됨</span></div>
              <div class="row-between"><span>추출 데이터·검수 내용</span><span class="badge gray">삭제됨</span></div>
              <div class="row-between"><span>교육 콘텐츠 묶음</span><span class="badge gray">삭제됨</span></div>
            </div>
            <a href="#/home" class="btn primary big" id="home">변환 작업으로</a>
          </div>
        </main>`
    }
    return `
      ${header()}
      <main class="page narrow">
        ${steps(3)}
        <h1>다운로드</h1>
        <p class="sub">완성된 교육 콘텐츠를 받아 가세요. 받으면 WI-Sync 서버에서 바로 지워져요.</p>
        <div class="card file-card">
          <span class="doc-icon">🗂️</span>
          <div class="grow">
            <strong>${fileName}</strong>
            <div class="muted small">오프라인 HTML 묶음 · 교육 영상 5장면 · 미니게임 · 퀴즈 ${QUIZ.length}문제 · 약 18MB</div>
          </div>
        </div>
        <div class="card">
          <strong>받은 다음에는</strong>
          <ol class="small">
            <li>압축을 풀고 <b>index.html</b>을 열면 바로 교육을 시작할 수 있어요.</li>
            <li>사내 PC·태블릿 어디서나 인터넷 없이 열려요.</li>
            <li>작업자 학습 결과는 우리에게 오지 않아요. 필요하면 회사 시스템에 연결해 주세요.</li>
          </ol>
        </div>
        <div class="notice orange small">⏱ 다운로드하지 않으면 <b id="countdown">23:59:59</b> 뒤 자동으로 삭제돼요.</div>
        <div class="bottom-btns">
          <button class="btn big" id="later">나중에 받기</button>
          <button class="btn primary big" id="download">다운로드하고 서버에서 삭제</button>
        </div>
        <p class="hint">시제품: 진짜 zip 대신 예시 HTML 파일 하나를 내려받아요.</p>
      </main>`
  },
  mount() {
    bindLogout()
    if (downloadState.deleted) {
      document.getElementById('home').onclick = () => { downloadState.deleted = false }
      return
    }
    // 남은 시간 표시 (화면을 떠나면 멈춘다)
    let left = 24 * 3600 - 1
    const el = document.getElementById('countdown')
    const timer = setInterval(() => {
      if (!document.body.contains(el)) return clearInterval(timer)
      left -= 1
      const h = String(Math.floor(left / 3600)).padStart(2, '0')
      const m = String(Math.floor((left % 3600) / 60)).padStart(2, '0')
      const s = String(left % 60).padStart(2, '0')
      el.textContent = `${h}:${m}:${s}`
    }, 1000)

    document.getElementById('later').onclick = () => go('/home')
    document.getElementById('download').onclick = () => {
      if (!confirm('다운로드하면 서버의 원본과 결과물이 지워져요. 계속할까요?')) return
      // 예시 오프라인 HTML 파일을 만들어 내려받기
      const job = Store.job || { name: '판넬 조립 작업지침서' }
      const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${job.name} 교육</title>
<body style="font-family:sans-serif;max-width:720px;margin:40px auto">
<h1>${job.name} · 교육 콘텐츠 (예시)</h1><p>WI-Sync 시제품이 만든 예시 파일입니다. 실제로는 영상·미니게임·퀴즈가 든 zip 묶음입니다.</p>
<ol>${VIDEO_STEPS.map((v) => `<li>${v.caption}</li>`).join('')}</ol></body></html>`
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
      a.download = "wisync_course_sample.html" // 한글 파일명은 일부 브라우저에서 깨져서 영문으로
      document.body.appendChild(a)
      a.click()
      a.remove()
      clearInterval(timer)
      downloadState.deleted = true
      render()
    }
  },
}
