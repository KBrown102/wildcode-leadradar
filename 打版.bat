@echo off
chcp 936 >nul
cd /d "%~dp0"
title WildCode 获客雷达 - 打版发布
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
set "ORIGINAL_NODE_OPTIONS=%NODE_OPTIONS%"
set NODE_OPTIONS=
echo [WildCode 获客雷达] 开始打版：安装版 + 便携版，要几分钟，别关窗口...
echo.
call npm run dist
set "RESULT=%errorlevel%"
set "NODE_OPTIONS=%ORIGINAL_NODE_OPTIONS%"
if %RESULT% neq 0 goto failed
echo.
echo [完成] 产物在 release\ 目录：
dir /b release\*.exe
pause
exit /b 0
:failed
echo.
echo [失败] 打版没有成功，看上面的日志。
pause
exit /b 1
