// COM_LOGIN_01 로그인 (이메일·비밀번호)
Pages['/login'] = {
  title: '로그인',
  render() {
    return `
      <main class="login">
        ${themeToggle('float')}
        <form class="login-box" id="form">
          <div class="login-title">WI-Sync</div>
          <div class="sub center">매뉴얼을 교육 콘텐츠로 바꿔 드려요</div>
          <label>${LIVE ? '아이디' : '이메일'}<input id="email" type="${LIVE ? 'text' : 'email'}" placeholder="${LIVE ? '아이디' : 'name@example.com'}" autocomplete="username" autofocus /></label>
          <label>비밀번호<input id="pw" type="password" placeholder="비밀번호" /></label>
          <div class="error" id="error"></div>
          <button class="btn primary big" id="submit" disabled>로그인</button>
          <div class="center small login-links"><a href="#/pwfind">비밀번호 찾기</a> · 처음이신가요? <a href="#/signup"><b>회원가입</b></a></div>
          <p class="hint">${LIVE
            ? '서버 계정으로 로그인해요. 지금 서버는 아이디만 받아서, 이메일 로그인은 백엔드가 바뀌면 맞출게요.'
            : '시제품: 아무 이메일·비밀번호나 넣으면 들어가요. 비밀번호 x는 실패 예시, xxxxx는 5회 실패 잠금 예시.'}</p>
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
          resetLesson()
          reviewState = freshReview()
          previewState = freshPreview()
          Store.job = null
          Store.company = { name: '', manager: me.username, role: me.role }
          const back = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login')
          go(me.role === 'admin' ? (back || '/home') : '/pkg')
        } catch (err) {
          document.getElementById('error').textContent = err.message
          submit.disabled = false
        }
        return
      }
      if (pw.value === 'xxxxx') {
        document.getElementById('error').textContent = '5회 틀려서 10분 동안 로그인할 수 없어요. 10분 뒤 다시 시도하거나 비밀번호 찾기를 이용해 주세요.'
        return
      }
      if (pw.value === 'x') {
        document.getElementById('error').textContent = '이메일 또는 비밀번호가 맞지 않아요. (5회 틀리면 10분 동안 잠겨요)'
        return
      }
      Store.company = Store.company || { name: '', manager: '김OO', email: email.value }
      const back = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login')
      go(back || '/home') // 로그인 전에 열려던 화면이 있으면 그리로 돌아간다
    }
  },
}
