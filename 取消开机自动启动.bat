@echo off
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
powershell.exe -NoProfile -File "%~dp0scripts\startup-e7.ps1" disable
pause
