// COM_LOGIN_01 로그인 (아이디·비밀번호)
Pages['/login'] = {
  title: '로그인',
  render() {
    return `
      <main class="login">
        <form class="login-box" id="form">
          <div class="login-title">WI-Sync</div>
          <div class="sub center">매뉴얼을 교육 콘텐츠로 바꿔 드려요</div>
          <label>아이디<input id="username" placeholder="아이디 (사번)" autofocus /></label>
          <label>비밀번호<input id="pw" type="password" placeholder="비밀번호" /></label>
          <div class="error" id="error"></div>
          <button class="btn primary big" id="submit" disabled>로그인</button>
          <div class="center small">계정은 관리자가 만들어 드려요.</div>
          <p class="hint">시제품: 아무 아이디·비밀번호나 넣으면 들어가요. 비밀번호 x는 실패 예시.</p>
        </form>
      </main>`
  },
  mount() {
    const username = document.getElementById('username')
    const pw = document.getElementById('pw')
    const submit = document.getElementById('submit')
    // 빈 칸이면 로그인 버튼을 누를 수 없다
    const check = () => { submit.disabled = !(username.value.trim() && pw.value.trim()) }
    username.oninput = check
    pw.oninput = check

    document.getElementById('form').onsubmit = (e) => {
      e.preventDefault()
      if (pw.value === 'x') {
        document.getElementById('error').textContent = '아이디 또는 비밀번호가 맞지 않습니다'
        return
      }
      Store.company = Store.company || { name: '(주)가나전기', manager: '김OO', empno: username.value }
      go('/home')
    }
  },
}
