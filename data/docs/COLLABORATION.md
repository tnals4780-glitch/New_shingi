# WI-sync 프로젝트 GitHub 협업 가이드

WI-sync는 PDF 작업지침서를 공정과 작업 단계별로 정리하고, 담당자가 검수한 작업 기준을 신입 작업자 교육에 활용하는 프로젝트입니다.

- 저장소 — https://github.com/tnals4780-glitch/New_shingi
- 브랜치 목록 — https://github.com/tnals4780-glitch/New_shingi/branches
- Pull Requests — https://github.com/tnals4780-glitch/New_shingi/pulls

## 팀원용 로컬 AI 빠른 시작 · Windows

저장소를 내려받은 뒤 `New_shingi` 폴더에서 PowerShell을 열어 실행하세요. 첫 설치 시 Qwen3.5 9B 모델에 약 6.5GB의 공간이 필요합니다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\setup.ps1
```

`Setup OK`를 확인한 뒤 개발할 때마다 아래 명령으로 프로젝트 전용 Ollama 서버를 실행합니다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\start.ps1
```

서버 주소는 `http://127.0.0.1:11435`입니다. 종료하려면 Ctrl+C를 누르세요. [설치 과정과 오류 해결](../../ai/scripts/README.md)에서 자세한 내용을 확인할 수 있습니다.

**작업은 담당 브랜치에 푸시한 뒤 `dev`로 Pull Request(PR)를 만드세요. `main`에는 `dev`에서만 올립니다.** 필수 리뷰 승인은 0건입니다. 병합 권한이 있으면 본인이 만든 PR도 직접 병합할 수 있습니다.

처음 참여하는 팀원은 GitHub 공동 작업자 초대를 수락해야 담당 브랜치에 변경 사항을 올릴 수 있습니다.

## 1. 브랜치와 담당 폴더

| 브랜치 | 담당 폴더 | 담당 업무 | 담당자 |
| --- | --- | --- | --- |
| `main` | - | 최종 통합 및 배포 기준 (직접 푸시 금지) | - |
| `dev` | - | 역할별 작업을 모아 확인하는 통합 브랜치 | - |
| `PM` | [data/](../README.md) | 기획서, 요구사항, 설계·진행 문서 | |
| `Front_end` | [front/](../../front/README.md) | 웹 화면, UI/UX, API 연동 | |
| `Back_end` | [front/](../../front/README.md) | FastAPI, PDF 추출, 콘텐츠 생성, 서버 | |
| `database` | [db/](../../db/README.md) | DB 연결, 조회·저장, 마이그레이션 | |
| `Searching` | [data/research/](../research/README.md) | 자료 조사, AI 평가 사례, TTS·영상 인식 검토 | |

공용 폴더는 [ai/](../../ai/README.md)(프롬프트·LLM 연결), `ai/scripts/`, `front/tests/`, `.agents/`입니다. 공용 폴더를 바꿀 때는 팀에 먼저 알립니다.

흐름은 `담당 브랜치 → (PR) → dev → (PR) → main`입니다. 모든 브랜치에는 전체 프로젝트가 들어 있고, 각자 담당 폴더를 중심으로 수정합니다.

## 2. 프로젝트 내려받기

처음 한 번만 터미널에서 실행합니다. 이미 프로젝트를 내려받았다면 기존 `New_shingi` 폴더에서 다음 단계로 넘어가세요.

```bash
git clone https://github.com/tnals4780-glitch/New_shingi.git
cd New_shingi
code .
```

`code .`은 현재 폴더를 VS Code로 여는 명령입니다. 명령을 사용할 수 없으면 VS Code에서 직접 폴더를 여세요.

최신 브랜치 목록을 가져옵니다.

```bash
git fetch origin
```

아래에서 본인 담당 명령 **한 줄만** 실행하세요.

```bash
git switch PM
git switch Front_end
git switch Back_end
git switch database
git switch Searching
```

`git branch --show-current`로 현재 브랜치가 본인 담당 브랜치인지 확인합니다.

## 3. 작업 시작 전 최신 변경 사항 반영

