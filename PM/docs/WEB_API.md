# 웹 API 정리

> 2026-12-18 참고: 여기서 말하는 대시보드(`Front_end/pages/dashboard/`)는 지웠고, 같은 서버(8765)가 이제 웹 시제품(`Front_end/pages/prototype/`)을 제공합니다. API 경로는 그대로입니다. 실행은 [백엔드 README](../../Back_end/README.md)를 봅니다.

프론트엔드 API 계약 v1.0입니다. 2026-12-15 기준 `feature/frontend`(a2de3e6)의 대시보드 호출과 `feature/backend`(cb98863)의 FastAPI 라우트를 대조했습니다. HTTP 메서드와 경로 템플릿 기준 23개 API가 일치합니다. 요청과 응답은 연동 브랜치의 소스와 대조했습니다. 실행 결과는 [연동 진행 상황](BACKEND_INTEGRATION_PROGRESS.md)에 기록합니다.

## 1. 전체 흐름

```
관리자: 로그인 → 지침서 업로드 → 작업 단계 검수·승인 → 콘텐츠 생성 → 확인 → 게시
교육 담당자: 로그인 → 교육 검색 → 게시 요청 → 게시된 강좌 시범 실행
학습자: 로그인 → 게시된 강좌 보기 → 퀴즈·게임 제출 → 내 기록 확인
```

| 역할 | `role` 값 | 만드는 방법 |
| --- | --- | --- |
| 관리자 | `admin` | 서버 첫 실행 때 `admin` 계정 하나가 자동 생성됨 |
| 교육 담당자 | `educator` | 관리자가 `POST /api/learners`로 생성 |
| 학습자 | `learner` | 관리자가 `POST /api/learners`로 생성 |

## 2. 공통 규칙

- 모든 주소는 `/api`로 시작합니다. 파일 업로드는 `multipart/form-data`를 사용합니다. 요청 본문이 필요한 나머지 API는 JSON을 사용합니다.
- 로그인하면 `wisync_session` 쿠키가 생기고 8시간 뒤 만료됩니다. JS에서 읽을 수 없는 쿠키(HttpOnly)라 토큰을 따로 저장하지 않습니다.
- 세션은 서버 메모리에 있어서 **서버를 재시작하면 다시 로그인**해야 합니다.
- 화면과 API는 같은 주소(origin)에서 열어야 합니다. 다른 주소에서 보낸 저장·수정 요청은 403입니다.
- 서버가 내려 주는 화면에는 보안 정책(CSP)이 걸려 있어 외부 CDN, 인라인 스크립트·스타일, `data:` 이미지가 막힙니다.
- `created`, `reviewed`, `generated`, `published`는 유닉스 시각(초)입니다. JS에서는 1000을 곱합니다.
- 요청 JSON에 정해지지 않은 필드를 넣으면 422입니다.

오류 형식은 모두 `{ "detail": "화면에 보여 줄 문장" }`입니다. 원인을 구분해야 하는 422(게시 거절)에는
`code`(원인)와 `action`(다음에 할 일)이 더 붙습니다. 예: `{ "detail": "...", "code": "content_outdated", "action": "regenerate" }`

| 상태 코드 | 뜻 |
| --- | --- |
| 401 | 로그인 안 됨, 또는 아이디·암호 틀림 |
| 403 | 권한 없음, 또는 다른 주소에서 보낸 요청 |
| 404 | 자료 없음, 또는 아직 게시되지 않은 강좌 |
| 413 | 업로드 요청이 50MB 한도를 넘음 |
| 422 | 입력값 오류, 또는 지금 상태에서 할 수 없는 작업 |
| 429 | 같은 IP에서 로그인을 5번 틀림(10분 잠금, `Retry-After` 헤더), 또는 로그인 시도가 1분에 12번을 넘음 |

## 3. API 목록

