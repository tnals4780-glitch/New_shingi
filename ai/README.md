# ai (공용)

AI를 연동해 만드는 작업이 들어가는 공용 폴더입니다. 모든 역할이 함께 사용합니다.

처음 참여하는 팀원은 [Windows 설치 안내](scripts/README.md)를 따라 [모델 저장소](models/README.md)를 준비하세요. 프로젝트 전용 Ollama 주소는 `http://127.0.0.1:11435`입니다.

## 모델

초기 설계에서는 문서 분석, 검수 보조, 미니게임 구성, 영상 대본 작성, 퀴즈 출제가 Ollama의 `qwen3:4b` 한 개를 공유합니다. 각 역할은 별도의 지시문과 출력 형식을 사용합니다.

| 폴더 | 내용 |
| --- | --- |
| [llm](llm/README.md) | 모델 선택과 호출, 응답 검증 |
| [prompts](prompts/README.md) | 지시문과 출력 형식 |
| [models](models/README.md) | 로컬 모델 저장 위치 |

## 파트로 옮긴 작업

| 이전 위치 | 현재 위치 |
| --- | --- |
| `ai` 아래의 `agents` | [front/app/agents](../front/app/agents/README.md) |
| `ai` 아래의 `document` | `front/app/documents/extract.py` |
| `ai` 아래의 `evaluations` | [data/research/evaluations](../data/research/evaluations/README.md) |
| `ai` 아래의 `tts`, `vision` | [Searching](../data/research/README.md) |

## 검수 기준

문서 분석 결과에는 개정 번호와 원문 페이지를 연결하고 표에서 추출한 값에는 행과 열을 남깁니다. 교육 초안에는 담당자가 승인한 작업 기준을 사용합니다. 토크·규격은 서버가 승인값을 삽입하며, 최종 게시 여부는 담당자가 결정합니다.
