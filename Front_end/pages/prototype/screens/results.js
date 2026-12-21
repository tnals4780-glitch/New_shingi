// CVT_RESULT_01 학습 결과: 작업자가 결과물에서 내보낸 CSV 파일을 올려 표로 모아 본다.
// 파일은 이 브라우저 안에서만 읽고 서버에 올리거나 저장하지 않는다(화면을 닫으면 사라짐).
// 같은 사번은 한 사람으로 합치고, 판이 다르면 줄을 나눈다.
const RESULT_ROWS = [
  ['2024001', '홍길동', '판넬 조립 작업지침서', 'Rev.3', '부스바 체결', '3/5', '4/5', 1, '12.19 14:02', '현장 태블릿 1'],
  ['2024015', '이영희', '판넬 조립 작업지침서', 'Rev.3', '부스바 체결', '2/5', '5/5', 0, '12.19 15:40', '현장 태블릿 1'],
  ['2023102', '박철수', '판넬 조립 작업지침서', 'Rev.3', '부스바 체결', '4/5', '3/5', 2, '12.20 09:15', '조립동 PC'],
  ['2023088', '최민수', '판넬 조립 작업지침서', 'Rev.2', '부스바 체결', '3/5', '4/5', 1, '12.02 11:30', '조립동 PC'],
]
const RESULT_HEAD = ['사번', '이름', '매뉴얼 · 판', '강좌', '사전', '사후 첫 점수', '다시 푼 횟수', '완료 일시', '기기']
let resultState = { rev: 'all', copied: false }
// 서버 연결(LIVE)일 때는 management.js의 서버 학습 기록 화면을 쓴다
if (!LIVE) Pages['/results'] = {
  title: '학습 결과',
  render() {
    const s = resultState
    const rows = RESULT_ROWS.filter((r) => s.rev === 'all' || r[3] === s.rev)
    const avg = (i) => (rows.reduce((a, r) => a + Number(r[i].split('/')[0]), 0) / (rows.length || 1)).toFixed(1)
    return `
      ${header()}
      <main class="page">
        <div class="title-row">
          <div><h1>학습 결과</h1>
          <p class="sub">작업자가 결과물에서 "학습 결과 내보내기"로 저장한 CSV를 올리면 한 표로 모아 봐요.</p></div>
          <button class="btn primary big" id="copy">${s.copied ? '✓ 복사했어요' : '표 복사 (엑셀에 붙여 넣기)'}</button>
        </div>
        ${mockBanner('학습 결과 CSV 읽기')}
        <div class="notice blue small">🔒 올린 CSV는 이 브라우저 안에서만 읽고 서버에 보내거나 저장하지 않아요. 화면을 닫으면 사라지니 표를 복사해 회사에 보관해 주세요.</div>
        <label class="drop small-drop" id="drop"><input type="file" accept=".csv" multiple hidden />CSV 파일 여러 개를 끌어 놓거나 눌러서 고르세요<br><span class="muted small">지금은 예시 파일 4개를 불러온 상태예요</span></label>
        <div class="summary">
          <div class="card"><span class="muted small">작업자</span><strong class="huge">${rows.length}명</strong></div>
          <div class="card"><span class="muted small">완료 (퀴즈 모두 맞힘)</span><strong class="huge">${rows.length}명</strong></div>
          <div class="card"><span class="muted small">사전 → 사후 첫 점수 평균</span><strong class="huge">${avg(5)} → ${avg(6)}</strong></div>
          <div class="card"><span class="muted small">판</span><select id="rev"><option value="all">모든 판</option><option ${s.rev === 'Rev.3' ? 'selected' : ''}>Rev.3</option><option ${s.rev === 'Rev.2' ? 'selected' : ''}>Rev.2</option></select></div>
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>사번</th><th>이름</th><th>매뉴얼 · 판</th><th>강좌</th><th>사전</th><th>사후 첫 점수</th><th>다시 푼 횟수</th><th>완료 일시</th><th>기기</th></tr></thead>
          <tbody>${rows.map((r) => `<tr>${[r[0], r[1], r[2] + ' · ' + r[3], r[4], r[5], r[6], r[7], r[8], r[9]].map((v, i) => `<td data-l="${RESULT_HEAD[i]}">${v}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
        <p class="muted small merge-note">같은 사번 파일 2개(홍길동)는 한 줄로 합쳤어요. 판이 다르면 따로 보여요. 오프라인 파일이라 고칠 수 있으니 공식 평가는 현장 확인과 함께 써요.</p>
      </main>`
  },
  mount() {
    bindLogout()
    const s = resultState
    document.getElementById('rev').onchange = (e) => { s.rev = e.target.value; render() }
    document.getElementById('copy').onclick = () => {
      const txt = RESULT_ROWS.map((r) => r.join('\t')).join('\n')
      try { navigator.clipboard.writeText(txt) } catch (e) {}
      s.copied = true; render()
    }
  },
}
