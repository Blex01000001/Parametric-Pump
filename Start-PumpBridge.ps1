<#
.SYNOPSIS
    泵浦配管模型 - 本機橋接服務（網頁 → AutoCAD）

.DESCRIPTION
    在 127.0.0.1 上開一個小型 HTTP 服務，同時扮演網頁伺服器與 AutoCAD 橋接。
    做法照 CAD_ParametricSump 的 Start-SumpBridge：
      網頁送出圖元 → 這裡檢查並寫成資料檔 → SendCommand 叫 AutoCAD 載入 PUMPPIPE.lsp 畫圖
      → LISP 寫結果檔 → 這裡讀回成敗再回給網頁。

    跟 SUMP 不同的地方：SUMP 送的是參數，由 LISP 自己算幾何；這裡送的是網頁算好的
    2D 圖元（線、弧、圓、文字、標註），因為排管規則全部在網頁裡，3D 與出圖才會永遠一致。

    路由：
      GET  /          -> index.html（同源，送圖不必處理 CORS）
      GET  /status    -> AutoCAD 連線狀態
      POST /draw      -> 檢查圖元、寫資料檔、叫 AutoCAD 畫圖，回傳實際結果

.NOTES
    需要 AutoCAD 完整版（COM/ActiveX）。預設埠 8996（SUMP 用 8998 / 8899，不衝突）。
    本檔必須存成 UTF-8 with BOM（Windows PowerShell 5.1 才讀得懂中文）。
#>
[CmdletBinding()]
param(
    [int]    $Port     = 8996,
    [string] $LspPath  = '',
    [string] $DataFile = '',
    [string] $Template = 'acadiso.dwt',   # 新圖用的樣板（公制 mm）
    [switch] $NoBrowser,
    [switch] $NoNewDwg                    # 不要開新圖（從 AutoCAD 的 PUMPPIPE 指令啟動時用）
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

# $PSScriptRoot is not populated inside param() on Windows PowerShell 5.1
$ScriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($ScriptDir)) {
    $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
}
if ([string]::IsNullOrEmpty($LspPath))  { $LspPath  = Join-Path $ScriptDir 'PUMPPIPE.lsp' }
if ([string]::IsNullOrEmpty($DataFile)) { $DataFile = Join-Path $env:TEMP 'pumppipe_plan.txt' }
$HtmlPath   = Join-Path $ScriptDir 'index.html'
$ResultFile = Join-Path (Split-Path -Parent $DataFile) 'pumppipe_result.txt'
$Origin     = "http://127.0.0.1:$Port"

$script:ColdStarted = $false
$AllowedLayers = @('PP_BOUNDARY','PP_EQUIP','PP_CENTER','PP_PIPE','PP_VALVE','PP_TEXT','PP_DIM')
$MaxItems = 20000
$Inv = [Globalization.CultureInfo]::InvariantCulture

#--------------------------------------------------------------------
# COM 呼叫重試 - AutoCAD 忙碌時會拒絕 out-of-process 呼叫
#--------------------------------------------------------------------
$script:RetryHResults = @(-2147417846, -2147418111)   # 0x8001010A, 0x80010001

function Invoke-ComWithRetry {
    param([Parameter(Mandatory=$true)][scriptblock] $Action,
          [int] $MaxAttempts = 12, [int] $DelayMs = 300)
    $attempt = 0
    while ($true) {
        $attempt++
        try { return & $Action }
        catch {
            $hr = 0; $ex = $_.Exception
            if ($ex.InnerException) { $hr = $ex.InnerException.HResult } else { $hr = $ex.HResult }
            if (($script:RetryHResults -contains $hr) -and ($attempt -lt $MaxAttempts)) {
                Start-Sleep -Milliseconds $DelayMs; continue
            }
            if ($script:RetryHResults -contains $hr) {
                throw "AutoCAD 持續忙碌中。請切到 AutoCAD 按 Esc 結束目前的指令或對話框，再試一次。"
            }
            throw
        }
    }
}

function Get-AcadApp {
    try { return [Runtime.InteropServices.Marshal]::GetActiveObject('AutoCAD.Application') }
    catch { return $null }
}

