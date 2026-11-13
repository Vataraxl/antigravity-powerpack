@echo off
chcp 65001 >nul
echo 注意：如需还原 language_server.exe，请先彻底关闭 Antigravity 客户端。
node "%~dp0..\bin\powerpack.js" restore %*
echo.
pause
