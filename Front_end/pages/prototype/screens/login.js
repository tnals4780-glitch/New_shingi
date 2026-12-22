// COM_LOGIN_01 로그인 (이메일·비밀번호)
Pages['/login'] = {
  title: '로그인',
  render() {
    return `
      <main class="login">
        ${themeToggle('float')}
        <form class="login-box" id="form">
          <div class="login-title">${BRAND_LOGO}</div>
          <div class="sub center">매뉴얼을 교육 콘텐츠로 바꿔 드려요</div>
          <label>${LIVE ? '아이디' : '이메일'}<input id="email" type="${LIVE ? 'text' : 'email'}" placeholder="${LIVE ? '아이디' : 'name@example.com'}" autocomplete="username" autofocus /></label>
          <label>비밀번호<input id="pw" type="password" placeholder="비밀번호" /></label>
          <div id="initial" hidden>
            <label>새 비밀번호 (문자와 숫자 포함 12자 이상)<input id="nextPw" type="password" autocomplete="new-password" /></label>
            <label>새 비밀번호 확인<input id="repeatPw" type="password" autocomplete="new-password" /></label>
          </div>
          <div class="error" id="error"></div>
          <button class="btn primary big" id="submit" disabled>로그인</button>
          <div class="center small login-links"><a href="#/pwfind">비밀번호 찾기</a> · 처음이신가요? <a href="#/signup"><b>회원가입</b></a></div>
          <p class="hint">${LIVE
            ? '기존 WI-Sync 계정의 아이디와 비밀번호를 입력하세요.'
            : '시제품: 아무 이메일·비밀번호나 넣으면 들어가요. 비밀번호 x는 실패 예시, xxxxx는 여러 번 틀려 잠시 막힌 예시.'}</p>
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
          const initial = document.getElementById('initial')
          const next = document.getElementById('nextPw').value
          if (!initial.hidden && (!next || next !== document.getElementById('repeatPw').value)) {
            throw new Error('새 비밀번호를 두 번 동일하게 입력하세요.')
          }
          const me = await Api.login(email.value.trim(), pw.value, initial.hidden ? undefined : next)
          enterTeamHome(me)
        } catch (err) {
          if (err.status === 409) {
            document.getElementById('initial').hidden = false
            submit.textContent = '암호 변경 후 로그인'
          }
          document.getElementById('error').textContent = err.message
          submit.disabled = false
        }
        return
      }
      if (pw.value === 'xxxxx') {
        document.getElementById('error').textContent = '잠시 로그인할 수 없어요. 10분 뒤 다시 시도하거나 비밀번호 찾기를 이용해 주세요.'
        return
      }
      if (pw.value === 'x') {
        document.getElementById('error').textContent = '이메일 또는 비밀번호가 맞지 않아요.'
        return
      }
      Store.company = Store.company || { name: '', manager: '김OO', email: email.value, verified: true }
      const back = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login')
      go(back || '/home') // 로그인 전에 열려던 화면이 있으면 그리로 돌아간다
    }
  },
}

function enterTeamHome(me) {
  Store.company = { name: '', manager: me.username, role: me.role }
  const back = sessionStorage.getItem('after-login')
  sessionStorage.removeItem('after-login')
  go(back || '/home')
}
