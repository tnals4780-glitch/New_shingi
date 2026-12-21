@echo off
setlocal
title WI-Sync 39
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start_dashboard.ps1" -Launch
if errorlevel 1 pause