# .dwg 不一定有檔案關聯（DWG TrueView 也會搶），所以直接找 acad.exe（照 SUMP 的做法）
function Get-AcadExe {
    try {
        $root = 'HKLM:\SOFTWARE\Autodesk\AutoCAD'
        if (Test-Path $root) {
            foreach ($v in Get-ChildItem $root -ErrorAction SilentlyContinue) {
                foreach ($p in Get-ChildItem $v.PSPath -ErrorAction SilentlyContinue) {
                    $loc = (Get-ItemProperty $p.PSPath -ErrorAction SilentlyContinue).AcadLocation
                    if ($loc) {
                        $exe = Join-Path $loc 'acad.exe'
                        if (Test-Path -LiteralPath $exe) { return $exe }
                    }
                }
            }
        }
    } catch { }
    $hit = Get-ChildItem 'C:\Program Files\Autodesk\AutoCAD *\acad.exe' -ErrorAction SilentlyContinue | Select-Object -Last 1
    if ($hit) { return $hit.FullName }
    return $null
}

function Test-AcadStarting {
    return (@(Get-Process acad -ErrorAction SilentlyContinue).Count -gt 0)
}

# 讓 AutoCAD 開一張新的空白圖：
#   - AutoCAD 沒開：用 /t 指定樣板啟動，啟動完成時就是一張新圖。不等它開好，免得 HTTP 服務延後上線。
#   - AutoCAD 已開：Documents.Add 開新圖並切過去，不會畫到使用者正在用的圖上。
function Open-NewDrawing {
    $acad = Get-AcadApp
    if ($null -eq $acad) {
        if (Test-AcadStarting) {
            return @{ ok=$true; launching=$true; message='AutoCAD 正在啟動中，開好後就能送圖。' }
        }
        $exe = Get-AcadExe
        if (-not $exe) { return @{ ok=$false; launching=$false; message='找不到 acad.exe，請手動開啟 AutoCAD 與一張新圖。' } }
        try {
            Start-Process -FilePath $exe -ArgumentList ('/t "' + $Template + '"')
            $script:ColdStarted = $true
            return @{ ok=$true; launching=$true; message="AutoCAD 未執行，正在啟動並開一張新圖（$Template）。冷啟動需要一點時間。" }
        } catch {
            return @{ ok=$false; launching=$false; message="啟動 AutoCAD 失敗：$($_.Exception.Message)" }
        }
    }
    try {
        $doc = Invoke-ComWithRetry -Action { $acad.Documents.Add($Template) }
        Invoke-ComWithRetry -Action { $doc.Activate() } | Out-Null
        $script:TargetDocName = [string]$doc.Name
        return @{ ok=$true; launching=$false; message="已在 AutoCAD 開新圖 $($doc.Name)" }
    } catch {
        return @{ ok=$false; launching=$false; message="開新圖失敗：$($_.Exception.Message)" }
    }
}

# 送圖的目標圖檔：
#   - 用 .bat 啟動（會開新圖）：一律畫到「這個橋接開的新圖」。使用者切回自己的圖也不會畫錯地方；
#     那張新圖被關掉了，就再開一張新的。冷啟動時第一張圖就是 /t 開出來的新圖，記下它的名字。
#   - 用 -NoNewDwg（AutoCAD 裡打 PUMPPIPE）：畫到目前作用中的圖。
$script:TargetDocName = ''
function Get-TargetDocument {
    param($Acad)
    if ($NoNewDwg) { return Invoke-ComWithRetry -Action { $Acad.ActiveDocument } }
    if (-not $script:TargetDocName -and $script:ColdStarted) {
        # 冷啟動：AutoCAD 開好時只會有 /t 開出來的那一張圖
        $docs = @(Invoke-ComWithRetry -Action { $Acad.Documents })
        if ($docs.Count -eq 1) { $script:TargetDocName = [string]$docs[0].Name }
    }
    foreach ($d in $Acad.Documents) {
        if ([string]$d.Name -eq $script:TargetDocName) {
            Invoke-ComWithRetry -Action { $d.Activate() } | Out-Null
            Start-Sleep -Milliseconds 300
            return $d
        }
    }
    $r = Open-NewDrawing
    if (-not $r.ok -or $r.launching) { throw $r.message }
    Start-Sleep -Milliseconds 500
    return Invoke-ComWithRetry -Action { $Acad.ActiveDocument }
}

