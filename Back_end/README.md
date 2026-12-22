# backend

담당 브랜치: `Back_end` / 담당자: (이름을 적어 주세요)

AI 코딩 도구로 백엔드를 점검·확장할 때는 [FastAPI 작업 프롬프트](prompts/fastapi.md)의 단계(파악 → 기획서 분석 → 계획 보고 → 승인 후 구현 → 검증)를 따릅니다.

## 11단계 로컬 미디어 작업실

[설치와 실행](../scripts/README.md) 후 [작업실](http://127.0.0.1:8000/api/media/studio)에서 프로젝트·개정과 작업 위치를 지정합니다. 자료별로 생성하거나 파일을 등록하고 결과를 확인한 후 내려받습니다.

| 종류 | 생성 방식 | 등록 형식 |
|---|---|---|
| 이미지 | 한국어 설명은 Qwen3로 영문 프롬프트를 만들고 영문은 바로 SDXL Lightning으로 전달합니다. 결과는 768×768 PNG입니다. | PNG, JPEG, WebP 정지 이미지 1,200만 화소 이하 |
| 내레이션 | Windows 한국어 음성으로 최대 400자 대본을 읽습니다. | PCM WAV |
| 효과음·배경음 | 완료음 1종과 반복 재생용 배경음 1종을 로컬 합성합니다. | PCM WAV |

파일당 최대 16 MiB, WAV는 1~2채널, 8~96 kHz, 180초 이내입니다. 작업실은 독립 로컬 API에서 실행하며 자료와 분류 정보는 `data/private/media/`에 저장됩니다. 공유 PC에서는 로컬 사용자 간 접근이 분리되지 않습니다. 생성 자료는 검수 전 초안으로만 사용하세요.

`POST /api/media/generate`와 `POST /api/media/upload`로 등록합니다. 목록은 `GET /api/media/list?collection=...`으로 확인합니다. `POST /api/llm/preview/{kind}`에 기존 `steps`와 함께 `collection`을 지정하면 프로젝트·개정과 각 단계의 `locator`가 일치하는 자료가 `media` 배열로 반환됩니다. 퀴즈는 정답 단계, 영상은 장면 ID를 기준으로 연결합니다. 동일 위치의 여러 후보는 최신순으로 모두 반환합니다. 서로 다른 단계에는 고유한 위치를 사용하세요.

```json
{
  "collection": "색상 분류 실습 A",
  "steps": [
    {"title":"카드 준비","detail":"카드를 준비합니다.","locator":"예시 1쪽 1행","ordered":true},
    {"title":"카드 분류","detail":"색상별로 나눕니다.","locator":"예시 1쪽 2행","ordered":true}
  ]
}
```

독립 API에서는 이미지·LLM·영상 작업을 한 번에 하나씩 처리합니다. 동시 요청은 429를 받습니다.

## 12단계 MP4 교육 영상

[영상 도구 설치](../scripts/README.md) 후 용도에 따라 다음 경로를 사용합니다.

- **작업실 초안** — [영상 만들기](http://127.0.0.1:8000/api/media/studio#movie)에서 프로젝트와 작업 위치를 맞추고 장면별 제목·자막을 입력합니다. 같은 위치의 이미지와 음성을 미리 확인하고 선택한 뒤 **MP4 만들기**를 누릅니다. 1~12장면을 입력할 수 있습니다. `POST /api/media/video`에서 생성한 초안은 `data/private/media/videos/`에 보관합니다. 결과 화면에서 다운로드하세요. 자동으로 강좌에 등록되거나 게시되지 않습니다.
- **승인된 지침서의 강좌** — 웹 서버(8765)의 `GET /api/studio-assets?collection=...`로 작업실과 같은 프로젝트·개정 이름의 자료를 불러오고, `POST /api/manuals/{id}/generate`에 `kind: "video"`, 1~32개 `steps`, 단계별 `media` 선택을 보내 검수용 강좌를 만듭니다. 원문 순서대로 승인본의 제목과 작업 설명을 사용하며 승인된 사진과 표시 영역은 유지합니다. 게시에는 기존 승인 절차가 적용됩니다. 지금 웹 화면(`Front_end/pages/prototype/`)에는 이 자료 선택 화면이 없어 API로만 쓸 수 있습니다.

출력은 960×540 H.264 영상과 AAC 음성입니다. 자막은 화면에 직접 표시합니다. 음성을 지정하지 않으면 설정된 Piper를 우선 사용하고, Windows 작업실과 승인된 지침서의 자료 선택 경로에서는 Windows 한국어 음성도 사용할 수 있습니다. 긴 자막은 8줄 단위로 화면을 분리해 읽습니다. 단일 WAV를 지정한 경우에는 한 화면 안에 자막이 들어가야 합니다. 등록 음성과 자막의 내용 일치는 검수자가 직접 확인합니다. 배경음과 효과음은 자동으로 혼합하지 않습니다.

## 웹 화면과 API 서버 실행

웹 화면(`Front_end/pages/prototype/`)과 `/api` 경로를 한 서버(`Back_end.app.main:app`, 8765)에서 함께 제공합니다. 예전 현장교육 대시보드는 이 웹 화면으로 대체해 지웠습니다.

**Windows cmd** — 저장소의 `Back_end\run_backend.bat`을 실행합니다. 처음 실행하면 루트에 `.venv`를 만들고 패키지를 설치한 뒤 관리자 암호를 물어봅니다. 로컬 AI 없이 화면과 흐름만 볼 때는 `Back_end\run_backend.bat demo`로 실행합니다.

~~~bat
Back_end\run_backend.bat
~~~

**PowerShell** — 프로젝트 Ollama 서버(11435)를 켜고 저장소 루트에서 아래 명령을 실행합니다.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start_dashboard.ps1
~~~

[웹 화면](http://127.0.0.1:8765)에 admin으로 로그인합니다. 처음 시작할 때 입력한 12자 이상 암호가 기존 사이트 로컬 저장소의 초기 관리자 암호가 됩니다. 이후 재시작해도 기존 계정의 암호는 변경되지 않습니다.

지침서 등록에서 PDF를 올리면 서버가 공통 PDF 분석기를 호출합니다. 원문 검토에서 단계와 순서를 확인한 후 저장하거나 승인합니다. 저장 시 전체 단계를 전송합니다. 승인 후 콘텐츠 생성에는 기존 생성기를 사용합니다. 영상에는 FFmpeg와 승인된 로컬 TTS 설정이 필요합니다.

서버가 떠 있는지는 로그인 없이 `GET /api/health`로 확인합니다(`{"status":"ok","mode":"local"}`, AI 없이 실행하면 `mode`가 `demo`). 이 서버는 보안 정책 때문에 `/docs`(Swagger)를 끄고 있습니다. API 목록과 형식은 [웹 API 정리](../PM/docs/WEB_API.md)를 봅니다. 오류 응답은 항상 `{"detail": "화면에 보여 줄 문장"}` 형식입니다.

## SQL 없이 로컬 AI 실행하기

처음 사용하는 PC는 [설치 안내](../scripts/README.md)를 먼저 확인합니다. `New_shingi` 폴더에서 PowerShell 창 두 개를 사용합니다.

**첫 번째 창에서 Ollama를 실행합니다.** 이미 프로젝트용 서버가 11435 포트에서 실행 중이면 그대로 둡니다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

**두 번째 창에서 FastAPI를 실행합니다.**

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start_api.ps1
```

[Swagger UI](http://127.0.0.1:8000/docs)에서 경로를 펼친 뒤 **Try it out**을 누르고 예시를 실행합니다. 두 서버를 종료할 때는 각 창에서 Ctrl+C를 누릅니다.

| 경로 | 확인할 내용 |
| --- | --- |
| `GET /api/llm/health` | Ollama에 연결되고 지정한 모델이 설치됐으면 `ready`를 반환합니다. 실제 추론은 대화로 확인합니다. |
| `POST /api/llm/chat` | `{"message":"한국어로 짧게 인사해 주세요."}`를 보내면 `answer`에 한 번의 답변을 받습니다. |
| `POST /api/llm/analyze` | PDF와 공정명, 개정 번호를 올리면 원문과 검수용 작업 단계를 반환합니다. |
| `POST /api/llm/preview/{kind}` | `quiz` 또는 `video`를 고르고 예시 단계를 전송합니다. 각각 문제와 해설 또는 영상 장면 목록을 반환합니다. |

미리보기의 단계 번호는 입력 배열의 첫 항목부터 1번입니다. `ordered`는 원문에 순서가 명시됐을 때만 참으로 설정합니다. 퀴즈에는 순서가 명시된 연속 단계 두 개 이상을 사용하세요. 모든 결과는 검수용 초안이며 영상 파일을 렌더링하지 않습니다.

로컬 개발 전용 진입점은 `Back_end.app.llm_api:app`입니다. 대화와 분석은 메모리에서 처리하며, 작업실에서 등록하거나 생성한 미디어는 로컬에 저장합니다. 기본 Swagger UI는 브라우저에서 외부 CDN의 화면 리소스를 불러옵니다. 인터넷이 제한된 환경에서는 PowerShell로 직접 호출할 수 있습니다.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/llm/health
$json = @{ message = '한국어로 짧게 인사해 주세요.' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/llm/chat -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json))
```

기본값은 `127.0.0.1:11435`와 `qwen3.5:9b`입니다. 다른 로컬 서버를 사용할 때만 FastAPI 실행 전 해당 터미널에서 `$env:WISYNC_MODEL_PORT`, `$env:WISYNC_MODEL`을 지정합니다. 이 진입점은 `.env`를 자동으로 읽지 않습니다.

PDF 작업 이미지 검수도 텍스트와 같은 로컬 Ollama 모델 `qwen3.5:9b`를 기본으로 사용합니다. 한 모델만 올라가므로 질문과 이미지 검수 사이에 모델을 다시 적재하지 않습니다. 최초 1회 `$env:OLLAMA_HOST='127.0.0.1:11435'; ollama pull qwen3.5:9b`를 실행합니다. 실행기(`scripts/start_dashboard.ps1`)는 `WISYNC_MODEL`과 `WISYNC_VISION_MODEL`이 비어 있으면 이 모델을 지정하고, 사용자가 지정한 값은 그대로 따릅니다. 직접 FastAPI를 실행할 때는 `WISYNC_VISION_MODEL=qwen3.5:9b`를 지정합니다. 이미지 유형을 판별하고 원문에서 확인되는 부품 표기를 표시합니다. 빨간 화살표와 원·사각형 위치는 좌표 후보로 표시되며 담당자가 선택 후 검토를 저장할 수 있습니다. 형식 오류는 축소 이미지로 재시도합니다. 사진이나 도면의 의미와 작업 위치는 담당자 검수 초안으로 취급합니다.

잘못된 요청은 422, 다른 생성 요청이 처리 중이면 429, 모델 응답 오류는 502, 서버나 모델을 사용할 수 없으면 503, 추론 시간 초과는 504입니다. 오류 안내는 응답의 `detail`에서 확인합니다.

## PDF 분석하기

팀 관리자 화면의 **내용 확인**에서 **승인하고 콘텐츠 만들기**를 누르면 검수한 작업 단계와 원문 근거가 `analysis.json`으로 저장됩니다. 기본 위치는 `data/private/wisync/media/<지침서 ID>/approved/<승인 리비전>/analysis.json`입니다. 관리자는 **내용 확인** 화면의 **승인본 JSON 다운로드**에서 파일을 받을 수 있습니다.

이어서 **승인하고 콘텐츠 만들기**을 누르면 서버가 현재 승인본 JSON을 열고 승인 기록과 대조합니다. 담당 에이전트는 파일의 문서 정보와 작업 목록을 각각의 프롬프트에 사용합니다. JSON과 승인 기록이 다르면 생성 요청을 중단합니다. 이전에 승인되어 파일만 없는 문서는 같은 리비전의 승인 기록으로 JSON을 복원합니다.

생성 결과 화면에서 **교육 영상 재생** 또는 **퀴즈 풀기**를 선택하면 팀의 학습용 HTML로 이동합니다. 이 화면에서 영상 재생과 퀴즈 채점을 할 수 있습니다. 관리자 검수 점수는 화면에 표시되고, 게시 후 학습자가 제출한 점수와 해설은 학습 기록에 저장됩니다.

이전 버전으로 설치했다면 서버를 종료하고 [설치 스크립트](../scripts/README.md)를 다시 실행해 PyMuPDF와 python-multipart를 준비합니다.

1. Swagger에서 `POST /api/llm/analyze`를 펼치고 **Try it out**을 선택합니다.
2. `file`에 텍스트가 있는 PDF를 선택하고 `process`에 공정명, `version`에 개정 번호를 입력합니다.
3. **Execute**를 누릅니다. `sections`에서 페이지별 본문과 감지한 표를, `outline`에서 단계별 원문(`quote`), 위치(`locator`), 검토 사유(`issues`)를 확인합니다. 행 번호는 추출한 본문에서 빈 줄을 제외하고 페이지마다 1부터 셉니다.
4. `warnings`와 각 단계의 `issues`를 원본과 대조합니다. 특히 표의 머리글·각주와 단위는 직접 확인하세요. `needs_review`는 검토 항목이 있다는 의미이며 `draft`도 승인 전 상태입니다.

텍스트 PDF는 **최대 500쪽, 50 MiB**까지 지원합니다. 본문과 표의 합계는 200만 자까지입니다. 문서 전체 한도는 2,000묶음과 16,000단계입니다. 교육 콘텐츠 미리보기는 한 번에 32단계까지 선택합니다.

공정명, 품명·규격·수량, 체결 자재, 토크·시간·공구·비고를 갖춘 11행 공정표는 정해진 열 배치와 본문 대조를 통과하면 모델 호출 없이 한 공정으로 추출합니다. 별도 작업 설명이 있거나 표 구성이 다르면 페이지 본문을 16행·1,000자 이내로 나눠 로컬 모델로 분석합니다.

- 공정표의 `locator`는 쪽과 표 번호, `quote`는 표 원문입니다. 공정 하나가 작업 순서를 보장하지 않으므로 `ordered`는 거짓이며 사진과 순서를 직접 확인해야 합니다.
- `outline[].form`에서 수량(`quantity`), 체결 자재와 행 번호(`fasteners`), 두 공구(`tools`), 비고(`notes`), 토크·시간 원문(`torque_text`, `time_text`)을 확인합니다. 공구가 여러 개여서 단일 `tool`은 비워 둡니다. 일반 본문 단계의 `form`은 `null`입니다.
- 토크에 범위나 공차, 복수 값이 있으면 단일 값으로 확정하지 않습니다. `N/M`처럼 해석을 확인해야 하는 단위는 임의로 변환하지 않으며 `unit`을 `null`로 두고 `issues`에 표시합니다.

한 요청 안에서 행 번호와 텍스트가 모두 같은 묶음은 모델을 한 번만 호출합니다. 반복된 페이지도 원문 위치와 순서는 페이지별로 다시 검증합니다. 단순 작업은 모델이 선택한 행에서 서버가 직접 제목과 근거를 가져옵니다. 재사용한 결과는 요청이 끝나면 사라지므로, 같은 파일을 다시 업로드하면 처음부터 분석합니다.

긴 문서를 분석하는 동안 다른 생성 요청은 429를 받을 수 있습니다. 암호가 필요하거나 텍스트가 없는 쪽이 있는 문서는 처리할 수 없습니다. OCR, 사진 분석, 결과 저장은 포함하지 않습니다.

## 교육 콘텐츠 요청 처리 계획

1. `app/api/`에서 공통 API 설정과 라우터 등록을 관리합니다. 개별 엔드포인트는 [routers](app/routers/README.md)에 정의합니다.
2. [services](app/services/README.md)에서 문서 개정과 작업 단계별 승인 상태를 확인하고 `documents/`, `reviews/`, `training/`의 업무 처리를 조율합니다.
3. [workers](app/workers/README.md)에서 시간이 오래 걸리는 [AI 작업](../ai/README.md)을 실행합니다. 여러 요청을 접수해도 초기 GPU 추론은 한 번에 한 건씩 처리할 계획입니다.
4. 결과는 검수 대기 상태로 저장합니다. 작업 실행이 끝나도 담당자가 승인하기 전에는 작업자에게 게시하지 않습니다.
