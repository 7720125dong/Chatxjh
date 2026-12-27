@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================
echo   聊天机器人 - 本机中转
echo ========================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo [没装 Node.js]
  echo 请先去 https://nodejs.org/zh-cn 下载 LTS 版安装，
  echo 装完重新双击本文件。
  echo.
  pause
  exit /b
)
echo 正在启动，这个黑窗口不要关，关掉 AI 就断了。
echo 启动成功后，再双击同文件夹里的 聊天机器人.html
echo.
node cf-proxy.js
echo.
echo 中转已停止。
pause
