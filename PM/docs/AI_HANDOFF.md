# WI-sync 로컬 AI · PDF 분석 인수인계

2026-12-16 갱신 · 공유 브랜치 `ai` · LLM과 PDF 개선 작업을 구분합니다.

## 12단계 교육 영상 · 2026-12-16

[설치](../../scripts/README.md) 후 [작업실과 웹 서버 사용법](../../Back_end/README.md)에 따라 검증합니다. [영상 자료 확인](../../Back_end/app/agents/video/resources.py), [렌더러](../../Back_end/app/agents/video/render.py), [통합 테스트](../../tests/integration/test_video_export.py)를 확인하세요. Windows에서 등록 음성과 자동 내레이션이 섞인 두 장면을 실제 MP4로 생성하고 브라우저에서 재생했습니다. 승인된 지침서의 자료 선택과 영상 생성도 임시 DB로 확인했습니다.

다음은 13단계입니다. 실제 배포 PC별로 설치부터 검수까지 반복 측정하고, 긴 강좌의 처리 시간과 GPU 대기, 실패 복구, 권한 및 원문 대조를 확인합니다. 영상 검증 범위에는 배경음 자동 혼합과 단어별 자막 동기화가 포함되지 않습니다.

## 11단계 이미지·음성 리소스 관리 · 2026-12-16

[설치 안내](../../scripts/README.md)와 [작업실 사용법](../../Back_end/README.md)을 먼저 확인하세요. 별도 설치한 엔진과 모델은 Git에서 제외됩니다. [생성 코드](../../ai/media.py), [미디어 API](../../Back_end/app/routers/media.py), [작업실](../../Front_end/media.html), [테스트](../../tests/integration/test_media.py)를 함께 공유합니다.

RTX 2070 8 GB에서 한국어 설명으로 SDXL Lightning PNG 한 장을 생성했습니다. 첫 요청은 53.95초였습니다. Windows 한국어 음성·효과음·배경음 재생과 미리보기 자료 연결을 확인했습니다. 생성 자료를 자동 승인하지 않으며 승인된 원본 사진을 교체하지 않습니다.

## LLM 작업 인수인계

공통 클라이언트와 독립 FastAPI에서 게임·퀴즈·영상 초안 생성과 검수 보조를 실행할 수 있습니다. 12월 16일 추가한 [검수 에이전트](../../Back_end/app/agents/review.py)와 [프롬프트](../../ai/prompts/review.md)를 참고하세요. 아래 2절의 독립 API 실행 후 Swagger에서 `POST /api/llm/review`를 테스트하세요. SQL 연결은 필요 없습니다.

1. 다음 작업은 게임 카드, 퀴즈 해설, 영상 대사의 원문 위치와 비교할 문장을 연결하는 것입니다. 정답 순서와 단계 번호는 기존 서버 검증을 유지합니다.
2. 대시보드에 담당자가 요청할 때 실행하는 검수 버튼과 원문·초안·검토 사유를 표시합니다. 자동 승인이나 게시로 연결하지 않습니다.
3. 역할별 가상 평가 사례를 늘리고 누락·오탐과 응답 시간을 측정합니다. GPU 추론은 한 번에 한 요청으로 유지합니다.

실제 Qwen3 4B로 [가상 사례](../../Searching/evaluations/README.md) 5건을 확인했습니다. 단위 테스트 26개와 LLM API·클라이언트 통합 테스트 11개가 통과했습니다. 전체 콘텐츠의 정확도는 미검증입니다.

> **새 LLM 세션용 요청**
> `AGENTS.md`와 `PM/docs/AI_HANDOFF.md`의 LLM 작업 인수인계를 읽고 게임·퀴즈·영상 초안 검수 연결부터 진행해 주세요. 기존 미커밋 작업은 보존하고 PDF 수정과 SQL 연동은 제외해 주세요.

## PDF 작업 인수인계 · 2026-12-15

