param([switch]$Launch, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$dashboard = 'http://127.0.0.1:8765'
$login = "$dashboard/"
# Default for text, PDF, RAG and Vision; WISYNC_MODEL and WISYNC_VISION_MODEL still override it.
$defaultModel = 'qwen3.5:9b'
function Test-LocalPortListening {
    # A closed loopback port can look like a timeout, so read the listener table instead of connecting.
    param([int]$Port)
    foreach ($listener in [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()) {
        if ($listener.Port -eq $Port -and $listener.Address.ToString() -in '127.0.0.1', '0.0.0.0', '::') { return $true }
    }
    return $false
}
function Assert-WISyncServer {
    # Also runs inside the browser job, so it must not call other functions in this script.
    param([string]$Address)
    $healthUrl = "$Address/api/health"
    $retry = 'then run front/start.bat again.'
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $healthUrl -TimeoutSec 5 -MaximumRedirection 0 -ErrorAction Stop
    } catch {
        # Exception messages are localized, so report the status code or the error name instead.
        $code = $_.Exception.Response.StatusCode
        $reason = if ($code) { "HTTP $([int]$code)" } elseif ($_.Exception.Status) { $_.Exception.Status } else { 'invalid answer' }
        throw "A program is using $Address but $healthUrl did not return HTTP 200 ($reason). Stop that program, $retry"
    }
    if ($response.StatusCode -ne 200) {
        throw "A program is using $Address but $healthUrl returned HTTP $($response.StatusCode). Stop that program, $retry"
    }
    if ($response.Headers['X-WISync-Dashboard'] -ne 'manual-delete-v1') {
        throw "A previous WI-Sync server or another program is using $Address. Stop it, $retry"
    }
    try { $health = $response.Content | ConvertFrom-Json } catch { $health = $null }
    if ($health.status -ne 'ok') {
        throw "The server at $Address did not report status 'ok' as JSON. Stop it, $retry"
    }
    if ($health.mode -ne 'local') {
        throw "The WI-Sync server at $Address runs in '$($health.mode)' mode, not 'local'. Stop it, $retry"
    }
}
function Get-OllamaTags {
    # Returns $null when Ollama is not running or does not answer.
    param([int]$Port)
    if (-not (Test-LocalPortListening $Port)) { return $null }
    try { return Invoke-RestMethod "http://127.0.0.1:$Port/api/tags" -TimeoutSec 5 } catch { return $null }
}
function Write-ReuseWarnings {
    # The running server keeps its own settings; this only checks what this launcher would use.
    [CmdletBinding()]
    param([string]$ModelApi, [string]$Model, [int]$Port)
    if ($ModelApi -ne 'ollama') {
        Write-Warning "Model not verified: WISYNC_MODEL_API is '$ModelApi', so the Ollama check was skipped."
    } else {
        $tags = Get-OllamaTags $Port
        if ($null -eq $tags) {
            Write-Warning "Ollama does not answer at http://127.0.0.1:$Port. AI features may fail. Run ai\scripts\start.ps1 to start it."
        } elseif ($Model -notin @($tags.models.name)) {
            Write-Warning "Model $Model is missing at http://127.0.0.1:$Port. AI features may fail. Install it on that Ollama (OLLAMA_HOST=127.0.0.1:$Port, ollama pull $Model)."
        }
    }
    Write-Host 'The image recognition (Vision) setting of the running server cannot be checked from here.'
}
if ($Launch) {
    $modelApi = if ($env:WISYNC_MODEL_API) { $env:WISYNC_MODEL_API } else { 'ollama' }
    $model = if ($env:WISYNC_MODEL) { $env:WISYNC_MODEL } else { $defaultModel }
    $port = if ($env:WISYNC_MODEL_PORT) { $env:WISYNC_MODEL_PORT } else { '11435' }
    if (Test-LocalPortListening ([uri]$dashboard).Port) {
        Assert-WISyncServer $dashboard
        Write-Host "WI-Sync: $login (already running)"
        Write-ReuseWarnings -ModelApi $modelApi -Model $model -Port $port -WarningVariable warnings
        if (-not $NoBrowser) {
            try { Start-Process $login } catch {
                Write-Warning "The browser did not open: $($_.Exception.Message) Open $login yourself." -WarningVariable +warnings
            }
            # front/start.bat sets this so its window stays open until the warnings are read.
            if ($warnings -and $env:WISYNC_PAUSE_ON_WARNING) {
                Write-Host 'Read the warning above, then press any key to close this window.'
                & $env:ComSpec /c 'pause >nul'
            }
        }
        return
    }
}

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$python = Join-Path $root '.venv\Scripts\python.exe'
if ($Launch -and -not (Test-Path -LiteralPath $python)) {
    $python = Join-Path (Split-Path -Parent $root) 'WI-sync\.venv\Scripts\python.exe'
}
if (-not (Test-Path -LiteralPath $python)) { throw 'Run ai\scripts\setup.ps1 first.' }
Push-Location -LiteralPath $root
$originalPassword = $env:WISYNC_ADMIN_PASSWORD
$browserJob = $null
try {
    $dataDir = if ($env:WISYNC_DATA_DIR) { $env:WISYNC_DATA_DIR } else { 'data/private/wisync' }
    $database = Join-Path $dataDir 'training.sqlite'
    $firstRun = -not (Test-Path -LiteralPath $database -PathType Leaf)
    if ($firstRun -and -not $originalPassword) {
        $secret = Read-Host 'Local admin password (12+ characters, set on first run)' -AsSecureString
        $env:WISYNC_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
    }
    if ($firstRun -and $env:WISYNC_ADMIN_PASSWORD.Length -lt 12) { throw 'Use at least 12 characters.' }
    if (-not $env:WISYNC_MODEL_API) { $env:WISYNC_MODEL_API = 'ollama' }
    if (-not $env:WISYNC_MODEL) { $env:WISYNC_MODEL = $defaultModel }
    # Vision uses the same model by default, so questions and image review share one loaded model.
    if (-not $env:WISYNC_VISION_MODEL) { $env:WISYNC_VISION_MODEL = $defaultModel }
    if (-not $env:WISYNC_FONT) { $env:WISYNC_FONT = Join-Path $env:WINDIR 'Fonts\malgun.ttf' }
    if ($Launch) {
        $env:WISYNC_ENABLE_VOICE = '0'
        $ollamaUrl = "http://127.0.0.1:$port"
        if ($env:WISYNC_MODEL_API -eq 'ollama') {
            $tags = Get-OllamaTags $port
            if ($null -eq $tags -and (Test-LocalPortListening $port)) {
                throw "A program is using port $port but does not answer as Ollama at $ollamaUrl. Stop it, then retry."
            }
            if ($null -eq $tags) {
                $ollama = Get-Command ollama.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
                $exe = if ($ollama) { $ollama.Source } else { Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe' }
                if (-not (Test-Path -LiteralPath $exe)) { throw 'Ollama is missing. Run ai\scripts\setup.ps1 first.' }
                $env:OLLAMA_HOST = "127.0.0.1:$port"
                $env:OLLAMA_NO_CLOUD = '1'
                # Two models on an 8 GB GPU slow image recognition about threefold, so keep one loaded.
                if (-not $env:OLLAMA_MAX_LOADED_MODELS) { $env:OLLAMA_MAX_LOADED_MODELS = '1' }
                $projectStore = Join-Path $root 'ai\models\ollama'
                if (-not $env:OLLAMA_MODELS -and (Test-Path -LiteralPath (Join-Path $projectStore 'manifests'))) {
                    $env:OLLAMA_MODELS = $projectStore
                }
                $server = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru
                for ($attempt = 0; $attempt -lt 120; $attempt++) {
                    $tags = Get-OllamaTags $port
                    if ($null -ne $tags -or $server.HasExited) { break }
                    Start-Sleep -Milliseconds 500
                }
            }
            if ($null -eq $tags) { throw "Ollama did not start at $ollamaUrl. Run ai\scripts\start.ps1 to see the error, then retry." }
            if ($env:WISYNC_MODEL -notin @($tags.models.name)) {
                throw "Model $env:WISYNC_MODEL is missing at $ollamaUrl. Start Ollama with the model installed, then retry.`nTo install it, run in PowerShell: `$env:OLLAMA_HOST='127.0.0.1:$port'; ollama pull $env:WISYNC_MODEL"
            }
            if (-not $env:WISYNC_VISION_PORT -and $port -eq '11435' -and
                $env:WISYNC_VISION_MODEL -notin @($tags.models.name)) {
                Write-Warning "Image recognition model is missing. Pull $env:WISYNC_VISION_MODEL on Ollama at $ollamaUrl (OLLAMA_HOST=127.0.0.1:$port, ollama pull $env:WISYNC_VISION_MODEL)."
            }
        } else {
            Write-Warning "Model not verified: WISYNC_MODEL_API is '$modelApi', so the Ollama check was skipped."
        }
        if (-not $env:WISYNC_FFMPEG -and -not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
            $bundle = 'ai\models\video\ffmpeg-9.1-essentials_build\bin\ffmpeg.exe'
            $shared = Join-Path (Split-Path -Parent $root) "WI-sync\$bundle"
            if (-not (Test-Path -LiteralPath (Join-Path $root $bundle)) -and (Test-Path -LiteralPath $shared)) {
                $env:WISYNC_FFMPEG = $shared
            }
        }
        if (-not $NoBrowser) {
            $browserJob = Start-Job -ArgumentList $dashboard, $login, ${function:Assert-WISyncServer}.ToString() -ScriptBlock {
                param($Address, $Login, $AssertSource)
                $ErrorActionPreference = 'Stop'
                $assert = [scriptblock]::Create($AssertSource)
                for ($attempt = 1; ; $attempt++) {
                    try { & $assert $Address; break } catch { if ($attempt -ge 30) { throw } }
                    Start-Sleep -Milliseconds 500
                }
                Start-Process $Login
            }
        }
    }
    Write-Host "WI-Sync: $login (Ctrl+C to stop)"
    & $python -m uvicorn front.app.main:app --host 127.0.0.1 --port 8765 --no-proxy-headers
    if ($LASTEXITCODE -ne 0) { throw 'Dashboard server stopped with an error.' }
} finally {
    if ($browserJob) {
        # A job that is still running was cut short by a normal stop; only a real failure is worth a warning.
        if ($browserJob.State -eq 'Failed') {
            Write-Warning "The browser did not open: $($browserJob.ChildJobs[0].JobStateInfo.Reason.Message)"
        }
        Remove-Job -Job $browserJob -Force
    }
    $env:WISYNC_ADMIN_PASSWORD = $originalPassword
    Pop-Location
}
