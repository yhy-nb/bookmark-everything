@echo off
cd /d "%~dp0"
echo 📚 轻量收藏夹启动中...
echo 服务地址: http://localhost:3000
echo 按 Ctrl+C 停止，或直接关闭此窗口
echo.
node server.mjs
pause
