@echo off
chcp 936 >nul
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo [WildCode 获客雷达] 没找到 Electron 运行文件，请看 README.md 的安装说明
  pause
  exit /b 1
)
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0
