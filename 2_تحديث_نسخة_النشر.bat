@echo off
chcp 65001 >nul
title تحديث نسخة النشر (ويندوز + أندرويد)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Update-Release.ps1"
pause
