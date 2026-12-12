Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

[System.Windows.Forms.Application]::EnableVisualStyles()

$ProjectPath = "D:\FiqhMuamalat"
$SrcPath = Join-Path $ProjectPath "src"
$QaDir = Join-Path $ProjectPath ".qa-lab"
$BaselineFile = Join-Path $QaDir "baseline.gz"
$Global:ChangedItems = @()

# إعداد النافذة الرئيسية
$form = New-Object System.Windows.Forms.Form
$form.Text = "مختبر جودة فقه المعاملات - الفاحص الذكي وحارس الاستقرار"
$form.Size = New-Object System.Drawing.Size(1180, 780)
$form.StartPosition = "CenterScreen"
$form.RightToLeft = [System.Windows.Forms.RightToLeft]::Yes
$form.RightToLeftLayout = $true
$form.BackColor = [System.Drawing.Color]::FromArgb(241, 245, 249)
$form.Font = New-Object System.Drawing.Font("Tahoma", 9.5)

# 1. لوحة الترويسة العلوية
$pnlHeader = New-Object System.Windows.Forms.Panel
$pnlHeader.Dock = "Top"
$pnlHeader.Height = 70
$pnlHeader.BackColor = [System.Drawing.Color]::FromArgb(30, 41, 59)
$form.Controls.Add($pnlHeader)

$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = "مختبر جودة فقه المعاملات (QA Lab - النسخة الخفيفة)"
$lblTitle.ForeColor = [System.Drawing.Color]::White
$lblTitle.Font = New-Object System.Drawing.Font("Tahoma", 14, [System.Drawing.FontStyle]::Bold)
$lblTitle.Location = New-Object System.Drawing.Point(20, 12)
$lblTitle.AutoSize = $true
$pnlHeader.Controls.Add($lblTitle)

$lblSub = New-Object System.Windows.Forms.Label
$lblSub.Text = "بصمة واحدة مضغوطة تحذف ما قبلها | مقارنة ما زاد ونقص ومعرفة ما يتأثر | خيار التوقف والتراجع الفوري"
$lblSub.ForeColor = [System.Drawing.Color]::FromArgb(148, 163, 184)
$lblSub.Font = New-Object System.Drawing.Font("Tahoma", 9)
$lblSub.Location = New-Object System.Drawing.Point(22, 42)
$lblSub.AutoSize = $true
$pnlHeader.Controls.Add($lblSub)

# 2. شريط الأزرار التحكمية وقرار المشرف
$pnlActions = New-Object System.Windows.Forms.Panel
$pnlActions.Dock = "Top"
$pnlActions.Height = 62
$pnlActions.BackColor = [System.Drawing.Color]::White
$form.Controls.Add($pnlActions)

function New-ActionButton($text, $x, $r, $g, $b, $width = 230) {
    $btn = New-Object System.Windows.Forms.Button
    $btn.Text = $text
    $btn.Location = New-Object System.Drawing.Point($x, 11)
    $btn.Size = New-Object System.Drawing.Size($width, 40)
    $btn.BackColor = [System.Drawing.Color]::FromArgb($r, $g, $b)
    $btn.ForeColor = [System.Drawing.Color]::White
    $btn.FlatStyle = "Flat"
    $btn.FlatAppearance.BorderSize = 0
    $btn.Font = New-Object System.Drawing.Font("Tahoma", 9.5, [System.Drawing.FontStyle]::Bold)
    $btn.Cursor = [System.Windows.Forms.Cursors]::Hand
    return $btn
}

$btnSaveBaseline = New-ActionButton "1. حفظ بصمة الاستقرار (يمسح السابقة)" 15 13 148 136 250
$btnCheckChanges = New-ActionButton "2. فحص التعديلات ومعرفة الأثر" 275 37 99 235 220
$btnDbInspector  = New-ActionButton "3. فاحص قاعدة البيانات (SQL)" 505 79 70 229 200

