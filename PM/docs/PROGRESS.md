# 진행 현황

## 2026-12-15 · FastAPI와 로컬 LLM 연동

- [로컬 개발용 FastAPI](../../Back_end/README.md)를 SQL 연결과 별도로 실행합니다. 모델 상태, 대화, 게임·퀴즈·영상 장면 초안을 지원합니다. 요청이나 결과를 DB에 저장하지 않습니다.
- 프로젝트 Ollama 서버에서 가상 카드 분류 단계로 세 가지 초안을 생성하고 대화 응답을 확인했습니다. 승인·게시와 MP4 렌더링은 이 API 범위에 포함되지 않습니다.

## 2026-12-15 · 공통 LLM 클라이언트

- [OllamaClient](../../ai/llm/README.md)에 일반 대화와 JSON 스키마 기반 호출, 비동기 호출, 오류 분류를 구현했습니다. 기존 로컬 호환 API 호출 경로도 유지합니다.
- 가상 지침서로 Qwen3 4B의 작업 단계 선택과 게임 카드, 퀴즈, 영상 장면 데이터 생성을 확인했습니다. 실제 기업 문서 평가, PDF 처리, MP4 렌더링, 게시 기능은 이번 검증 범위에서 제외했습니다.

## 2026-12-15 · Windows 팀원용 로컬 AI 설치

- [설치 및 실행 스크립트](../../scripts/README.md)를 추가했습니다. 프로젝트별 가상환경과 모델 저장소를 사용하며 서버는 로컬 11435 포트에서 실행합니다.
- Python과 Ollama가 설치된 Windows PC의 별도 폴더에서 가상환경 생성, 패키지 설치, Qwen3 4B 신규 다운로드, 실제 추론, 모델 재사용과 서버 기동·종료를 확인했습니다. WinGet으로 Python과 Ollama 자체를 새로 설치하는 경로는 미검증입니다.

## 2026-12-15 · 로컬 AI와 교육 콘텐츠 구조

- **완료** — [AI](../../ai/README.md) 6개, [백엔드](../../Back_end/README.md) 3개, [프론트엔드](../../Front_end/README.md) 3개 하위 폴더에 역할별 안내를 작성했습니다. 기존 4개 폴더를 활용하고 8개를 추가했습니다.
- **설계** — [아키텍처](ARCHITECTURE.md)에 공통 LLM을 사용하는 다섯 역할과 담당자 검수 절차를 정리했습니다. 사진 분석은 `Searching/vision/`에서 다룹니다.
- **미구현** — 역할별 자동 생성, 작업 대기열, DB 연동, 음성 합성, 사진 인식, 게임·영상·퀴즈 화면은 이번 문서 작업에 포함되지 않았습니다.

## 기술 스택 변경

- 2026-12-14 공식 DB를 SQLite에서 PostgreSQL로 변경했습니다. 서버 구성과 FastAPI 연결은 아직 구현하지 않았습니다.

## 첫 기록

- 2026-12-14 폴더 뼈대 생성 완료
- 제외 폴더·파일 목록

  - `physical/`
  - `tests/e2e/`
  - `Back_end/infra/github-actions/`
  - `physical/devices/voice-kiosk/`
  - `Back_end/infra/ota/`, `Back_end/infra/provisioning/`
  - `tests/hil/`
  - `physical/simulator/wokwi/`
  - `.agents/agents/hardware-safety.md`
  - `Back_end/infra/n8n/`
  - `ai/perception/`
