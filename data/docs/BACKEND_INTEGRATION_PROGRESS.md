# 대시보드와 FastAPI 연동 진행 상황

> 2026-12-18 참고: 여기서 말하는 대시보드(`front/pages/dashboard/`)는 지웠고, 같은 서버(8765)가 이제 웹 시제품(`front/pages/prototype/`)을 제공합니다. API 경로는 그대로입니다. 실행은 [백엔드 README](../../front/README.md)를 봅니다.

```mermaid
flowchart TD
    A["브랜치 확인"] --> B["대시보드와 FastAPI 연결"] --> C["API 계약 대조"]
    C --> D["호환 문제 수정"] --> E["서버와 브라우저 검증"] --> F["실행 방법 정리"]
```

| 단계 | 작업 | 상태 | 확인 결과 |
| --- | --- | --- | --- |
| 1 | 브랜치와 기준 커밋 확인 | 완료 | 별도 worktree에서 작업 브랜치 생성 |
| 2 | 대시보드와 FastAPI 연결 | 완료 | 대시보드, FastAPI, 기존 SQLite 초기화 파일을 연결 |
| 3 | API 계약 대조 | 완료 | 23개 경로·메서드와 화면의 입출력을 대조 |
| 4 | 호환 문제 수정 | 완료 | multipart 의존성 추가, 읽기 실패 표시 수정 |
| 5 | 서버와 브라우저 검증 | 완료 | HTTP, 통합 테스트, 실제 Chromium 흐름 확인 |
| 6 | 실행 방법과 검증 결과 정리 | 완료 | 아래에 Windows 실행 순서와 남은 DB 결정 기록 |

| 기준 | 커밋 |
| --- | --- |
| `main` | `ee7cfb2d4013573f6f7043db844dbd719ab225de` |
| `feature/frontend` | `a2de3e68163f3bdee7fd593ece2189ebe5e24c8b` |
| `feature/backend` | `cb988630a30d2344242b18fbdd41fa7e1892fe23` |
| `feature/backend-api-contract` | `e9136b0b51f55a71a9dae008cee133f648e169e3` |
| `feature/database` | `2ea8120eb410d108cf5b940dc8eb9e46f3841ddc` |

## 확인 결과

| 확인 방식 | 결과 |
| --- | --- |
| 소스 및 FastAPI OpenAPI 대조 | 문서와 라우트의 HTTP 메서드·경로 템플릿 23개 일치. 화면에서 읽는 응답 필드와 JSON·폼·파일 응답을 [API 명세](WEB_API.md)에 정리 |
| 실제 서버 HTTP | 루프백에서 대시보드와 JS·CSS, 시제품 문서 응답 성공. 로그인 전 세션 401, 로그인 후 관리자 세션, 로그아웃 후 401 확인 |
| 통합 테스트 | `python -m unittest discover -s front/tests/integration -v` 결과 12건 통과, 실제 Ollama 연결 1건 건너뜀. PDF 원문·페이지 조회, 게시 요청, 관리자·학습자 권한, MP4 범위 응답, 채점·학습 기록 등 확인 |
| 실제 Chromium | `front/tests/integration/browser_smoke.py` 통과. 예제 승인, 교육 영상·퀴즈·게임 생성과 게시, 교육 담당자 검색, 학습자 영상 재생·채점·기록, 작은 화면 폭, 잘못된 PDF 안내 확인. 외부 브라우저 요청 0건 |

FastAPI 설치 목록에 파일 업로드에 필요한 `python-multipart`를 추가했습니다. 읽을 수 없는 파일도 201로 등록되므로, 대시보드는 응답의 `status`를 확인해 추출 실패를 별도로 표시합니다. 기존 SQLite 초기화 파일은 팀 브랜치에서 그대로 가져왔습니다. 실행 검증은 Linux에서 임시 데이터 폴더와 합성 자료로 진행했으며 Windows 명령은 팀원용 안내입니다.

## Windows에서 대시보드 실행

VS Code에서 연동 브랜치가 체크아웃된 폴더를 열고, 저장소 루트의 PowerShell 터미널에서 실행합니다. Python 3.12를 사용하며 FFmpeg는 영상 생성 단계에서 필요합니다.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r front\requirements.txt
$env:WISYNC_DATA_DIR = Join-Path ([System.IO.Path]::GetTempPath()) ("wisync-demo-" + [guid]::NewGuid().ToString("N"))
$env:WISYNC_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", (Read-Host "데모 관리자 암호 (12자 이상)" -AsSecureString)).Password
$env:WISYNC_MODEL = ""
$env:WISYNC_PIPER = ""
$env:WISYNC_VOICE_MODEL = ""
$env:WISYNC_SECURE_COOKIE = ""
$env:WISYNC_ORIGIN = "http://127.0.0.1:8765"
$env:WISYNC_FONT = Join-Path $env:WINDIR "Fonts\malgun.ttf"
.\.venv\Scripts\python.exe -m uvicorn front.app.main:app --host 127.0.0.1 --port 8765
```

[대시보드](http://127.0.0.1:8765/)를 열고 `admin`과 터미널에서 입력한 암호로 로그인합니다. **지침서 → 새 합성 예제 불러오기 → 원문 대조 완료 · 승인** 순서로 진행합니다. 영상 생성에는 한글 글꼴과 `flite`, `libx264`, AAC를 포함한 FFmpeg가 필요합니다. FFmpeg가 PATH에 없으면 서버 시작 전에 `WISYNC_FFMPEG`에 실행 파일의 전체 경로를 지정합니다. 합성 예제의 영상에는 영어 안내 음성이 사용됩니다.

API 테스트는 같은 작업 폴더에서 아래 명령으로 실행합니다.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s front/tests/integration -v
```

브라우저 테스트는 서버를 실행한 상태에서 같은 관리자 암호를 `WISYNC_ADMIN_PASSWORD`에 설정한 터미널에서 실행합니다. 매번 빈 임시 저장 폴더로 시작합니다.

```powershell
.\.venv\Scripts\python.exe -m pip install playwright
.\.venv\Scripts\python.exe -m playwright install chromium
.\.venv\Scripts\python.exe front\tests\integration\browser_smoke.py
```

## 차후 DB 연동 시 결정할 사항

사원·계정 PostgreSQL의 사용자 ID와 기존 교육 기록의 사용자 연결 기준, 역할 매핑, 계정 비활성화 시 세션 처리, 교육 데이터 이전 범위를 결정합니다.
