@echo off
chcp 936 >nul
cd /d "%~dp0"
set LR_OPEN=1
echo [WildCode 获客雷达] 正在启动本地服务（默认端口 47890），就绪后自动打开浏览器...
node server\index.mjs
pause
