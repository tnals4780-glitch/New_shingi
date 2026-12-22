import os
import secrets
import tempfile
import unittest
from unittest.mock import Mock, patch

import pymupdf as fitz
from fastapi.testclient import TestClient

from Back_end.app.agents.review import ManualFlags
from Back_end.app.documents.analyze import Candidates
from Back_end.app.documents.extract import demo_outline
from Back_end.app.main import create_app
from ai.llm.local import LocalModelError
from ai.llm.pdf_retrieval import AnswerSelection


def synthetic_pdf(pages):
    with fitz.open() as doc:
        for lines in pages:
            page = doc.new_page()
            for index, line in enumerate(lines):
                page.insert_text((40, 50 + 22 * index), line, fontname="korea", fontsize=11)
        return doc.tobytes()


COVER = [["1. 덮개를 받침에 올린다.", "주의: 손이 끼지 않도록 주의한다.", "토크 7.5 N·m", "2. 덮개 고정 상태를 확인한다."]]
STAND = [["1. 받침 다리를 편다.", "토크 9.5 N·m", "2. 받침 수평을 맞춘다."]]
MANY = [[f"{page * 10 + row + 1}. 카드 {chr(65 + page)}{row}를 확인한다." for row in range(10)] for page in range(3)]


class FakeModel:
    """Answers analysis and review prompts locally; question answers are scripted per test."""

    def __init__(self):
        self.answers = []
        self.usage = None
        self.questions = []

    def run(self, prompt, data, schema):
        if schema is Candidates:
            return Candidates(steps=[{"first": row["id"], "last": row["id"], "facts": None}
                                     for row in data["lines"] if row["text"][:1].isdigit()])
        if schema is ManualFlags:
            return ManualFlags(results=[{"step": row["step"], "omission": False, "addition": False,
                                         "contradiction": False} for row in data["steps"]])
        if schema is AnswerSelection:
            self.questions.append(data)
            answer = self.answers.pop(0) if self.answers else list(data["evidence"])
            if isinstance(answer, Exception):
                raise answer
            return AnswerSelection(evidence_ids=answer)
        if prompt.name == "normalize.md":
            return schema(steps=demo_outline(data["sources"]))
        raise AssertionError(schema)

    def last_usage(self):
        return self.usage


