@echo off
chcp 65001 >nul
node "%~dp0..\bin\powerpack.js" install %*
echo.
pause
