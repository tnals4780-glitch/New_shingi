// COM_LOGIN_01 로그인 (이메일·비밀번호)
Pages['/login'] = {
  title: '로그인',
  render() {
    return `
      <main class="login">
        <form class="login-box" id="form">
          <div class="login-title">WI-Sync</div>
          <div class="sub center">매뉴얼을 교육 콘텐츠로 바꿔 드려요</div>
          <label>${LIVE ? '아이디' : '이메일'}<input id="email" type="${LIVE ? 'text' : 'email'}" placeholder="${LIVE ? '아이디' : 'name@example.com'}" autocomplete="username" autofocus /></label>
          <label>비밀번호<input id="pw" type="password" placeholder="비밀번호" /></label>
          <div class="error" id="error"></div>
          <button class="btn primary big" id="submit" disabled>로그인</button>
          ${LIVE ? '' : '<div class="center small">처음이신가요? <a href="#/signup"><b>회원가입</b></a></div>'}
          <p class="hint">${LIVE
            ? '기존 WI-Sync 계정으로 로그인하세요.'
            : '시제품: 아무 이메일·비밀번호나 넣으면 들어가요. 비밀번호 x는 실패 예시.'}</p>
        </form>
      </main>`
  },
  mount() {
    const email = document.getElementById('email')
    const pw = document.getElementById('pw')
    const submit = document.getElementById('submit')
    // 빈 칸이면 로그인 버튼을 누를 수 없다
    const check = () => { submit.disabled = !(email.value.trim() && pw.value.trim()) }
    email.oninput = check
    pw.oninput = check

    document.getElementById('form').onsubmit = async (e) => {
      e.preventDefault()
      if (LIVE) {
        // 실제 로그인: POST /api/login → 세션 쿠키
        submit.disabled = true
        try {
          const me = await Api.login(email.value.trim(), pw.value)
          enterTeamHome(me)
        } catch (err) {
          document.getElementById('error').textContent = err.message
          submit.disabled = false
        }
        return
      }
      if (pw.value === 'x') {
        document.getElementById('error').textContent = '이메일 또는 비밀번호가 맞지 않아요'
        return
      }
      Store.company = Store.company || { name: '', manager: '김OO', email: email.value }
      go('/home')
    }
  },
}

function enterTeamHome(me) {
  Store.company = { name: '', manager: me.username, role: me.role }
  if (me.role !== 'admin' || new URLSearchParams(location.search).get('next') === 'training') {
    location.replace('/training')
  } else {
    go('/home')
  }
}
