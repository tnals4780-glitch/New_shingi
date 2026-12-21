param([switch]$Launch, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$dashboard = 'http://127.0.0.1:8765'
$login = "$dashboard/assets/pages/prototype/index.html#/login"
function Open-WISyncFrontend39 {
    param([string]$Address, [switch]$CheckOnly)
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $Address -TimeoutSec 2
            if ($response.Content -match 'name="wi-sync-frontend" content="39"') {
                if (-not $CheckOnly) { Start-Process $Address }
                return
            }
            Write-Warning 'Another version is using port 8765. Close it before launching WI-Sync 39.'
            return
        } catch {
            if ($_.Exception.Response -or $attempt -eq 29) { throw }
            Start-Sleep -Milliseconds 500
        }
    }
}
if ($Launch) {
    try { $health = Invoke-RestMethod "$dashboard/api/health" -TimeoutSec 2 } catch { $health = $null }
    if ($health.status -eq 'ok') {
        if ($health.mode -ne 'local') {
            throw 'Port 8765 is running another version. Stop the previous WI-Sync server before restarting.'
        }
        Write-Host "WI-Sync 39: $login"
        Open-WISyncFrontend39 -Address $login -CheckOnly:$NoBrowser
        return
    }
}

$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
if ($Launch -and -not (Test-Path -LiteralPath $python)) {
    $python = Join-Path (Split-Path -Parent $root) 'WI-sync\.venv\Scripts\python.exe'
}
if (-not (Test-Path -LiteralPath $python)) { throw 'Run scripts\setup.ps1 first.' }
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
    if (-not $env:WISYNC_MODEL) { $env:WISYNC_MODEL = 'qwen3:4b' }
    if (-not $env:WISYNC_VISION_MODEL) { $env:WISYNC_VISION_MODEL = 'qwen3-vl:4b-instruct' }
    if (-not $env:WISYNC_FONT) { $env:WISYNC_FONT = Join-Path $env:WINDIR 'Fonts\malgun.ttf' }
    if ($Launch) {
        $env:WISYNC_ENABLE_VOICE = '0'
        $port = if ($env:WISYNC_MODEL_PORT) { $env:WISYNC_MODEL_PORT } else { '11435' }
        $ollamaUrl = "http://127.0.0.1:$port"
        if ($env:WISYNC_MODEL_API -eq 'ollama') {
            try { $tags = Invoke-RestMethod "$ollamaUrl/api/tags" -TimeoutSec 2 } catch { $tags = $null }
            if ($null -eq $tags) {
                $ollama = Get-Command ollama.exe -CommandType Application -ErrorAction SilentlyContinue
                $exe = if ($ollama) { $ollama.Source } else { Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe' }
                if (-not (Test-Path -LiteralPath $exe)) { throw 'Ollama is missing. Run scripts\setup.ps1 first.' }
                $env:OLLAMA_HOST = "127.0.0.1:$port"
                $env:OLLAMA_NO_CLOUD = '1'
                $projectStore = Join-Path $root 'ai\models\ollama'
                if (-not $env:OLLAMA_MODELS -and (Test-Path -LiteralPath (Join-Path $projectStore 'manifests'))) {
                    $env:OLLAMA_MODELS = $projectStore
                }
                $server = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru
                for ($attempt = 0; $attempt -lt 25; $attempt++) {
                    try { $tags = Invoke-RestMethod "$ollamaUrl/api/tags" -TimeoutSec 2 } catch { $tags = $null }
                    if ($tags -or $server.HasExited) { break }
                    Start-Sleep -Milliseconds 500
                }
            }
            if ($null -eq $tags) { throw "Ollama did not start at $ollamaUrl." }
            if ($env:WISYNC_MODEL -notin @($tags.models.name)) {
                throw "Model $env:WISYNC_MODEL is missing at $ollamaUrl. Start Ollama with the model installed, then retry."
            }
            if (-not $env:WISYNC_VISION_PORT -and $port -eq '11435' -and
                $env:WISYNC_VISION_MODEL -notin @($tags.models.name)) {
                Write-Warning "Image recognition model is missing. Pull $env:WISYNC_VISION_MODEL on Ollama at $ollamaUrl."
            }
        }
        if (-not $env:WISYNC_FFMPEG -and -not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
            $bundle = 'ai\models\video\ffmpeg-9.1-essentials_build\bin\ffmpeg.exe'
            $shared = Join-Path (Split-Path -Parent $root) "WI-sync\$bundle"
            if (-not (Test-Path -LiteralPath (Join-Path $root $bundle)) -and (Test-Path -LiteralPath $shared)) {
                $env:WISYNC_FFMPEG = $shared
            }
        }
        if (-not $NoBrowser) {
            $browserJob = Start-Job -ArgumentList $login -ScriptBlock ${function:Open-WISyncFrontend39}
        }
    }
    Write-Host "WI-Sync 39: $login (Ctrl+C to stop)"
    & $python -m uvicorn Back_end.app.main:app --host 127.0.0.1 --port 8765 --no-proxy-headers
    if ($LASTEXITCODE -ne 0) { throw 'Dashboard server stopped with an error.' }
} finally {
    if ($browserJob) { Remove-Job -Job $browserJob -Force }
    $env:WISYNC_ADMIN_PASSWORD = $originalPassword
    Pop-Location
}
