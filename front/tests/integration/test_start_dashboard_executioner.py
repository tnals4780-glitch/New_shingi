import os
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "front" / "scripts" / "start_dashboard.ps1"
BATCH = ROOT / "front/start.bat"
PAUSE_PROMPT = "press any key to close this window"


WRAPPER = r"""
param([string]$Scenario, [switch]$Launch, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'

function Invoke-RestMethod {
    param($Uri, $TimeoutSec)
    if ($Uri -like '*/api/tags') {
        switch ($Scenario) {
            'ollama-unresponsive' { return $null }
            'missing-model' {
                return [pscustomobject]@{ models = @([pscustomobject]@{ name = 'other:model' }) }
            }
            'compatible-local-missing-model' {
                return [pscustomobject]@{ models = @([pscustomobject]@{ name = 'other:model' }) }
            }
            'missing-vision' {
                return [pscustomobject]@{ models = @([pscustomobject]@{ name = 'qwen3.5:9b' }) }
            }
            default {
                return [pscustomobject]@{ models = @([pscustomobject]@{ name = 'qwen3.5:9b' }) }
            }
        }
    }
    throw "Unexpected mock URL: $Uri"
}

function Invoke-WebRequest {
    param(
        [string]$Uri,
        [int]$TimeoutSec,
        [switch]$UseBasicParsing,
        [int]$MaximumRedirection,
        [string]$ErrorAction
    )
    if ($Uri -like '*/api/health') {
        switch ($Scenario) {
            'demo' { $content = '{"status":"ok","mode":"demo"}' }
            'invalid-status' { $content = '{"status":"broken","mode":"local"}' }
            default { $content = '{"status":"ok","mode":"local"}' }
        }
        if ($Scenario -in @('occupied', 'malformed-http')) {
            throw 'The HTTP health endpoint timed out or returned malformed HTTP.'
        }
        $headers = @{}
        if ($Scenario -ne 'missing-header') {
            $headers['X-WISync-Dashboard'] = 'manual-delete-v1'
        }
        return [pscustomobject]@{
            Headers = $headers
            StatusCode = 200
            Content = $content
        }
    }
    throw "Unexpected mocked HTTP request: $Uri"
}

function Get-Command {
    param([string]$Name, $CommandType, $ErrorAction)
    if ($Name -eq 'ollama.exe') {
        Write-Host 'MOCK-OLLAMA-ACTION'
        return [pscustomobject]@{ Source = $env:WISYNC_FAKE_OLLAMA }
    }
    return $null
}

function Read-Host {
    param([string]$Prompt, [switch]$AsSecureString)
    Write-Host 'MOCK-PASSWORD-ACTION'
    if ($AsSecureString) {
        return ConvertTo-SecureString 'isolated-test-password' -AsPlainText -Force
    }
    return 'isolated-test-password'
}

function Start-Process {
    param($FilePath, $ArgumentList, $WindowStyle, [switch]$PassThru)
    if ($PassThru) {
        Write-Host 'MOCK-OLLAMA-ACTION'
        Write-Host "MOCK-OLLAMA-MAX-LOADED=[$env:OLLAMA_MAX_LOADED_MODELS]"
        return [pscustomobject]@{ HasExited = $false }
    }
    Write-Host 'MOCK-BROWSER-ACTION'
    if ($Scenario -eq 'browser-fails') { throw 'Mock browser failure.' }
    return $null
}

function Start-Sleep {
    param([object]$Milliseconds)
}

function Start-Job {
    param([object[]]$ArgumentList, [scriptblock]$ScriptBlock)
    Write-Host 'MOCK-BROWSER-ACTION'
    return [pscustomobject]@{ Id = 1 }
}

function Remove-Job {
    param($Job, [switch]$Force)
}

$p = @{ Launch = $Launch; NoBrowser = $NoBrowser }
& $env:WISYNC_EXECUTIONER_SCRIPT @p
exit $LASTEXITCODE
"""


class StartDashboardExecutionerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        scripts = self.root / "front" / "scripts"
        scripts.mkdir(parents=True)
        executioner = scripts / "start_dashboard.ps1"

        text = SCRIPT.read_text(encoding="utf-8")

        def replace_once(source, original, replacement):
            self.assertEqual(source.count(original), 1, f"Expected exactly one occurrence of {original!r}")
            return source.replace(original, replacement, 1)

        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        probe.bind(("127.0.0.1", 0))
        self.dashboard_port = probe.getsockname()[1]
        probe.close()
        text = replace_once(
            text,
            "$dashboard = 'http://127.0.0.1:8765'",
            '$dashboard = "http://127.0.0.1:$env:WISYNC_DASHBOARD_PORT"',
        )
        text = replace_once(
            text,
            "& $python -m uvicorn front.app.main:app --host 127.0.0.1 --port 8765 --no-proxy-headers",
            '$global:LASTEXITCODE = 0; Write-Host "WI-Sync mock server started"',
        )
        text = replace_once(text, "$port -eq '11435'", "$port -eq $env:WISYNC_MODEL_PORT")
        executioner.write_text(text, encoding="utf-8")

        fake_ollama = self.root / "ollama.exe"
        fake_ollama.write_bytes(b"isolated mock")
        python = self.root / ".venv" / "Scripts" / "python.exe"
        python.parent.mkdir(parents=True)
        python.write_bytes(b"isolated mock")

        wrapper = self.root / "wrapper.ps1"
        wrapper.write_text(WRAPPER, encoding="utf-8")
        self.wrapper = wrapper
        self.env = os.environ.copy()
        self.env["WISYNC_EXECUTIONER_SCRIPT"] = str(executioner)
        self.env["WISYNC_FAKE_OLLAMA"] = str(fake_ollama)
        self.env["WISYNC_DATA_DIR"] = str(self.root / "data")
        self.env["WISYNC_ADMIN_PASSWORD"] = "isolated-test-password"
        self.env["WISYNC_ENABLE_VOICE"] = "0"
        self.env["WISYNC_MODEL_API"] = "none"
        self.env["WISYNC_MODEL"] = ""
        self.env["WISYNC_VISION_PORT"] = ""
        self.env["WISYNC_VISION_MODEL"] = ""
        self.env["WISYNC_DASHBOARD_PORT"] = str(self.dashboard_port)

    def tearDown(self):
        self.temp.cleanup()

    def run_entrypoint(
        self,
        scenario,
        *switches,
        model_api="none",
        dashboard_listener=None,
        dashboard_port=None,
        admin_password="isolated-test-password",
        model_listening=True,
        extra_env=None,
    ):
        env = self.env.copy()
        env.update(extra_env or {})
        env["WISYNC_ADMIN_PASSWORD"] = admin_password
        if dashboard_listener is not None:
            env["WISYNC_DASHBOARD_PORT"] = str(dashboard_listener.getsockname()[1])
        elif dashboard_port is not None:
            env["WISYNC_DASHBOARD_PORT"] = str(dashboard_port)
        env["WISYNC_MODEL_API"] = model_api
        env["WISYNC_MODEL"] = ""  # The launcher default applies.
        env["WISYNC_MODEL_PORT"] = "0"
        model_listener = None
        if model_api == "ollama" and model_listening:
            model_listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            model_listener.bind(("127.0.0.1", 0))
            model_listener.listen(1)
            env["WISYNC_MODEL_PORT"] = str(model_listener.getsockname()[1])
        elif model_api == "ollama":
            env["WISYNC_MODEL_PORT"] = str(self.closed_port())
        args = [
            "powershell.exe",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(self.wrapper),
            "-Scenario",
            scenario,
        ]
        args.extend(switches)
        try:
            return subprocess.run(
                args,
                cwd=str(self.root),
                env=env,
                capture_output=True,
                text=True,
                timeout=20,
            )
        finally:
            if model_listener is not None:
                model_listener.close()

    @staticmethod
    def open_listener():
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        return listener

    @staticmethod
    def closed_port():
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
        probe.close()
        return port

    def assert_rejected_without_actions(self, scenario, *switches, dashboard_listener):
        result = self.run_entrypoint(
            scenario,
            *switches,
            dashboard_listener=dashboard_listener,
            admin_password="",
        )
        output = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0, output)
        self.assertIn(str(dashboard_listener.getsockname()[1]), output)
        self.assertNotIn("MOCK-BROWSER-ACTION", output)
        self.assertNotIn("MOCK-OLLAMA-ACTION", output)
        self.assertNotIn("MOCK-PASSWORD-ACTION", output)

    def test_launch_free_port_starts_normally(self):
        result = self.run_entrypoint("free-port", "-Launch")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("WI-Sync mock server started", result.stdout)

    def test_launch_free_port_no_browser_starts_normally(self):
        result = self.run_entrypoint("free-port", "-Launch", "-NoBrowser")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("WI-Sync mock server started", result.stdout)
        self.assertNotIn("MOCK-BROWSER-ACTION", result.stdout)

    def test_closed_loopback_port_is_not_running(self):
        closed_port = self.closed_port()
        result = self.run_entrypoint(
            "free-port",
            "-Launch",
            "-NoBrowser",
            dashboard_port=closed_port,
        )
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertIn("WI-Sync mock server started", output)

    def test_occupied_unresponsive_loopback_is_rejected(self):
        listener = self.open_listener()
        self.addCleanup(listener.close)
        result = self.run_entrypoint(
            "occupied",
            "-Launch",
            "-NoBrowser",
            dashboard_listener=listener,
        )
        output = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0, output)
        self.assertIn(str(listener.getsockname()[1]), output)
        self.assertNotIn("MOCK-BROWSER-ACTION", output)
        self.assertNotIn("MOCK-OLLAMA-ACTION", output)

    def test_occupied_or_malformed_http_is_rejected_before_actions(self):
        for scenario in ("occupied", "malformed-http"):
            with self.subTest(scenario=scenario):
                for switches in (("-Launch",), ("-Launch", "-NoBrowser")):
                    listener = self.open_listener()
                    try:
                        self.assert_rejected_without_actions(
                            scenario,
                            *switches,
                            dashboard_listener=listener,
                        )
                    finally:
                        listener.close()

    def test_demo_mode_is_rejected_before_browser_or_password(self):
        for switches in (("-Launch",), ("-Launch", "-NoBrowser")):
            listener = self.open_listener()
            try:
                self.assert_rejected_without_actions(
                    "demo",
                    *switches,
                    dashboard_listener=listener,
                )
            finally:
                listener.close()

    def test_invalid_status_or_missing_header_is_rejected(self):
        for scenario in ("invalid-status", "missing-header"):
            with self.subTest(scenario=scenario):
                for switches in (("-Launch",), ("-Launch", "-NoBrowser")):
                    listener = self.open_listener()
                    try:
                        self.assert_rejected_without_actions(
                            scenario,
                            *switches,
                            dashboard_listener=listener,
                        )
                    finally:
                        listener.close()

    def test_compatible_local_server_is_reused(self):
        listener = self.open_listener()
        self.addCleanup(listener.close)
        result = self.run_entrypoint(
            "compatible-local",
            "-Launch",
            "-NoBrowser",
            dashboard_listener=listener,
        )
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertIn("WI-Sync:", output)
        self.assertIn("(already running)", output)
        self.assertNotIn("MOCK-BROWSER-ACTION", output)

    def test_compatible_local_server_is_reused_and_opens_browser(self):
        listener = self.open_listener()
        self.addCleanup(listener.close)
        result = self.run_entrypoint(
            "compatible-local",
            "-Launch",
            dashboard_listener=listener,
        )
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertIn("WI-Sync:", output)
        self.assertIn("(already running)", output)
        self.assertEqual(output.count("MOCK-BROWSER-ACTION"), 1, output)

    def test_ollama_unresponsive_or_missing_model_warns_and_stays_viewable(self):
        for scenario in ("ollama-unresponsive", "missing-model"):
            with self.subTest(scenario=scenario):
                listener = self.open_listener()
                try:
                    result = self.run_entrypoint(
                        scenario,
                        "-Launch",
                        "-NoBrowser",
                        model_api="ollama",
                        dashboard_listener=listener,
                    )
                finally:
                    listener.close()
                output = result.stdout + result.stderr
                self.assertEqual(result.returncode, 0, output)
                if scenario == "missing-model":
                    self.assertIn("Model qwen3.5:9b is missing", output)
                else:
                    self.assertIn("Ollama does not answer", output)
                self.assertIn("WI-Sync:", output)
                self.assertIn("(already running)", output)

    def test_reused_local_server_missing_model_warns_vision_unverified(self):
        listener = self.open_listener()
        self.addCleanup(listener.close)
        result = self.run_entrypoint(
            "compatible-local-missing-model",
            "-Launch",
            "-NoBrowser",
            model_api="ollama",
            dashboard_listener=listener,
        )
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertIn("Model qwen3.5:9b is missing", output)
        self.assertRegex(output, r"(?i)(vision|이미지|unverified|미검증)")
        self.assertIn("WI-Sync:", output)
        self.assertIn("(already running)", output)

    def test_new_launch_missing_model_stops_with_guidance(self):
        result = self.run_entrypoint("missing-model", "-Launch", "-NoBrowser", model_api="ollama")
        output = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0, output)
        self.assertRegex(output, r"(?i)(missing|모델|qwen3)")
        self.assertNotIn("WI-Sync mock server started", output)

    def test_new_launch_unresponsive_ollama_stops_with_guidance(self):
        result = self.run_entrypoint("ollama-unresponsive", "-Launch", "-NoBrowser", model_api="ollama")
        output = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0, output)
        self.assertRegex(output, r"(?i)(does not answer|ollama|port)")
        self.assertNotIn("WI-Sync mock server started", output)

    def test_default_text_and_vision_model_is_shared_qwen35_9b(self):
        # Only qwen3.5:9b is installed; both defaults use it, so no image warning appears.
        result = self.run_entrypoint("missing-vision", "-Launch", "-NoBrowser", model_api="ollama")
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertNotIn("is missing", output)
        self.assertIn("WI-Sync mock server started", output)

    def test_vision_and_non_ollama_models_remain_unverified(self):
        # A user-set Vision model still overrides the shared default.
        vision = self.run_entrypoint("missing-vision", "-Launch", "-NoBrowser", model_api="ollama",
                                     extra_env={"WISYNC_VISION_MODEL": "qwen3-vl:4b-instruct"})
        output = vision.stdout + vision.stderr
        self.assertEqual(vision.returncode, 0, output)
        self.assertRegex(output, r"(?i)(image recognition model is missing|vision)")
        self.assertIn("Image recognition model is missing", output)
        self.assertIn("qwen3-vl:4b-instruct", output)
        self.assertIn("WI-Sync mock server started", output)

        local = self.run_entrypoint("free-port", "-Launch", "-NoBrowser", model_api="local")
        self.assertEqual(local.returncode, 0, local.stdout + local.stderr)
        self.assertRegex(local.stdout + local.stderr, r"(?i)(model not verified|not verified)")
        self.assertIn("WI-Sync mock server started", local.stdout)

    def test_new_ollama_keeps_one_model_loaded_unless_user_set(self):
        # The model port is closed, so the launcher starts its own (mocked) Ollama.
        for user_value, expected in (("", "1"), ("3", "3")):
            with self.subTest(user_value=user_value):
                result = self.run_entrypoint(
                    "free-port",
                    "-Launch",
                    "-NoBrowser",
                    model_api="ollama",
                    model_listening=False,
                    extra_env={"OLLAMA_MAX_LOADED_MODELS": user_value},
                )
                output = result.stdout + result.stderr
                self.assertIn(f"MOCK-OLLAMA-MAX-LOADED=[{expected}]", output)

    def test_reused_ollama_is_not_given_max_loaded_models(self):
        result = self.run_entrypoint(
            "free-port",
            "-Launch",
            "-NoBrowser",
            model_api="ollama",
            extra_env={"OLLAMA_MAX_LOADED_MODELS": ""},
        )
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertNotIn("MOCK-OLLAMA-MAX-LOADED", output)
        self.assertIn("WI-Sync mock server started", output)

    def test_no_launch_flow_is_unchanged(self):
        result = self.run_entrypoint("free-port")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("WI-Sync mock server started", result.stdout)

    def run_with_open_stdin(self, scenario, *switches, batch=True, waits_after=None, dashboard=True, model_api="ollama"):
        """Keep stdin open so a wait really blocks, and check whether the launcher waits for a key."""
        env = self.env.copy()
        env.pop("WISYNC_PAUSE_ON_WARNING", None)
        env["WISYNC_MODEL_API"] = model_api
        env["WISYNC_MODEL"] = ""
        listeners = [self.open_listener()]
        env["WISYNC_MODEL_PORT"] = str(listeners[0].getsockname()[1])
        if dashboard:
            listeners.append(self.open_listener())
            env["WISYNC_DASHBOARD_PORT"] = str(listeners[1].getsockname()[1])
        if batch:
            # The copied batch file runs the mock wrapper in place of the real launcher path.
            folder = self.root / "batch"
            (folder / "scripts").mkdir(parents=True, exist_ok=True)
            (folder / BATCH.name).write_bytes(BATCH.read_bytes())
            (folder / "scripts" / "start_dashboard.ps1").write_text(WRAPPER, encoding="utf-8")
            args = ["cmd.exe", "/d", "/c", str(folder / BATCH.name)]
        else:
            args = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(self.wrapper), "-Launch"]
        args.extend(["-Scenario", scenario, *switches])
        log = self.root / "output.txt"

        def output():
            return log.read_text(encoding="utf-8", errors="replace")

        with log.open("wb") as stream:
            process = subprocess.Popen(
                args, cwd=str(self.root), env=env, stdin=subprocess.PIPE, stdout=stream, stderr=subprocess.STDOUT
            )
            try:
                if waits_after is not None:
                    deadline = time.monotonic() + 20
                    while waits_after not in output() and process.poll() is None and time.monotonic() < deadline:
                        time.sleep(0.05)
                    self.assertIn(waits_after, output())
                    time.sleep(1.5)
                    self.assertIsNone(process.poll(), "Launcher closed without waiting: " + output())
                    process.stdin.write(b"\r\n")
                    process.stdin.flush()
                try:
                    process.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    self.fail("Launcher kept waiting for a key: " + output())
            finally:
                # End of input releases any remaining pause, including one in a child process.
                process.stdin.close()
                process.wait(timeout=20)
                for listener in listeners:
                    listener.close()
        return process.returncode, output()

    def test_batch_reuse_with_warning_waits_after_opening_browser(self):
        cases = (
            ("ollama-unresponsive", "ollama", "Ollama does not answer"),
            ("missing-model", "ollama", "Model qwen3.5:9b is missing"),
            ("compatible-local", "none", "Model not verified"),
            ("browser-fails", "ollama", "The browser did not open"),
        )
        for scenario, model_api, warning in cases:
            with self.subTest(scenario=scenario):
                code, output = self.run_with_open_stdin(scenario, waits_after=PAUSE_PROMPT, model_api=model_api)
                self.assertEqual(code, 0, output)
                self.assertIn(warning, output)
                self.assertEqual(output.count("MOCK-BROWSER-ACTION"), 1, output)
                self.assertLess(output.index("MOCK-BROWSER-ACTION"), output.index(PAUSE_PROMPT), output)

    def test_batch_reuse_without_warning_closes_immediately(self):
        code, output = self.run_with_open_stdin("compatible-local")
        self.assertEqual(code, 0, output)
        self.assertIn("(already running)", output)
        self.assertIn("(Vision) setting of the running server cannot be checked", output)
        self.assertNotIn(PAUSE_PROMPT, output)

    def test_batch_rejection_still_waits_and_returns_one(self):
        code, output = self.run_with_open_stdin("missing-header", waits_after="A previous WI-Sync server")
        self.assertEqual(code, 1, output)
        self.assertNotIn(PAUSE_PROMPT, output)
        self.assertNotIn("MOCK-BROWSER-ACTION", output)

    def test_direct_or_no_browser_reuse_with_warning_does_not_wait(self):
        for batch, switches in ((False, ()), (False, ("-NoBrowser",)), (True, ("-NoBrowser",))):
            with self.subTest(batch=batch, switches=switches):
                code, output = self.run_with_open_stdin("missing-model", *switches, batch=batch)
                self.assertEqual(code, 0, output)
                self.assertIn("Model qwen3.5:9b is missing", output)
                self.assertNotIn(PAUSE_PROMPT, output)

    def test_batch_new_start_with_warning_does_not_wait(self):
        code, output = self.run_with_open_stdin("free-port", dashboard=False, model_api="none")
        self.assertEqual(code, 0, output)
        self.assertIn("Model not verified", output)
        self.assertIn("WI-Sync mock server started", output)
        self.assertNotIn(PAUSE_PROMPT, output)


if __name__ == "__main__":
    unittest.main()