담당 브랜치에서 `git status`로 이전 작업을 확인합니다. 커밋하지 않은 변경 사항이 있으면 먼저 커밋하거나 임시 보관하세요.

```bash
git fetch origin
git pull --ff-only
git merge origin/dev
```

이 순서로 원격 담당 브랜치의 변경 사항을 받은 뒤 최신 `dev`를 현재 브랜치에 반영합니다. 명령이 실패하거나 충돌이 생기면 다음 명령을 멈추고 `git status` 결과를 담당자와 공유하세요.

### 개인 환경 설정과 Git 제외 규칙

위 동기화를 마친 뒤 `New_shingi` 루트에서 설정합니다. 팀은 [`.env.example`](../../.env.example)에 환경변수 이름을 공유하고, 각자 로컬 `.env`에 실제 값을 입력합니다.

**처음 설정할 때** Windows PowerShell에서 아래 명령을 실행하세요. 기존 `.env`가 있으면 그대로 유지합니다.

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

편집기로 `.env`를 열고 담당 기능에 필요한 항목의 등호 뒤에 값을 입력하세요.

- `OPENAI_API_KEY` — OpenAI API 연동 시에만 입력합니다. Ollama에서 로컬 Qwen3 모델을 사용하면 비워 두세요.
- `DATABASE_URL` — 개인 개발용 또는 팀 공용 PostgreSQL 연결 주소. 공용 DB는 개인별 계정을 사용하세요.
- `SECRET_KEY` — 개인 개발 환경에서 사용할 비밀키
- `MQTT_USERNAME`, `MQTT_PASSWORD` — MQTT 브로커 접속 계정과 비밀번호

새 변수가 필요하면 `.env.example`에 `변수명=` 형식으로 빈 항목을 추가하고 PR에 용도를 적으세요. 팀원은 업데이트 후 기존 `.env`에 누락된 항목만 추가합니다.

**커밋 전** [`.gitignore`](../../.gitignore)의 적용 범위를 확인하세요. Git은 이 규칙에 따라 새 파일을 자동으로 제외합니다. 이미 추적 중인 파일에는 적용되지 않습니다.

- 기업 원본은 `data/raw/`, 비공개 자료는 `data/private/`, 업로드 파일은 `uploads/`에 보관하세요. 다른 경로의 PDF나 사진은 커밋 대상에 포함될 수 있습니다.
- PostgreSQL 데이터(data/pgdata/)와 백업(data/backups/), 인증서와 개인키, 가상환경, `node_modules/`도 제외 규칙에 포함됩니다.

```bash
git check-ignore -v -- .env data/raw/manual.pdf
git ls-files -- .env
```

첫 명령은 두 경로에 적용된 제외 규칙을 보여 줍니다. 두 번째 명령의 출력이 비어 있어야 합니다. `.env`가 표시되면 커밋과 푸시를 멈추고 담당자와 추적 상태를 확인하세요.

## 4. 작업 내용 커밋 및 업로드

아래는 프론트엔드 예시입니다. `git add`에는 이번 작업과 관련된 파일이나 폴더를 지정하고, 커밋 전에 변경 내용을 검토하세요.

```bash
git status
git add front/
git diff --cached --name-only
git diff --cached
git commit -m "feat: 로그인 화면 구현"
git push origin Front_end
```

`git add`의 폴더와 마지막 줄의 브랜치 이름을 본인 담당으로 바꾸세요. 브랜치와 폴더의 대응은 1절 표를 봅니다.

### 커밋 메시지 규칙

| 접두어 | 용도 | 예시 |
| --- | --- | --- |
| feat | 새 기능 | feat: PDF 업로드 API 구현 |
| fix | 오류 수정 | fix: PDF 표 추출 오류 수정 |
| docs | 문서 작성 | docs: API 명세 추가 |
| style | 코드 형식 정리 | style: 들여쓰기 통일 |
| refactor | 코드 구조 개선 | refactor: DB 연결 로직 분리 |
| test | 테스트 작성 | test: 문서 등록 테스트 추가 |
| chore | 환경 설정 및 기타 | chore: 개발 환경 설정 |

