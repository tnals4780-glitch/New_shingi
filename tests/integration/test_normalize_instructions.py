import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from Back_end.app.documents.analyze import Candidates, analyze_sections
from ai.llm.local import OllamaClient
from database.db.training import Repository
from Back_end.app.documents.manuals import upload
from Back_end.schemas.training import Outline


def register_text(model):
    with tempfile.TemporaryDirectory() as folder:
        repo = Repository(Path(folder) / "test.sqlite")
        key = upload(repo, Path(folder), model, "실습", "A", "labels.txt",
                     "1. 포장 검사\n2. 라벨 확인; 부품: KX_71; 공구: 확대경".encode())
        return repo.manual(key)["outline"]


class InstructionTests(unittest.TestCase):
    def test_examples_are_only_test_data(self):
        root = Path(__file__).resolve().parents[2]
        examples = json.loads((root / "tests/fixtures/normalization.json").read_text(encoding="utf-8"))
        for kind, filename, schema in (("pdf", "pdf_steps.md", Candidates), ("text", "normalize.md", Outline)):
            case = examples[kind]
            schema.model_validate(case["expected"])
            prompt = (root / "ai/prompts" / filename).read_text(encoding="utf-8")
            for marker in ("카드", "AB_12", "DOC-12", "입력 예시", "출력 예시"):
                self.assertNotIn(marker, prompt)
            for line in next(iter(case["input"].values())):
                self.assertNotIn(line["text"], prompt)

    def test_empty_technical_fields_use_source_labels(self):
        model = Mock()
        model.run.return_value = Outline(steps=[dict(
            title="라벨 확인", detail="라벨 확인", locator="줄 2",
            quote="2. 라벨 확인; 부품: KX_71; 공구: 확대경", ordered=True)])
        step, = register_text(model)
        self.assertEqual(model.run.call_args.args[0].name, "normalize.md")
        self.assertEqual((step["part"], step["tool"]), ("KX_71", "확대경"))

    @unittest.skipUnless(os.getenv("WI_SYNC_TEST_PORT"), "Requires local Ollama")
    def test_live_normalization(self):
        client = OllamaClient(int(os.environ["WI_SYNC_TEST_PORT"]))
        steps = register_text(client)
        self.assertEqual(len(steps), 2)
        self.assertEqual((steps[1]["part"], steps[1]["tool"]), ("KX_71", "확대경"))
        self.assertNotIn("카드", str(steps))
        text = ("작성일 2026-01-01\n1. 포장 검사\n2. 라벨 확인\n"
                "부품: KX_71; 공구: 확대경; 주의: 표면 손상 금지\n3. 결과 기록\nDOC-12 Rev.3")
        _, outline, _ = analyze_sections([{"locator": "PDF 1쪽", "text": text}], client, [])
        self.assertNotIn("카드", str(outline))
        self.assertEqual([s.locator for s in outline], ["PDF 1쪽 2행", "PDF 1쪽 3-4행", "PDF 1쪽 5행"])
        self.assertEqual((outline[1].part, outline[1].tool, outline[1].caution),
                         ("KX_71", "확대경", "표면 손상 금지"))
