// COM_PWFIND_01 비밀번호 찾기: 가입한 이메일로 재설정 링크(30분 유효)를 보낸다
let pwfindState = { sent: '' }
Pages['/pwfind'] = {
  title: '비밀번호 찾기',
  render() {
    if (LIVE) return '<main class="page narrow"><h1>비밀번호 찾기</h1><p>사내 관리자에게 계정 복구를 요청해 주세요.</p><a class="btn" href="#/login">로그인</a></main>'
    const sent = pwfindState.sent
    return `
      <main class="login">
        ${themeToggle('float')}
        <form class="login-box" id="form" novalidate>
          <div class="login-title">비밀번호 찾기</div>
          ${mockBanner('비밀번호 찾기')}
          <div class="sub center">가입한 이메일로 비밀번호를 새로 만드는 링크를 보내 드려요.</div>
          <label>가입한 이메일<input id="email" type="email" placeholder="name@example.com" autocomplete="email" value="${esc(sent)}" /></label>
          <div class="error" id="error"></div>
          ${sent ? `<div class="notice green small" role="status" id="sentBox">${esc(sent)}로 링크를 보냈어요. 링크는 <b>30분</b> 동안만 쓸 수 있어요. 메일이 안 보이면 스팸함을 확인해 주세요.</div>` : ''}
          <button class="btn primary big" id="submit">${sent ? '링크 다시 보내기' : '재설정 링크 보내기'}</button>
          ${sent ? '<div class="center small"><a href="#/pwreset">메일의 링크 열기 (시제품)</a></div>' : ''}
          <div class="center small"><a href="#/login" id="toLogin">‹ 로그인으로 돌아가기</a></div>
          <p class="hint">가입하지 않은 이메일이어도 같은 안내를 보여 줘요. (가입 여부를 알려 주지 않기 위해)</p>
        </form>
      </main>`
  },
  mount() {
    if (LIVE) return
    const $ = (id) => document.getElementById(id)
    $('form').onsubmit = (e) => {
      e.preventDefault()
      const email = $('email').value.trim()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('error').textContent = '이메일 형식이 맞지 않아요. 예: name@example.com'; return }
      pwfindState.sent = email; render()
    }
    $('toLogin').onclick = () => { pwfindState.sent = '' }
  },
}

// COM_MYINFO_01 내 정보: 비밀번호 변경, 회원 탈퇴(내 작업·자료를 서버에서 바로 삭제)
let meState = { saved: false, leaving: false, mail: [true, true, true] }
Pages['/me'] = {
  title: '내 정보',
  render() {
    const c = Store.company || { manager: '김OO', email: 'kim@example.com' }
    if (LIVE) return `${header()}<main class="page narrow"><h1>내 정보</h1><p id="session" role="status">불러오는 중…</p></main>`
    const jobs = SAMPLE_JOBS.length
    return `
      ${header()}
      <main class="page narrow">
        ${mockBanner('내 정보')}
        <h1>내 정보</h1>
        <p class="sub">비밀번호를 바꾸고, 알림 메일을 고르고, 탈퇴할 수 있어요.</p>
        <div class="card form" id="info">
          <div class="row-between"><span class="muted">이메일 (아이디)</span><strong>${esc(c.email || 'kim@example.com')}</strong></div>
          <div class="row-between"><span class="muted">이름</span><strong>${esc(c.manager || '김OO')}</strong></div>
        </div>
        <div class="card form" id="pwCard">
          <h2>비밀번호 변경</h2>
          <label>지금 비밀번호<input id="pw0" type="password" autocomplete="current-password" /></label>
          <div class="two">
            <label>새 비밀번호<input id="pw1" type="password" placeholder="8자 이상, 영문+숫자" autocomplete="new-password" /></label>
            <label>새 비밀번호 확인<input id="pw2" type="password" autocomplete="new-password" /></label>
          </div>
          <div class="error" id="error"></div>
          ${meState.saved ? '<div class="notice green small" role="status">비밀번호를 바꿨어요. 다른 기기에서는 다시 로그인해 주세요.</div>' : ''}
          <button class="btn primary" id="pwSave">비밀번호 바꾸기</button>
        </div>
        <div class="card form" id="mailCard">
          <h2>알림 메일</h2>
          ${['변환이 끝나 확인할 항목이 생기면', '영상·게임·퀴즈를 다 만들면', '자동 삭제 하루 전'].map((t, i) => `<label class="check"><input type="checkbox" class="mail" data-i="${i}" ${meState.mail[i] ? 'checked' : ''} /> ${t}</label>`).join('')}
          <p class="muted small">메일은 ${c.email || 'kim@example.com'}로 보내요. 작업 이름만 적고 매뉴얼 내용은 넣지 않아요.</p>
        </div>
        <div class="card danger-zone" id="leaveCard">
          <h2>회원 탈퇴</h2>
          <p class="small">탈퇴하면 내 변환 작업 ${jobs}개의 원본 PDF와 만든 자료를 서버에서 바로 지워요. 되돌릴 수 없어요.</p>
          <button class="btn danger" id="leave">회원 탈퇴</button>
        </div>
      </main>
      ${meState.leaving ? `
      <div class="modal-back" role="dialog" aria-modal="true" aria-labelledby="leaveTitle">
        <div class="modal">
          <h2 id="leaveTitle">정말 탈퇴할까요?</h2>
          <p class="muted">변환 작업 ${jobs}개와 올린 PDF·만든 자료를 모두 바로 지워요. 받은 파일은 회사에서 보관해 주세요.</p>
          <label>비밀번호 확인<input id="leavePw" type="password" autocomplete="current-password" placeholder="지금 비밀번호" /></label>
          <div class="modal-btns"><button class="btn" id="leaveNo">취소</button><button class="btn danger" id="leaveOk" disabled>탈퇴하기</button></div>
        </div>
      </div>` : ''}`
  },
  mount() {
    bindLogout()
    if (LIVE) {
      const target = document.getElementById('session')
      Api.call('/session').then(me => { target.textContent = me.username + ' · ' + me.role })
        .catch(err => { target.textContent = err.message })
      return
    }
    const $ = (id) => document.getElementById(id)
    const re = () => { document.getElementById('app').innerHTML = Pages['/me'].render(); Pages['/me'].mount() }
    $('pwSave').onclick = () => {
      meState.saved = false
      if (!$('pw0').value) return ($('error').textContent = '지금 비밀번호를 넣어 주세요.')
      if ($('pw1').value.length < 8 || !/[A-Za-z]/.test($('pw1').value) || !/\d/.test($('pw1').value)) return ($('error').textContent = '새 비밀번호는 영문과 숫자를 섞어 8자 이상이에요.')
      if ($('pw1').value !== $('pw2').value) return ($('error').textContent = '새 비밀번호가 서로 달라요.')
      meState.saved = true; re()
    }
    $('leave').onclick = () => { meState.leaving = true; re() }
    const no = $('leaveNo'); if (no) { no.onclick = () => { meState.leaving = false; re() }; no.focus() }
    document.querySelectorAll('.mail').forEach((b) => (b.onchange = () => { meState.mail[Number(b.dataset.i)] = b.checked }))
    const lp = $('leavePw'); if (lp) lp.oninput = () => { $('leaveOk').disabled = !lp.value }
    const ok = $('leaveOk'); if (ok) ok.onclick = () => { meState.leaving = false; sessionStorage.clear(); go('/login') }
  },
}