## 5. Pull Request 올리기

1. GitHub의 Pull Requests 페이지에서 **New pull request**를 클릭합니다.
2. **base**는 `dev`, **compare**는 본인이 방금 푸시한 담당 브랜치로 지정합니다.
3. 변경 파일과 커밋을 확인하고 **Create pull request**를 클릭합니다.
4. 제목과 본문을 작성한 뒤 **Create pull request**로 제출합니다.
5. 팀 채팅방에 PR 링크를 공유합니다. 리뷰가 필요하면 관련 담당자에게 요청하세요.

PR 제목 예시 — [Frontend] 로그인 및 회원가입 화면 구현

아래 양식을 본문에 복사하고, 실제 확인한 항목만 체크하세요.

```markdown
## 작업 내용
- 구현한 기능과 변경 이유

## 변경 파일
- 주요 파일 경로와 변경 내용

## 테스트 결과
- [ ] 정상 동작 확인
- [ ] 오류 상황 확인
- [ ] 관련 기능 연동 확인
- 실행한 테스트와 결과, 미검증 항목 및 사유

## 팀원 확인 필요 사항
- 리뷰 요청 사항과 다른 담당자에게 미치는 영향

## 스크린샷
- 화면을 변경한 경우 첨부
```

GitHub 공식 PR 작성 가이드 — https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request

## 6. dev와 main에 병합하기

1. 담당 브랜치 → `dev` PR에서 **Files changed**의 변경 내용을 검토하고 충돌이 없는지 확인합니다. 충돌은 담당 브랜치에서 해결한 뒤 다시 푸시합니다.
2. **Merge pull request** → **Confirm merge**를 누릅니다.
3. `dev`에서 동작을 확인한 뒤 **base `main`**, **compare `dev`** PR을 만들어 병합합니다.

`main`에는 직접 푸시, 강제 푸시, 브랜치 삭제를 하지 않습니다. 병합 뒤에도 담당 브랜치는 지우지 않습니다.

### 병합 후 로컬 dev 최신화

```bash
git switch dev
git pull --ff-only origin dev
```

다음 작업은 본인 담당 브랜치로 돌아가 3절의 동기화 절차부터 시작합니다.

## 7. 개발 전 읽을 문서

교육 콘텐츠 관련 폴더와 역할은 정리된 상태입니다. 기능별 구현 여부는 [진행 현황](PROGRESS.md)에서 확인하세요.

| 작업 | 시작 문서 |
| --- | --- |
| 공통 모델 호출, 역할별 프롬프트, 평가 | [AI 구성](../../ai/README.md) |
| API 요청, 승인 확인, 백그라운드 작업 | [백엔드 구성](../../front/README.md) |
| 미니게임, 교육 영상, 퀴즈 화면 | [프론트엔드 구성](../../front/README.md) |

### 공통 기준

- [AGENTS.md](AGENTS.md) — 프로젝트 공통 개발 규칙
- [data/docs/ARCHITECTURE.md](ARCHITECTURE.md) — 폴더 구조와 역할
- [data/docs/PROGRESS.md](PROGRESS.md) — 진행 현황
- [data/docs/PRD.md](PRD.md) — 요구사항 작성 틀

## 8. 팀 공통 주의사항

- `main`·`dev`에 직접 푸시하거나 `git push --force`를 사용하지 않습니다.
- 다른 팀원의 담당 코드, API 또는 DB 구조를 변경하기 전에 관련 담당자와 협의합니다.
- 공개 저장소입니다. API 키, 비밀번호, 기기 인증서, `.env`, 기업 원본 자료, 개인정보는 업로드하지 않습니다. PR에 첨부할 화면과 로그도 확인합니다.
- GitHub의 비밀정보 탐지로 푸시가 차단되면 해당 값을 포함한 커밋을 수정한 뒤 다시 푸시하세요.
- `venv/`, `node_modules/`, 로컬 DB 파일은 커밋에서 제외합니다.
- AI 코딩 도구를 사용할 때도 `AGENTS.md`의 규칙을 따릅니다.
- PR을 제출하기 전에 변경한 기능을 테스트하고 결과를 기록합니다.