| 메서드 | 주소 | 하는 일 | 권한 | 입력 | 성공 응답 |
| --- | --- | --- | --- | --- | --- |
| GET | `/api/health` | 서버 상태 확인(2026-12-18 추가, 화면은 쓰지 않음) | 누구나 | 없음 | 200: `status`(`ok`), `mode`(`local`·`demo`) |
| POST | `/api/login` | 로그인 | 누구나 | JSON: `username`, `password` | 200: `username`, `role` 및 세션 쿠키 |
| POST | `/api/logout` | 로그아웃 | 로그인 | 없음 | 200: `ok` 및 쿠키 삭제 |
| GET | `/api/session` | 현재 로그인한 사람 | 로그인 | 없음 | 200: `username`, `role`, `mode` |
| POST | `/api/learners` | 교육 담당자·학습자 계정 만들기 | 관리자 | JSON: `username`, `password`, `role` | 201: `username` |
| GET | `/api/manuals` | 지침서 목록 | 관리자 | 없음 | 200: 지침서 요약 배열 |
| POST | `/api/manuals` | 지침서 업로드 | 관리자 | 폼: `file`, `process`, `version`, 선택적 `previous`·`revision_date`·`consent`·`background` | 201: 지침서 상세, `background=true`면 202 |
| GET | `/api/manuals/same` | 같은 매뉴얼 이름·판 작업 찾기 | 관리자 | 쿼리: `process`, `version` | 200: 작업 배열(`status`, `issues`, `days_left` 등, 없으면 빈 배열) |
| POST | `/api/manuals/sample` | 예제 지침서 불러오기 | 관리자 | 없음 | 201: 지침서 상세 |
| GET | `/api/manuals/{id}` | 지침서 상세(작업 단계 포함) | 관리자 | 지침서 ID | 200: 지침서 상세 |
| DELETE | `/api/manuals/{id}` | 지침서 삭제(만든 강좌·학습 기록·게시 요청·파일 함께 삭제, 생성 중이면 409) | 관리자 | 지침서 ID | 200: `ok`, 지운 강좌 수 `courses` |
| GET | `/api/manuals/{id}/source` | 원본 파일 받기 | 관리자 | 지침서 ID | 200: 파일 본문 및 다운로드 헤더 |
| GET | `/api/manuals/{id}/pages/{page}` | 원문 쪽 이미지(PNG, 1쪽부터, PDF만) | 관리자 | 지침서 ID, 페이지 번호 | 200: PNG |
| POST | `/api/manuals/{id}/photos` | 사진 추가(PNG·JPEG, 16MB) | 관리자 | 지침서 ID, 폼: `file` | 201: `name`, `locator` |
| GET | `/api/manuals/{id}/photos/{name}` | 사진 보기 | 관리자 | 지침서 ID, 사진 이름 | 200: PNG |
| PUT | `/api/manuals/{id}/review` | 작업 단계 저장·승인 | 관리자 | 지침서 ID, JSON: `steps`, `revision`, `approve`, 선택적 `without_held` | 200: 갱신한 지침서 상세 |
| GET | `/api/manuals/{id}/review-log` | 검수 기록 | 관리자 | 지침서 ID | 200: 기록 배열 |
| GET | `/api/manuals/{id}/review-log.csv` | 검수 기록 받기 | 관리자 | 지침서 ID | 200: CSV(UTF-8 BOM) |
| POST | `/api/manuals/{id}/generate` | 영상·퀴즈·게임 생성 | 관리자 | 지침서 ID, 선택적 JSON: `kind`, `base`, `steps` | 202: 강좌 `id` |
| GET | `/api/courses` | 강좌 목록 | 로그인(관리자 외에는 게시본만) | 없음 | 200: 강좌 요약 배열 |
| GET | `/api/courses/{id}` | 강좌 내용 | 로그인(관리자 외에는 게시본만) | 강좌 ID | 200: 강좌 상세와 역할별 `body` |
| GET | `/api/courses/{id}/video` | 영상(MP4) | 로그인(관리자 외에는 게시본만) | 강좌 ID, 브라우저가 필요시 `Range` 전송 | 200 또는 206: MP4 |
| POST | `/api/courses/{id}/publish` | 게시 | 관리자 | 강좌 ID | 200: `ok` |
| POST | `/api/courses/{id}/results/{kind}` | 답안 제출·채점(`quiz` 또는 `game`) | 교육 담당자·학습자 | 강좌 ID, 유형, JSON: `answers` | 200: `score`, `total`, `details` |
| GET | `/api/results` | 학습 기록(최근 100건) | 로그인(관리자는 전체, 나머지는 본인) | 없음 | 200: 학습 기록 배열 |
| GET | `/api/catalog?q=검색어` | 승인된 교육 검색 | 관리자·교육 담당자 | 선택적 쿼리 `q` | 200: `id`, `process`, `version`, `titles`, `course`가 있는 배열 |
| POST | `/api/publication-requests/{manualId}` | 게시 요청 | 교육 담당자 | 지침서 ID | 201: 등록된 게시 요청 |
| GET | `/api/publication-requests` | 게시 요청 목록(최근 100건) | 관리자는 전체, 교육 담당자는 본인 | 없음 | 200: 게시 요청 배열 |

## 3-1. 프론트엔드·백엔드 대조 결과