$btnApprove      = New-ActionButton "اعتماد التعديل وتحديث البصمة" 730 22 163 74 205
$btnRollback     = New-ActionButton "التوقف والتراجع الكامل فوراً" 945 220 38 38 200
$btnApprove.Visible = $false
$btnRollback.Visible = $false

$pnlActions.Controls.AddRange(@($btnSaveBaseline, $btnCheckChanges, $btnDbInspector, $btnApprove, $btnRollback))

# 3. شريط حالة النظام والإشعارات
$pnlStatus = New-Object System.Windows.Forms.Panel
$pnlStatus.Dock = "Top"
$pnlStatus.Height = 45
$pnlStatus.BackColor = [System.Drawing.Color]::FromArgb(226, 232, 240)
$form.Controls.Add($pnlStatus)

$lblStatus = New-Object System.Windows.Forms.Label
$lblStatus.Text = "النظام جاهز. اضغط (1. حفظ بصمة الاستقرار) لتأمين النسخة الحالية، أو (2. فحص التعديلات) للمقارنة."
$lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(30, 41, 59)
$lblStatus.Font = New-Object System.Drawing.Font("Tahoma", 10, [System.Drawing.FontStyle]::Bold)
$lblStatus.Location = New-Object System.Drawing.Point(15, 12)
$lblStatus.AutoSize = $true
$pnlStatus.Controls.Add($lblStatus)

$lblBaselineInfo = New-Object System.Windows.Forms.Label
$lblBaselineInfo.Text = "البصمة: جاري التحقق..."
$lblBaselineInfo.ForeColor = [System.Drawing.Color]::FromArgb(71, 85, 105)
$lblBaselineInfo.Location = New-Object System.Drawing.Point(880, 14)
$lblBaselineInfo.AutoSize = $true
$pnlStatus.Controls.Add($lblBaselineInfo)

# 4. منطقة العرض المقسمة (قائمة الملفات + الشرح وسجل البناء)
$splitMain = New-Object System.Windows.Forms.SplitContainer
$splitMain.Dock = "Fill"
$splitMain.SplitterDistance = 420
$splitMain.Padding = New-Object System.Windows.Forms.Padding(10)
$form.Controls.Add($splitMain)

$pnlStatus.BringToFront()
$pnlActions.BringToFront()
$pnlHeader.BringToFront()
$splitMain.BringToFront()

# القسم الأيمن: قائمة الملفات المتأثرة
$lblListHeader = New-Object System.Windows.Forms.Label
$lblListHeader.Text = "الملفات المتغيرة في (src) - اضغط على أي ملف لعرض الشرح:"
$lblListHeader.Dock = "Top"
$lblListHeader.Height = 28
$lblListHeader.Font = New-Object System.Drawing.Font("Tahoma", 9.5, [System.Drawing.FontStyle]::Bold)
$splitMain.Panel1.Controls.Add($lblListHeader)

$lstFiles = New-Object System.Windows.Forms.ListBox
$lstFiles.Dock = "Fill"
$lstFiles.Font = New-Object System.Drawing.Font("Consolas", 10.5)
$lstFiles.BackColor = [System.Drawing.Color]::White
$splitMain.Panel1.Controls.Add($lstFiles)
$lstFiles.BringToFront()

# القسم الأيسر: الشرح الواضح + الفروقات + سجل البناء
$tabs = New-Object System.Windows.Forms.TabControl
$tabs.Dock = "Fill"
$tabs.Font = New-Object System.Drawing.Font("Tahoma", 9.5, [System.Drawing.FontStyle]::Bold)
$splitMain.Panel2.Controls.Add($tabs)

$tabImpact = New-Object System.Windows.Forms.TabPage
$tabImpact.Text = "1. شرح ما تغير وما يتأثر (التحليل الذكي)"
$tabImpact.Padding = New-Object System.Windows.Forms.Padding(8)
$tabs.TabPages.Add($tabImpact)

