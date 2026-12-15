# 웹 API 정리

프론트엔드가 사용하는 API와 화면에서 주의할 점을 정리합니다. 2026-12-15 기준 `feature/backend`(cb98863), `feature/database`(2ea8120), `feature/ai`(6f70d78)의 코드를 읽고 작성했습니다. 서버를 실행해 응답을 확인하지는 않았습니다.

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

- 모든 주소는 `/api`로 시작합니다. 파일 업로드는 `multipart/form-data`, 나머지 요청은 JSON입니다.
- 로그인하면 `wisync_session` 쿠키가 생기고 8시간 뒤 만료됩니다. JS에서 읽을 수 없는 쿠키(HttpOnly)라 토큰을 따로 저장하지 않습니다.
- 세션은 서버 메모리에 있어서 **서버를 재시작하면 다시 로그인**해야 합니다.
- 화면과 API는 같은 주소(origin)에서 열어야 합니다. 다른 주소에서 보낸 저장·수정 요청은 403입니다.
- 서버가 내려 주는 화면에는 보안 정책(CSP)이 걸려 있어 외부 CDN, 인라인 스크립트·스타일, `data:` 이미지가 막힙니다.
- `created`, `reviewed`, `generated`, `published`는 유닉스 시각(초)입니다. JS에서는 1000을 곱합니다.
- 요청 JSON에 정해지지 않은 필드를 넣으면 422입니다.

오류 형식은 모두 `{ "detail": "화면에 보여 줄 문장" }`입니다.

| 상태 코드 | 뜻 |
| --- | --- |
| 401 | 로그인 안 됨, 또는 아이디·암호 틀림 |
| 403 | 권한 없음, 또는 다른 주소에서 보낸 요청 |
| 404 | 자료 없음, 또는 아직 게시되지 않은 강좌 |
| 413 | 업로드 요청이 16MB 한도를 넘음 |
| 422 | 입력값 오류, 또는 지금 상태에서 할 수 없는 작업 |
| 429 | 같은 IP에서 로그인 시도가 1분에 12번을 넘음 |

## 3. API 목록

| 메서드 | 주소 | 하는 일 | 권한 |
| --- | --- | --- | --- |
| POST | `/api/login` | 로그인 | 누구나 |
| POST | `/api/logout` | 로그아웃 | 로그인 |
| GET | `/api/session` | 현재 로그인한 사람 | 로그인 |
| POST | `/api/learners` | 교육 담당자·학습자 계정 만들기 | 관리자 |
| GET | `/api/manuals` | 지침서 목록 | 관리자 |
| POST | `/api/manuals` | 지침서 업로드 | 관리자 |
| POST | `/api/manuals/sample` | 예제 지침서 불러오기 | 관리자 |
| GET | `/api/manuals/{id}` | 지침서 상세(작업 단계 포함) | 관리자 |
| GET | `/api/manuals/{id}/source` | 원본 파일 받기 | 관리자 |
| GET | `/api/manuals/{id}/pages/{page}` | 원문 쪽 이미지(PNG, 1쪽부터, PDF만) | 관리자 |
| POST | `/api/manuals/{id}/photos` | 사진 추가(PNG·JPEG, 16MB) | 관리자 |
| GET | `/api/manuals/{id}/photos/{name}` | 사진 보기 | 관리자 |
| PUT | `/api/manuals/{id}/review` | 작업 단계 저장·승인 | 관리자 |
| POST | `/api/manuals/{id}/generate` | 영상·퀴즈·게임 생성 | 관리자 |
| GET | `/api/courses` | 강좌 목록 | 로그인(관리자 외에는 게시본만) |
| GET | `/api/courses/{id}` | 강좌 내용 | 로그인(관리자 외에는 게시본만) |
| GET | `/api/courses/{id}/video` | 영상(MP4) | 로그인(관리자 외에는 게시본만) |
| POST | `/api/courses/{id}/publish` | 게시 | 관리자 |
| POST | `/api/courses/{id}/results/{kind}` | 답안 제출·채점(`quiz` 또는 `game`) | 교육 담당자·학습자 |
| GET | `/api/results` | 학습 기록(최근 100건) | 로그인(관리자는 전체, 나머지는 본인) |
| GET | `/api/catalog?q=검색어` | 승인된 교육 검색 | 관리자·교육 담당자 |
| POST | `/api/publication-requests/{manualId}` | 게시 요청 | 교육 담당자 |
| GET | `/api/publication-requests` | 게시 요청 목록(최근 100건) | 관리자는 전체, 교육 담당자는 본인 |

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
| `draft` | 확인 필요 항목 없음, 승인 전 |
| `needs_review` | 확인 필요 항목이 있거나 자동 정리 실패(`error` 확인) |
| `approved` | 승인됨 |
| `unreadable` | 읽을 수 없음(`error`에 이유) |

**프런트가 주의할 점**
- 스캔 PDF나 지원하지 않는 형식도 **응답은 201**이고 `status`가 `unreadable`로 옵니다. 상태 코드만 보고 성공으로 처리하면 안 됩니다.
- 추출과 정리가 끝난 뒤에 응답이 옵니다. 진행률(%)을 알려 주는 API는 없으니 "처리 중" 표시만 가능합니다.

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
- `quote`는 `locator` 위치의 원문에 실제로 있어야 합니다. 부품·공구·규격 같은 값과 제목·설명의 수치도 `quote` 안에 있어야 합니다. **값을 바꾸면 근거 문장도 같이 바꿔야 합니다.**
- 승인(`approve: true`)하려면 모든 `issues`가 비어 있고 `ordered: true`인 단계가 2개 이상이어야 합니다.
- `image`는 `assets`의 사진 이름, `roi`는 작업 위치 `[x, y, 너비, 높이]`(0~1 비율)입니다.
- 저장하면 그 지침서로 만든 기존 강좌는 `stale`(재검토)로 바뀝니다. 게시 중인 강좌도 포함됩니다.

### 4-4. 콘텐츠 생성과 강좌

**POST /api/manuals/{id}/generate**: 승인된 지침서만 가능

- 세 가지 모두 생성: `{}`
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
3. **DB.** 문서의 공식 DB는 PostgreSQL인데 코드는 SQLite를 씁니다. 전환 시기를 정해야 합니다.

**그다음 정할 것**

4. 여러 회사가 쓰는지, 한 회사 안에서만 쓰는지. 지금 코드에는 회사 구분이 없습니다.
5. 계정 목록 조회·삭제·암호 변경 API가 없습니다. 추가 여부를 정해야 합니다.
6. 자막만 따로 고치는 API가 없습니다. 지금은 작업 단계를 고쳐 다시 승인하고 영상을 새로 만들어야 합니다. 별도 수정 기능이 필요한지 확인해야 합니다.
7. 값이 서로 다를 때 후보 값(예: 40 / 45 N·m)과 보류 상태를 따로 주지 않고 `issues` 문구만 줍니다. 두 정보가 필요한지 확인해야 합니다.
