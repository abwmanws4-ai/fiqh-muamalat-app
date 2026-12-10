$ErrorActionPreference = "Stop"
Set-Location "D:\FiqhMuamalat"

Write-Host "=== 1/3 جاري البناء (npm run build) ===" -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) {
  Write-Host "فشل البناء! تم إيقاف النشر." -ForegroundColor Red
  exit 1
}

Write-Host "=== 2/3 فحص التغييرات ===" -ForegroundColor Cyan
$changes = git status --porcelain
if ([string]::IsNullOrWhiteSpace($changes)) {
  Write-Host "لا توجد تغييرات جديدة للرفع." -ForegroundColor Green
  exit 0
}

Write-Host "=== 3/3 الرفع والنشر إلى GitHub ===" -ForegroundColor Yellow
$msg = "deploy: " + (Get-Date -Format "yyyy-MM-dd HH:mm")
git add -A
git commit -m $msg
git push

if ($LASTEXITCODE -eq 0) {
  Write-Host "تم البناء والنشر بنجاح!" -ForegroundColor Green
} else {
  Write-Host "حدث خطأ أثناء الرفع إلى GitHub." -ForegroundColor Red
  exit 1
}
