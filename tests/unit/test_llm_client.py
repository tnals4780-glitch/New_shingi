import asyncio
import json
import unittest
from unittest.mock import Mock

import httpx

from Back_end.app.agents.selection import PROMPTS, Plan, select
from Back_end.app.documents.extract import InputError
from ai.llm.local import LocalModel, LocalModelError, OllamaClient

PROMPT = PROMPTS / "quiz.md"


def reply(text, **values):
    return httpx.Response(200, json={"done": True, "message": {"content": text}, **values})


class ClientTests(unittest.TestCase):
    def test_native_schema_and_separation(self):
        def handle(request):
            self.assertEqual(str(request.url), "http://127.0.0.1:11435/api/chat")
            body = json.loads(request.content)
            self.assertEqual(body["model"], "qwen3.5:9b")
            self.assertEqual(body["format"], Plan.model_json_schema())
            self.assertFalse(body["stream"])
            self.assertFalse(body["think"])
            self.assertEqual(body["options"], {"temperature": 0, "num_ctx": 4096})
            system, user = body["messages"]
            self.assertEqual(system["content"], PROMPT.read_text(encoding="utf-8"))
            self.assertEqual(user["role"], "user")
            self.assertEqual(json.loads(user["content"]), {"title": "가상 작업"})
            return reply('{"steps":[2]}')

        client = OllamaClient(transport=httpx.MockTransport(handle))
        result = asyncio.run(client.arun(PROMPT, {"title": "가상 작업"}, Plan))
        self.assertEqual(result.steps, [2])

    def test_legacy_endpoint(self):
        def handle(request):
            self.assertEqual(str(request.url), "http://127.0.0.1:11434/v1/chat/completions")
            return httpx.Response(200, json={"choices": [{"message": {"content": '{"steps":[3]}'}}]})

        client = LocalModel(11434, "qwen3:4b", transport=httpx.MockTransport(handle))
        self.assertEqual(client.run(PROMPT, {}, Plan).steps, [3])

    def test_chat(self):
        def handle(request):
            self.assertNotIn("format", json.loads(request.content))
            return reply("OK")

        self.assertEqual(OllamaClient(transport=httpx.MockTransport(handle)).chat("system", "test"), "OK")

    def test_vision_validates_json_and_sends_image_only_to_loopback(self):
        from Back_end.app.agents.vision import VisualFinding
        def handle(request):
            self.assertEqual(str(request.url), "http://127.0.0.1:11435/api/chat")
            body = json.loads(request.content)
            self.assertEqual(body["messages"][1]["images"], ["YWJj"])
            self.assertNotIn("format", body)
            self.assertFalse(body["think"])
            self.assertEqual(body["options"]["temperature"], 0)
            return reply('```json\n{"image_kind":"cad","description":"도면","labels":[]}\n```')
        client = OllamaClient(model="qwen3-vl:2b-instruct", transport=httpx.MockTransport(handle))
        self.assertEqual(client.run_image(PROMPTS / "vision.md", {}, b"abc", VisualFinding).image_kind, "cad")

    def test_invalid_config(self):
        for opts in ({"port": True}, {"port": 0}, {"port": 65536}, {"model": ""},
                     {"model": "qwen:cloud"}, {"model": "qwen:4b-cloud"},
                     {"timeout": 0}, {"timeout": float("nan")}):
            with self.subTest(opts=opts), self.assertRaises(ValueError):
                OllamaClient(**opts)

    def test_qwen_final_answer_only(self):
        transport = httpx.MockTransport(lambda _: reply("prefix</think>\n\nOK"))
        self.assertEqual(OllamaClient(transport=transport).chat("system", "test"), "OK")
        transport = httpx.MockTransport(lambda _: reply("<think>unfinished"))
        with self.assertRaises(LocalModelError):
            OllamaClient(transport=transport).chat("system", "test")
        for model in ("qwen3:4b", "qwen3.5:9b", "qwen3-vl:4b-instruct"):
            transport = httpx.MockTransport(lambda _: reply("prefix</think>\n\nOK"))
            self.assertEqual(OllamaClient(model=model, transport=transport).chat("s", "t"), "OK", model)
        transport = httpx.MockTransport(lambda _: reply("prefix</think>OK"))
        self.assertEqual(OllamaClient(model="qwen30:1b", transport=transport).chat("s", "t"), "prefix</think>OK")

    def test_rejects_bad_responses_without_leaking_source(self):
        for response, code in (
            (reply('{"steps":["1"]}'), "schema"),
            (reply('{"steps":[1],"extra":true}'), "schema"),
            (reply("sensitive"), "schema"),
            (reply(" "), "response"),
            (reply("partial", done=False), "incomplete"),
            (reply("partial", done_reason="length"), "incomplete"),
            (httpx.Response(200, text="sensitive"), "response"),
            (httpx.Response(200, json={}), "incomplete"),
            (httpx.Response(307, headers={"location": "https://example.invalid"}), "http_307"),
            (httpx.Response(404, text="sensitive"), "http_404"),
        ):
            with self.subTest(code=code), self.assertRaises(LocalModelError) as caught:
                OllamaClient(transport=httpx.MockTransport(lambda _: response)).run(PROMPT, {}, Plan)
            self.assertEqual(caught.exception.code, code)
            self.assertNotIn("sensitive", str(caught.exception))

    def test_network_errors(self):
        for failure, code in ((httpx.ReadTimeout("timeout"), "timeout"),
                              (httpx.ConnectError("connection"), "connection")):
            handler = Mock(side_effect=failure)
            with self.assertRaises(LocalModelError) as caught:
                OllamaClient(transport=httpx.MockTransport(handler)).run(PROMPT, {}, Plan)
            self.assertEqual(caught.exception.code, code)
            handler.assert_called_once()

    def test_invalid_input_before_inference(self):
        handler = Mock()
        client = OllamaClient(transport=httpx.MockTransport(handler))
        for prompt, data in ((PROMPT, float("nan")), (PROMPTS / "missing.md", {})):
            with self.assertRaises(LocalModelError) as caught:
                client.run(prompt, data, Plan)
            self.assertEqual(caught.exception.code, "input")
        handler.assert_not_called()

    def test_quiz_only_sends_eligible_ids_and_preserves_order_check(self):
        rows = [{"title": str(i), "ordered": True} for i in range(1, 4)]

        def handle(request):
            body = json.loads(request.content)
            data = json.loads(body["messages"][1]["content"])
            self.assertEqual([row["id"] for row in data["steps"]], [2, 3])
            field = body["format"]["properties"]["steps"]
            self.assertEqual(field["items"]["enum"], [2, 3])
            self.assertEqual(field["maxItems"], 2)
            return reply('{"steps":[3,2]}')

        client = OllamaClient(transport=httpx.MockTransport(handle))
        with self.assertRaises(InputError):
            select(PROMPT, rows, [2, 3], [2, 3], 1, 4, client, None)
