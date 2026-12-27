#!/bin/bash
cd "$(dirname "$0")" || exit 1
echo "========================================"
echo "  聊天机器人 - 本机中转"
echo "========================================"
echo
if ! command -v node >/dev/null 2>&1; then
  echo "[没装 Node.js]"
  echo "请先去 https://nodejs.org/zh-cn 下载 LTS 版安装，装完重新双击本文件。"
  read -n 1 -s -r -p "按任意键关闭..."
  exit 1
fi
echo "正在启动，这个窗口不要关，关掉 AI 就断了。"
echo "启动成功后，再双击同文件夹里的 聊天机器人.html"
echo
node cf-proxy.js
echo
echo "中转已停止。"
read -n 1 -s -r -p "按任意键关闭..."
