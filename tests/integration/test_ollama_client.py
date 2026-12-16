"""Opt-in: only synthetic data is sent to an explicitly selected loopback port."""
import os
from pathlib import Path
import unittest

from Back_end.app.agents.registry import resolve
from Back_end.app.documents.extract import demo_outline, extract
from ai.llm.local import OllamaClient


@unittest.skipUnless(os.getenv("WI_SYNC_TEST_PORT"), "Set WI_SYNC_TEST_PORT for live Ollama")
class OllamaIntegration(unittest.TestCase):
    def test_generators(self):
        sample = Path(__file__).resolve().parents[2] / "Searching/evaluations/sample-instruction.txt"
        sections, _ = extract(sample.name, sample.read_bytes())
        steps = demo_outline(sections)
        self.assertEqual(len(steps), 4)
        client = OllamaClient(port=int(os.environ["WI_SYNC_TEST_PORT"]))
        for kind, key in (("game", "cards"), ("quiz", "quiz"), ("video", "scenes")):
            with self.subTest(kind=kind):
                _, generate = resolve(kind, "default")
                result, ids, version = generate(steps, client)
                self.assertEqual(len(result[key]), len(ids))
                self.assertNotIn(version, ("rules", "reviewer"))
                if kind == "video":
                    self.assertEqual(ids, [1, 2, 3, 4])
                    self.assertEqual([scene["locator"] for scene in result[key]],
                                     [step["locator"] for step in steps])
