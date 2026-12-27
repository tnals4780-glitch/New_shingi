@echo off
rem WI-Sync 웹 화면 + API 서버 실행 - Windows cmd용
rem   run_backend.bat        : 로컬 AI(Ollama 11435, qwen3.5:9b) 연결. 먼저 ai\scripts\start.ps1로 Ollama를 켜 두세요.
rem   run_backend.bat demo   : AI 없이 예시 모드로 실행
rem 처음 실행하면 저장소 루트에 .venv를 만들고 front\requirements.txt를 설치합니다.
setlocal
chcp 65001 >nul
cd /d "%~dp0.."

set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
    echo [1/3] 가상환경 .venv 만드는 중...
    py -3 -m venv .venv 2>nul || python -m venv .venv
    if not exist "%PY%" (
        echo Python 3.11~3.14를 설치한 뒤 다시 실행해 주세요.
        exit /b 1
    )
)

echo [2/3] 필요한 패키지 확인 중...
"%PY%" -m pip --disable-pip-version-check install --quiet -r front\requirements.txt
if errorlevel 1 (
    echo 패키지 설치에 실패했습니다. 인터넷 연결과 오류 내용을 확인해 주세요.
    exit /b 1
)

if /i "%~1"=="demo" (
    set "WISYNC_MODEL="
    set "WISYNC_VISION_MODEL="
    set "WISYNC_MODEL_API="
) else (
    if not defined WISYNC_MODEL_API set "WISYNC_MODEL_API=ollama"
    if not defined WISYNC_MODEL set "WISYNC_MODEL=qwen3.5:9b"
    if not defined WISYNC_VISION_MODEL set "WISYNC_VISION_MODEL=qwen3.5:9b"
)
if not defined WISYNC_FONT set "WISYNC_FONT=%WINDIR%\Fonts\malgun.ttf"
if not defined WISYNC_ORIGIN set "WISYNC_ORIGIN=http://127.0.0.1:8765"

if not defined WISYNC_ADMIN_PASSWORD (
    for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$s = Read-Host '관리자 암호(12자 이상, 첫 실행 때 정해짐)' -AsSecureString; [Net.NetworkCredential]::new('', $s).Password"`) do set "WISYNC_ADMIN_PASSWORD=%%p"
)

echo [3/3] 서버 시작: http://127.0.0.1:8765  (상태 확인: /api/health, 종료: Ctrl+C)
"%PY%" -m uvicorn front.app.main:app --host 127.0.0.1 --port 8765 --no-proxy-headers
endlocal