function Write-DwgResult {
    param($Result)
    $color = 'Red'
    if ($Result.ok -and -not $Result.launching) { $color = 'Green' } elseif ($Result.launching) { $color = 'Yellow' }
    Write-Host "    圖檔      $($Result.message)" -ForegroundColor $color
}

function Get-AcadStatus {
    $acad = Get-AcadApp
    if ($null -eq $acad) {
        if (Test-AcadStarting) { return @{ connected=$false; dwg=''; message='AutoCAD 啟動中…' } }
        return @{ connected=$false; dwg=''; message='未偵測到執行中的 AutoCAD' }
    }
    try {
        $doc  = Invoke-ComWithRetry -Action { $acad.ActiveDocument } -MaxAttempts 3 -DelayMs 150
        $name = Invoke-ComWithRetry -Action { $doc.Name }            -MaxAttempts 3 -DelayMs 150
        return @{ connected=$true; dwg=$name; message="已連線：$name" }
    } catch {
        return @{ connected=$false; dwg=''; message="AutoCAD 沒有開著的圖檔，或正在忙：$($_.Exception.Message)" }
    }
}

#--------------------------------------------------------------------
# HTTP helpers
#--------------------------------------------------------------------
function Send-Bytes {
    param($Ctx, [byte[]] $Bytes, [string] $ContentType, [int] $Status = 200)
    $Ctx.Response.StatusCode = $Status
    $Ctx.Response.ContentType = $ContentType
    $Ctx.Response.ContentLength64 = $Bytes.Length
    $Ctx.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
}
function Send-Text {
    param($Ctx, [string] $Text, [string] $ContentType = 'application/json; charset=utf-8', [int] $Status = 200)
    Send-Bytes -Ctx $Ctx -Bytes ([Text.Encoding]::UTF8.GetBytes($Text)) -ContentType $ContentType -Status $Status
}
function Send-Json {
    param($Ctx, $Object, [int] $Status = 200)
    Send-Text -Ctx $Ctx -Text ($Object | ConvertTo-Json -Compress -Depth 5) -Status $Status
}

#--------------------------------------------------------------------
# 圖元檢查與資料檔
#   L|layer|x1|y1|x2|y2
#   P|layer|closed|x1|y1|x2|y2|...
#   C|layer|x|y|r
#   A|layer|x|y|r|a0|a1            (弧度，逆時針)
#   T|layer|x|y|h|rot|just|text    (rot 角度；just = MC / BL)
#   D|layer|x1|y1|x2|y2|qx|qy|rot  (旋轉標註)
#   S|L|W                          (整張圖的範圍，給 LISP 縮放用)
#--------------------------------------------------------------------
function ConvertTo-Num {
    param($Value, [string] $What)
    $d = 0.0
    $ok = [double]::TryParse([string]$Value, [Globalization.NumberStyles]::Float, $Inv, [ref]$d)
    if (-not $ok -or [double]::IsNaN($d) -or [double]::IsInfinity($d) -or [math]::Abs($d) -gt 1e7) {
        throw "$What 不是有效數字（收到：'$Value'）"
    }
    # 固定小數格式：不會出現 1E-07 這種科學記號，LISP 的 atof 讀起來最穩
    return $d.ToString('0.####', $Inv)
}

# 文字只留可列印的 ASCII，'|' 是欄位分隔符號所以換掉（LISP 端讀中文會亂碼）
function ConvertTo-SafeText {
    param([string] $Text)
    $sb = New-Object Text.StringBuilder
    foreach ($ch in $Text.ToCharArray()) {
        $c = [int]$ch
        if ($c -ge 32 -and $c -le 126 -and $ch -ne '|') { [void]$sb.Append($ch) } else { [void]$sb.Append('?') }
        if ($sb.Length -ge 200) { break }
    }
    return $sb.ToString()
}

