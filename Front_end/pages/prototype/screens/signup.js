// COM_SIGNUP_01 회원가입 (일반 회원가입)
// 회사·사번 없이 이메일을 아이디로 쓰는 일반 가입이다.
Pages['/signup'] = {
  title: '회원가입',
  render() {
    if (LIVE) return `<main class="page narrow">${BRAND_LOGO}<h1>회원가입</h1><p>계정은 사내 관리자가 발급합니다.</p><a class="btn" href="#/login">로그인</a></main>`
    return `
      <main class="login">
        ${themeToggle('float')}
        <form class="login-box wide" id="form" novalidate>
          ${BRAND_LOGO}
          <div class="login-title">회원가입</div>
          ${LIVE ? '<div class="notice orange small">회원가입 API가 아직 없어 가입할 수 없어요. 관리자가 만든 계정으로 로그인해 주세요.</div>' : ''}
          <div class="sub center">이메일로 간단하게 가입해요.</div>
          <label>이메일 (아이디)<input id="email" type="email" placeholder="name@example.com" autocomplete="email" /></label>
          <div class="two">
            <label>비밀번호<input id="pw" type="password" placeholder="8자 이상, 영문+숫자" autocomplete="new-password" /></label>
            <label>비밀번호 확인<input id="pw2" type="password" placeholder="한 번 더" autocomplete="new-password" /></label>
          </div>
          <label>이름<input id="name" placeholder="홍길동" autocomplete="name" /></label>
          <div class="agree">
            <label class="check all"><input type="checkbox" id="agreeAll" /> 전체 동의</label>
            <label class="check"><input type="checkbox" class="ag" data-need="1" /> 서비스 이용약관 동의 (필수)</label>
            <div class="check-row"><label class="check"><input type="checkbox" class="ag" data-need="1" /> 개인정보 수집·이용 동의 (필수)</label><a href="#/signup" class="small" id="privacy">개인정보 처리방침 보기</a></div>
            <label class="check"><input type="checkbox" class="ag" data-need="1" /> 올린 매뉴얼과 만든 자료는 자동 삭제됨을 확인: 올린 날부터 7일 안에 받지 않으면 삭제, 받으면 받은 날부터 7일 뒤 삭제 (필수)</label>
            <label class="check"><input type="checkbox" class="ag" /> 새 기능·이벤트 소식 받기 (선택)</label>
          </div>
          <div class="error" id="error"></div>
          <button class="btn primary big">가입하고 인증 메일 받기</button>
          <div class="center small">이미 가입했나요? <a href="#/login"><b>로그인</b></a></div>
        </form>
      </main>`
  },
  mount() {
    if (LIVE) return
    const $ = (id) => document.getElementById(id)
    const fail = (msg) => ($('error').textContent = msg)
    const boxes = [...document.querySelectorAll('.ag')]
    // 전체 동의: 누르면 모두 체크/해제, 하나라도 빠지면 전체 동의 해제
    $('agreeAll').onchange = (e) => boxes.forEach((b) => (b.checked = e.target.checked))
    boxes.forEach((b) => (b.onchange = () => ($('agreeAll').checked = boxes.every((x) => x.checked))))

    $('form').onsubmit = (e) => {
      e.preventDefault()
      const email = $('email').value.trim()
      if (!email || !$('pw').value || !$('pw2').value || !$('name').value.trim()) return fail('필수 칸을 모두 채워 주세요.')
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('이메일 형식이 맞지 않아요.')
      if (email === 'test@test.com') return fail('이미 가입된 이메일이에요.') // 시제품: 중복 예시
      if ($('pw').value.length < 8 || !/[A-Za-z]/.test($('pw').value) || !/\d/.test($('pw').value)) return fail('비밀번호는 영문과 숫자를 섞어 8자 이상이에요.')
      if ($('pw').value !== $('pw2').value) return fail('비밀번호가 서로 달라요.')
      if (boxes.some((b) => b.dataset.need && !b.checked)) return fail('필수 항목에 동의해 주세요.')
      if (LIVE) return fail('회원가입 API가 아직 없어요. 관리자가 만든 계정으로 로그인해 주세요.')
      // 이메일 인증: 메일의 링크를 눌러야 매뉴얼을 올릴 수 있다 (시제품: 안내만 보여 주고 "인증했어요"로 넘어감)
      Store.company = { name: '', manager: $('name').value.trim(), email, verified: false }
      $('form').innerHTML = `${BRAND_LOGO}<div class="login-title">인증 메일을 보냈어요</div>
        <p class="sub center"><b>${email}</b>로 보낸 메일의 링크를 누르면 가입이 끝나요. 링크는 24시간 동안 쓸 수 있어요.</p>
        <a href="#/home" class="btn primary big" id="verified">인증했어요 (시제품)</a>
        <a href="#/home" class="btn big">인증 전에 둘러보기 (업로드는 잠겨요)</a>
        <div class="center small">메일이 안 왔나요? <a href="#/signup">다시 보내기</a></div>`
      $('verified').onclick = () => { Store.company = { ...Store.company, verified: true } }
    }
  },
}
