# Stop the GPTHero engine and web app that start.bat started. Run stop.bat (double-click).
$Logs = Join-Path (Resolve-Path "$PSScriptRoot\..\..").Path "engine\logs"
foreach ($name in "web", "engine") {
    $f = Join-Path $Logs "$name.pid"
    if (Test-Path $f) {
        $id = (Get-Content $f).Trim()
        if (Get-Process -Id $id -ErrorAction SilentlyContinue) { taskkill /PID $id /T /F 2>$null | Out-Null; Write-Host "$name stopped" }
        Remove-Item $f -ErrorAction SilentlyContinue
    } else {
        Write-Host "$name was not running"
    }
}
