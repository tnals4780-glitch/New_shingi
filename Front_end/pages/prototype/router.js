// 라우터: 주소창의 # 뒤 경로(#/login, #/home …)를 보고 맞는 화면을 그린다.
// 서버 없이 index.html을 더블클릭해도 동작하도록 해시(#) 방식을 쓴다.

// 로그인 없이 볼 수 있는 화면 (/pkg… 결과물 화면도 로그인 없이 연다)
const PUBLIC_ROUTES = ['/', '/login', '/signup']

function render() {
  const path = location.hash.replace('#', '') || '/'
  const page = Pages[path]

  if (!page) return go('/') // 없는 주소는 화면 목록으로

  // 로그인 안 했으면 로그인 화면으로 보낸다
  if (!PUBLIC_ROUTES.includes(path) && !path.startsWith('/pkg') && !Store.company) return go('/login')

  document.title = `${page.title} · WI-Sync`
  document.getElementById('app').innerHTML = page.render()
  window.scrollTo(0, 0)
  if (page.mount) page.mount() // 버튼 클릭 등 동작 연결
}

// 다른 화면으로 이동
function go(path) {
  location.hash = '#' + path
}

window.addEventListener('hashchange', render)
window.addEventListener('DOMContentLoaded', render)
