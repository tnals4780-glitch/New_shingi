// 라우터: 주소창의 # 뒤 경로(#/login, #/home …)를 보고 맞는 화면을 그린다.
// 서버 없이 index.html을 더블클릭해도 동작하도록 해시(#) 방식을 쓴다.
// 서버 주소로 열면 각 화면이 services/prototype-api.js로 실제 API를 부른다.

// 로그인 없이 볼 수 있는 화면 (/pkg… 결과물 화면도 로그인 없이 연다)
const PUBLIC_ROUTES = ['/', '/login', '/signup', '/pwfind', '/pwreset']

function render() {
  const path = location.hash.replace('#', '') || '/'
  if (window.trainingPackage && (!path.startsWith('/pkg') || !Pages[path] || !pkgLearner && path !== '/pkg/who')) return go('/pkg/who')
  if (window.trainingPackage && path === '/pkg/done' && !pkgState.wrong) return go('/pkg')
  if (LIVE && path === '/') return go(Store.company ? '/home' : '/login')
  if (LIVE && path.startsWith('/pkg')) {
    if (!Store.company) return go('/login')
    if (Store.company.role === 'admin') return go('/home')
    if (path !== '/pkg' && (!lesson || ['/pkg/pretest','/pkg/who'].includes(path) ||
        (path === '/pkg/done' && !pkgState.wrong))) return go('/pkg')
  }
  if (LIVE && Store.company && Store.company.role !== 'admin' && !path.startsWith('/pkg') &&
      !['/login','/me'].includes(path)) return go('/pkg')
  const page = Pages[path]

  if (!page) return go('/') // 없는 주소는 화면 목록으로

  // 로그인 안 했으면 로그인 화면으로 보낸다
  if (!PUBLIC_ROUTES.includes(path) && !path.startsWith('/pkg') && !Store.company) { sessionStorage.setItem('after-login', path); return go('/login') }

  document.title = `${page.title} · WI-Sync`
  document.getElementById('app').innerHTML = page.render()
  window.scrollTo(0, 0)
  // 막대 길이처럼 계산한 모양은 data-w(너비)·data-left(위치)로 받아 여기서 적용한다.
  // (서버 보안 정책이 HTML 안의 style="…"을 막기 때문)
  document.querySelectorAll('[data-w]').forEach((el) => (el.style.width = el.dataset.w))
  document.querySelectorAll('[data-left]').forEach((el) => (el.style.left = el.dataset.left))
  if (page.mount) page.mount() // 버튼 클릭 등 동작 연결
}

// 다른 화면으로 이동
function go(path) {
  location.hash = '#' + path
}

window.addEventListener('hashchange', render)
window.addEventListener('DOMContentLoaded', render)

// "슬라이드로 보기" 버튼은 시연용(파일로 열 때)만. 서버에 연결된 화면에서는 내용을 가리지 않게 없앤다.
window.addEventListener('DOMContentLoaded', () => {
  const toggle = document.querySelector('.slide-toggle')
  if (LIVE && toggle) toggle.remove()
})
