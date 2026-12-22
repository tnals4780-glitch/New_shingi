# WI-sync 아키텍처

웹은 HTML·CSS·JavaScript, 백엔드는 Python·FastAPI, 저장소는 PostgreSQL을 기준으로 합니다. 교육 콘텐츠는 담당자가 PDF 원문과 대조하고 승인한 뒤 게시합니다.

장비 구성은 미정입니다. 향후 만족도 버튼 장비를 도입할 경우 ESP32, 버튼·상태 LED, Wi-Fi·MQTT, PlatformIO·Arduino C++, Python Mock 디바이스를 가정합니다.

## 확정 폴더 구조

```text
New_shingi/
|-- PM/                   # PM 담당
|   `-- docs/             # 요구사항, 아키텍처, 진행 현황, 하드웨어·프로토콜·안전 문서
|-- Front_end/            # Front_end 담당
|   |-- pages/            # 화면
|   |-- components/       # 공용 UI
|   |-- services/         # API 호출
|   |-- styles/           # 스타일과 글꼴
|   |-- games/ videos/ quizzes/   # 교육 콘텐츠 화면
|   `-- types/            # 장비 메시지 데이터 형식
|-- Back_end/             # Back_end 담당
|   |-- app/              # FastAPI 앱 (api, documents, agents, reviews, training 등)
|   |-- schemas/          # 요청·응답 모델
|   |-- contracts/        # 장비 메시지 공용 계약
|   `-- infra/            # Docker, MQTT 설정
|-- database/             # database 담당
|   |-- db/               # DB 연결, 조회·저장
|   `-- migrations/       # DB 변경 이력
|       |-- sqlite/       # 교육
|       `-- postgresql/   # 사원 및 grants/ 권한 SQL
|-- Searching/            # Searching 담당
|   |-- evaluations/      # AI 평가 사례와 샘플 지침서
|   |-- tts/              # 음성 합성 검토
|   `-- vision/           # 작업 위치 인식 검토
|-- ai/                   # 공용 - AI 연동
|   |-- llm/              # 로컬 LLM 호출
|   |-- prompts/          # 프롬프트
|   `-- models/           # 모델 저장 위치 (Git 제외)
|-- scripts/              # 공용 - 설치·실행
|-- tests/                # 공용 - 테스트
`-- .agents/              # 공용 - AI 코딩 도구 설정
```

트리는 주요 폴더와 담당 범위를 표시합니다. 하위 폴더별 README와 일부 파일은 생략했습니다. 실제 구현 범위는 [진행 현황](PROGRESS.md)을 참고하세요.

## 설계 기준

- PDF 추출, AI 초안, 원문 대조, 승인·게시를 구분해 작업 기준을 원문까지 추적합니다.
- `Back_end/contracts/devices/`에서 상태·센서 이벤트·명령·응답의 공용 형식과 버전을 관리합니다. 장비 종류가 늘면 장비별 어댑터와 펌웨어를 추가하고 공용 메시지를 재사용합니다.
- 백엔드의 명령 권한 검증과 장비의 안전 동작을 구분합니다. 장비를 도입할 때 펌웨어에서 명령을 다시 확인하고 통신 단절 시 기종별 안전 상태로 복귀하도록 설계합니다. 위험한 액추에이터가 도입되면 로컬 비상 정지와 전원 차단 경로를 하드웨어 사양에 기록합니다.

## 데이터 흐름

### 작업지침서와 교육 콘텐츠 설계

1. [백엔드](../../Back_end/README.md)가 PDF를 페이지와 표 단위로 분리하고 문서 ID, 개정 번호와 원문 위치를 보존합니다.
2. [AI](../../ai/README.md)가 작업 정보를 추출하고 누락과 충돌 확인을 돕습니다. 담당자가 원문과 대조한 뒤 작업 기준을 승인합니다.
3. 승인된 단계에서 미니게임 데이터, 영상 대본, 퀴즈 초안을 각각 생성합니다. 문서 분석과 검수 보조를 포함한 다섯 역할이 로컬 Qwen3 4B를 공유합니다. 초기에는 워커가 GPU 추론 요청을 한 건씩 처리합니다.
4. 검수한 대본은 음성 합성과 영상 편집에 사용합니다. [교육 화면](../../Front_end/README.md)은 담당자가 게시를 승인한 콘텐츠를 작업자에게 제공합니다.

### 장비 통신 설계

장비 → MQTT → backend → 필요 시 AI 분석 → PostgreSQL → 대시보드 / 긴급 원격 명령은 역방향으로 대시보드 → backend의 명령 검증 → MQTT → 장비로 전달합니다.

향후 모든 원격 명령은 `Back_end/app/devices/command_guard.py`에서 권한·대상·허용 동작·값·만료를 검증합니다. AI 판단은 분석 결과로 전달하며 장비 발행 권한은 백엔드 명령 경로에서 관리합니다. 로컬 비상 정지는 장비에서 우선 처리합니다.

## 나중에 추가 예정

- `physical/` — 이번 생성 범위에서 제외합니다. 장비 도입 시 만족도 버튼 펌웨어, 드라이버·배선, 안전 로직과 `physical/simulator/mock_device.py`를 추가합니다.
- `tests/e2e/` — 파일 등록부터 검수·게시까지의 화면 흐름이 마련되면 브라우저 검증을 추가합니다.
- `Back_end/infra/github-actions/` — 빌드·테스트 명령이 정해지면 CI 구성을 추가합니다.
- `physical/devices/voice-kiosk/` — 초기 장비는 만족도 버튼 한 종으로 가정합니다. 키오스크는 별도 장비로 추가합니다.
- `Back_end/infra/ota/`, `Back_end/infra/provisioning/` — 초기 실장비 도입 시 USB 업로드와 수동 등록을 사용합니다.
- `tests/hil/` — 초기 실장비 검증에는 `PM/docs/SAFETY.md`의 수동 점검표를 사용합니다.
- `physical/simulator/wokwi/` — 가상 장비 검증은 `mock_device.py`부터 구현합니다.
- `.agents/agents/hardware-safety.md` — 리뷰 에이전트를 구현할 때 `reviewer.md`에 안전 검토를 포함합니다.
- `Back_end/infra/n8n/` — 반복 운영 업무가 정해지면 워크플로우를 추가합니다.
- 현장 사진은 `Searching/vision/`에서 다룹니다. 센서 분석은 데이터와 요구사항이 정해진 뒤 설계합니다.

API 진입점, 명령 검증·수집 모듈, JSON 스키마, Docker 설정과 에이전트 설정은 해당 기능 구현 단계에서 추가합니다. 환경변수 이름은 [환경변수 예시](../../.env.example)에서 관리합니다.
