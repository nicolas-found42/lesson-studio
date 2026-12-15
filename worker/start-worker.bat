@echo off
cd /d "%~dp0..\web"
call npm run build && call npm run studio
pause
