# Start GPTHero on Windows: the engine (http://127.0.0.1:8787) and the web app (http://127.0.0.1:3100),
# then open the browser. Run start.bat (double-click) instead of this file. Press Enter here to stop.
#   -Detach   leave both running and return (stop them with stop.bat); no browser
param([switch]$Detach)
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path "$PSScriptRoot\..\..").Path
$Engine = Join-Path $Root "engine"
$Web = Join-Path $Root "web"
$Logs = Join-Path $Engine "logs"
$Py = Join-Path $Engine ".venv\Scripts\python.exe"
$NextBin = Join-Path $Web "node_modules\next\dist\bin\next"
$EnginePort = if ($env:LITMUS_PORT) { $env:LITMUS_PORT } else { "8787" }
$WebPort = if ($env:PORT) { $env:PORT } else { "3100" }
$Url = "http://127.0.0.1:$WebPort"
New-Item -ItemType Directory -Force $Logs | Out-Null

function Fail($text) { Write-Host ""; Write-Host $text -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }
function Listening($port) { [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }
function Answers($url) {
    try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 $url | Out-Null; return $true } catch { return $false }
}

if (-not (Test-Path $Py) -or -not (Test-Path $NextBin)) { Fail "GPTHero is not set up yet. Double-click setup.bat first." }

Write-Host "Starting GPTHero..." -ForegroundColor Cyan
$started = @()

# Engine
if (Answers "http://127.0.0.1:$EnginePort/v1/health") {
    Write-Host "  engine: already running"
} elseif (Listening $EnginePort) {
    Fail "Port $EnginePort is used by another program. Close it, or set LITMUS_PORT to another port."
} else {
    $env:PYTHONUNBUFFERED = "1"; $env:TOKENIZERS_PARALLELISM = "false"; $env:HF_HUB_DISABLE_TELEMETRY = "1"
    $snap = Get-ChildItem (Join-Path $Engine "models\models--ShantanuT01--vanguard-ai-text-detector\snapshots\*\model.safetensors") -ErrorAction SilentlyContinue
    if ($snap) { $env:HF_HUB_OFFLINE = "1" }
    $p = Start-Process -FilePath $Py -WorkingDirectory $Engine -WindowStyle Hidden -PassThru `
        -ArgumentList "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", $EnginePort `
        -RedirectStandardOutput (Join-Path $Logs "engine.out.log") -RedirectStandardError (Join-Path $Logs "engine.log")
    $p.Id | Set-Content (Join-Path $Logs "engine.pid")
    $started += $p
    Write-Host -NoNewline "  engine: starting"
    $ok = $false
    for ($i = 0; $i -lt 90; $i++) {
        if (Answers "http://127.0.0.1:$EnginePort/v1/health") { $ok = $true; break }
        if ($p.HasExited) { break }
        Write-Host -NoNewline "."; Start-Sleep -Seconds 1
    }
    Write-Host ""
    if (-not $ok) {
        Get-Content (Join-Path $Logs "engine.log") -Tail 25 -ErrorAction SilentlyContinue
        Fail "The engine did not start. The full log is in engine\logs\engine.log"
    }
    Write-Host "  engine: up" -ForegroundColor Green
}

# Web app (the built version when setup could build it, else development mode)
if (Answers $Url) {
    Write-Host "  web: already running"
} elseif (Listening $WebPort) {
    Fail "Port $WebPort is used by another program. Close it, or set PORT to another port."
} else {
    $env:LITMUS_ENGINE_URL = "http://127.0.0.1:$EnginePort"
    $env:NEXT_TELEMETRY_DISABLED = "1"
    $mode = if (Test-Path (Join-Path $Web ".next\BUILD_ID")) { "start" } else { "dev" }
    $p = Start-Process -FilePath "node" -WorkingDirectory $Web -WindowStyle Hidden -PassThru `
        -ArgumentList "`"$NextBin`"", $mode, "-p", $WebPort, "-H", "127.0.0.1" `
        -RedirectStandardOutput (Join-Path $Logs "web.log") -RedirectStandardError (Join-Path $Logs "web.err.log")
    $p.Id | Set-Content (Join-Path $Logs "web.pid")
    $started += $p
    Write-Host -NoNewline "  web: starting"
    $ok = $false
    for ($i = 0; $i -lt 120; $i++) {
        if (Answers $Url) { $ok = $true; break }
        if ($p.HasExited) { break }
        Write-Host -NoNewline "."; Start-Sleep -Seconds 1
    }
    Write-Host ""
    if (-not $ok) {
        Get-Content (Join-Path $Logs "web.err.log") -Tail 25 -ErrorAction SilentlyContinue
        Fail "The web app did not start. The logs are in engine\logs\web.log and web.err.log"
    }
    Write-Host "  web: up" -ForegroundColor Green
}

if ($Detach) { Write-Host "GPTHero is running at $Url (stop it with stop.bat)"; exit 0 }
Start-Process $Url
Write-Host ""
Write-Host "GPTHero is running at $Url" -ForegroundColor Green
Write-Host "The first AI scan downloads the detector model (about 1.6 GB) once." -ForegroundColor DarkGray
Write-Host ""
try {
    Read-Host "Press Enter to stop GPTHero"
} finally {
    foreach ($p in $started) { if (-not $p.HasExited) { taskkill /PID $p.Id /T /F 2>$null | Out-Null } }
    Remove-Item (Join-Path $Logs "engine.pid"), (Join-Path $Logs "web.pid") -ErrorAction SilentlyContinue
    Write-Host "Stopped."
}
