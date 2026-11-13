@echo off
chcp 65001 >nul
node "%~dp0..\bin\powerpack.js" status %*
echo.
pause
