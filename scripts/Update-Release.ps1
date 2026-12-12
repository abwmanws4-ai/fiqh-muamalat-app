$ErrorActionPreference = "Stop"
$devRoot = "D:\FiqhMuamalatApp"
$releaseRoot = "E:\FiqhMuamalat_Release"
$winAppDir = Join-Path $releaseRoot "Windows\app"
$androidDir = Join-Path $releaseRoot "Android"
$actionsUrl = "https://github.com/abwmanws4-ai/fiqh-muamalat-app/actions/workflows/build-android.yml"

Set-Location $devRoot

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  1) بناء أحدث نسخة إنتاجية (npm run build)" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Host "فشل البناء! تم إيقاف التحديث للحفاظ على سلامة نسخة النشر." -ForegroundColor Red
    exit 1
}

Write-Host "`n==========================================" -ForegroundColor Cyan
Write-Host "  2) تحديث نسخة الويندوز في E:\FiqhMuamalat_Release" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
if (-not (Test-Path $winAppDir)) {
    Write-Host "خطأ: المسار $winAppDir غير موجود! تأكد من نقل مجلد FiqhMuamalat_Release إلى القرص E أولاً." -ForegroundColor Red
    exit 1
}
if (-not (Test-Path $androidDir)) { New-Item -ItemType Directory -Path $androidDir | Out-Null }

# حذف ملفات التطبيق القديمة داخل Windows\app مع الإبقاء على _server.ps1
Get-ChildItem -Path $winAppDir -Force | Where-Object { $_.Name -ne "_server.ps1" } | Remove-Item -Recurse -Force
Copy-Item -Path (Join-Path $devRoot "dist\*") -Destination $winAppDir -Recurse -Force
Write-Host "تم تحديث نسخة الويندوز بنجاح." -ForegroundColor Green

Write-Host "`n==========================================" -ForegroundColor Cyan
Write-Host "  3) رفع التعديلات لبناء نسخة الأندرويد (GitHub Actions)" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
$gitStatus = git status --porcelain
if ([string]::IsNullOrWhiteSpace($gitStatus)) {
    Write-Host "لا توجد تعديلات برمجية جديدة لرفعها إلى GitHub." -ForegroundColor Yellow
} else {
    $msg = Read-Host "اكتب وصفاً مختصراً للتعديل (أو اضغط Enter لاستخدام التاريخ تلقائياً)"
    if ([string]::IsNullOrWhiteSpace($msg)) {
        $msg = "Update release $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
    }
    git add -A
    git commit -m $msg
    git push origin main
    if ($LASTEXITCODE -ne 0) {
        Write-Host "تعذّر الرفع إلى GitHub. تحقق من الاتصال بالإنترنت." -ForegroundColor Red
        exit 1
    }
    Write-Host "تم رفع التعديلات بنجاح وبدأ بناء ملف الأندرويد سحابياً." -ForegroundColor Green
    Start-Process $actionsUrl
    Start-Process "explorer.exe" $androidDir
    Write-Host "بعد دقيقتين: حمّل FiqhMuamalat-APK من الصفحة المفتوحة وضعه في مجلد Android الذي فُتح أمامك." -ForegroundColor Yellow
}

Write-Host "`nاكتملت عملية التحديث بنجاح." -ForegroundColor Green
