# 웹 시제품

WI-Sync 웹 화면입니다. 서버 주소로 열면 백엔드 API에 연결되고, 파일을 바로 열면 가상 데이터로 화면 모양과 이동만 확인합니다. (예전 현장교육 대시보드 `pages/dashboard/`는 이 화면으로 대체해 지웠습니다.)

## 서버와 연결해서 실행

프로젝트 루트의 [Start-WI-Sync.bat](../../../Start-WI-Sync.bat)를 더블클릭하면 [로그인 화면](http://127.0.0.1:8765/assets/pages/prototype/index.html#/login)이 열립니다. 로컬 Ollama와 FastAPI를 사용합니다. 관리자 계정은 최초 실행 시 설정하며 기존 DB가 있으면 기존 계정으로 로그인합니다.

| 화면 | 서버 동작 |
| --- | --- |
| 로그인·내 정보 | `/api/login`, `/api/session`, `/api/logout`으로 계정과 세션을 확인합니다. 계정은 관리자가 발급합니다. |
| 홈·업로드 | `/api/manuals`로 지침서 목록을 읽고 PDF, 공정명, 판, 개정일을 저장합니다. 삭제를 확인하면 `DELETE /api/manuals/{id}`를 호출합니다. |
| 검수·직접 수정 | `PUT /api/manuals/{id}/review`에 전체 단계와 revision을 보냅니다. 미해결 항목별 보류 사유는 holds에 기록합니다. 저장 후 다시 승인하고 생성합니다. |
| 미리보기 | `POST /api/manuals/{id}/generate`로 자막이 있는 무음 영상, 게임, 퀴즈를 생성합니다. 세 가지가 모두 준비되면 원문과 대조한 후 게시합니다. |
| 다운로드 | 관리자가 `GET /api/courses/{id}/package`로 게시본 ZIP을 받습니다. 압축을 푼 뒤 index.html을 열면 오프라인 학습과 CSV 내보내기가 가능합니다. |
| 학습 화면 | 미리보기에서 강좌별 재생 링크를 열어 영상·미니게임·퀴즈를 확인합니다. |
| 학습 결과 | 예시 화면이며 서버 학습 기록 메뉴는 제공하지 않습니다. |

자료는 사내 서버에 보관합니다. 자동 삭제는 적용하지 않습니다. 최초 서버 시작 시 SQLite 마이그레이션 003으로 기존 지침서에 nullable `revision_date` 열을 추가합니다. 기존 행의 날짜는 비워 둡니다.

### 파일만 열어서 보기

`index.html`을 브라우저에서 엽니다. 설치할 것은 없습니다. 이때는 서버를 부르지 않고 가상 데이터만 씁니다.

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
| `../../services/prototype-api.js` | 서버 연결(API 호출), 서버/파일 모드 구분, 확인 문구 분류 |
| `../../components/prototype-ui.js` | 머리글, 단계 표시 등 공용 UI |
| `../../styles/prototype.css` | 시제품 기본 스타일 (PC / 태블릿 1199px / 스마트폰 767px) |
| `../../styles/prototype-theme-ibm.css` | IBM Carbon 스타일 테마. `index.html`에서 빼면 기본 모양 |
| `../../styles/prototype-fonts.css`, `../../styles/fonts/` | 글꼴 IBM Plex Sans KR (SIL OFL 1.1, 라이선스 파일 동봉) |

## 서버에서 제공하지 않는 기능

이메일 회원가입·비밀번호 재설정, 장면별 자막 단독 저장, 자동 삭제는 제공하지 않습니다. 영상 내용을 바꾸려면 검수 화면에서 원문 근거와 작업 단계를 수정한 뒤 재승인·생성합니다.