PDF 작업을 재개할 때는 공정표 품명 순서 복원부터 진행합니다.

> **새 AI 세션에 붙여넣을 요청**
>
> `AGENTS.md`와 `PM/docs/AI_HANDOFF.md`를 읽고 현재 브랜치와 미커밋 변경을 확인해 주세요. 기존 대시보드 작업을 보존하면서 가상 PDF로 품명 순서 오류를 먼저 재현하고 수정해 주세요. 다음으로 머리글이 작업 단계에 섞이는 문제를 해결해 주세요. 기업 자료는 로컬에서만 처리하고 테스트와 보고서에는 가상 예시와 집계값만 남겨 주세요. 검증한 범위와 남은 문제를 이 문서에 갱신해 주세요.

## 1. 이어받기 전에 확인할 상태

| 구분 | 작성 시점 상태 |
|---|---|
| PDF 분석 | `50eedab`에 분석 API, 공정표 추출, 중복 추론 제거 구현 |
| 기준 코드 | New_shingi 공유 브랜치 ai |
| 웹 서버(8765) | 공통 분석기 연결, 전체 단계 저장과 Windows 실행 스크립트. 2026-12-16 화면은 대시보드에서 웹 시제품(`Front_end/pages/prototype/`)으로 바뀜 |
| 남은 검증 | 웹 화면 실제 브라우저에서 여러 페이지 수정 후 저장·재조회 확인. 아래 68.86초는 독립 API 실측값 |

처음 받는 팀원은 Windows PowerShell에서 아래 명령을 실행합니다. 이미 작업 중인 저장소가 있으면 복제는 생략하고 해당 저장소 루트에서 상태부터 확인합니다.

~~~powershell
git clone --branch ai https://github.com/tnals4780-glitch/New_shingi.git
Set-Location New_shingi
git status -sb
git log -1 --oneline
git log -1 --oneline -- Back_end/app/documents/forms.py
Test-Path .\Back_end\app\documents\forms.py
Test-Path .\scripts\start_dashboard.ps1
~~~

`forms.py`가 없다면 공유된 브랜치에 분석 코드가 있는지 확인합니다. `start_dashboard.ps1`만 없다면 아래 독립 API로 분석 개발을 계속할 수 있습니다. 기존 변경을 지우거나 덮어쓰지 마세요.

## 2. 로컬 실행

[Windows 설치 안내](../../scripts/README.md)와 [백엔드 사용법](../../Back_end/README.md)을 참조하세요. 모든 터미널의 시작 위치는 저장소 루트입니다.

**터미널 1**에서 처음 한 번 설치 후 프로젝트 전용 Ollama를 실행합니다. 모델은 각 PC에 내려받습니다.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1
~~~

**터미널 2**에서 설치된 모델 `qwen3:4b`를 확인하고 SQL 연결 없이 FastAPI를 실행합니다.