$txtExplanation = New-Object System.Windows.Forms.TextBox
$txtExplanation.Multiline = $true
$txtExplanation.ReadOnly = $true
$txtExplanation.Dock = "Top"
$txtExplanation.Height = 145
$txtExplanation.BackColor = [System.Drawing.Color]::FromArgb(248, 250, 252)
$txtExplanation.ForeColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
$txtExplanation.Font = New-Object System.Drawing.Font("Tahoma", 10)
$txtExplanation.ScrollBars = "Vertical"
$txtExplanation.Text = "عند الضغط على أي ملف من القائمة، سيظهر هنا شرح واضح لما زاد أو نقص في الأسطر، والدوال المتأثرة، وأسماء الشاشات الأخرى المرتبطة به."
$tabImpact.Controls.Add($txtExplanation)

$txtDiff = New-Object System.Windows.Forms.TextBox
$txtDiff.Multiline = $true
$txtDiff.ReadOnly = $true
$txtDiff.Dock = "Fill"
$txtDiff.BackColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
$txtDiff.ForeColor = [System.Drawing.Color]::FromArgb(226, 232, 240)
$txtDiff.Font = New-Object System.Drawing.Font("Consolas", 10)
$txtDiff.ScrollBars = "Both"
$txtDiff.RightToLeft = [System.Windows.Forms.RightToLeft]::No
$tabImpact.Controls.Add($txtDiff)
$txtDiff.BringToFront()

$tabBuild = New-Object System.Windows.Forms.TabPage
$tabBuild.Text = "2. سجل فحص البناء والأخطاء (npm run build)"
$tabBuild.Padding = New-Object System.Windows.Forms.Padding(8)
$tabs.TabPages.Add($tabBuild)

$txtLog = New-Object System.Windows.Forms.TextBox
$txtLog.Multiline = $true
$txtLog.ReadOnly = $true
$txtLog.Dock = "Fill"
$txtLog.BackColor = [System.Drawing.Color]::FromArgb(2, 6, 23)
$txtLog.ForeColor = [System.Drawing.Color]::FromArgb(56, 189, 248)
$txtLog.Font = New-Object System.Drawing.Font("Consolas", 10)
$txtLog.ScrollBars = "Both"
$txtLog.RightToLeft = [System.Windows.Forms.RightToLeft]::No
$tabBuild.Controls.Add($txtLog)

# ---------------- الدوال البرمجية ----------------

function Write-AppLog($msg) {
    $txtLog.AppendText("$msg`r`n")
    [System.Windows.Forms.Application]::DoEvents()
}

function Set-Banner($msg, $type) {
    $lblStatus.Text = $msg
    switch ($type) {
        "Success" {
            $pnlStatus.BackColor = [System.Drawing.Color]::FromArgb(220, 252, 231)
            $lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(21, 128, 61)
        }
        "Error" {
            $pnlStatus.BackColor = [System.Drawing.Color]::FromArgb(254, 226, 226)
            $lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(185, 28, 28)
        }
        "Warning" {
            $pnlStatus.BackColor = [System.Drawing.Color]::FromArgb(254, 243, 199)
            $lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(180, 83, 9)
        }
        "Working" {
            $pnlStatus.BackColor = [System.Drawing.Color]::FromArgb(219, 234, 254)
            $lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(29, 78, 216)
        }
    }
    [System.Windows.Forms.Application]::DoEvents()
}

function Update-BaselineLabel {
    if (Test-Path $BaselineFile) {
        $f = Get-Item $BaselineFile
        $kb = [Math]::Max(1, [int]($f.Length / 1024))
        $lblBaselineInfo.Text = "البصمة الحالية: $($f.LastWriteTime.ToString('yyyy-MM-dd HH:mm')) ($kb KB)"
    } else {
        $lblBaselineInfo.Text = "البصمة: غير محفوظة بعد"
    }
}

