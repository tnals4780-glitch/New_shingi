# backend

## SQL 없이 로컬 AI 실행하기

처음 사용하는 PC는 [설치 안내](../scripts/README.md)를 먼저 확인합니다. `WI-sync` 폴더에서 PowerShell 창 두 개를 사용합니다.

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
| `POST /api/llm/preview/{kind}` | `game`, `quiz`, `video` 중 하나를 고르고 예시 단계를 전송합니다. 각각 카드와 정답 순서, 문제와 해설, 영상 장면 목록을 반환합니다. |

미리보기의 단계 번호는 입력 배열의 첫 항목부터 1번입니다. `ordered`는 원문에 순서가 명시됐을 때만 참으로 설정합니다. 퀴즈와 게임에는 순서가 명시된 연속 단계 두 개 이상을 사용하세요. 모든 결과는 검수용 초안이며 영상 파일을 렌더링하지 않습니다.

로컬 개발 전용 진입점은 `backend.app.llm_api:app`입니다. 로그인, 승인 기록 조회, SQL 연결, 파일 저장, 게시를 수행하지 않습니다. 가상 입력으로 테스트하고 실제 작업자에게 공개하지 마세요. 기본 Swagger UI는 브라우저에서 외부 CDN의 화면 리소스를 불러옵니다. 인터넷이 제한된 환경에서는 PowerShell로 직접 호출할 수 있습니다.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/llm/health
$json = @{ message = '한국어로 짧게 인사해 주세요.' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/llm/chat -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json))
```

기본값은 `127.0.0.1:11435`와 `qwen3:4b`입니다. 다른 로컬 서버를 사용할 때만 FastAPI 실행 전 해당 터미널에서 `$env:WISYNC_MODEL_PORT`, `$env:WISYNC_MODEL`을 지정합니다. 이 진입점은 `.env`를 자동으로 읽지 않습니다.

잘못된 요청은 422, 다른 생성 요청이 처리 중이면 429, 모델 응답 오류는 502, 서버나 모델을 사용할 수 없으면 503, 추론 시간 초과는 504입니다. 오류 안내는 응답의 `detail`에서 확인합니다.

## PDF 분석하기

이전 버전으로 설치했다면 서버를 종료하고 [설치 스크립트](../scripts/README.md)를 다시 실행해 PyMuPDF와 python-multipart를 준비합니다.

1. Swagger에서 `POST /api/llm/analyze`를 펼치고 **Try it out**을 선택합니다.
2. `file`에 텍스트가 있는 PDF를 선택하고 `process`에 공정명, `version`에 개정 번호를 입력합니다.
3. **Execute**를 누릅니다. `sections`에서 페이지별 본문과 감지한 표를, `outline`에서 단계별 원문(`quote`), 위치(`locator`), 검토 사유(`issues`)를 확인합니다. 행 번호는 추출한 본문에서 빈 줄을 제외하고 페이지마다 1부터 셉니다.
4. `warnings`와 각 단계의 `issues`를 원본과 대조합니다. 특히 표의 머리글·각주와 단위는 직접 확인하세요. `needs_review`는 검토 항목이 있다는 의미이며 `draft`도 승인 전 상태입니다.

텍스트 PDF는 **최대 300쪽, 16 MiB**까지 지원합니다. 본문과 표의 합계는 120만 자까지입니다. 문서 전체 한도는 1,200묶음과 9,600단계입니다. 교육 콘텐츠 미리보기는 한 번에 32단계까지 선택합니다.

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
