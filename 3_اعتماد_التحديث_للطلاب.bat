@echo off
cd /d "%~dp0"
set /p OK="Approve the trial update for ALL students? (y/n): "
if /i not "%OK%"=="y" goto end
powershell -NoProfile -Command "$t='promote-'+(Get-Date -Format yyyyMMddHHmmss); git tag $t; git push origin $t"
:end
pause
