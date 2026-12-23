$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Run ai\scripts\setup.ps1 first.' }
Push-Location -LiteralPath $root
try {
    Write-Host 'WI-sync Swagger: http://127.0.0.1:8000/docs'
    & $python -m uvicorn front.app.llm_api:app --host 127.0.0.1 --port 8000 --no-proxy-headers
    if ($LASTEXITCODE -ne 0) { throw 'FastAPI stopped with an error.' }
} finally {
    Pop-Location
}