## 교육 영상 장면 파일과 SQLite v11

새 강좌는 `WISYNC_DATA_DIR/media/<video_asset>/lesson.mp4` 옆의 `scenes.json`에 장면 배열을 UTF-8로 기록합니다. 퀴즈 등만 다시 생성하면 같은 승인본의 영상과 장면 파일을 공유합니다. API는 권한 확인 후 장면을 읽어 기존 응답에 복원합니다. 장면 경로·크기·SHA-256이 다르거나 파일이 없으면 조회와 재생·게시를 차단합니다. 저장 폴더는 서비스 계정에만 쓰기를 허용하고 링크나 정션을 사용하지 마세요.

### 기존 데이터 내보내기

1. 앱과 정리 작업을 중지하고 `training.sqlite`와 `media/` 전체를 같은 시점에 백업합니다. SQLite의 미반영 WAL도 포함하거나 SQLite 백업 기능을 사용합니다.
2. 저장소 루트에서 앱과 같은 Python으로 `python -m front.scripts.migrate_scenes "<데이터 디렉터리>"`를 실행합니다. 011은 스키마만 추가합니다. 별도 명령이 생성 중인 행을 제외하고 강좌별로 장면을 기록하고 해시와 JSON 복원 결과를 검증한 뒤 참조를 커밋합니다. 기존 인라인 장면은 보존하므로 이관 직후에는 참조만큼 DB가 커집니다.
3. 중단된 경우 같은 명령을 다시 실행합니다. 기존 파일이 다르면 덮어쓰지 않습니다. 실패 ID는 원본과 백업을 대조하고 복구한 뒤 재시도하세요. 이관 전 행은 인라인으로 계속 읽습니다. 이관 완료 후 파일이 손상된 행은 인라인으로 우회하지 않습니다.
4. `python -m front.scripts.check_scenes "<데이터 디렉터리>"`는 읽기 전용입니다. invalid는 파일 손상·누락, unreferenced는 미참조 후보, inspect는 식별자나 경로 확인 대상입니다. 생성 중인 폴더는 보관합니다. 수동 삭제와 만료는 동일한 정리 대기열을 사용하며 실패하면 다음 기동 때 다시 시도합니다. 미참조 후보는 백업과 참조를 검토하고 승인받기 전까지 보존하세요.
5. 복구할 때 앱을 중지하고 같은 백업의 DB와 미디어를 함께 복원합니다. `PRAGMA integrity_check`가 ok이고 `PRAGMA foreign_key_check` 결과가 비어 있는지 확인한 뒤 파일 점검과 권한별 재생 시험을 수행하세요.

### 테이블 명세서 반영 목록

- `courses.body`의 신규 영상은 `scenes` 대신 `scene_file` 객체를 저장합니다. 필드는 media 기준 상대경로 path, 바이트 수 size, SHA-256 소문자 16진수 sha256입니다. video_asset과 format, voice, items.video 등은 유지합니다. 이관한 행에는 두 필드가 공존합니다.
- `media_cleanup`은 asset TEXT 기본키(지침서 또는 강좌 ID), queued REAL(대기 등록 시각, Unix 초)을 저장합니다. 마지막 참조가 사라지고 폴더 정리가 끝나면 해당 대기 행을 제거합니다.

**롤백과 복원 주의**  v10 앱은 v11 DB와 새 장면 참조를 읽을 수 없습니다. 버전 번호만 낮추지 마세요. 롤백 전 현재 DB와 미디어를 별도 보존하고 v10 시점의 백업 세트를 함께 복원하세요. 복원 시점 이후 생성·수정된 강좌와 학습 기록은 이전 백업에 없으므로 별도 복구가 필요합니다. 백업 도구가 하드링크를 사용하면 원본이나 복원본의 링크 수가 증가해 재생이 차단될 수 있습니다. MP4와 장면 파일은 독립된 일반 파일로 복사하고 링크 수가 1인지 확인하세요. 저장소 검사와 전송 사이에 다른 프로세스가 파일을 교체할 수 없도록 쓰기 권한을 제한하세요.
