# WI-Sync 웹 시제품

> WI-sync의 `feature/wi-sync-prototype-docs`(cff1e1e)에서 옮긴, 아직 main에 합치지 않았던 문서입니다. 경로는 새 구조에 맞췄고 내용은 최신 코드와 대조하지 않았습니다.

## 로컬 실행

Python 3.12, FFmpeg(libx264·AAC·Flite 지원), 한글을 포함한 로컬 글꼴을 준비합니다.
아래 명령은 Git Bash 또는 Bash 기준입니다. PowerShell에서는 가상환경을
`.venv\Scripts\Activate.ps1`로 시작하고 환경변수는 `$env:변수명`으로 설정합니다.
실행 시 Python 프로세스에 환경변수를 전달합니다. `.env.example`은 이름을 공유하는
파일이며 앱은 `.env`를 자동으로 읽지 않습니다. 빈 선택 변수는 환경에서 제거해
애플리케이션 기본값을 사용하세요.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r Back_end/requirements.txt
read -rs -p '새 관리자 암호(12자 이상) ' WISYNC_ADMIN_PASSWORD
export WISYNC_ADMIN_PASSWORD
python -m uvicorn Back_end.app.main:app --host 127.0.0.1 --port 8765
```

http://127.0.0.1:8765 에서 사용자 이름 `admin`으로 로그인합니다. 관리자 암호는
DB를 처음 만들 때 설정되며 이미 생성된 계정의 암호는 위 환경변수로 바뀌지 않습니다.
기본 글꼴은 Linux Noto Sans CJK입니다. 다른 운영체제에는 `WISYNC_FONT`로
한글을 지원하는 TTF·TTC 절대 경로를 지정하세요. 렌더러 명령은 `WISYNC_FFMPEG`로 지정합니다.

기본 실행은 합성 자료와 규칙 기반 콘텐츠로 시연합니다. 한국어 자막과 영어 시연 음성이
포함된 MP4가 생성됩니다. 작업지침서를 업로드할 때 시연용 환경에는 합성 자료를 사용합니다.
의존성과 로컬 모델·글꼴의 설치 파일을 준비한 뒤에는 공개 인터넷 연결 없이 실행할 수 있습니다.

## 합성 자료 시연

> 12/21: 웹 화면에서 계정 관리·교육 강좌·게시 요청·학습 기록 메뉴를 뺐습니다. 아래 2~6번은 API로만 할 수 있고, 옛 화면은 `backup/nabarou-menus-20261221` 브랜치에 있습니다.

1. 관리자 화면의 **새 합성 예제 불러오기**를 누릅니다. 원문과 작업 단계·문서 개정 번호를 확인하고 승인합니다.
2. **계정 관리**에서 교육 담당자와 학습자를 각각 생성합니다.
3. 교육 담당자로 로그인해서 **교육 검색**에서 카드 공정을 찾습니다. 게시 전이면 **게시 요청**을 보내고 상태를 확인합니다.
4. 관리자 화면의 **게시 요청**에서 지침서를 열어 영상·퀴즈을 생성합니다. 영상 재생, 퀴즈 정답, 작업 단계 근거를 검수하고 게시합니다.
5. 교육 담당자로 검색해 교육을 실행합니다. 교육 담당자가 시범 채점한 결과는 학습 이력에 저장되지 않습니다.
6. 학습자 계정으로 영상을 재생하고 퀴즈를 풉니다. 오답에서 작업 단계로 이동하고 **내 학습 기록**을 확인합니다.
7. 관리자에서 퀴즈 단계 번호를 수정해 **이 콘텐츠만 재생성**합니다. 기존 게시본은 새로 검수한 버전을 게시할 때까지 이용할 수 있습니다.
8. 헤더의 **블루 테마**, **한 열 배치**로 화면 디자인을 바꿉니다.

## 생성기와 디자인 교체

| 대상 | 변경 위치 |
| --- | --- |
| 문서 정규화 | `Back_end/app/documents/extract.py`, `ai/prompts/normalize.md` |
| 영상·퀴즈·게임 생성기 | `Back_end/app/agents/`에 구현 추가 후 `Back_end/app/agents/registry.py`의 해당 유형에 이름 등록 |
| 콘텐츠 프롬프트 | `ai/prompts/video.md`, `quiz.md`, `game.md` |
| 웹 테마 | `Front_end/styles/prototype-theme-ibm.css`·`prototype-theme-ibm-dark.css`의 CSS 변수와 `Front_end/pages/prototype/theme-init.js`·`Front_end/components/prototype-ui.js`의 선택 처리 |
| 페이지 배치 | `Front_end/pages/prototype/screens/`의 화면별 마크업과 `Front_end/styles/prototype.css`의 배치 규칙 (예전 `pages/dashboard/`는 지웠습니다) |
| 영상 카드 테마 | `Back_end/app/agents/video/theme.py`에 팔레트 등록 후 `WISYNC_VIDEO_THEME=blueprint` 등으로 선택 |
| 영상 인코딩 | `Back_end/app/agents/video/encoding.py`. `WISYNC_VIDEO_PROFILE`(`legacy`·`veryfast-18`·`veryfast-23`·`medium-18`)과 `WISYNC_VIDEO_TIMING`(`shortest`·`fixed`)으로 선택. 비워 두면 기존과 같은 `legacy`·`shortest` |

영상 인코딩 기본값은 기존 명령(`-preset ultrafast`, `-shortest`) 그대로입니다. WI-sync 합성 장면 측정
(960×540, 12fps, 2장면, 3회 중앙값)에서 `veryfast-18`은 파일이 189,583 → 122,088바이트(35.6%)
작아지고 처리 시간이 25.4%, 최대 메모리가 64.4 → 105.9MiB 늘었습니다. `fixed`는 음성 길이에 0.6초
여백을 더해 구간 길이를 정합니다. 목록에 없는 값이면 서버가 시작되지 않습니다. 설정은 새로 만드는 영상에만
적용되고 기존 영상은 다시 인코딩하지 않습니다.

생성기는 `generate(steps, model, requested=None)`을 구현해 출력 데이터, 참조 단계 번호,
프롬프트 버전을 돌려줍니다. API에서 사용하는 콘텐츠 계약은 `Back_end/schemas/training.py`에
있습니다. 운영자는 `WISYNC_VIDEO_GENERATOR`, `WISYNC_QUIZ_GENERATOR`,
`WISYNC_GAME_GENERATOR`로 등록된 이름을 유형별로 선택합니다.
선택 변경은 앱을 재시작한 뒤 새 초안부터 적용합니다. 기존 영상 파일과 학습 점수는
생성 당시 콘텐츠 버전을 참조합니다. 테마 변경과 레이아웃 변경은 브라우저에서 적용합니다.

## 사내 모델, TTS 및 데이터

- `WISYNC_MODEL`에 사내 모델 이름, `WISYNC_MODEL_PORT`에 루프백 포트를 지정합니다.
  모델 어댑터는 `127.0.0.1`의 `/v1/chat/completions`에 JSON을 요청합니다.
  회사 출제 기준 MD는 승인 후 퀴즈 프롬프트에만 반영합니다.
- `WISYNC_PIPER`와 `WISYNC_VOICE_MODEL`에 로컬 음성 실행 파일과 로컬 모델 경로를 함께 지정합니다.
  현 환경에서 회사 LLM, 한국어 Piper 모델, 회사 출제 기준 파일은 검증이 필요합니다.
- 문서, 사진, MP4, 학습 기록은 기본 `data/private/wisync/`에 저장합니다.
  경로 변경 시 `WISYNC_DATA_DIR`에 승인된 사내 디렉터리를 지정하세요.
- 시제품 서버는 단일 프로세스 기준입니다. 사내 서버에 배포할 때는 승인된 HTTPS
  주소를 `WISYNC_ORIGIN`에, 보안 쿠키 사용을 `WISYNC_SECURE_COOKIE=1`에 설정합니다.
- 텍스트 PDF, TXT, MD를 지원합니다. 스캔 PDF OCR, 사내 인증 연동, 기기 앱은 후속 과제입니다.

## DB 변경과 복구

`database/db/training.py`가 시작 시 `database/migrations/sqlite/`의 번호순 SQL을 적용합니다.
마이그레이션과 SQLite `user_version` 갱신은 같은 트랜잭션에서 진행합니다.
기존 DB에서 현재 승인 상태인 문서는 승인 스냅샷으로 이관합니다. 과거 강좌 데이터와
학습 이력은 기존 연결을 유지합니다. 예전 강좌 형식은 콘텐츠 3종을 다시 생성해 새 초안으로
전환할 수 있습니다.

업그레이드 전 서버를 중지하고 데이터 디렉터리 전체를 백업합니다. 복구가 필요하면 서버를
멈춘 뒤 별도 경로에 백업본을 복원하고, 호환되는 이전 코드와 `WISYNC_DATA_DIR`로 실행합니다.
SQLite 파일과 영상 디렉터리는 같은 시점의 백업을 사용합니다.

## 검증

```bash
python -m unittest discover -s tests/integration -p 'test_*.py'
for f in Front_end/pages/prototype/*.js Front_end/pages/prototype/screens/*.js; do node --check "$f"; done
```

브라우저 테스트는 Playwright, 동작하는 Chromium 실행 파일, 별도의 빈 시연 DB와
위 루프백 서버가 필요합니다. `WISYNC_CHROMIUM`에 실행 파일 경로를 지정하고
`python tests/integration/browser_smoke.py`를 실행합니다.
테스트는 앱의 외부 브라우저 요청을 차단하고 발생 여부를 확인합니다.

GitHub에서는 담당 브랜치의 DB·AI 변경을 먼저 검토하고, 백엔드·프론트엔드로 이어서
통합합니다. 실행 문서는 모든 코드 변경을 통합한 상태를 기준으로 합니다.