class ManualQuestionApi(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.password = secrets.token_urlsafe(24)
        env = patch.dict(os.environ, {
            "WISYNC_DATA_DIR": directory.name, "WISYNC_ADMIN_PASSWORD": self.password,
            "WISYNC_ENABLE_VOICE": "0", "WISYNC_MODEL": "", "WISYNC_VISION_MODEL": "",
            "WISYNC_SECURE_COOKIE": "", "WISYNC_ORIGIN": "http://testserver"})
        env.start()
        self.addCleanup(env.stop)
        self.client = self.enterContext(TestClient(create_app()))
        self.assertEqual(self.client.post("/api/login", json={"username": "admin", "password": self.password}).status_code, 200)
        self.model = FakeModel()
        self.client.app.state.training.model = self.model

    def upload(self, pages, name="manual.pdf", version="A", data=None):
        response = self.client.post("/api/manuals", data={"process": "가상 조립", "version": version},
                                    files={"file": (name, data or synthetic_pdf(pages), "application/pdf")})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["id"]

    def ask(self, key, question, start=0, client=None):
        return (client or self.client).post(f"/api/manuals/{key}/questions", json={"question": question, "start": start})

    def test_order_question_follows_next_batch_to_the_last_step_without_silent_loss(self):
        key = self.upload(MANY)
        first = self.ask(key, "작업 순서는?").json()
        self.assertEqual((first["status"], first["calls"], first["next_batch"]), ("partial", 0, 4))
        self.assertEqual((first["batches"], first["candidates"]), (5, 30))
        self.assertEqual(first["remaining_candidates"], 30 - len(first["citations"]))
        citations, page = list(first["citations"]), first
        while page["next_batch"] is not None:
            page = self.ask(key, "작업 순서는?", page["next_batch"]).json()
            citations += page["citations"]
        self.assertEqual(page["status"], "answered")
        self.assertEqual(len(citations), page["candidates"])
        self.assertEqual(citations[-1]["page"], 3)
        self.assertEqual(citations[0]["rows"], [1, 1])
        self.assertIsNone(citations[0]["table"])
        self.assertEqual(self.ask(key, "작업 순서는?", 99).status_code, 422)

    def test_model_selected_citation_carries_location_and_documents_stay_isolated(self):
        cover, stand = self.upload(COVER), self.upload(STAND, version="B")
        self.model.answers = [[1]]
        reply = self.ask(cover, "덮개 토크 수치와 단위").json()
        self.assertEqual(reply["status"], "answered")
        self.assertEqual(reply["calls"], 1)
        (citation,) = reply["citations"]
        self.assertEqual((citation["page"], citation["rows"], citation["quote"]), (1, [3, 3], "토크 7.5 N·m"))
        self.assertNotIn("받침 다리", str(self.model.questions[-1]))
        other = self.ask(stand, "작업 순서는?").json()
        self.assertTrue(other["citations"])
        self.assertFalse(any("덮개" in item["quote"] for item in other["citations"]))

    def test_no_evidence_is_200_and_differs_from_model_errors(self):
        key = self.upload(COVER)
        empty = self.ask(key, "레이저 출력 기준은?")
        self.assertEqual(empty.status_code, 200)
        self.assertEqual((empty.json()["status"], empty.json()["citations"], empty.json()["calls"]), ("no_evidence", [], 0))
        for error in (LocalModelError("손이 끼지 않도록", code="timeout"), LocalModelError("x", code="connection"),
                      LocalModelError("x", code="schema")):
            self.model.answers = [error]
            failed = self.ask(key, "덮개 토크 수치와 단위")
            self.assertEqual(failed.status_code, 503, failed.text)
            self.assertNotIn("끼지", failed.text)
        self.model.usage = {"prompt_eval_count": 4090, "num_ctx": 4096, "eval_count": 10, "done_reason": "stop"}
        truncated = self.ask(key, "덮개 토크 수치와 단위")
        self.assertEqual(truncated.status_code, 503)
        self.assertIn("잘렸을", truncated.json()["detail"])

    def test_demo_mode_non_pdf_missing_manual_and_bad_question_are_distinct(self):
        key = self.upload(COVER)
        self.assertEqual(self.ask("0" * 32, "작업 순서는?").status_code, 404)
        self.assertEqual(self.ask(key, "").status_code, 422)
        self.assertEqual(self.ask(key, "가" * 401).status_code, 422)
        text = self.client.post("/api/manuals", data={"process": "가상 메모", "version": "T"},
                                files={"file": ("memo.txt", "1. 카드를 준비합니다.".encode(), "text/plain")})
        self.assertEqual(text.status_code, 201, text.text)
        self.model.answers = []
        self.assertEqual(self.ask(text.json()["id"], "작업 순서는?").status_code, 415)
        self.client.app.state.training.model = None
        demo = self.ask(key, "작업 순서는?")
        self.assertEqual(demo.status_code, 409)
        self.assertIn("demo", demo.json()["detail"])

    def test_login_and_admin_role_are_required(self):
        key = self.upload(COVER)
        anonymous = TestClient(self.client.app)
        self.addCleanup(anonymous.close)
        self.assertEqual(self.ask(key, "작업 순서는?", client=anonymous).status_code, 401)
        member = {"username": "reader", "password": secrets.token_urlsafe(24)}
        self.assertEqual(self.client.post("/api/learners", json={**member, "role": "learner"}).status_code, 201)
        learner = TestClient(self.client.app)
        self.addCleanup(learner.close)
        self.assertEqual(learner.post("/api/login", json=member).status_code, 200)
        self.assertEqual(self.ask(key, "작업 순서는?", client=learner).status_code, 403)


if __name__ == "__main__":
    unittest.main()
