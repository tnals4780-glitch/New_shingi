# 웹 시제품

화면 모양과 이동 순서를 확인하는 시제품입니다. 서버를 호출하지 않으며 데이터는 모두 가상값입니다. 실제 API에 연결된 화면은 `feature/frontend` 브랜치의 `Front_end/pages/dashboard/`에서 개발합니다.

기업이 작업지침서 PDF를 올리면 교육 콘텐츠(영상·미니게임·퀴즈)로 바꿔 오프라인 HTML 묶음으로 돌려주는 방식입니다. 원본과 결과물은 다운로드 후 7일 동안만 서버에 두고 자동으로 지웁니다.

## 실행

`index.html`을 브라우저에서 엽니다. 설치할 것은 없습니다.

- 로그인: 아무 이메일과 비밀번호를 입력합니다. 비밀번호 `x`는 실패 예시입니다.
- 회원가입: 이메일·비밀번호·이름으로 가입합니다. `test@test.com`은 중복 예시입니다.
- `slides.html`은 화면마다 PC·태블릿·스마트폰 캡처를 넘겨 보는 발표용 보기입니다. 방향키로 넘기고, 시제품과 서로 오가는 버튼이 있습니다.

## 화면

| 주소 | 화면 ID(임시) | 화면 |
| --- | --- | --- |
| `#/` | - | 화면 목록 (시제품 안내용) |
| `#/login` | COM_LOGIN_01 | 로그인 |
| `#/signup` | COM_SIGNUP_01 | 회원가입 |
| `#/home` | CVT_HOME_01 | 변환 작업 홈 |
| `#/upload` | CVT_UPLOAD_01 | 매뉴얼 업로드 |
| `#/review` | CVT_REVIEW_01 | 내용 확인 (4가지 분류 펼침 목록) |
| `#/preview` | CVT_PREVIEW_01 | 미리보기 |
| `#/edit` | CVT_EDIT_01 | 직접 수정 (탭은 그대로, 아래 칸만 바뀌고 자동 저장) |
| `#/download` | CVT_DOWNLOAD_01 | 다운로드 (7일 동안 다시 받기) |
| `#/pkg` | PKG_HOME_01 | 결과물: 강좌 목록 |
| `#/pkg/pretest` | - | 결과물: 사전 평가 |
| `#/pkg/video` | PKG_VIDEO_01 | 결과물: 교육 영상 |
| `#/pkg/game` | PKG_GAME_01 | 결과물: 미니게임 |
| `#/pkg/quiz` | PKG_QUIZ_01 | 결과물: 퀴즈 |
| `#/pkg/done` | PKG_DONE_01 | 결과물: 학습 완료 |

`#/pkg…`는 기업이 받는 오프라인 묶음 안의 작업자 화면이라 로그인 없이 열립니다. 그 밖의 화면은 로그인 전에 열면 로그인 화면으로 갑니다.

## 파일 구성

| 경로 | 담당 범위 |
| --- | --- |
| `index.html` | 시작 파일, 스크립트 불러오기 |
| `router.js` | 주소의 `#` 뒤 경로에 따른 화면 전환과 로그인 확인 |
| `data.js` | 가상 데이터와 브라우저 임시 상태 |
| `screens/` | 화면 하나당 파일 하나 (`render`는 모양, `mount`는 버튼 동작) |
| `screens-spec.js` | 화면별 설명·번호 표시 위치. 슬라이드 보기와 화면설계서가 함께 씀 |
| `slides.html`, `slides/` | 슬라이드 보기와 화면 캡처. 화면을 고치면 캡처도 다시 찍어야 함 |
| `../../components/prototype-ui.js` | 머리글, 단계 표시 등 공용 UI |
| `../../styles/prototype.css` | 시제품 기본 스타일 (PC / 태블릿 1199px / 스마트폰 767px) |
| `../../styles/prototype-theme-ibm.css` | IBM Carbon 스타일 테마. `index.html`에서 빼면 기본 모양 |
| `../../styles/prototype-fonts.css`, `../../styles/fonts/` | 글꼴 IBM Plex Sans KR (SIL OFL 1.1, 라이선스 파일 동봉) |

## dashboard와 다른 점 (팀 확인 필요)

| 항목 | 시제품 | 현재 팀 코드 |
| --- | --- | --- |
| 가입 | 일반 회원가입 화면 있음 | 관리자가 계정을 만듦 |
| 보관 | 다운로드 후 7일 뒤 자동 삭제 | 서버에 보관 |
| 내용 확인 | 4가지 분류(값이 다름·값이 없음·뜻이 애매함·이름이 다름) | 원문 검토 |
| 직접 수정 | 자동 저장, 자막 고치면 그 장면 음성만 다시 만듦 | 현재 API에 없음 |
| 결과물 화면 | 오프라인 묶음 안 작업자 화면(강좌·영상·미니게임·퀴즈) | 없음 |

요청과 응답 형식은 [웹 API 정리](../../../PM/docs/WEB_API.md)를 참고하세요.

## 백엔드 붙일 때 바꿀 곳

- 업로드: `screens/upload.js`의 진행률 흉내 → `POST /api/manuals`
- 내용 확인 항목: `data.js`의 `REVIEW_ITEMS` → 검토 목록 API
- 직접 수정 자동 저장: `screens/edit.js`의 `setSave` 부분 → 저장 API
- 다운로드·삭제: `screens/download.js` → 다운로드 API, 7일 뒤 삭제는 서버에서 처리
