@echo off
setlocal
title WI-Sync
set "WISYNC_PAUSE_ON_WARNING=1"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start_dashboard.ps1" -Launch %*
set "launch_exit=%errorlevel%"
if not "%launch_exit%"=="0" pause
exit /b %launch_exit%
