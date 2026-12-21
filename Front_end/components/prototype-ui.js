// 여러 화면에서 같이 쓰는 부품 (머리글, 단계 표시, 회색 자리표시)

// ── 다크 모드 (화면 테마 전환) ──────────────────────────────
// 처음에는 기기 설정(밝게/어둡게)을 따르고, 사용자가 버튼을 누르면 그 선택을 이 브라우저에 기억한다.
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

const THEME_KEY = 'wisync-theme'
let chosenTheme = null // 저장소를 못 쓰는 환경에서도 이번 화면에서는 고른 값이 유지되게
function currentTheme() {
  if (chosenTheme) return chosenTheme
  let saved = null; try { saved = localStorage.getItem(THEME_KEY) } catch (e) {}
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
function applyTheme(t) { document.documentElement.dataset.theme = t }
applyTheme(currentTheme()) // 화면을 그리기 전에 먼저 적용해 깜빡임을 막는다

// 머리글 오른쪽 끝의 해·달 버튼. 지금이 밝은 화면이면 달(어둡게), 어두운 화면이면 해(밝게)를 보여 준다.
function themeToggle(extra = '') {
  const dark = currentTheme() === 'dark'
  const label = dark ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'
  const icon = dark
    ? '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></g></svg>'
    : '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="currentColor"/></svg>'
  return `<button type="button" class="theme-toggle ${extra}" data-theme-toggle aria-label="${label}" title="${label}">${icon}</button>`
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-theme-toggle]')
  if (!b) return
  const next = currentTheme() === 'dark' ? 'light' : 'dark'
  chosenTheme = next
  try { localStorage.setItem(THEME_KEY, next) } catch (e) {}
  applyTheme(next)
  document.querySelectorAll('[data-theme-toggle]').forEach((x) => { x.outerHTML = themeToggle(x.classList.contains('float') ? 'float' : '') })
})

// 로그인 후 머리글
function header() {
  const c = Store.company || { name: '' }
  const manager = !LIVE || c.role === 'admin'
  const on = (p) => (location.hash.startsWith('#' + p) ? 'active' : '')
  return `
    <header class="topbar">
      <a href="${manager ? '#/home' : '/training'}" class="logo">WI-Sync</a>
      ${c.name ? `<span class="role">${esc(c.name)}</span>` : ''}
      <nav class="menu">${manager ? `<a href="#/home" class="${on('/home') || on('/upload') || on('/review') || on('/preview') || on('/download') || on('/edit')}">변환 작업</a>` : ''}
        ${LIVE ? `<a href="/training">교육 강좌</a>` : ''}
        <a href="#/results" class="${on('/results')}">${LIVE ? '학습 기록' : '학습 결과'}</a>
        ${LIVE ? `${manager ? `<a href="#/accounts" class="${on('/accounts')}">계정 관리</a>` : ''}
          ${c.role !== 'learner' ? `<a href="#/requests" class="${on('/requests')}">게시 요청</a>` : ''}` : ''}</nav>
      <div class="spacer"></div>
      <a href="#/me" class="me" id="meLink" title="내 정보">${esc(c.manager || '')} 님</a>
      <a href="#/login" class="logout" id="logout">로그아웃</a>
      ${themeToggle()}
    </header>`
}

// 변환 4단계 (업로드 → 내용 확인 → 미리보기 → 다운로드)
function steps(current) {
  const list = ['① 매뉴얼 업로드', '② 내용 확인', '③ 미리보기', '④ 다운로드']
  return `<div class="steps">${list
    .map((s, i) => `<div class="${i === current ? 'now' : i < current ? 'done' : ''}">${s}</div>`)
    .join('')}</div>`
}

// 7일 임시 보관 안내 띠
function noStoreBanner() {
  return `<div class="notice blue small">🔒 올린 매뉴얼과 만든 자료는 서버에 잠시만 두고 자동 삭제해요. 올린 날부터 7일 안에 받지 않으면 삭제, 받으면 받은 날부터 7일 뒤 삭제(최대 14일)예요. 삭제 하루 전에 메일로 알려 드리고, 작업은 올린 본인만 볼 수 있어요.</div>`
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
    sessionStorage.clear()
    go('/login')
  }
}
