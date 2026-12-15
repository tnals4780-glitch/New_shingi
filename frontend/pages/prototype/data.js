// 화면에 보여 줄 예시 데이터. 모두 가상값이다(실제 고객사·작업지침서 아님).
// 실제 개발에서는 FastAPI 백엔드가 이 값을 JSON으로 보내 준다.

// 화면 객체를 모아 두는 곳 (각 화면 파일이 여기에 자기 화면을 등록한다)
const Pages = {}

// 로그인 상태·작업 상태 (브라우저 탭을 닫으면 지워진다)
const Store = {
  get company() { return JSON.parse(sessionStorage.getItem('company') || 'null') },
  set company(v) { sessionStorage.setItem('company', JSON.stringify(v)) },
  get job() { return JSON.parse(sessionStorage.getItem('job') || 'null') },
  set job(v) { sessionStorage.setItem('job', JSON.stringify(v)) },
}

// 변환 작업 목록 (우리 서버에는 처리하는 동안만 남는다)
const SAMPLE_JOBS = [
  { name: '판넬 조립 작업지침서', rev: 'Rev.3', date: '2026.11.20', status: 'review', label: '확인할 항목 5개' },
  { name: '차단기 교체 작업지침서', rev: 'Rev.1', date: '2026.10.02', status: 'preview', label: '미리보기 중' },
  { name: '케이블 결선 작업지침서', rev: 'Rev.2', date: '2026.09.15', status: 'ready', label: '다운로드 대기 · 23시간 뒤 자동 삭제' },
]

// 내용 확인(검수) 항목: 오류·모순·확인 필요
const REVIEW_ITEMS = [
  { type: '값이 서로 다름', tone: 'orange', title: '부스바 체결 · 3단계 토크', page: 12,
    problem: '원문 두 곳에 값이 다르게 적혀 있어요. 3쪽 표: 40 N·m · 12쪽 본문: 45 N·m',
    source: 'M10 볼트는 45 N·m로 조인다.',
    candidates: [['40 N·m', '3쪽 표'], ['45 N·m', '12쪽 본문']] },
  { type: '빠진 값', tone: 'red', title: '접지선 연결 · 2단계 토크 단위', page: 7,
    problem: '토크 값에 단위가 빠져 있어요. 원문: "25로 조인다"',
    source: '접지 단자는 25로 조인다.',
    candidates: [['25 N·m', '다른 단계 기준'], ['25 kgf·cm', '구판 표기']] },
  { type: '빠진 값', tone: 'red', title: '케이블 결선 · 4단계 부품 번호', page: 9,
    problem: '부품 번호가 적혀 있지 않아요.',
    source: '단자대에 케이블을 끼운다.',
    candidates: [['TB-20A', '9쪽 그림 표기'], ['TB-30A', '부품표']] },
  { type: '뜻이 모호함', tone: 'yellow', title: '부스바 체결 · 5단계 작업 내용', page: 14,
    problem: '"적당히 조인다"는 기준이 없어요.',
    source: '커버 나사를 적당히 조인다.',
    candidates: [['손으로 끝까지 조인 뒤 1/4바퀴', '14쪽 주석'], ['보류(사유 기록)', '정할 수 없음']] },
  { type: '뜻이 모호함', tone: 'yellow', title: '케이블 결선 · 1단계 공구', page: 8,
    problem: '"전용 공구"가 무엇인지 적혀 있지 않아요.',
    source: '전용 공구로 피복을 벗긴다.',
    candidates: [['와이어 스트리퍼', '공구표'], ['압착 공구', '공구표']] },
]

// 미리보기용 교육 콘텐츠
const VIDEO_STEPS = [
  { name: '1단계 부스바 위치 확인', caption: '판넬 안쪽 ①번 위치에 부스바를 맞춥니다.' },
  { name: '2단계 볼트 가체결', caption: '볼트 4개를 손으로 먼저 끼워 둡니다.' },
  { name: '3단계 토크 체결', caption: '토크 렌치를 40 N·m로 맞추고, ①번 볼트부터 조입니다.' },
  { name: '4단계 체결 마킹', caption: '조인 볼트에 마킹 펜으로 표시합니다.' },
  { name: '5단계 절연 커버 장착', caption: '절연 커버를 ②번 위치에 끼웁니다.' },
]
const GAME_STEPS = ['부스바 위치 확인', '볼트 가체결', '토크 체결', '체결 마킹', '절연 커버 장착']
const QUIZ = [
  { q: 'M10 볼트의 체결 토크는?', a: '40 N·m', step: '3단계' },
  { q: '볼트를 조일 때 쓰는 공구는?', a: '토크 렌치', step: '3단계' },
  { q: '체결 마킹은 언제 하나요?', a: '토크 체결 후', step: '4단계' },
  { q: '토크 체결 시 주의사항은?', a: '재체결 금지', step: '3단계' },
  { q: '맨 마지막 작업은?', a: '절연 커버 장착', step: '5단계' },
]