- 대시보드가 호출하는 HTTP 메서드와 경로 템플릿 23개가 `feature/backend`의 FastAPI 라우트와 일치합니다. `{id}`는 URL에 따라 지침서 ID 또는 강좌 ID입니다. 서버 코드의 매개변수 이름이 달라도 URL의 같은 위치에 전달합니다.
- `GET /api/manuals/{id}/source`는 화면의 원본 파일 링크가 호출합니다. JSON 응답이 아니라 파일 응답입니다. PDF 원문 페이지와 작업 사진 조회도 화면의 이미지 `src`에서 직접 요청합니다.
- `POST /api/manuals/{id}/generate`는 전체 생성을 요청할 때 본문 없이, 개별 생성 때 `kind`를 보내고, 기존 강좌에서 재생성할 때 `kind`, `base`, 선택적 `steps`를 JSON으로 보냅니다. FastAPI의 선택 입력과 대응합니다.
- `POST /api/publication-requests/{manualId}`는 교육 담당자의 게시 요청을 등록합니다. 별도의 요청 승인 API는 없습니다. 관리자는 목록에서 해당 지침서를 열고 `PUT /api/manuals/{id}/review`로 원문 검수와 승인을 진행합니다.
- ZIP 내보내기, 자막만 수정, 계정 목록·삭제·암호 재설정은 현재 계약에 없는 기능입니다. 구현이 완료된 API로 안내하지 않습니다.

### 데이터베이스 범위

교육 지침서·강좌·학습 기록을 저장하는 `feature/backend` 구현은 SQLite를 사용합니다. 사원·로그인 계정·서비스 권한의 PostgreSQL 모듈은 별도 범위이며, 이 대시보드 인증과 합쳐졌다고 간주하지 않습니다. 두 영역을 연결하거나 교육 데이터를 PostgreSQL로 이전하는 결정은 별도 설계와 마이그레이션 검토가 필요합니다.

## 4. 주요 API 자세히

### 4-1. 로그인과 계정

**POST /api/login**
```json
{ "username": "20260123", "password": "********" }
```
응답 `{ "username": "20260123", "role": "learner" }`

`username`은 영문·숫자·`_` `.` `-`로 2~40자입니다. 숫자만 있어도 되므로 **사번을 그대로 아이디로 쓸 수 있습니다.**

**POST /api/learners** (관리자)
```json
{ "username": "20260123", "password": "12자 이상", "role": "learner" }
```
응답 `201 { "username": "20260123" }`. `role`은 `educator` 또는 `learner`이고, 빼면 `learner`입니다. 이름·부서·이메일은 받지 않습니다.

### 4-2. 지침서 업로드

**POST /api/manuals** (`multipart/form-data`)

| 필드 | 필수 | 내용 |
| --- | --- | --- |
| `file` | O | PDF·TXT·MD |
| `process` | O | 공정 이름(100자까지) |
| `version` | O | 개정 번호(60자까지) |
| `previous` | | 이전 개정본의 지침서 `id`. 개정본을 올릴 때만 |
| `revision_date` | | 개정일(YYYY-MM-DD) |
| `consent` | | `true`면 올릴 권한을 확인한 사람과 시각을 검수 기록에 남김 |
| `background` | | `true`면 받자마자 202로 답하고 차례대로 변환. 화면은 `GET /api/manuals/{id}`를 다시 물어 끝났는지 확인 |

응답 `201` (지침서 상세와 같은 모양, 일부 값은 예시)
```json
{ "id": "32자리 문자열", "family": "같은 지침서 묶음 id", "process": "판넬 조립", "version": "Rev.3",
  "filename": "manual.pdf", "status": "needs_review", "revision": 0, "mode": "local", "error": "",
  "created": 1797300000.0, "reviewed": null,
  "sections": [{ "locator": "PDF 3쪽", "text": "원문 텍스트" }],
  "assets": [{ "name": "p3-12.png", "locator": "PDF 3쪽" }],
  "outline": [ "작업 단계 목록 (4-3 참고)" ] }
```

| 지침서 `status` | 뜻 |
| --- | --- |
| `waiting` | 변환 대기 중. 응답의 `ahead`가 앞 순서 개수 |
| `converting` | 변환 중 |
| `draft` | 확인 필요 항목 없음, 승인 전 |
| `needs_review` | 확인 필요 항목이 있거나 자동 정리 실패(`error` 확인) |
| `approved` | 승인됨 |
| `unreadable` | 읽을 수 없음(`error`에 이유) |

**프런트가 주의할 점**
- 스캔 PDF나 지원하지 않는 형식도 **응답은 201**이고 `status`가 `unreadable`로 옵니다. 상태 코드만 보고 성공으로 처리하면 안 됩니다.
- `background`를 쓰지 않으면 추출과 정리가 끝난 뒤에 응답이 옵니다. 진행률(%)을 알려 주는 API는 없으니 "처리 중" 표시만 가능합니다.

