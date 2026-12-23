# 로컬 LLM 연결

여러 에이전트가 같은 Ollama 서버를 사용할 수 있도록 모델 호출과 응답 검증을 담당합니다.

기본 모델은 텍스트·PDF·RAG·이미지 검수 공통으로 `qwen3.5:9b`입니다(`DEFAULT_MODEL`). 이전 기본값 `qwen3:4b`는 `WISYNC_MODEL`로 지정해 계속 쓸 수 있습니다. 모델 선택, 요청 시간 제한, 연결 오류 처리를 이곳에서 관리하고 업무별 지시문은 [프롬프트](../prompts/)에서 관리합니다.

## 사용 예시

[팀원용 서버](../scripts/README.md)를 시작하고 저장소 루트에서 프로젝트 가상환경을 사용합니다. 아래 예시는 가상 지침서의 작업 단계로 퀴즈를 생성합니다.

```python
from pathlib import Path

from front.app.agents.quiz import generate
from front.app.documents.extract import demo_outline, extract
from ai.llm.local import OllamaClient

client = OllamaClient()
sample = Path("data/research/evaluations/sample-instruction.txt")
sections, _ = extract(sample.name, sample.read_bytes())
steps = demo_outline(sections)
result, ids, version = generate(steps, client)
print(result["quiz"])
```

실제 콘텐츠 생성에는 담당자가 승인한 단계만 전달합니다. 모델은 후보 번호를 고르고, 생성기는 원본 단계에서 제목과 설명, 근거 위치를 가져옵니다. 번호 범위와 순서, 중복은 생성기에서 다시 검사합니다.

## 호출 규약

- `OllamaClient()`는 기본적으로 `127.0.0.1:11435/api/chat`을 사용합니다. 기존 로컬 호환 서버는 `LocalModel(port, model)`로 `/v1/chat/completions`를 호출할 수 있습니다.
- `client.chat(system, user)`는 일반 텍스트를 반환합니다. 검수용 데이터에는 `client.run(prompt_path, data, schema)`를 사용합니다. 앱이 관리하는 프롬프트 파일과 JSON 입력을 분리하고 Pydantic 모델 클래스로 출력 구조를 검증합니다.
- 비동기 호출은 `await client.arun(prompt_path, data, schema)`를 사용합니다. 동기 호출을 스레드에서 실행하므로 호출자 취소만으로 이미 시작한 추론이 중단되지는 않습니다. GPU 동시 실행 제한은 서버에서 관리합니다.
- `LocalModelError.code`로 입력 오류(`input`), 연결 실패(`connection`), 시간 초과(`timeout`), HTTP 오류(`http_503` 등), 응답 이상(`response`, `incomplete`), 스키마 불일치(`schema`)를 구분합니다. 기본 HTTP 시간 제한은 110초입니다. 실패 시 자동 재시도하거나 추정값을 채우지 않습니다.
- 문맥은 4,096토큰으로 설정합니다. 긴 문서는 호출 전에 원문 위치를 유지하며 단계별로 나눕니다. 스키마 검증만으로 입력 누락이나 사실 오류를 판별할 수 없습니다.

## 테스트

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s front/tests/unit
```

실제 모델 테스트는 서버를 실행한 후 별도 터미널에서 진행합니다. 테스트 포트를 지정하지 않으면 건너뜁니다.

```powershell
$env:WI_SYNC_TEST_PORT = "11435"
.\.venv\Scripts\python.exe -m unittest discover -s front/tests/integration -p test_ollama_client.py -v
```
