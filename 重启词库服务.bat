@echo off
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
node scripts\launch-e7.mjs restart --saved
if errorlevel 1 pause
