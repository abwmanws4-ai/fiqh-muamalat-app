@echo off
chcp 65001 >nul
title تشغيل بيئة التطوير - فقه المعاملات
cd /d "%~dp0"
echo جاري تشغيل خادم التطوير المحلي...
echo عند الانتهاء اضغط Ctrl+C ثم Y لإغلاق الخادم.
echo.
start "" "http://localhost:5173"
npm run dev
pause
