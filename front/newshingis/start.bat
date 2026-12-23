@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Newshingis 교육 서비스

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js가 없습니다. https://nodejs.org 에서 Node.js 26 이상을 설치한 뒤 다시 실행하세요.
  pause
  exit /b 1
)

if not exist ".runtime\node_modules\@wllama\wllama\package.json" goto install
if not exist ".runtime\node_modules\playwright-core\package.json" goto install
if not exist ".runtime\node_modules\pdfjs-dist\package.json" goto install
goto model

:install
echo 필요한 패키지를 설치합니다.
if not exist ".runtime" mkdir ".runtime"
call npm install --prefix .runtime --save-exact --omit=optional --ignore-scripts @wllama/wllama@4.1.0 playwright-core@1.58.2 pdfjs-dist@6.5.438
if errorlevel 1 (
  echo 패키지 설치에 실패했습니다. 인터넷 연결을 확인하고 다시 실행하세요.
  pause
  exit /b 1
)

:model
if exist ".runtime\model.gguf" goto run
echo 로컬 AI 모델을 받습니다. 약 640MB입니다.
curl.exe -L --fail -o ".runtime\model.part" https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf
if errorlevel 1 goto badmodel
powershell -NoProfile -Command "if((Get-FileHash -Algorithm SHA256 -LiteralPath '.runtime\model.part').Hash -ne '9465E63A22ADD5354D9BB4B99E90117043C7124007664907259BD16D043BB031'){exit 1}"
if errorlevel 1 goto badmodel
move /y ".runtime\model.part" ".runtime\model.gguf" >nul
goto run

:badmodel
if exist ".runtime\model.part" del ".runtime\model.part"
echo 모델을 받지 못했거나 파일 확인값이 다릅니다. 다시 실행하세요.
pause
exit /b 1

:run
set LOCAL_MODEL=office-qwen
echo 서버를 켭니다. 이 창을 닫으면 서버가 꺼집니다.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 60;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:3210/style.css | Out-Null; Start-Process 'http://127.0.0.1:3210'; exit}catch{Start-Sleep 1}}"
node server.mjs
echo 서버가 멈췄습니다. 이미 켜진 서버가 있으면 그 창을 쓰세요.
pause