// COM_PWRESET_01 비밀번호 재설정: 메일의 링크(30분, 한 번만)를 누르면 열린다. 새 비밀번호를 두 번 넣는다.
let pwresetState = { step: 'form' } // form · expired · done
Pages['/pwreset'] = {
  title: '비밀번호 재설정',
  render() {
    const st = pwresetState.step
    const body = st === 'expired'
      ? `<div class="notice orange small" role="alert">링크가 만료됐거나 이미 쓴 링크예요. 링크는 30분 동안 한 번만 쓸 수 있어요.</div>
         <a href="#/pwfind" class="btn primary big" id="submit">링크 다시 받기</a>`
      : st === 'done'
      ? `<div class="notice green small" role="status">비밀번호를 바꿨어요. 다른 기기의 로그인은 모두 끝냈어요.</div>
         <a href="#/login" class="btn primary big" id="submit">로그인하기</a>`
      : `<label>새 비밀번호<input id="pw1" type="password" placeholder="8자 이상, 영문+숫자" autocomplete="new-password" /></label>
         <label>새 비밀번호 확인<input id="pw2" type="password" placeholder="한 번 더" autocomplete="new-password" /></label>
         <div class="error" id="error"></div>
         <button class="btn primary big" id="submit">비밀번호 바꾸기</button>`
    return `
      <main class="login">
        ${themeToggle('float')}
        <form class="login-box" id="form" novalidate>
          ${mockBanner('비밀번호 재설정')}
          <div class="login-title">비밀번호 재설정</div>
          <div class="sub center">kim@example.com 계정의 새 비밀번호를 정해 주세요.</div>
          ${body}
          <div class="center small"><a href="#/login" id="toLogin">‹ 로그인으로 돌아가기</a></div>
          <p class="hint">시제품: <button class="link" type="button" id="showExpired">만료된 링크 예시 보기</button></p>
        </form>
      </main>`
  },
  mount() {
    const $ = (id) => document.getElementById(id)
    $('showExpired').onclick = () => { pwresetState.step = 'expired'; render() }
    $('toLogin').onclick = () => { pwresetState.step = 'form' }
    $('form').onsubmit = (e) => {
      e.preventDefault()
      if (pwresetState.step !== 'form') return
      const a = $('pw1').value
      if (a.length < 8 || !/[A-Za-z]/.test(a) || !/\d/.test(a)) return ($('error').textContent = '영문과 숫자를 섞어 8자 이상이에요.')
      if (a !== $('pw2').value) return ($('error').textContent = '두 비밀번호가 서로 달라요.')
      pwresetState.step = 'done'; render()
    }
    const sb = $('submit'); if (sb && sb.tagName === 'A') sb.onclick = () => { pwresetState.step = 'form' }
  },
}
