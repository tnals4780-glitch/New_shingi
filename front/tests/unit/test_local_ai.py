import re
import unittest
from unittest.mock import Mock, patch

from ai.llm.local import DEFAULT_MODEL
from ai.scripts import local_ai as ai


class LocalSetupTests(unittest.TestCase):
    def test_setup_and_launchers_use_the_default_model(self):
        def read(name):
            return (ai.ROOT / "front" / name).read_text(encoding="utf-8")

        found = {"local_ai.py": [ai.MODEL]}
        found["start_dashboard.ps1"] = re.findall(
            r"(?m)^\$defaultModel = '([^']+)'", read("scripts/start_dashboard.ps1"))
        for name in ("WISYNC_MODEL", "WISYNC_VISION_MODEL"):
            found[f"run_backend.bat {name}"] = re.findall(
                rf'if not defined {name} set "{name}=([^"]+)"', read("run_backend.bat"))
        for place, models in found.items():
            with self.subTest(place):
                self.assertEqual(models, [DEFAULT_MODEL])
        family, tag = DEFAULT_MODEL.split(":")
        self.assertEqual(ai.MANIFEST.parts[-2:], (family, tag))

    @patch.object(ai.subprocess, "run")
    def test_known_models_are_reused(self, run):
        for digest in (ai.DIGEST, ai.CACHE_MANIFEST):
            with patch.object(ai, "model_digest", return_value=digest):
                ai.ensure_model(None, "ollama", {}, True)
        run.assert_not_called()

    @patch.object(ai.subprocess, "run")
    def test_wrong_version_and_missing_model_never_overwrite_on_start(self, run):
        for digest in ("wrong", None):
            with patch.object(ai, "model_digest", return_value=digest):
                with self.assertRaises(ValueError):
                    ai.ensure_model(None, "ollama", {}, False)
        run.assert_not_called()

    @patch.object(ai, "model_digest", side_effect=[None, ai.DIGEST])
    @patch.object(ai.subprocess, "run")
    def test_first_install_checks_download(self, run, digest):
        with patch.object(ai, "STORE", unittest.mock.MagicMock()) as root:
            (root / ai.MANIFEST).exists.return_value = False
            ai.ensure_model(None, "ollama", {}, True)
        run.assert_called_once_with(["ollama", "pull", ai.MODEL], env={}, check=True)
        self.assertEqual(digest.call_count, 2)

    def test_empty_inference_is_not_success(self):
        client = Mock()
        client.post.return_value.json.return_value = {"done": True, "message": {"content": ""}}
        with self.assertRaises(ValueError):
            ai.smoke_test(client)
