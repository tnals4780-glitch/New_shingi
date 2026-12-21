// CVT_UPLOAD_01 매뉴얼 업로드
Pages['/upload'] = {
  title: '매뉴얼 업로드',
  render() {
    return `
      ${header()}
      <main class="page">
        ${steps(0)}
        <h1>매뉴얼 업로드</h1>
        <p class="sub">PDF를 올리고 이름·판·개정일만 입력하면 내용 정리가 시작돼요.</p>
        <div class="two-col">
          <label class="drop" id="drop">
            <input type="file" id="file" accept="application/pdf" hidden />
            <span id="dropText">PDF를 끌어 놓거나 눌러서 고르세요<br />
              <span class="muted small">텍스트형 PDF · 50MB·500쪽 이하 · ${LIVE ? '사내 서버에 저장' : '서버에 최대 7일 임시 보관'}</span></span>
          </label>
          <div class="card form">
            <label>매뉴얼 이름<input id="name" placeholder="예: 판넬 조립 작업지침서" /></label>
            <label>판<input id="rev" placeholder="예: Rev.3" /></label>
            <label>개정일<input id="date" type="date" /></label>
            <div class="error" id="error"></div>
            <button class="btn primary big" id="submit" disabled>업로드하고 정리 시작</button>
            <p class="muted small" id="afterHint">판·개정일은 결과 파일 이름과 작업자 화면 첫머리에 들어가 구판과 구별돼요.</p>
            <div id="progress" hidden>
              <div class="bar"><div id="bar" data-w="0%"></div></div>
              <p class="muted small" id="progressText"></p>
${LIVE ? '' : `
              <p class="muted small">창을 닫아도 변환은 계속돼요. 끝나면 홈 상태가 "확인할 항목 n개"로 바뀌어요.</p>
              <a href="#/home" class="btn" id="waitHome">홈에서 기다리기</a>
              `}
            </div>
          </div>
        </div>
      </main>`
  },
  mount() {
    bindLogout()
    const $ = (id) => document.getElementById(id)
    let fileName = ''
    let picked = null // 실제로 올릴 파일

    const check = () => { $('submit').disabled = !(fileName && $('name').value && $('rev').value && $('date').value) }
    ;['name', 'rev', 'date'].forEach((id) => ($(id).oninput = check))

    function pickFile(f) {
      if (!f) return
      // 시제품: PDF가 아니면 막는 예외만 흉내 낸다 (파일 내용은 읽지 않음)
      if (!f.name.toLowerCase().endsWith('.pdf')) {
        $('error').textContent = '지원하지 않는 파일이에요. PDF만 올릴 수 있어요.'
        return
      }
      if (LIVE && f.size > 50 * 1024 * 1024) {
        $('error').textContent = '50MB 이하 파일만 올릴 수 있어요.'
        return
      }
      $('error').textContent = ''
      const automaticName = fileName.replace(/\.pdf$/i, '')
      fileName = f.name
      picked = f
      $('drop').classList.add('has-file')
      $('dropText').innerHTML = `📄 ${esc(f.name)}<br><span class="muted small">눌러서 다른 파일 고르기</span>`
      if (!$('name').value || $('name').value === automaticName) $('name').value = f.name.replace(/\.pdf$/i, '')
      check()
    }
    $('file').onchange = (e) => pickFile(e.target.files[0])
    $('drop').ondragover = (e) => e.preventDefault()
    $('drop').ondrop = (e) => { e.preventDefault(); pickFile(e.dataTransfer.files[0]) }

    // 실제 업로드: POST /api/manuals (process=매뉴얼 이름, version=판, file)
    // 개정일은 아직 API에 칸이 없어 보내지 않는다.
    async function sendFile() {
      $('error').textContent = ''
      $('submit').hidden = true
      $('progress').hidden = false
      $('bar').style.width = '30%'
      $('progressText').textContent = 'PDF 올리고 텍스트·표·작업 단계를 정리하는 중…'
      const form = new FormData()
      form.append('process', $('name').value.trim())
      form.append('version', $('rev').value.trim())
      form.append('revision_date', $('date').value)
      form.append('file', picked)
      try {
        const m = await Api.upload(form)
        $('bar').style.width = '100%'
        Store.job = { id: m.id, name: m.process, rev: m.version }
        reviewState = freshReview()
        previewState = freshPreview()
        if (m.status === 'unreadable') throw new Error(m.error || '파일을 읽지 못했어요. 텍스트형 PDF인지 확인해 주세요.')
        setTimeout(() => go('/review'), 300)
      } catch (err) {
        $('error').textContent = err.message
        $('progress').hidden = true
        $('submit').hidden = false
      }
    }

    // 진행률을 흉내 내고 끝나면 내용 확인 화면으로 자동 이동
    $('submit').onclick = () => {
      if (LIVE) return sendFile()
      $('submit').hidden = true; $('afterHint').hidden = true
      $('progress').hidden = false
      const stages = ['차례 기다리는 중 · PDF 올리는 중', '텍스트·표 추출 중', '작업 단계별로 나누는 중', '오류·모순 찾는 중']
      let p = 0
      const timer = setInterval(() => {
        p += 5
        $('bar').style.width = p + '%'
        $('progressText').textContent = `${stages[Math.min(Math.floor(p / 25), 3)]}… ${p}%`
        if (p >= 100) {
          clearInterval(timer)
          Store.job = { name: $('name').value, rev: $('rev').value }
          setTimeout(() => go('/review'), 400)
        }
      }, 120)
    }
  },
}
