// 시제품 ↔ 백엔드(FastAPI) 연결
// - 서버 주소(http://…/assets/pages/prototype/)로 열면 실제 API(/api/…)를 쓴다.
// - index.html을 더블클릭(file://)하면 예전처럼 가짜 데이터로만 움직인다. 슬라이드 캡처도 이 방식.
// 요청·응답 형식은 PM/docs/WEB_API.md, 실제 구현은 Back_end/app/api/training.py 기준.

const LIVE = location.protocol === 'http:' || location.protocol === 'https:'

const Api = {
  // 공통 요청. 실패하면 서버가 보낸 detail 문구로 Error를 던진다. 401이면 로그인 화면으로 보낸다.
  async call(path, { method = 'GET', data } = {}) {
    const json = data !== undefined && !(data instanceof FormData)
    const res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: json ? { 'Content-Type': 'application/json' } : undefined,
      body: json ? JSON.stringify(data) : data,
    })
    const body = await res.json().catch(() => ({}))
    if (res.status === 401 && path !== '/login') {
      sessionStorage.clear()
      go('/login')
    }
    if (!res.ok) {
      const err = new Error(typeof body.detail === 'string' ? body.detail : '요청을 처리하지 못했어요. 입력값을 확인해 주세요.')
      err.status = res.status
      throw err
    }
    return body
  },

  login: (username, password) => Api.call('/login', { method: 'POST', data: { username, password } }),
  session: () => Api.call('/session'),
  logout: () => Api.call('/logout', { method: 'POST' }).catch(() => {}),
  manuals: () => Api.call('/manuals'),
  manual: (id) => Api.call('/manuals/' + encodeURIComponent(id)),
  upload: (form) => Api.call('/manuals', { method: 'POST', data: form }),
  removeManual: (id) => Api.call('/manuals/' + encodeURIComponent(id), { method: 'DELETE' }),
  review: (id, steps, revision, approve = false) =>
    Api.call(`/manuals/${encodeURIComponent(id)}/review`, { method: 'PUT', data: { steps, revision, approve } }),
  generate: (id, data) => Api.call(`/manuals/${encodeURIComponent(id)}/generate`, { method: 'POST', data }),
  courses: () => Api.call('/courses'),
  course: (id) => Api.call('/courses/' + encodeURIComponent(id)),
  publish: (id) => Api.call('/courses/' + encodeURIComponent(id) + '/publish', { method: 'POST' }),
  player: (id, kind) => `?course=${encodeURIComponent(id)}#/pkg/${kind}`,
  analysis: (id) => `/api/manuals/${encodeURIComponent(id)}/analysis.json`,
  pageImage: (id, page) => `/api/manuals/${encodeURIComponent(id)}/pages/${page}`,
  photo: (id, name) => `/api/manuals/${encodeURIComponent(id)}/photos/${encodeURIComponent(name)}`,
  videoUrl: (id) => `/api/courses/${encodeURIComponent(id)}/video`,
}

// 서버의 확인 필요 문구(issues)를 화면설계서의 4가지 분류로 나눈다.
// 백엔드가 분류를 따로 주지 않아서 문구의 낱말로 고른다. 분류 API가 생기면 이 함수만 바꾸면 된다.
function issueType(text) {
  if (/이름|명칭|용어/.test(text)) return '이름이 다름'
  if (/다릅니다|달라|여러 개|서로/.test(text)) return '값이 다름'
  if (/없습니다|없어|비어|빠/.test(text)) return '값이 없음'
  return '뜻이 애매함'
}

// 매뉴얼 상태 → 홈 목록 표시
const MANUAL_STATUS = {
  draft: { label: '검토 전', tone: 'yellow', next: '/review', btn: '이어서 하기' },
  needs_review: { label: '확인 필요', tone: 'yellow', next: '/review', btn: '이어서 하기' },
  approved: { label: '확인 완료', tone: 'green', next: '/preview', btn: '미리보기' },
  unreadable: { label: '읽기 실패', tone: 'red', next: '/upload', btn: '다시 올리기' },
}

// 서버에 아직 API가 없어 가짜 데이터로 보여 주는 화면에 붙이는 안내
function mockBanner(what) {
  return LIVE ? `<div class="notice orange small">이 화면은 아직 서버와 연결되지 않았어요. ${what} API가 생기면 연결할 예정이라 지금은 예시 데이터예요.</div>` : ''
}

// 서버(LIVE)에 아직 API가 없는 기능: 숨기지 않고 보여 주되 "서버 기능 없음" 표시를 붙인다(원인을 찾기 쉽게).
function noApi(what) {
  return LIVE ? `<span class="badge orange no-api" title="서버에 이 기능의 API가 아직 없어요">서버 기능 없음: ${what}</span>` : ''
}

// 화면 문자열에 사용자 입력을 넣을 때 HTML로 해석되지 않게 바꾼다
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

// 날짜(초 단위) → 2026.12.16
function ymd(seconds) {
  if (!seconds) return ''
  const d = new Date(seconds * 1000)
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
}