~~~powershell
(Invoke-RestMethod http://127.0.0.1:11435/api/tags).models.name
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start_api.ps1
~~~

[상태 확인](http://127.0.0.1:8000/api/llm/health)에서 `ready` 확인 후 [Swagger](http://127.0.0.1:8000/docs)에서 `POST /api/llm/analyze`를 선택합니다. `Try it out`을 누르고 `file`에 텍스트 PDF, `process`에 공정명, `version`에 개정 번호를 입력한 뒤 `Execute`를 누릅니다. 최대 300쪽, 16 MiB입니다. 분석 중 다른 생성 요청은 429가 될 수 있습니다.

**웹 화면 연동 확인**은 스크립트가 있는 경우 Ollama를 켠 상태에서 별도 터미널로 실행합니다. 독립 API 서버는 필요 없습니다. cmd에서는 `Back_end\run_backend.bat`으로도 실행할 수 있습니다.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start_dashboard.ps1
~~~

[웹 화면](http://127.0.0.1:8765) 최초 실행 시 로컬 관리자 암호를 12자 이상으로 설정합니다. 서버 상태는 `/api/health`로 확인합니다. 웹 서버는 저장 기능이 있으므로 가상 자료로 먼저 확인합니다. 승인·게시 전 담당자 검수가 필요합니다.

## 3. 어디를 수정할지

| 파일 | 역할 |
|---|---|
| [extract.py](../../Back_end/app/documents/extract.py) | `read_pdf`에서 본문과 표를 추출합니다. 품명 오류를 조사할 첫 위치입니다. |
| [forms.py](../../Back_end/app/documents/forms.py) | `parse_form`이 11행 공정표 구조와 페이지 본문 일치를 확인합니다. 문자별 개수 비교만으로는 글자 순서 오류를 잡을 수 없습니다. |
| [analyze.py](../../Back_end/app/documents/analyze.py) | 정형표 직접 처리, 일반 본문 분할, 요청 내 중복 추론 제거, 원문 행 대조를 담당합니다. 웹 서버 업로드에서도 `analyze_sections`를 공용으로 사용합니다. |
| [evidence.py](../../Back_end/app/documents/evidence.py) · [프롬프트](../../ai/prompts/pdf_steps.md) | 기술 항목 근거, 토크 단위·범위 검증과 작업 후보 선택을 담당합니다. |
| [API 라우터](../../Back_end/app/routers/llm.py) · [웹 서버 업로드](../../Back_end/app/documents/manuals.py) · [검토 화면](../../Front_end/pages/prototype/screens/review.js) | 분석 응답과 웹 화면 저장·표시가 달라지는 지점을 확인합니다. |

## 4. 실제 문서 검증 기준

로컬 모델이 이미 메모리에 올라온 상태에서 기업 PDF 157쪽을 독립 API로 한 번 요청했습니다. 업로드부터 응답 수신까지 **68.86초**, HTTP 200, `needs_review`였습니다. PC 사양과 모델 로딩 상태에 따라 달라집니다.

| 측정 항목 | 결과 |
|---|---|
| 처리 경로 | 공정표 직접 추출 141쪽, 모델 분석 16쪽. 중복 제거 후 모델 호출 대상 26묶음 |
| 작업 후보 | 총 249개 중 공정표 141개, 모델 후보 108개. 원문 인용 249개 모두 해당 위치에서 확인 |
| 품명 | **8/141쪽 일치**. 나머지 133쪽은 문자 구성은 같으나 순서가 달랐음 |
| 다른 표 항목 | 공정명·규격·수량·체결 자재 목록·공구 목록·토크 원문·작업 시간·비고는 각각 141/141쪽 일치 |
| 잘못 포함된 작업 | 모델 후보 중 최소 26개가 페이지 상단 머리글과 일치 |
| 토크 | 직접 추출한 141쪽 모두 단위 확인 필요. 4쪽은 단일 수치 확정 보류 |

비교 기준은 공백을 제외한 PDF 좌표 순서입니다. 표 추출 결과를 정답으로 재사용하지 않았습니다. 원문 인용 일치와 실제 작업 여부는 별개입니다. 담당자 정답셋이 없어 문서 전체 작업 단계의 정확도와 누락률은 아직 산출할 수 없습니다.

## 5. 다음 작업과 완료 조건

1. **품명 복원** — 밑줄·하이픈·숫자가 포함된 한 줄 및 두 줄 가상 품명으로 실패 테스트를 만듭니다. PDF 글자의 기준선과 가로 위치를 기준으로 셀 읽기 순서를 검토합니다. 원문 위치와 인용을 유지하고 기존 8/141쪽에서 얼마나 개선됐는지 보고합니다. 목표는 141/141쪽 일치와 다른 열의 회귀 0건입니다.
2. **머리글 오탐 제거** — 반복되는 문서 관리 영역을 작업 후보에서 제외하되 `sections`와 실제 행 번호는 보존합니다. 첫 세 줄을 일괄 삭제하면 상단 작업 설명이 유실될 수 있습니다. 기존 오탐 26건과 상단에 실제 작업이 있는 가상 사례를 함께 검사합니다.
3. **비정형 페이지 검수** — 16쪽의 실제 작업·조건·주의사항을 담당자와 대조해 누락 및 오탐을 별도 집계합니다. `N/M`을 임의로 `Nm`으로 바꾸지 말고 `form.torque_text`와 검토 사유를 유지합니다.
4. **통합 확인** — 가상 PDF로 13단계 이상 등록 후 첫 화면과 다음 화면을 각각 수정하고 저장·재조회하여 전체 단계가 유지되는지 확인합니다.

## 6. 테스트와 재측정

기업 파일 없이 아래 회귀 테스트를 실행할 수 있습니다. 작성 시점 실행 결과는 **34개 중 31개 통과, 3개 건너뜀**입니다. 실제 모델 1개는 `WI_SYNC_TEST_PORT` 설정이 필요하고 영상 2개는 FFmpeg 도구가 필요합니다.

~~~powershell
.\.venv\Scripts\python.exe -m unittest tests.unit.test_pdf_dedup tests.unit.test_pdf_evidence tests.integration.test_pdf_form tests.integration.test_pdf_analysis tests.integration.test_training tests.integration.test_db_upgrade
~~~

Ollama 실행 후 실제 모델 테스트를 포함하려면 같은 터미널에서 `$env:WI_SYNC_TEST_PORT='11435'`를 설정하고 위 명령을 다시 실행합니다.

**실측 재현**은 접근 권한이 있는 팀원만 진행합니다. 기업 PDF와 정답 자료는 Git에 포함되지 않습니다. 승인된 원본을 로컬 `data/raw/` 아래에 준비하고 독립 API 실행 후 아래 명령을 사용하세요. PDF가 여러 개면 대상 경로를 명시해 하나만 선택합니다. 응답 본문은 파일로 저장하지 않습니다.

~~~powershell
@'
from pathlib import Path
from time import perf_counter
import httpx

files = list(Path("data/raw").rglob("*.pdf"))
if len(files) != 1:
    raise SystemExit("Select one authorized PDF in data/raw.")
data = files[0].read_bytes()
with httpx.Client(trust_env=False, timeout=1800) as api:
    start = perf_counter()
    response = api.post("http://127.0.0.1:8000/api/llm/analyze",
                        files={"file": ("check.pdf", data, "application/pdf")},
                        data={"process": "verification", "version": "baseline"})
    elapsed = perf_counter() - start
    response.raise_for_status()
    body = response.json()
steps = body["outline"]
print("seconds", round(elapsed, 2), "status", body["status"])
print("candidates", len(steps), "forms", sum(bool(s.get("form")) for s in steps))
print("warnings", len(body["warnings"]))
'@ | .\.venv\Scripts\python.exe -
~~~

이 명령은 시간과 건수를 측정합니다. 정확도 재검증은 별도로 PDF 원본의 셀 경계를 확인하고 위에서 아래, 같은 줄에서는 왼쪽에서 오른쪽으로 읽은 값과 비교하세요. 일부 쪽은 하단 표의 높이가 달라 공구와 자재 영역의 위치를 보정해야 합니다. [평가 사례](../../Searching/evaluations/README.md)에는 가상 입력만 추가하세요.

## 7. 다음 인수인계 때 갱신할 항목

- 작업일, 공유 브랜치와 커밋, 아직 공유하지 않은 파일
- 실행한 테스트와 실패·건너뜀 사유, 실측 시간과 모델 로딩 여부
- 품명 일치 건수, 머리글 오탐 건수, 담당자 검토가 필요한 항목
- 다음 담당자가 첫 번째로 실행할 테스트와 변경할 파일

기업 PDF, 추출 원문, 분석 JSON, 화면 캡처, 비밀번호와 모델 파일은 GitHub나 외부 AI 채팅에 올리지 않습니다. 검증 결과는 집계값으로 공유합니다.
