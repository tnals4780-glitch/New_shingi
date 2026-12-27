# WI-sync

PDF 작업지침서를 공정과 작업 단계별로 정리하고, 담당자가 검수한 기준으로 신입 작업자 교육 콘텐츠(영상·퀴즈·게임)를 만드는 프로젝트입니다.

- 저장소: https://github.com/tnals4780-glitch/New_shingi
- 공개 저장소입니다. `.env`, 비밀번호, 기업 원본 자료, 개인정보는 올리지 않습니다. 예시는 합성 자료만 씁니다.
- 브랜치·PR 규칙은 [협업 가이드](data/docs/COLLABORATION.md)를 봅니다.

## 폴더

| 폴더 | 내용 |
| --- | --- |
| [front/](front/README.md) | 웹 화면(`pages`, `styles`, `services`, `components`)과 같은 주소로 도는 FastAPI 서버(`app`, `schemas`, [설명](front/SERVER.md)), 실행 스크립트, 테스트(`tests`), Node 시제품 [newshingis](front/newshingis/README.md) |
| [ai/](ai/README.md) | 로컬 LLM 호출(`llm`), 프롬프트(`prompts`), 미디어 도구, Ollama·모델 설치 스크립트(`scripts`) |
| [db/](db/README.md) | SQLite 교육 DB와 PostgreSQL 사원 디렉터리 코드, 마이그레이션·되돌리기 SQL |
| [data/](data/README.md) | 기획·설계·진행 문서(`docs`), 조사 자료와 합성 평가 예시(`research`) |

## 준비 (Windows, 처음 한 번)

Python 3.11~3.14가 필요합니다. 아래 명령은 저장소 루트의 PowerShell에서 실행합니다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\setup.ps1
```

루트에 `.venv`를 만들고 `front/requirements.txt`를 설치합니다. Ollama와 Qwen3.5 9B 모델(약 6.5GB)을 받고 `.env.example`을 `.env`로 복사합니다. `Setup OK`가 나오면 끝입니다. 자세한 내용과 오류 해결은 [ai/scripts/README.md](ai/scripts/README.md)에 있습니다.

## 실행

| 하려는 일 | 방법 |
| --- | --- |
| 웹 화면 + API (로컬 AI 포함) | `front\start.bat` 더블클릭. Ollama를 켜고 http://127.0.0.1:8765 를 엽니다 |
| 웹 화면 + API (AI 없이 예시 모드) | `front\run_backend.bat demo`. `.venv`가 없으면 만들고 패키지를 설치합니다 |
| 화면만 보기 (서버 없음) | `front/pages/prototype/index.html`을 브라우저로 엽니다. 예시 데이터로 동작합니다 |
| 로컬 AI 서버만 | `powershell -File .\ai\scripts\start.ps1` (주소 http://127.0.0.1:11435) |
| Node 교육 시제품 | `front\newshingis\start.bat` 더블클릭 (http://127.0.0.1:3210, Node 26 필요) |

처음 서버를 켤 때 관리자(`admin`) 암호를 묻습니다. 12자 이상이어야 하며 `WISYNC_ADMIN_PASSWORD`로 미리 줄 수도 있습니다. 나머지 설정은 [.env.example](.env.example)에 있습니다.

## 테스트

```powershell
.\.venv\Scripts\python.exe -m pip install pytest -r db\requirements.txt
.\.venv\Scripts\python.exe -m pytest front\tests
```

Ollama, ffmpeg, PostgreSQL(`WISYNC_TEST_POSTGRES_URL`), 녹음 음성이 없으면 해당 테스트는 건너뜁니다. 조건은 [front/tests/README.md](front/tests/README.md)에 있습니다. Node 시제품 테스트는 [front/newshingis/README.md](front/newshingis/README.md)를 봅니다.

## 사원 디렉터리 DB (선택)

PostgreSQL이 있을 때만 씁니다. `.env`에 `DATABASE_URL`을 넣고 `.\.venv\Scripts\python.exe -m db.directory.cli migrate`로 적용합니다. 자세한 내용은 [db/README.md](db/README.md)와 [사원 디렉터리 문서](data/docs/EMPLOYEE_DIRECTORY.md)에 있습니다.
