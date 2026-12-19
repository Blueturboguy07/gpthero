# GPTHero setup for Windows. Run setup.bat (double-click) instead of this file.
# Installs what is missing (uv, Python 3.12, Node.js, pnpm), the engine and web packages,
# asks for the AI provider and key, and writes engine\.env. Safe to run again.
#   -Provider commandcode|openrouter|openai|gemini|anthropic|ollama   pick without asking
#   -Shortcut / -NoShortcut                                           desktop shortcut without asking
#   -SkipBuild                                                        no production build of the web app
param([string]$Provider = "", [switch]$Shortcut, [switch]$NoShortcut, [switch]$SkipBuild)
$ErrorActionPreference = "Stop"
$env:NEXT_TELEMETRY_DISABLED = "1"
$Root = (Resolve-Path "$PSScriptRoot\..\..").Path
$Engine = Join-Path $Root "engine"
$Web = Join-Path $Root "web"
$Venv = Join-Path $Engine ".venv"
$EnvFile = Join-Path $Engine ".env"

function Step($n, $text) { Write-Host ""; Write-Host "[$n/6] $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "      OK  $text" -ForegroundColor Green }
function Fail($text) { Write-Host ""; Write-Host "SETUP STOPPED: $text" -ForegroundColor Red; exit 1 }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [Environment]::GetEnvironmentVariable("Path", "User") + ";" + $env:Path
    $uvBin = Join-Path $env:USERPROFILE ".local\bin"
    if (Test-Path $uvBin) { $env:Path = "$uvBin;" + $env:Path }
}

Write-Host "=============================================" -ForegroundColor Cyan
Write-Host "  GPTHero setup" -ForegroundColor Cyan
Write-Host "=============================================" -ForegroundColor Cyan

# 1. uv (it also installs Python 3.12 for us, without touching any Python you already have)
Step 1 "Python tools (uv)"
Refresh-Path
if (-not (Have uv)) {
    Write-Host "      Installing uv..."
    powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"
    Refresh-Path
    if (-not (Have uv)) { Fail "uv did not install. Install it from https://docs.astral.sh/uv/ and run setup again." }
}
Ok (uv --version)

# 2. Node.js 22+ and pnpm
Step 2 "Node.js and pnpm"
$nodeOk = $false
if (Have node) { $nodeOk = ([int]((node --version).TrimStart("v").Split(".")[0]) -ge 22) }
if (-not $nodeOk) {
    if (-not (Have winget)) { Fail "Node.js 22 or newer is needed. Install the LTS version from https://nodejs.org and run setup again." }
    Write-Host "      Installing Node.js LTS with winget (Windows may ask for permission)..."
    winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements | Out-Host
    Refresh-Path
    if (-not (Have node)) { Fail "Node.js did not install. Install it from https://nodejs.org and run setup again." }
}
Ok ("node " + (node --version))
if (-not (Have pnpm)) {
    Write-Host "      Installing pnpm..."
    npm install -g pnpm | Out-Host
    Refresh-Path
    if (-not (Have pnpm)) { Fail "pnpm did not install. Run 'npm install -g pnpm' and run setup again." }
}
Ok ("pnpm " + (pnpm --version))

# 3. Engine: Python 3.12 virtual environment with the packages
Step 3 "Engine packages (first time: a few minutes, about 1 GB)"
$py = Join-Path $Venv "Scripts\python.exe"
if (-not (Test-Path $py)) {
    uv venv --python 3.12 $Venv | Out-Host
    if ($LASTEXITCODE -ne 0) { Fail "Could not create the Python environment." }
}
$reqs = @("-r", (Join-Path $Engine "requirements.txt"))
Get-ChildItem (Join-Path $Engine "features") -Filter requirements.txt -Recurse | ForEach-Object { $reqs += @("-r", $_.FullName) }
uv pip install --python $py @reqs | Out-Host
if ($LASTEXITCODE -ne 0) { Fail "Installing the engine packages failed (see the messages above)." }
Ok "engine packages"
# An NVIDIA card makes the AI detector about 10x faster than the CPU: swap in the CUDA build of PyTorch.
if ((Have nvidia-smi) -and -not $env:GPTHERO_CPU_ONLY) {
    $cuda = & $py -c "import torch; print(torch.cuda.is_available())" 2>$null
    if ($cuda -ne "True") {
        Write-Host "      NVIDIA graphics card found: installing the GPU version of PyTorch (about 2.5 GB)..."
        uv pip install --python $py "torch==2.14.1+cu126" --index-url https://download.pytorch.org/whl/cu126 | Out-Host
        $cuda = & $py -c "import torch; print(torch.cuda.is_available())" 2>$null
    }
    if ($cuda -eq "True") { Ok "AI detector runs on the graphics card" }
    else { Write-Host "      The GPU version did not work here; the detector uses the CPU." -ForegroundColor Yellow }
}

# 4. Web app packages and build
Step 4 "Web app (first time: a few minutes)"
Push-Location $Web
try {
    pnpm install | Out-Host
    if ($LASTEXITCODE -ne 0) { Fail "pnpm install failed (see the messages above)." }
    if (-not $SkipBuild) {
        Write-Host "      Building the web app..."
        pnpm run build | Out-Host
        if ($LASTEXITCODE -ne 0) {
            Write-Host "      The build failed. start.bat will use the slower development mode instead." -ForegroundColor Yellow
        }
    }
} finally { Pop-Location }
Ok "web app"