function Get-Field {
    param($Obj, [string] $Name)
    if ($Obj.PSObject.Properties.Name -contains $Name) { return $Obj.$Name }
    throw "圖元缺少欄位 $Name"
}

function ConvertTo-DataLines {
    param($Plan)
    $items = @(Get-Field $Plan 'items')
    if ($items.Count -eq 0)         { throw '沒有任何圖元' }
    if ($items.Count -gt $MaxItems) { throw "圖元太多（$($items.Count) 個，上限 $MaxItems）" }
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add("# generated by Start-PumpBridge.ps1 at $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
    $lines.Add('S|' + (ConvertTo-Num (Get-Field $Plan 'L') 'L') + '|' + (ConvertTo-Num (Get-Field $Plan 'W') 'W'))
    $i = 0
    foreach ($it in $items) {
        $i++
        $t = [string](Get-Field $it 't')
        $l = [string](Get-Field $it 'l')
        if ($AllowedLayers -notcontains $l) { throw "第 $i 個圖元的圖層 '$l' 不在允許清單內" }
        $p = @(Get-Field $it 'p')
        $nums = @($p | ForEach-Object { ConvertTo-Num $_ "第 $i 個圖元的座標" })
        switch ($t) {
            'L' { if ($nums.Count -ne 4) { throw "第 $i 個直線要 4 個座標" }
                  $lines.Add("L|$l|" + ($nums -join '|')) }
            'P' { if ($nums.Count -lt 4 -or ($nums.Count % 2) -ne 0) { throw "第 $i 個聚合線座標數不對" }
                  $c = 0; if ([int](Get-Field $it 'c') -eq 1) { $c = 1 }
                  $lines.Add("P|$l|$c|" + ($nums -join '|')) }
            'C' { if ($nums.Count -ne 2) { throw "第 $i 個圓要 2 個座標" }
                  $lines.Add("C|$l|" + ($nums -join '|') + '|' + (ConvertTo-Num (Get-Field $it 'r') '半徑')) }
            'A' { if ($nums.Count -ne 2) { throw "第 $i 個圓弧要 2 個座標" }
                  $lines.Add("A|$l|" + ($nums -join '|') + '|' + (ConvertTo-Num (Get-Field $it 'r') '半徑') + '|' +
                             (ConvertTo-Num (Get-Field $it 'a0') '起始角') + '|' + (ConvertTo-Num (Get-Field $it 'a1') '結束角')) }
            'T' { if ($nums.Count -ne 2) { throw "第 $i 個文字要 2 個座標" }
                  $j = [string](Get-Field $it 'j'); if (@('MC','BL') -notcontains $j) { $j = 'BL' }
                  $lines.Add("T|$l|" + ($nums -join '|') + '|' + (ConvertTo-Num (Get-Field $it 'h') '字高') + '|' +
                             (ConvertTo-Num (Get-Field $it 'r') '角度') + "|$j|" + (ConvertTo-SafeText ([string](Get-Field $it 's')))) }
            'D' { if ($nums.Count -ne 4) { throw "第 $i 個標註要 4 個座標" }
                  $q = @(@(Get-Field $it 'q') | ForEach-Object { ConvertTo-Num $_ "第 $i 個標註位置" })
                  if ($q.Count -ne 2) { throw "第 $i 個標註位置要 2 個座標" }
                  $lines.Add("D|$l|" + ($nums -join '|') + '|' + ($q -join '|') + '|' + (ConvertTo-Num (Get-Field $it 'r') '角度')) }
            default { throw "第 $i 個圖元的種類 '$t' 不認得" }
        }
    }
    return ,$lines
}

#--------------------------------------------------------------------
# POST /draw
#--------------------------------------------------------------------
function Invoke-PumpDraw {
    param($Plan)
    # 先把資料檔寫好：AutoCAD 沒連上時，使用者仍可在 AutoCAD 用 PP_FILE 手動畫這個檔
    $lines = $null
    try { $lines = ConvertTo-DataLines -Plan $Plan }
    catch { return @{ ok=$false; message="圖元資料有誤：$($_.Exception.Message)" } }
    [IO.File]::WriteAllLines($DataFile, $lines, (New-Object Text.UTF8Encoding($false)))
    if (Test-Path -LiteralPath $ResultFile) { Remove-Item -LiteralPath $ResultFile -Force }

    $acad = Get-AcadApp
    if ($null -eq $acad) {
        if (Test-AcadStarting) {
            return @{ ok=$false; message='AutoCAD 還在啟動中，請等它出現新圖後再送一次。' }
        }
        return @{ ok=$false; message="未偵測到執行中的 AutoCAD。請重新雙擊 PumpPiping.bat（會自動開 AutoCAD 與新圖）；或在 AutoCAD 載入 PUMPPIPE.lsp 後用 PP_FILE 選這個檔：$DataFile" }
    }

    $lspFwd  = $LspPath.Replace([char]92, '/')
    $dataFwd = $DataFile.Replace([char]92, '/')
    $cmd = '(load "' + $lspFwd + '")(PP_DrawFromFile "' + $dataFwd + '") '
    $docName = ''
    try {
        $doc = Get-TargetDocument -Acad $acad
        $docName = [string]$doc.Name
        Invoke-ComWithRetry -Action { $doc.SendCommand($cmd) }
    } catch {
        return @{ ok=$false; message="呼叫 AutoCAD 失敗：$($_.Exception.Message)（AutoCAD 要開著一張圖）" }
    }

    # SendCommand 是非同步的，靠 LISP 寫下的結果檔取得真正的成敗
    $deadline = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $deadline) {
        if (Test-Path -LiteralPath $ResultFile) {
            Start-Sleep -Milliseconds 150
            $text = ''
            try { $text = (Get-Content -LiteralPath $ResultFile -Raw).Trim() }
            catch { Start-Sleep -Milliseconds 200; continue }
            if ($text.StartsWith('OK|'))  { return @{ ok=$true;  message="AutoCAD 已在 $docName 完成繪圖 - " + $text.Substring(3) } }
            if ($text.StartsWith('ERR|')) { return @{ ok=$false; message='AutoCAD 回報錯誤：' + $text.Substring(4) } }
            return @{ ok=$false; message="AutoCAD 回報了無法解析的結果：$text" }
        }
        Start-Sleep -Milliseconds 150
    }
    return @{ ok=$false; message='AutoCAD 在 60 秒內沒有回報結果。請切到 AutoCAD 看指令列是否卡住（按 Esc 後重試）。' }
}