### 4-3. 작업 단계 검수

**PUT /api/manuals/{id}/review**
```json
{ "revision": 0, "approve": false,
  "steps": [{ "title": "볼트 체결", "detail": "M10 볼트를 40 N·m로 조인다.",
    "part": "M10 볼트", "tool": "", "spec": "40 N·m", "condition": "", "caution": "", "direction": "",
    "locator": "PDF 3쪽", "quote": "M10 볼트를 40 N·m로 조인다.",
    "ordered": true, "issues": [], "image": "", "roi": null }] }
```

- **항목 하나가 아니라 전체 단계(1~32개)를 한꺼번에 보냅니다.** 응답은 바뀐 지침서 상세입니다.
- `revision`은 마지막으로 받은 값을 보냅니다. 저장할 때마다 1씩 늘고, 값이 다르면 "다른 변경이 저장됐습니다" 오류가 납니다.
- `issues`가 확인 필요 문구 목록입니다. 해결한 문구는 프런트가 빼서 보내고, 서버는 다시 검사해 남은 문제를 추가합니다.
- `quote`는 `locator` 위치의 원문에 실제로 있어야 합니다. 부품·공구·규격 같은 값과 제목·설명의 수치도 `quote` 안에 있어야 합니다. **값을 바꾸면 근거 문장도 같이 바꾸거나, 사유를 적고 확정해야 합니다.**
- 근거에 없는 값이면 422와 함께 `code: "source_mismatch"`, `mismatches: [{ step, title, value, message }]`가 옵니다(`step`은 1부터). 그래도 쓰려면 그 단계의 `confirmed`에 `{ "값": "사유" }`를 넣어 다시 보냅니다. 사유·사람·시각은 검수 기록에 남습니다.
- 보류는 단계의 `holds`에 `{ "확인 문구": "사유" }`로 보냅니다. 문구는 같은 단계의 `issues`에 있어야 합니다.
- 승인(`approve: true`)하려면 모든 `issues`가 비어 있고 `ordered: true`인 단계가 2개 이상이어야 합니다. `without_held: true`를 함께 보내면 보류한 단계만 빼고 승인합니다. 수치 항목이 보류로 남으면 게시할 수 없습니다.
- 작업은 올린 관리자 본인만 볼 수 있고, 다른 사람에게는 404입니다. 올린 사람 기록이 없는 예전 자료는 모든 관리자가 봅니다.
- `image`는 `assets`의 사진 이름, `roi`는 작업 위치 `[x, y, 너비, 높이]`(0~1 비율)입니다.
- 저장하면 그 지침서로 만든 기존 강좌는 `stale`(재검토)로 바뀝니다. 게시 중인 강좌도 포함됩니다.

### 4-4. 콘텐츠 생성과 강좌

**POST /api/manuals/{id}/generate**: 승인된 지침서만 가능

- 세 가지 모두 생성: 본문 생략 또는 `{}`
- 하나만 생성: `{ "kind": "quiz" }`
- 하나만 다시 생성: `{ "kind": "quiz", "base": "기존 강좌 id", "steps": [2, 3] }`
- `kind`는 `video`·`quiz`·`game`, `steps`는 사용할 단계 번호(1부터)입니다.

응답 `202 { "id": "새 강좌 id" }`. 이후 `GET /api/courses/{id}`를 반복 호출해 `status`가 `generating`에서 바뀌는지 봅니다.

| 강좌 `status` | 뜻 |
| --- | --- |
| `generating` | 생성 중 |
| `review` | 관리자 확인 대기. **일부가 실패했어도 하나라도 성공하면 이 상태** |
| `published` | 게시됨 |
| `stale` | 새 게시본이 나왔거나 지침서가 바뀌어 내려감 |
| `failed` | 모두 실패 |

종류별 성공 여부는 `body.items.video.status`처럼 확인합니다(`generating`·`ready`·`failed`, 실패하면 `error`).

