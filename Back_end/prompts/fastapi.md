<!--
이 저장소(New_shingi)에서 쓸 때 대응 관계
- 프롬프트의 docs/ 기획서 → PM/docs/ (PRD.md, WEB_API.md, ARCHITECTURE.md 등)와 루트 AGENTS.md
- 프롬프트의 backend/ → Back_end/ (진입점 Back_end/app/main.py, 로컬 AI용 Back_end/app/llm_api.py)
- 기존 Python 백엔드가 있으므로 그 구조(app/api, app/routers, schemas, database/db, database/migrations)를 따른다.
- 작업 브랜치는 feat/fastapi-backend 대신 담당 브랜치 Back_end를 쓰고, dev로 PR을 연다. main에는 직접 올리지 않는다.
- 테스트는 저장소 루트에서 python -m pytest tests/unit tests/integration
-->

# 작업: 이 프로젝트에 FastAPI 백엔드 적용

## 입력
- 기능 요청(선택): {{만들 기능. 비우면 docs/ 기획서 기준으로 진행}}

## 원칙
- 기능을 추측으로 만들지 않는다. 근거는 (1) docs/ 기획서 (2) 위 기능 요청 두 가지뿐이다.
- 기존 구조, 컨벤션, 도구를 따른다. 요청 범위 밖의 리팩터링, 프론트엔드 수정, 의존성 추가는 제안만 한다.
- 1~3단계는 읽기만 한다. 3단계 계획을 보고한 뒤 멈추고, 내가 승인하기 전에는 파일을 만들거나 고치지 않는다.

## 1단계: 프로젝트 파악
아래 항목을 실제로 확인하고, 항목마다 근거가 된 파일 경로를 붙여 보고한다.
1. 최상위 구조: 2~3 depth 트리(node_modules, .venv, dist, build, .git 제외), 모노레포인지 여부
2. 기존 백엔드: Python(FastAPI/Flask/Django), Node(Express/Nest) 등 서버 코드가 있는지, 있다면 위치
3. Python 환경: pyproject.toml, requirements*.txt, uv.lock, poetry.lock, .python-version, Python 버전
4. 프론트엔드: 프레임워크, API 호출 위치, base URL과 프록시 설정(vite.config, next.config, .env*), 개발 서버 포트
5. 설정: .env.example, 설정 파일 위치. 실제 .env의 값은 출력하지 않는다.
6. DB: 기존 스키마, 마이그레이션, docker-compose
7. 테스트, 린트, CI: pytest, ruff, mypy, .github/workflows
8. docs/: 파일 목록과 문서별 한 줄 요약

## 2단계: 기획서 분석
docs/를 읽고 아래 항목을 정리한다. 항목마다 출처(파일명#섹션)를 단다.
- 기능 목록과 우선순위
- 엔티티, 필드, 관계
- API 후보: METHOD, 경로, 요청/응답, 인증 필요 여부
- 인증, 권한 방식
- 비기능 요구사항(파일 업로드, 외부 연동, 성능 등)
- 충돌, 누락, 모호한 점은 질문 목록으로 만든다. 답을 받기 전에는 해당 부분을 구현하지 않는다.

docs/가 없거나 백엔드 관련 내용이 없을 때:
- 기능 요청이 있으면 그 내용으로 docs/backend-spec.md 초안(엔드포인트, 스키마, 에러 케이스)을 작성안으로 제시한다. 승인을 받으면 이 문서가 기획서가 된다.
- 기능 요청도 없으면 /health까지만 있는 뼈대를 제안하고, 무엇을 만들지 묻는다.

## 3단계: 계획 제시 후 정지
- 배치 위치: 기존 Python 백엔드가 있으면 그 안에서 확장한다. 다른 언어의 백엔드가 있으면 대체할지 병행할지 묻는다. 백엔드가 없으면 backend/에 둔다(백엔드 전용 레포라면 루트).
- 폴더 구조, 의존성 목록(추가 이유 포함), DB 선택, 기능 단위 구현 순서
- 프론트 연동에 필요한 변경(CORS, base URL, 프록시). 프론트 파일 수정은 따로 승인을 받는다.
- 여기까지 보고하고 멈춘다.

## 4단계: 구현 (승인 후)
기본 구조. 기존 컨벤션이 있으면 그쪽을 따른다.
backend/
  app/
    main.py               앱 생성, 라우터 등록, CORS, lifespan
    core/config.py        설정(.env 로드)
    core/db.py            엔진, 세션, get_db 의존성
    api/deps.py           공통 의존성(인증 등)
    api/routers/<도메인>.py
    schemas/<도메인>.py    요청/응답 Pydantic 모델
    models/<도메인>.py     ORM 모델
    services/<도메인>.py   비즈니스 로직(라우터는 얇게 유지)
  tests/
  .env.example
  requirements.txt 또는 pyproject.toml

규칙:
- 설치된 FastAPI, Pydantic, SQLAlchemy 버전을 먼저 확인하고, 그 버전의 공식 문서에 있는 API만 쓴다. Pydantic v2 기준으로 설정은 pydantic-settings, 시작/종료 처리는 lifespan을 쓴다.
- 기능 하나는 라우터, 스키마, 서비스, 테스트를 한 묶음으로 만든다. 테스트가 통과한 뒤 다음 기능으로 넘어간다.
- response_model과 status_code를 명시한다. 에러는 HTTPException으로 처리하고 에러 바디 형식을 통일한다.
- 입력 검증은 Pydantic 스키마에서 한다. 누락, 경계값, 중복, 권한 없음 케이스를 처리한다.
- 비밀값, DB URL, CORS 허용 origin은 환경변수로 받는다. .env.example에는 키만 둔다.
- DB는 기획서에 지정된 것 > 기존 DB > 개발용 SQLite 순서로 정한다. 스키마 변경은 Alembic 마이그레이션으로 한다.
- sync와 async는 DB 드라이버에 맞춰 한쪽으로 통일한다.
- 의존성 관리는 기존 도구를 따른다. 기존 도구가 없으면 venv + requirements.txt를 쓴다.
- 엔드포인트마다 근거 기획서를 주석으로 남긴다. 예: # spec: docs/xxx.md#섹션
- git 레포면 feat/fastapi-backend 브랜치에서 작업하고, 기능 단위로 한국어 메시지로 커밋한다. main에는 푸시하지 않는다.

## 5단계: 검증
- pytest(TestClient)로 기능별 정상/실패 케이스를 돌린다.
- 린터가 설정돼 있으면 실행한다.
- uvicorn을 띄우고 /health와 /docs가 응답하는지 확인한다.
- 실행하지 못한 검증은 "미검증"으로 적는다.

## 보고
- 만든 파일과 바꾼 파일
- 기획서 항목과 구현한 엔드포인트의 매핑 표(미구현 항목 포함)
- Windows cmd 기준 실행 방법. 단계가 여럿이면 run_backend.bat 하나로 묶는다.
- 테스트 결과, 미검증 사항, 남은 질문