# 5. AI provider for the writing features (the AI detector itself always runs on this computer)
Step 5 "AI provider for the writing features"
$current = @{}
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { $current[$Matches[1]] = $Matches[2].Trim('"', "'") }
    }
}
$providers = @(
    @{ id = "commandcode"; name = "Command Code   (DeepSeek V4.1 Flash Fast, recommended)"; key = "COMMANDCODE_API_KEY"; alt = @("COMMAND_CODE_API_KEY", "CMD_API_KEY"); url = "https://commandcode.ai/settings/keys" },
    @{ id = "openrouter";  name = "OpenRouter     (DeepSeek V4.1 Flash)"; key = "OPENROUTER_API_KEY"; alt = @(); url = "https://openrouter.ai/keys" },
    @{ id = "openai";      name = "OpenAI"; key = "OPENAI_API_KEY"; alt = @(); url = "https://platform.openai.com/api-keys" },
    @{ id = "gemini";      name = "Google Gemini"; key = "GEMINI_API_KEY"; alt = @("GOOGLE_API_KEY"); url = "https://aistudio.google.com/apikey" },
    @{ id = "anthropic";   name = "Anthropic (Claude)"; key = "ANTHROPIC_API_KEY"; alt = @(); url = "https://console.anthropic.com/settings/keys" },
    @{ id = "ollama";      name = "Ollama on this computer (no key, needs Ollama installed)"; key = ""; alt = @(); url = "" }
)
if ($Provider) {
    $pick = [string]([array]::IndexOf(@($providers | ForEach-Object { $_.id }), $Provider.ToLower()) + 1)
    if ($pick -eq "0") { Fail "Unknown provider '$Provider'." }
} else {
    if ($current["LITMUS_LLM_BACKEND"]) { Write-Host "      Current choice: $($current['LITMUS_LLM_BACKEND'])" }
    for ($i = 0; $i -lt $providers.Count; $i++) { Write-Host ("      {0}. {1}" -f ($i + 1), $providers[$i].name) }
    $keep = if ($current["LITMUS_LLM_BACKEND"]) { " or Enter to keep the current one" } else { " (Enter = 1)" }
    $pick = Read-Host "      Pick a number$keep"
}
if ([string]::IsNullOrWhiteSpace($pick) -and $current["LITMUS_LLM_BACKEND"]) {
    Ok "kept $($current['LITMUS_LLM_BACKEND'])"
} else {
    if ([string]::IsNullOrWhiteSpace($pick)) { $pick = "1" }
    $n = 0
    if (-not [int]::TryParse($pick, [ref]$n) -or $n -lt 1 -or $n -gt $providers.Count) { Fail "'$pick' is not one of the numbers." }
    $p = $providers[$n - 1]
    $current["LITMUS_LLM_BACKEND"] = $p.id
    $current.Remove("LITMUS_LLM_MODEL")  # the provider's default model
    # A key that is already a Windows environment variable stays there (the engine reads it); nothing is copied.
    $envVar = $null
    foreach ($v in (@($p.key) + $p.alt)) {
        if ($v -and ([Environment]::GetEnvironmentVariable($v, "User") -or [Environment]::GetEnvironmentVariable($v, "Machine"))) { $envVar = $v; break }
    }
    if ($p.key -and $envVar -and -not $current[$p.key]) {
        Write-Host "      Found your key in the Windows environment variable $envVar. Using it." -ForegroundColor Green
    } elseif ($p.key) {
        $have = $current[$p.key]
        Write-Host "      Get a key at: $($p.url)"
        $prompt = if ($have) { "      Paste your $($p.key) (Enter = keep the saved one)" } else { "      Paste your $($p.key)" }
        $sec = Read-Host $prompt -AsSecureString
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
        if ($plain) { $current[$p.key] = $plain }
        elseif (-not $have) { Write-Host "      No key saved. The writing features will ask for one; run setup again to add it." -ForegroundColor Yellow }
    } else {
        Write-Host "      Install Ollama from https://ollama.com, then run:  ollama pull qwen2.5:7b"
    }
    $lines = @("# GPTHero engine settings. Written by setup.bat; keep this file private (it holds your API key).")
    foreach ($k in ($current.Keys | Sort-Object)) { $lines += "$k=$($current[$k])" }
    [IO.File]::WriteAllLines($EnvFile, $lines, (New-Object Text.UTF8Encoding($false)))
    Ok "saved to engine\.env"
}

# 6. Desktop shortcut
Step 6 "Shortcut"
if ($Shortcut) { $ans = "y" } elseif ($NoShortcut) { $ans = "n" } else { $ans = Read-Host "      Put a 'GPTHero' shortcut on the desktop? (Y/n)" }
if ($ans -notmatch '^[nN]') {
    $ws = New-Object -ComObject WScript.Shell
    $lnk = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath("Desktop")) "GPTHero.lnk"))
    $lnk.TargetPath = Join-Path $Root "start.bat"
    $lnk.WorkingDirectory = $Root
    $lnk.Save()
    Ok "desktop shortcut"
}

Write-Host ""
Write-Host "=============================================" -ForegroundColor Green
Write-Host "  Done. Double-click start.bat to open GPTHero." -ForegroundColor Green
Write-Host "=============================================" -ForegroundColor Green