#--------------------------------------------------------------------
# 啟動
#--------------------------------------------------------------------
if (-not (Test-Path -LiteralPath $HtmlPath)) { throw "找不到網頁：$HtmlPath" }
if (-not (Test-Path -LiteralPath $LspPath))  { throw "找不到 LISP 檔：$LspPath" }

$prefix = "$Origin/"

# 已經有一個橋接在跑？那就不要再起一個，直接把頁面展開就好。
# 用原生 TCP 探測：PowerShell 5.1 的 Invoke-WebRequest 會觸發 WPAD 自動偵測，可能卡上幾十秒。
$already = $false
try {
    $probe = New-Object Net.Sockets.TcpClient
    $iar = $probe.BeginConnect('127.0.0.1', $Port, $null, $null)
    if ($iar.AsyncWaitHandle.WaitOne(300)) { $probe.EndConnect($iar); $already = $true }
    $probe.Close()
} catch { }
if ($already) {
    Write-Host ''
    Write-Host "  橋接已經在 $prefix 運作中，直接開啟頁面。" -ForegroundColor Yellow
    if (-not $NoNewDwg) { Write-DwgResult -Result (Open-NewDrawing) }
    if (-not $NoBrowser) { Start-Process $prefix }
    return
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
try { $listener.Start() }
catch {
    Write-Host ''
    Write-Host "無法在 $prefix 啟動服務：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host '改用其他埠號：PumpPiping.bat 時加上 -Port 9300' -ForegroundColor Yellow
    return
}

Write-Host ''
Write-Host '  泵浦配管模型 - AutoCAD 橋接服務已啟動' -ForegroundColor Green
Write-Host ''
Write-Host "    網頁      $prefix"
Write-Host "    資料檔    $DataFile"
Write-Host "    LISP      $LspPath"
if (-not $NoNewDwg) { Write-DwgResult -Result (Open-NewDrawing) }
$st = Get-AcadStatus
if ($st.connected) { Write-Host "    AutoCAD   $($st.message)" -ForegroundColor Green }
else               { Write-Host "    AutoCAD   $($st.message)" -ForegroundColor Yellow }
Write-Host ''
Write-Host '  按 Ctrl+C 或關閉這個視窗即可結束服務。' -ForegroundColor DarkGray
Write-Host ''

if (-not $NoBrowser) { Start-Process $prefix }

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        try {
            $path   = $ctx.Request.Url.AbsolutePath.ToLowerInvariant()
            $method = $ctx.Request.HttpMethod

            if ($method -eq 'GET' -and ($path -eq '/' -or $path -eq '/index.html')) {
                Send-Bytes -Ctx $ctx -Bytes ([IO.File]::ReadAllBytes($HtmlPath)) -ContentType 'text/html; charset=utf-8'
            }
            elseif ($method -eq 'GET' -and $path -match '^/(js|css|vendor)/[a-z0-9_.\-]+\.(js|css)$') {
                # 拆檔後的靜態檔（只開放這三個資料夾、檔名限英數底線點橫線，不可能跳出目錄）
                $file = Join-Path $ScriptDir ($path.TrimStart('/') -replace '/', '\')
                if (Test-Path -LiteralPath $file -PathType Leaf) {
                    $ct = if ($path.EndsWith('.css')) { 'text/css; charset=utf-8' } else { 'text/javascript; charset=utf-8' }
                    Send-Bytes -Ctx $ctx -Bytes ([IO.File]::ReadAllBytes($file)) -ContentType $ct
                } else {
                    Send-Text -Ctx $ctx -Text 'Not Found' -ContentType 'text/plain; charset=utf-8' -Status 404
                }
            }
            elseif ($method -eq 'GET' -and $path -eq '/status') {
                Send-Json -Ctx $ctx -Object (Get-AcadStatus)
            }
            elseif ($method -eq 'POST' -and $path -eq '/draw') {
                # 只接受自己這個頁面送來的 JSON：別的網站即使知道這個埠，也不能叫 AutoCAD 畫東西
                $orig = [string]$ctx.Request.Headers['Origin']
                $ctype = [string]$ctx.Request.ContentType
                $result = $null
                if ($orig -ne $Origin) {
                    $result = @{ ok=$false; message="拒絕：請從 $prefix 開啟的頁面送出（來源：'$orig'）" }
                } elseif (-not $ctype.StartsWith('application/json')) {
                    $result = @{ ok=$false; message='拒絕：資料格式必須是 application/json' }
                } else {
                    $reader = New-Object IO.StreamReader($ctx.Request.InputStream, [Text.Encoding]::UTF8)
                    $body   = $reader.ReadToEnd(); $reader.Close()
                    try   { $result = Invoke-PumpDraw -Plan ($body | ConvertFrom-Json) }
                    catch { $result = @{ ok=$false; message="橋接服務發生錯誤：$($_.Exception.Message)" } }
                }
                $stamp = Get-Date -Format 'HH:mm:ss'
                if ($result.ok) { Write-Host "[$stamp] OK  $($result.message)" -ForegroundColor Green }
                else            { Write-Host "[$stamp] ERR $($result.message)" -ForegroundColor Red }
                Send-Json -Ctx $ctx -Object $result
            }
            else {
                Send-Text -Ctx $ctx -Text 'Not Found' -ContentType 'text/plain; charset=utf-8' -Status 404
            }
        }
        catch {
            try { Send-Text -Ctx $ctx -Text '{"ok":false,"message":"internal error"}' -Status 500 } catch { }
            Write-Host "  ! $($_.Exception.Message)" -ForegroundColor Red
        }
        finally { try { $ctx.Response.Close() } catch { } }
    }
}
finally {
    $listener.Stop(); $listener.Close()
    Write-Host ''
    Write-Host '  服務已停止。' -ForegroundColor DarkGray
}
