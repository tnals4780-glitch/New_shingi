$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Run scripts\setup.ps1 first.' }
Push-Location -LiteralPath $root
$originalPassword = $env:WISYNC_ADMIN_PASSWORD
try {
    if (-not $originalPassword) {
        $secret = Read-Host 'Local admin password (12+ characters, set on first run)' -AsSecureString
        $env:WISYNC_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
    }
    if ($env:WISYNC_ADMIN_PASSWORD.Length -lt 12) { throw 'Use at least 12 characters.' }
    if (-not $env:WISYNC_MODEL_API) { $env:WISYNC_MODEL_API = 'ollama' }
    if (-not $env:WISYNC_MODEL) { $env:WISYNC_MODEL = 'qwen3:4b' }
    if (-not $env:WISYNC_VISION_MODEL) { $env:WISYNC_VISION_MODEL = 'qwen3-vl:4b-instruct' }
    if (-not $env:WISYNC_FONT) { $env:WISYNC_FONT = Join-Path $env:WINDIR 'Fonts\malgun.ttf' }
    Write-Host 'WI-sync dashboard: http://127.0.0.1:8765'
    & $python -m uvicorn Back_end.app.main:app --host 127.0.0.1 --port 8765 --no-proxy-headers
    if ($LASTEXITCODE -ne 0) { throw 'Dashboard server stopped with an error.' }
} finally {
    $env:WISYNC_ADMIN_PASSWORD = $originalPassword
    Pop-Location
}