function Get-SrcSnapshot {
    $exts = @(".ts", ".tsx", ".js", ".jsx", ".css", ".scss", ".html", ".json", ".sql", ".md")
    $files = Get-ChildItem -Path $SrcPath -Recurse -File | Where-Object { $exts -contains $_.Extension.ToLower() }
    $snap = @{}
    $md5 = [System.Security.Cryptography.MD5]::Create()
    foreach ($f in $files) {
        $rel = $f.FullName.Substring($SrcPath.Length + 1).Replace('\', '/')
        $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
        $hash = [System.BitConverter]::ToString($md5.ComputeHash($bytes)).Replace("-", "")
        $content = [System.Text.Encoding]::UTF8.GetString($bytes)
        $lines = ($content -split "`r?`n").Count
        $snap[$rel] = @{
            Hash = $hash
            Lines = $lines
            Content = $content
        }
    }
    return $snap
}

function Save-CompressedBaseline($snap) {
    if (-not (Test-Path $QaDir)) { New-Item -ItemType Directory -Path $QaDir -Force | Out-Null }
    if (Test-Path $BaselineFile) { Remove-Item $BaselineFile -Force }

    $json = $snap | ConvertTo-Json -Depth 5 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $fs = New-Object System.IO.FileStream($BaselineFile, [System.IO.FileMode]::Create)
    $gz = New-Object System.IO.Compression.GZipStream($fs, [System.IO.Compression.CompressionMode]::Compress)
    $gz.Write($bytes, 0, $bytes.Length)
    $gz.Close()
    $fs.Close()
    Update-BaselineLabel
}

function Load-CompressedBaseline {
    $fs = New-Object System.IO.FileStream($BaselineFile, [System.IO.FileMode]::Open)
    $gz = New-Object System.IO.Compression.GZipStream($fs, [System.IO.Compression.CompressionMode]::Decompress)
    $sr = New-Object System.IO.StreamReader($gz, [System.Text.Encoding]::UTF8)
    $json = $sr.ReadToEnd()
    $sr.Close()
    $gz.Close()
    $fs.Close()

    $obj = $json | ConvertFrom-Json
    $hashTable = @{}
    foreach ($prop in $obj.PSObject.Properties) {
        $hashTable[$prop.Name] = @{
            Hash = $prop.Value.Hash
            Lines = [int]$prop.Value.Lines
            Content = [string]$prop.Value.Content
        }
    }
    return $hashTable
}

function Invoke-NpmBuild {
    Write-AppLog "------------------------------------------------"
    Write-AppLog "[$(Get-Date -Format 'HH:mm:ss')] Running: npm run build in $ProjectPath ..."
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "cmd.exe"
    $psi.Arguments = "/c npm run build"
    $psi.WorkingDirectory = $ProjectPath
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

    $p = [System.Diagnostics.Process]::Start($psi)
    while (-not $p.StandardOutput.EndOfStream) {
        $line = $p.StandardOutput.ReadLine()
        if ($line) { Write-AppLog $line }
    }
    $err = $p.StandardError.ReadToEnd()
    if ($err) { Write-AppLog "[STDERR]`r`n$err" }
    $p.WaitForExit()
    return ($p.ExitCode -eq 0)
}

function Find-ImpactedFiles($targetRel, $currentSnap) {
    $name = [System.IO.Path]::GetFileNameWithoutExtension($targetRel)
    if ($name -eq "index") {
        $name = [System.IO.Path]::GetFileName([System.IO.Path]::GetDirectoryName($targetRel))
    }
    $impacted = @()
    if (-not $name) { return $impacted }
    foreach ($k in $currentSnap.Keys) {
        if ($k -ne $targetRel) {
            $c = $currentSnap[$k].Content
            if ($c -match "import .*$name" -or $c -match "/$name['""]") {
                $impacted += $k
            }
        }
    }
    return $impacted
}

# حدث اختيار ملف من القائمة
$lstFiles.Add_SelectedIndexChanged({
    $idx = $lstFiles.SelectedIndex
    if ($idx -ge 0 -and $idx -lt $Global:ChangedItems.Count) {
        $item = $Global:ChangedItems[$idx]
        $txtExplanation.Text = $item.Explanation
        $txtDiff.Text = $item.Diff
    }
})

# 1. زر حفظ بصمة الاستقرار
$btnSaveBaseline.Add_Click({
    if (-not (Test-Path $SrcPath)) {
        Set-Banner "خطأ: لم يتم العثور على مجلد ($SrcPath)!" "Error"
        return
    }
    $tabs.SelectedIndex = 1
    Set-Banner "جاري تشغيل (npm run build) للتحقق من سلامة النظام قبل حفظ البصمة..." "Working"
    $ok = Invoke-NpmBuild
    if ($ok) {
        $snap = Get-SrcSnapshot
        Save-CompressedBaseline $snap
        $btnApprove.Visible = $false
        $btnRollback.Visible = $false
        $lstFiles.Items.Clear()
        Write-AppLog "SUCCESS: Baseline saved and compressed ($($snap.Count) files)."
        Set-Banner "تم حفظ نقطة الاستقرار بنجاح (وحُذفت البصمة القديمة لتوفير المساحة)." "Success"
    } else {
        Write-AppLog "FAILED: Build failed! Baseline was NOT saved."
        Set-Banner "فشل البناء! يرفض النظام حفظ البصمة لأن الكود الحالي يحتوي على أخطاء." "Error"
    }
})

# 2. زر فحص التعديلات ومعرفة الأثر
$btnCheckChanges.Add_Click({
    if (-not (Test-Path $BaselineFile)) {
        Set-Banner "لا توجد بصمة محفوظة! اضغط على (1. حفظ بصمة الاستقرار) أولاً." "Warning"
        return
    }
    Set-Banner "جاري تحليل التعديلات وحساب ما زاد ونقص وفحص ما يتأثر..." "Working"
    $oldSnap = Load-CompressedBaseline
    $curSnap = Get-SrcSnapshot

    $Global:ChangedItems = @()
    $lstFiles.Items.Clear()
    $addedCount = 0; $modCount = 0; $delCount = 0
    $totalLinesPlus = 0; $totalLinesMinus = 0

    # فحص المضاف والمعدل
    foreach ($k in ($curSnap.Keys | Sort-Object)) {
        $cur = $curSnap[$k]
        if (-not $oldSnap.ContainsKey($k)) {
            $addedCount++
            $totalLinesPlus += $cur.Lines
            $imp = Find-ImpactedFiles $k $curSnap
            $impText = if ($imp.Count -gt 0) { "يؤثر على الملفات: " + ($imp -join " , ") } else { "ملف جديد مستقل حالياً." }
            $Global:ChangedItems += @{
                Display = "[+ مضاف]  $k   (+$($cur.Lines) سطر)"
                Explanation = "التغيير: تمت إضافة ملف جديد بالكامل باسم ($k) يحتوي على ($($cur.Lines)) سطراً برمجياً.`r`nالأثر: $impText"
                Diff = "=== محتوى الملف المضاف (+) ===`r`n" + $cur.Content
            }
        } elseif ($oldSnap[$k].Hash -ne $cur.Hash) {
            $modCount++
            $oldLines = ($oldSnap[$k].Content -split "`r?`n") | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" }
            $newLines = ($cur.Content -split "`r?`n") | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" }
            
            $plus = Compare-Object $oldLines $newLines | Where-Object { $_.SideIndicator -eq "=>" } | Select-Object -ExpandProperty InputObject
            $minus = Compare-Object $oldLines $newLines | Where-Object { $_.SideIndicator -eq "<=" } | Select-Object -ExpandProperty InputObject
            
            $pCount = @($plus).Count
            $mCount = @($minus).Count
            $totalLinesPlus += $pCount
            $totalLinesMinus += $mCount

            $imp = Find-ImpactedFiles $k $curSnap
            $impText = if ($imp.Count -gt 0) { "يرتبط بهذا الملف ويتأثر بتعديله ($($imp.Count)) ملفات أخرى: [ " + (($imp | Select-Object -First 5) -join " , ") + " ]" } else { "لا توجد شاشات خارجية أخرى تستدعي هذا الملف مباشرة." }
            $warn = if ($mCount -gt 15 -and $mCount -gt ($pCount * 2)) { "`r`nتنبيه هام للمشرف: هناك نقص كبير في أسطر هذا الملف (-$mCount سطر)! تأكد من عدم مسح ميزة سابقة بالخطأ." } else { "" }

            $diffText = "================ [ الأسطر التي نقصت أو حُذفت (-) ] ================`r`n"
            if ($mCount -eq 0) { $diffText += "(لا يوجد نقص)`r`n" } else { $diffText += (($minus | Select-Object -First 80 | ForEach-Object { "- $_" }) -join "`r`n") + "`r`n" }
            $diffText += "`r`n================ [ الأسطر التي زادت أو أُضيفت (+) ] ================`r`n"
            if ($pCount -eq 0) { $diffText += "(لا توجد زيادة)`r`n" } else { $diffText += (($plus | Select-Object -First 80 | ForEach-Object { "+ $_" }) -join "`r`n") }

            $Global:ChangedItems += @{
                Display = "[* معدّل] $k   (+$pCount / -$mCount)"
                Explanation = "الملف: $k`r`nمقدار التغير: زاد (+$pCount) سطر جديد | نقص أو عُدّل (-$mCount) سطر سابق.$warn`r`nما يتأثر في النظام: $impText"
                Diff = $diffText
            }
        }
    }

    # فحص المحذوف
    foreach ($k in ($oldSnap.Keys | Sort-Object)) {
        if (-not $curSnap.ContainsKey($k)) {
            $delCount++
            $old = $oldSnap[$k]
            $totalLinesMinus += $old.Lines
            $imp = Find-ImpactedFiles $k $curSnap
            $impText = if ($imp.Count -gt 0) { "خطر: لا تزال هناك ($($imp.Count)) ملفات تطلب هذا الملف المحذوف وستتعطل: [ " + ($imp -join " , ") + " ]" } else { "لم نجد ملفات أخرى تستدعيه." }
            $Global:ChangedItems += @{
                Display = "[- محذوف] $k   (-$($old.Lines) سطر)"
                Explanation = "تحذير: تم حذف الملف ($k) بالكامل وفقدان ($($old.Lines)) سطراً برمجياً!`r`nما يتأثر في النظام: $impText"
                Diff = "=== محتوى الملف الذي حُذف (-) ===`r`n" + $old.Content
            }
        }
    }

    foreach ($item in $Global:ChangedItems) {
        [void]$lstFiles.Items.Add($item.Display)
    }

    $hasChanges = ($Global:ChangedItems.Count -gt 0)
    if (-not $hasChanges) {
        [void]$lstFiles.Items.Add("✓ مطابق تماماً (لا توجد أي تغييرات منذ آخر بصمة)")
        $txtExplanation.Text = "جميع ملفات مجلد (src) مطابقة 100% لنقطة الاستقرار المحفوظة."
        $txtDiff.Text = "// لا توجد أي فروقات."
    } else {
        $lstFiles.SelectedIndex = 0
        $tabs.SelectedIndex = 0
    }

    $buildOk = Invoke-NpmBuild
    $btnApprove.Visible = $hasChanges
    $btnRollback.Visible = $hasChanges

    if ($buildOk) {
        if ($hasChanges) {
            Set-Banner "البناء سليم | تغير: ($addedCount مضاف، $modCount معدّل، $delCount محذوف | +$totalLinesPlus / -$totalLinesMinus سطر) - اختر: اعتماد أو تراجع." "Success"
        } else {
            Set-Banner "النظام مستقر ومطابق للبصمة 100% ولا توجد أي تعديلات جديدة." "Success"
        }
    } else {
        $tabs.SelectedIndex = 1
        Set-Banner "خطر: التعديلات تسببت في فشل البناء! راجع الأخطاء أو اضغط (التوقف والتراجع الكامل فوراً)." "Error"
    }
})

# 3. زر اعتماد التعديل
$btnApprove.Add_Click({
    $res = [System.Windows.Forms.MessageBox]::Show("هل تريد اعتماد هذه التعديلات وحفظها كبصمة استقرار جديدة (وحذف البصمة السابقة)؟", "تأكيد الاعتماد", "YesNo", "Question")
    if ($res -eq "Yes") {
        $snap = Get-SrcSnapshot
        Save-CompressedBaseline $snap
        $btnApprove.Visible = $false
        $btnRollback.Visible = $false
        $lstFiles.Items.Clear()
        $txtExplanation.Text = "تم اعتماد التعديلات الجديدة وتحديث بصمة الاستقرار."
        $txtDiff.Text = ""
        Set-Banner "تم اعتماد التعديلات بنجاح وتحديث البصمة المضغوطة!" "Success"
    }
})

# 4. زر التوقف والتراجع الكامل (Rollback)
$btnRollback.Add_Click({
    $res = [System.Windows.Forms.MessageBox]::Show("سيتم إلغاء جميع التعديلات الأخيرة (استرجاع ما نقص وحذف ما زاد) وإعادة مجلد (src) كما كان تماماً.`nهل تريد التوقف واسترجاع النسخة المستقرة؟", "تأكيد التوقف والتراجع", "YesNo", "Warning")
    if ($res -eq "Yes") {
        $oldSnap = Load-CompressedBaseline
        $curFiles = Get-ChildItem -Path $SrcPath -Recurse -File
        foreach ($f in $curFiles) {
            $rel = $f.FullName.Substring($SrcPath.Length + 1).Replace('\', '/')
            if (-not $oldSnap.ContainsKey($rel)) {
                Remove-Item $f.FullName -Force
            }
        }
        foreach ($k in $oldSnap.Keys) {
            $full = Join-Path $SrcPath ($k.Replace('/', '\'))
            $dir = [System.IO.Path]::GetDirectoryName($full)
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            [System.IO.File]::WriteAllText($full, $oldSnap[$k].Content, [System.Text.Encoding]::UTF8)
        }
        $btnApprove.Visible = $false
        $btnRollback.Visible = $false
        $lstFiles.Items.Clear()
        $txtExplanation.Text = "تم التراجع الكامل واستعادة النسخة المستقرة بنجاح."
        $txtDiff.Text = ""
        Set-Banner "تم التوقف وإلغاء التعديلات! عاد النظام كما كان في نقطة الاستقرار تماماً." "Success"
    }
})

# 5. زر فاحص قاعدة البيانات
$btnDbInspector.Add_Click({
    $sql = @"
-- فاحص جودة قاعدة البيانات (مختبر جودة فقه المعاملات - Supabase)
SELECT 
    t.table_name AS "Table_Name",
    (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_name = t.table_name AND c.table_schema = 'public') AS "Columns_Count",
    CASE WHEN c_rel.relrowsecurity THEN 'RLS Enabled (Safe)' ELSE 'RLS Disabled (Warning!)' END AS "RLS_Status",
    (SELECT COUNT(*) FROM pg_policies p WHERE p.tablename = t.table_name AND p.schemaname = 'public') AS "Policies_Count"
FROM information_schema.tables t
JOIN pg_class c_rel ON c_rel.relname = t.table_name
JOIN pg_namespace n ON n.oid = c_rel.relnamespace AND n.nspname = 'public'
WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
ORDER BY t.table_name;
"@
    [System.Windows.Forms.Clipboard]::SetText($sql)
    Set-Banner "تم نسخ استعلام فحص قاعدة البيانات (SQL) إلى الحافظة! الصقه مباشرة في Supabase." "Success"
})

Update-BaselineLabel
Write-AppLog "=== Fiqh Muamalat QA Lab Ready ==="
[void]$form.ShowDialog()