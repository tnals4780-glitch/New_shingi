# 진행 현황

## 2026-12-15 · 로컬 AI와 교육 콘텐츠 구조

- **완료** — [AI](../ai/README.md) 6개, [백엔드](../backend/README.md) 3개, [프론트엔드](../frontend/README.md) 3개 하위 폴더에 역할별 안내를 작성했습니다. 기존 4개 폴더를 활용하고 8개를 추가했습니다.
- **설계** — [아키텍처](ARCHITECTURE.md)에 공통 LLM을 사용하는 다섯 역할과 담당자 검수 절차를 정리했습니다. 사진 분석은 `ai/vision/`에서 다룹니다.
- **미구현** — 역할별 자동 생성, 작업 대기열, DB 연동, 음성 합성, 사진 인식, 게임·영상·퀴즈 화면은 이번 문서 작업에 포함되지 않았습니다.

## 기술 스택 변경

- 2026-12-14 공식 DB를 SQLite에서 PostgreSQL로 변경했습니다. 서버 구성과 FastAPI 연결은 아직 구현하지 않았습니다.

## 첫 기록

- 2026-12-14 폴더 뼈대 생성 완료
- 제외 폴더·파일 목록

  - `physical/`
  - `tests/e2e/`
  - `infra/github-actions/`
  - `physical/devices/voice-kiosk/`
  - `infra/ota/`, `infra/provisioning/`
  - `tests/hil/`
  - `physical/simulator/wokwi/`
  - `.agents/agents/hardware-safety.md`
  - `infra/n8n/`
  - `ai/perception/`
