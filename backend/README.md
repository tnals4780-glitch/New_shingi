# backend

FastAPI와 PostgreSQL로 문서, 검수, 교육, 장비 연동을 처리합니다.

## 교육 콘텐츠 요청 처리 계획

1. `app/api/`에서 공통 API 설정과 라우터 등록을 관리합니다. 개별 엔드포인트는 [routers](app/routers/README.md)에 정의합니다.
2. [services](app/services/README.md)에서 문서 개정과 작업 단계별 승인 상태를 확인하고 `documents/`, `reviews/`, `training/`의 업무 처리를 조율합니다.
3. [workers](app/workers/README.md)에서 시간이 오래 걸리는 [AI 작업](../ai/README.md)을 실행합니다. 여러 요청을 접수해도 초기 GPU 추론은 한 번에 한 건씩 처리할 계획입니다.
4. 결과는 검수 대기 상태로 저장합니다. 작업 실행이 끝나도 담당자가 승인하기 전에는 작업자에게 게시하지 않습니다.
