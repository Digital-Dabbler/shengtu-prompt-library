@echo off
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
where /q node
if errorlevel 1 (
 echo.
 echo 未检测到 Node.js，词库服务无法启动。
 echo 请先安装 Node.js v24.20 长期支持版：https://nodejs.org/
 echo 安装完成后重新双击本文件即可，安装和建站会自动完成。
 echo.
 pause
 exit /b 1
)
node scripts\launch-e7.mjs restart --saved
if errorlevel 1 pause
