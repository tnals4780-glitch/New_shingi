// 시제품 안내용 첫 화면: 화면 목록
Pages['/'] = {
  title: '화면 목록',
  render() {
    const rows = [
      ['COM_LOGIN_01', '로그인', '#/login'],
      ['CVT_HOME_01', '변환 작업 홈', '#/home'],
      ['CVT_UPLOAD_01', '매뉴얼 업로드', '#/upload'],
      ['CVT_REVIEW_01', '내용 확인(검수)', '#/review'],
      ['CVT_PREVIEW_01', '콘텐츠 미리보기', '#/preview'],
      ['CVT_DOWNLOAD_01', '다운로드·삭제', '#/download'],
    ]
    return `
      <main class="page narrow">
        <h1>WI-Sync 웹 시제품</h1>
        <p class="sub">기업이 매뉴얼을 올리면 교육 콘텐츠로 바꿔 돌려주고, 우리는 보관하지 않는 방식입니다.
        기능 없이 모양과 화면 이동만 확인합니다. 데이터는 모두 가상값입니다.</p>
        <a href="#/login" class="btn primary big">로그인부터 시작하기</a>
        <table class="table">
          <thead><tr><th>화면 ID(임시)</th><th>화면</th><th>주소</th></tr></thead>
          <tbody>${rows.map(([id, name, href]) => `
            <tr><td class="mono">${id}</td><td><a href="${href}">${name}</a></td><td class="mono">${href}</td></tr>`).join('')}
          </tbody>
        </table>
        <p class="muted small">로그인이 필요한 화면은 로그인 전에 누르면 로그인 화면으로 갑니다.</p>
      </main>`
  },
}
