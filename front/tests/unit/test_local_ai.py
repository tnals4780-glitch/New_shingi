import unittest
from unittest.mock import Mock, patch

from ai.scripts import local_ai as ai


class LocalSetupTests(unittest.TestCase):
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
