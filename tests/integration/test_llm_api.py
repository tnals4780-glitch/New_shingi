import json
import unittest
from pathlib import Path

import httpx

from ai.llm.local import OllamaClient
from Back_end.app.llm_api import create_app


class LocalApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.requests = []
        self.answer = "테스트 응답"
        self.models = [{"name": "qwen3.5:9b"}]

        def ollama(request):
            self.requests.append(request)
            if request.url.path == "/api/tags":
                return httpx.Response(200, json={"models": self.models})
            if isinstance(self.answer, Exception):
                raise self.answer
            return httpx.Response(200, json={"done": True, "message": {"content": self.answer}})

        self.app = create_app(OllamaClient(transport=httpx.MockTransport(ollama)))
        self.api = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app),
                                     base_url="http://127.0.0.1:8000")
        self.addAsyncCleanup(self.api.aclose)
        self.sample = {"steps": [
            {"title": "카드 준비", "detail": "종이 카드를 책상에 놓습니다.", "locator": "예시 1쪽 1행", "ordered": True},
            {"title": "색상 분류", "detail": "같은 색의 카드를 모읍니다.", "locator": "예시 1쪽 2행", "ordered": True},
            {"title": "수량 확인", "detail": "카드 묶음의 수를 셉니다.", "locator": "예시 1쪽 3행", "ordered": True},
        ]}

    async def test_health_does_not_infer(self):
        result = await self.api.get("/api/llm/health")
        self.assertEqual(result.json(), {"model": "qwen3.5:9b", "status": "ready"})
        self.assertEqual(self.requests[0].url.path, "/api/tags")
        self.models = []
        self.assertEqual((await self.api.get("/api/llm/health")).status_code, 503)

    async def test_chat(self):
        result = await self.api.post("/api/llm/chat", json={"message": "안녕하세요"},
                                     headers={"Origin": "http://127.0.0.1:8000"})
        self.assertEqual(result.json()["answer"], self.answer)
        self.assertEqual(result.headers["cache-control"], "no-store")
        self.assertEqual(json.loads(self.requests[0].content)["messages"][1]["content"], "안녕하세요")

    async def test_review_checks_numbers_even_when_model_misses_change(self):
        self.answer = '{"omission":false,"contradiction":false,"addition":false}'
        data = {"locator": "실습 1", "source": "카드 3장 준비", "draft": "카드 5장 준비"}
        reply = (await self.api.post("/api/llm/review", json=data)).json()
        self.assertEqual(reply["status"], "needs_review")
        self.assertIn("숫자", reply["issues"][0])
        self.assertEqual({k: reply[k] for k in data}, data)
        messages = json.loads(self.requests[0].content)["messages"]
        self.assertEqual(json.loads(messages[1]["content"]), {k: data[k] for k in ("source", "draft")})

    async def test_review_identical_and_invalid_input_skip_inference(self):
        data = {"locator": "실습", "source": "준비", "draft": "준비"}
        result = (await self.api.post("/api/llm/review", json=data)).json()
        self.assertEqual(result["status"], "no_issue_detected")
        self.assertIsNone(result["model"])
        for invalid in ({"draft": " "}, {"source": "a" * 601}, {"approved": True}):
            response = await self.api.post("/api/llm/review", json=data | invalid)
            self.assertEqual(response.status_code, 422)
        self.assertFalse(self.requests)

    async def test_review_only_accepts_flags(self):
        data = {"locator": "실습", "source": "확인 후 정리", "draft": "정리"}
        self.answer = '{"omission":true,"contradiction":false,"addition":false}'
        result = (await self.api.post("/api/llm/review", json=data)).json()
        self.assertIn("빠졌", result["issues"][0])
        self.answer = '{"approved":true}'
        self.assertEqual((await self.api.post("/api/llm/review", json=data)).status_code, 502)

    async def test_input_and_origin(self):
        for body in ({}, {"message": " "}, {"message": "x" * 2001},
                     {"message": "sensitive", "model": "external"}):
            result = await self.api.post("/api/llm/chat", json=body)
            self.assertEqual(result.status_code, 422)
            self.assertNotIn("sensitive", result.text)
        denied = await self.api.post("/api/llm/chat", json={"message": "test"},
                                     headers={"origin": "https://example.org"})
        self.assertEqual(denied.status_code, 403)
        self.assertEqual((await self.api.get("/api/llm/health", headers={"host": "example.org"})).status_code, 400)
        self.assertFalse(self.requests)

    async def test_backend_failure_and_recovery(self):
        for failure, status in ((httpx.ReadTimeout("sensitive"), 504),
                                (httpx.ConnectError("sensitive"), 503), ("", 502), ("OK", 200)):
            self.answer = failure
            response = await self.api.post("/api/llm/chat", json={"message": "test"})
            self.assertEqual(response.status_code, status)
            self.assertNotIn("sensitive", response.text)

    async def test_busy_but_health_available(self):
        with self.app.state.inference:
            result = await self.api.post("/api/llm/chat", json={"message": "test"})
            self.assertEqual(result.status_code, 429)
            self.assertEqual((await self.api.get("/api/llm/health")).status_code, 200)

    async def test_previews_use_source_data(self):
        for kind, field, ids in (("quiz", "quiz", [2, 3]), ("game", "cards", [1, 2]),
                                 ("video", "scenes", [1, 2, 3])):
            self.answer = json.dumps({"steps": ids})
            response = await self.api.post(f"/api/llm/preview/{kind}", json=self.sample)
            self.assertEqual(response.status_code, 200, response.text)
            body = response.json()
            self.assertEqual(body["status"], "draft")
            self.assertEqual(body["step_ids"], ids)
            self.assertEqual(len(body["result"][field]), len(ids))
            prompt = Path(__file__).resolve().parents[2] / "ai" / "prompts" / f"{kind}.md"
            request = json.loads(self.requests[-1].content)
            self.assertEqual(request["messages"][0]["content"], prompt.read_text(encoding="utf-8"))
            if kind == "video":
                self.assertEqual(body["result"]["scenes"][0]["locator"], self.sample["steps"][0]["locator"])

    async def test_reject_invalid_plan_and_unknown_generator(self):
        self.answer = '{"steps":[1]}'
        self.assertEqual((await self.api.post("/api/llm/preview/quiz", json=self.sample)).status_code, 502)
        self.assertEqual((await self.api.post("/api/llm/preview/other", json=self.sample)).status_code, 422)
        self.assertEqual((await self.api.post("/api/llm/preview/game", json={"steps": []})).status_code, 422)
