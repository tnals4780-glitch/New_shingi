"""Local-only chat and structured inference shared by WI-sync agents."""
import asyncio
import base64
import json
import math
import re
from pathlib import Path
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel

Result = TypeVar("Result", bound=BaseModel)


class LocalModelError(ValueError):
    def __init__(self, message: str, *, code: str = "model_error"):
        super().__init__(message)
        self.code = code


class LocalModel:
    """Compatibility client for local OpenAI-compatible chat servers."""

    endpoint = "/v1/chat/completions"

    def __init__(self, port: int = 11435, model: str = "qwen3:4b", *,
                 timeout: float = 110, transport: httpx.BaseTransport | None = None):
        if type(port) is not int or not 1 <= port <= 65535:
            raise ValueError("Invalid local model port")
        if (not isinstance(model, str) or not re.fullmatch(r"[\w][\w./:-]*", model)
                or "cloud" in re.split(r"[-:./_]", model.lower())):
            raise ValueError("Expected a local model name")
        if (isinstance(timeout, bool) or not isinstance(timeout, (int, float))
                or not math.isfinite(timeout) or timeout <= 0):
            raise ValueError("Invalid model timeout")
        self._base_url = f"http://127.0.0.1:{port}"
        self.url = self._base_url + self.endpoint
        self.model = model
        self.timeout = timeout
        self._transport = transport

    def _payload(self, messages: list[dict], schema: dict | None) -> dict:
        body = {"model": self.model, "messages": messages, "temperature": 0, "stream": False}
        if schema is not None:
            messages[0]["content"] += "\nReturn only JSON conforming to: " + json.dumps(schema, ensure_ascii=False)
            body["response_format"] = {"type": "json_object"}
        return body

    def _content(self, body: dict) -> str:
        choice = body["choices"][0]
        if choice.get("finish_reason") not in (None, "stop"):
            raise LocalModelError("응답이 중단됐습니다. 입력을 나눠 주세요.", code="incomplete")
        return choice["message"]["content"]

    def _send(self, method: str, path: str, *, timeout: float, **kwargs) -> httpx.Response:
        try:
            with httpx.Client(trust_env=False, follow_redirects=False, timeout=timeout,
                              transport=self._transport) as client:
                response = client.request(method, self._base_url + path, **kwargs)
                response.raise_for_status()
                return response
        except httpx.TimeoutException:
            raise LocalModelError("로컬 모델 응답 시간이 초과됐습니다.", code="timeout") from None
        except httpx.HTTPStatusError as exc:
            status = exc.response.status_code
            raise LocalModelError(f"로컬 모델 요청 실패 (HTTP {status}). 모델과 서버 설정을 확인하세요.",
                                  code=f"http_{status}") from None
        except httpx.HTTPError:
            raise LocalModelError("로컬 AI 서버 연결을 확인하세요.", code="connection") from None

    def _request(self, system: str, user: str, schema: dict | None, *, images=None) -> str:
        if not all(isinstance(text, str) and text.strip() for text in (system, user)):
            raise LocalModelError("빈 지시문이나 입력은 사용할 수 없습니다.", code="input")
        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        if images:
            messages[1]["images"] = [base64.b64encode(image).decode("ascii") for image in images]
        response = self._send("POST", self.endpoint, timeout=self.timeout, json=self._payload(messages, schema))
        try:
            text = self._content(response.json())
        except LocalModelError:
            raise
        except (KeyError, TypeError, IndexError, AttributeError, ValueError):
            raise LocalModelError("서버 응답 형식이 올바르지 않습니다.", code="response") from None
        if not isinstance(text, str) or not text.strip():
            raise LocalModelError("모델의 텍스트 응답이 비어 있습니다.", code="response")
        return text

    def chat(self, system: str, user: str) -> str:
        return self._request(system, user, None)

    def run(self, prompt: Path, data: Any, schema: type[Result]) -> Result:
        """Pass source data only as a user message. Prompt paths are application-owned."""
        try:
            system = prompt.read_text(encoding="utf-8-sig")
            user = json.dumps(data, ensure_ascii=False, allow_nan=False)
        except (OSError, ValueError, TypeError):
            raise LocalModelError("프롬프트 파일과 JSON 입력을 확인하세요.", code="input") from None
        text = self._request(system, user, schema.model_json_schema())
        try:
            return schema.model_validate_json(text, strict=True)
        except ValueError:
            # Validation errors may contain proprietary source text.
            raise LocalModelError("모델 출력이 요구한 JSON 구조와 다릅니다.", code="schema") from None

    async def arun(self, prompt: Path, data: Any, schema: type[Result]) -> Result:
        return await asyncio.to_thread(self.run, prompt, data, schema)


class OllamaClient(LocalModel):
    """Native Ollama chat using constrained JSON output for agent calls."""

    endpoint = "/api/chat"

    def run_image(self, prompt: Path, data: Any, image: bytes, schema: type[Result]) -> Result:
        try:
            system = prompt.read_text(encoding="utf-8-sig")
            user = json.dumps(data, ensure_ascii=False, allow_nan=False)
            # Validate locally because this runner can fail with multimodal grammar constraints.
            system += "\nReturn only a JSON object matching this schema: " + json.dumps(schema.model_json_schema(), ensure_ascii=False)
            raw = self._request(system, user, None, images=[image]).strip()
            if raw.startswith("```") and raw.endswith("```"):
                raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.I)
            elif not raw.startswith("{") and "{" in raw and "}" in raw:
                raw = raw[raw.index("{"):raw.rindex("}") + 1]
            return schema.model_validate_json(raw, strict=True)
        except LocalModelError:
            raise
        except (OSError, ValueError, TypeError):
            raise LocalModelError("이미지 검수 결과 형식을 확인해 주세요.", code="schema") from None

    def check_model(self) -> None:
        """Check installation without loading the model into GPU memory."""
        response = self._send("GET", "/api/tags", timeout=min(self.timeout, 5))
        try:
            models = response.json()["models"]
            if not isinstance(models, list):
                raise TypeError
            names = [entry["name"] for entry in models]
        except (KeyError, TypeError, ValueError):
            raise LocalModelError("Ollama 모델 목록을 확인할 수 없습니다.", code="response") from None
        if self.model not in names:
            raise LocalModelError("설정한 모델이 설치되지 않았습니다.", code="missing_model")

    def _payload(self, messages: list[dict], schema: dict | None) -> dict:
        body = {"model": self.model, "messages": messages, "stream": False, "think": False,
                "options": {"temperature": 0, "num_ctx": 4096}}
        if schema is not None:
            body["format"] = schema
        return body

    def _content(self, body: dict) -> str:
        if body.get("done") is not True or body.get("done_reason") not in (None, "stop"):
            raise LocalModelError("응답이 중단됐습니다. 입력을 나눠 주세요.", code="incomplete")
        text = body["message"]["content"]
        # Some Qwen3 templates return a reasoning prefix even with think=False.
        if isinstance(text, str) and self.model.startswith("qwen3:"):
            if "</think>" in text and not text.lstrip().startswith(("{", "[")):
                text = text.partition("</think>")[2].strip()
            if text.lstrip().startswith("<think>"):
                raise LocalModelError("모델이 최종 응답을 반환하지 않았습니다.", code="incomplete")
        return text