**GET /api/courses/{id}** (관리자 응답의 주요 부분)
```json
{ "id": "...", "manual": "지침서 id", "process": "판넬 조립", "version": "Rev.3", "status": "review",
  "body": {
    "items": { "video": { "status": "ready" }, "quiz": { "status": "ready" }, "game": { "status": "ready" } },
    "study_steps": [{ "id": 1, "title": "...", "detail": "...", "locator": "PDF 3쪽" }],
    "format": "MP4", "voice": "...",
    "scenes": [{ "id": 1, "title": "...", "detail": "...", "locator": "PDF 3쪽" }],
    "quiz": [{ "prompt": "...", "choices": ["...", "..."], "correct": 0, "explanation": "...", "step": 2, "locator": "PDF 3쪽" }],
    "cards": [{ "id": 2, "title": "...", "detail": "..." }],
    "order": [1, 2, 3] } }
```
교육 담당자와 학습자에게는 정답(`correct`, `explanation`, `order`)과 `items`를 보내지 않습니다.

**POST /api/courses/{id}/publish**: 영상·퀴즈·게임이 모두 `ready`여야 합니다. 같은 지침서의 이전 게시본은 자동으로 `stale`이 됩니다.
게시 직전에 승인본을 원문과 다시 대조하고, 저장된 콘텐츠와 영상 파일을 승인본과 다시 맞춰 봅니다. 거절하면 422와 함께 아래 `code`·`action`을 보냅니다.

| code | action | 원인 |
| --- | --- | --- |
| `course_state` | `reload` | 미리보기(`review`) 상태가 아님 (이미 게시됨 등) |
| `approval_missing`, `approval_invalid` | `reapprove` | 현재 리비전의 승인 기록이 없거나 읽을 수 없음 |
| `approval_changed` | `reapprove` | 승인 이후 작업 단계가 바뀜 |
| `source_recheck_failed` | `reapprove` | 현재 검수 기준으로 원문을 다시 대조하니 확인 항목이 생김 (승인 뒤 규칙이 강화된 경우 포함). `detail`에 단계와 항목을 적음 |
| `content_outdated` | `regenerate` | 이전 형식(`schema_version` 없음) 또는 예전 승인본으로 만든 자료 |
| `content_incomplete` | `generate` | 영상·퀴즈·미니게임 중 빠진 것이 있음 |
| `content_mismatch` | `regenerate` | 저장된 콘텐츠·학습 단계가 승인본과 다름 |
| `video_missing` | `regenerate` | 영상 파일이 없거나, 이 강좌·같은 승인본의 강좌가 아닌 자료를 가리킴 |

`reapprove`는 내용 확인을 다시 승인한 뒤 새로 생성, `regenerate`는 같은 승인본에서 다시 생성하라는 뜻입니다.

### 4-5. 채점

**POST /api/courses/{id}/results/quiz** 또는 **/results/game**
```json
{ "answers": [0, 2, 1] }
```
- 퀴즈: 문항 순서대로 고른 선택지 번호(0부터)
- 게임: 배열한 순서대로 카드 `id`

응답
```json
{ "score": 2, "total": 3,
  "details": [{ "step": 2, "correct": true, "answer": 0, "expected": "정답 문구", "explanation": "...", "locator": "PDF 3쪽" }] }
```
게임의 `details`에는 `locator`가 없습니다. 학습자의 결과만 저장하고, 교육 담당자는 채점만 됩니다. 관리자는 제출할 수 없습니다(403).

## 5. 백엔드와 정할 것

**먼저 정할 것**
1. **보관할지, 삭제할지.** 시제품은 다운로드하면 삭제하고 24시간 뒤 자동 삭제하는 방식입니다. 현재 코드는 원본 파일, 작업 단계, 영상, 학습 기록을 모두 서버에 보관합니다. 처리 방식을 정해야 합니다.
2. **다운로드.** `feature/docs`의 요구사항에는 "단일 HTML 내보내기"(FR-AD-008)가 있지만 API는 아직 없습니다. 구현 시기와 형식(단일 HTML 또는 zip)을 정해야 합니다.
3. **DB 연결 범위.** 교육 데이터는 현재 SQLite이고 사원·로그인 계정·권한 PostgreSQL은 별도 모듈입니다. 이 대시보드 인증과 연결할지, 교육 데이터를 이전할지는 별도 결정과 마이그레이션 검토가 필요합니다.

**그다음 정할 것**

4. 여러 회사가 쓰는지, 한 회사 안에서만 쓰는지. 지금 코드에는 회사 구분이 없습니다.
5. 계정 목록 조회·삭제·암호 변경 API가 없습니다. 추가 여부를 정해야 합니다.
6. 자막만 따로 고치는 API가 없습니다. 지금은 작업 단계를 고쳐 다시 승인하고 영상을 새로 만들어야 합니다. 별도 수정 기능이 필요한지 확인해야 합니다.
7. 값이 서로 다를 때 후보 값(예: 40 / 45 N·m)과 보류 상태를 따로 주지 않고 `issues` 문구만 줍니다. 두 정보가 필요한지 확인해야 합니다.
