// 여러 화면에서 같이 쓰는 부품 (머리글, 단계 표시, 회색 자리표시)

// 로그인 후 머리글
function header() {
  const c = Store.company || { name: '' }
  const manager = !LIVE || c.role === 'admin'
  const on = (p) => (location.hash.startsWith('#' + p) ? 'active' : '')
  return `
    <header class="topbar">
      <a href="${manager ? '#/home' : '/training'}" class="logo">WI-Sync</a>
      ${c.name ? `<span class="role">${c.name}</span>` : ''}
      <nav class="menu">${manager ? `<a href="#/home" class="${on('/home') || on('/upload') || on('/review') || on('/preview') || on('/download') || on('/edit')}">변환 작업</a>` : ''}
        ${LIVE ? `<a href="/training">교육 강좌</a>
          <a href="#/results" class="${on('/results')}">학습 기록</a>
          ${manager ? `<a href="#/accounts" class="${on('/accounts')}">계정 관리</a>` : ''}
          ${c.role !== 'learner' ? `<a href="#/requests" class="${on('/requests')}">게시 요청</a>` : ''}` : ''}</nav>
      <div class="spacer"></div>
      <span class="me">${esc(c.manager)} 님</span>
      <a href="#/login" class="logout" id="logout">로그아웃</a>
    </header>`
}

// 변환 4단계 (업로드 → 내용 확인 → 미리보기 → 다운로드)
function steps(current) {
  const list = ['① 매뉴얼 업로드', '② 내용 확인', '③ 미리보기', '④ 다운로드']
  return `<div class="steps">${list
    .map((s, i) => `<div class="${i === current ? 'now' : i < current ? 'done' : ''}">${s}</div>`)
    .join('')}</div>`
}

// "우리는 보관하지 않아요" 안내 띠
function noStoreBanner() {
  return `<div class="notice blue small">🔒 올린 매뉴얼과 만든 결과물은 보관하지 않아요. 다운로드한 뒤 7일 동안 다시 받을 수 있고, 그다음 자동 삭제돼요. 받지 않아도 7일 뒤 삭제돼요.</div>`
}

function ph(label, cls = '') {
  return `<div class="ph ${cls}">${label}</div>`
}

// 로그아웃 버튼 연결 (로그인 후 화면마다 호출)
function bindLogout() {
  const el = document.getElementById('logout')
  if (el) el.onclick = async (event) => {
    event.preventDefault()
    if (LIVE) await Api.logout()
    Store.company = null
    Store.job = null
    go('/login')
  }
}
