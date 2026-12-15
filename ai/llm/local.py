import json
from pathlib import Path

import httpx


class LocalModelError(ValueError):
    pass


class LocalModel:
    def __init__(self, port, model):
        if not 1 <= port <= 65535:
            raise ValueError('Invalid local model port')
        self.url = f'http://127.0.0.1:{port}/v1/chat/completions'
        self.model = model

    def run(self, prompt: Path, data, schema):
        system = prompt.read_text(encoding='utf-8')
        system += '\nReturn only a JSON object conforming to this schema: ' + json.dumps(schema.model_json_schema(), ensure_ascii=False)
        try:
            with httpx.Client(trust_env=False, follow_redirects=False, timeout=110) as client:
                response = client.post(self.url, json={
                    'model': self.model, 'temperature': 0,
                    'messages': [{'role': 'system', 'content': system},
                                 {'role': 'user', 'content': json.dumps(data, ensure_ascii=False)}],
                    'response_format': {'type': 'json_object'},
                })
                response.raise_for_status()
                return schema.model_validate_json(response.json()['choices'][0]['message']['content'])
        except (httpx.HTTPError, ValueError, TypeError, IndexError, KeyError) as exc:
            raise LocalModelError('로컬 LLM 처리에 실패했습니다. 서버·모델·출력 지원과 입력 분량을 점검해 주세요.') from exc
