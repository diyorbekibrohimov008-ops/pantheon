$ErrorActionPreference = 'SilentlyContinue'

$port = 3456
$url = "http://localhost:$port"
$defaultOllamaModel = "qwen3:8b"
$modelOverridePath = Join-Path (Join-Path $env:LOCALAPPDATA "PantheonApp") "default-model.txt"
if (Test-Path $modelOverridePath) {
  $customModel = (Get-Content $modelOverridePath -Raw).Trim()
  if ($customModel) { $defaultOllamaModel = $customModel }
}
$repoRoot = Split-Path -Parent $PSScriptRoot
$webDir = Join-Path $repoRoot "web"
$appDataDir = Join-Path $env:LOCALAPPDATA "PantheonApp"
$profileDir = Join-Path $appDataDir "Profile"
$tokenPath = Join-Path $appDataDir "mobile-token.txt"
New-Item -ItemType Directory -Force -Path $appDataDir | Out-Null

# Ensure a stable private Bearer token exists for remote Android access (loopback desktop remains password-free)
if (-not (Test-Path $tokenPath) -or [string]::IsNullOrWhiteSpace((Get-Content $tokenPath -Raw))) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $mobileToken = ([Convert]::ToBase64String($bytes) -replace '\+', '-' -replace '/', '_' -replace '=', '')
  Set-Content -Path $tokenPath -Value $mobileToken -NoNewline -Encoding UTF8
} else {
  $mobileToken = (Get-Content $tokenPath -Raw).Trim()
}

function Test-TcpPort([int]$p) {
  $c = $null
  try {
    $c = New-Object System.Net.Sockets.TcpClient
    $ar = $c.BeginConnect("127.0.0.1", $p, $null, $null)
    if ($ar.AsyncWaitHandle.WaitOne(40, $false)) {
      $c.EndConnect($ar)
      return $true
    }
    return $false
  } catch {
    return $false
  } finally {
    if ($c) { try { $c.Close() } catch {} }
  }
}

function Test-OllamaReady { return Test-TcpPort 11434 }
function Test-ServerReady { return Test-TcpPort $port }

# 1. Start local Ollama silently with strictly 1 model in VRAM & 8K KV-cache cap (locked to 127.0.0.1)
$ollamaExe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
if (-not $ollamaExe) {
  $cand = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
  if (Test-Path $cand) { $ollamaExe = $cand }
}
if ($ollamaExe -and -not (Test-OllamaReady)) {
  $opsi = New-Object System.Diagnostics.ProcessStartInfo
  $opsi.FileName = $ollamaExe
  $opsi.Arguments = "serve"
  $opsi.UseShellExecute = $false
  $opsi.CreateNoWindow = $true
  $opsi.Environment["OLLAMA_HOST"] = "127.0.0.1:11434"
  $opsi.Environment["OLLAMA_MAX_LOADED_MODELS"] = "1"
  $opsi.Environment["OLLAMA_CONTEXT_LENGTH"] = "8192"
  $opsi.Environment["OLLAMA_FLASH_ATTENTION"] = "1"
  $opsi.Environment["OLLAMA_KV_CACHE_TYPE"] = "q8_0"
  $opsi.Environment["OLLAMA_ORIGINS"] = "*"
  [System.Diagnostics.Process]::Start($opsi) | Out-Null

  for ($i = 0; $i -lt 24; $i++) {
    Start-Sleep -Milliseconds 250
    if (Test-OllamaReady) { break }
  }
}

# Pre-warm default Qwen 3.5 9B into VRAM asynchronously while the window opens
if (Test-OllamaReady) {
  $warmCmd = "try { Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/generate' -Method Post -ContentType 'application/json' -Body '{`"model`":`"$defaultOllamaModel`",`"keep_alive`":`"15m`"}' -TimeoutSec 60 | Out-Null } catch {}"
  $wpsi = New-Object System.Diagnostics.ProcessStartInfo
  $wpsi.FileName = "powershell.exe"
  $wpsi.Arguments = "-NoProfile -WindowStyle Hidden -Command `"$warmCmd`""
  $wpsi.UseShellExecute = $false
  $wpsi.CreateNoWindow = $true
  [System.Diagnostics.Process]::Start($wpsi) | Out-Null
}

# 2. Start Pantheon server bound to 0.0.0.0:3456 (password-free on localhost; Bearer-token-protected remotely)
if (-not (Test-ServerReady)) {
  $nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $nodeExe) {
    $candidates = @(
      "$env:ProgramFiles\nodejs\node.exe",
      "$env:LOCALAPPDATA\Programs\nodejs\node.exe"
    )
    $nodeExe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  }

  $nextBin = Join-Path $webDir "node_modules\next\dist\bin\next"
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $nodeExe
  $psi.Arguments = "`"$nextBin`" start -H 0.0.0.0 -p $port"
  $psi.WorkingDirectory = $webDir
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.Environment["NODE_ENV"] = "production"
  $psi.Environment["LIBRARY_SOURCE"] = "local"
  $psi.Environment["NEXT_TELEMETRY_DISABLED"] = "1"
  $psi.Environment["PANTHEON_MOBILE_TOKEN"] = $mobileToken
  $psi.Environment.Remove("APP_PASSWORD")
  [System.Diagnostics.Process]::Start($psi) | Out-Null

  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 250
    if (Test-ServerReady) { break }
  }
}

# 3. Launch Chrome or Edge in standalone Desktop App Mode (frameless native window)
$browserCandidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$browser = $browserCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($browser) {
  $argsList = @(
    "--app=$url",
    "--user-data-dir=`"$profileDir`"",
    "--window-size=1320,860"
  )
  Start-Process -FilePath $browser -WorkingDirectory (Split-Path -Parent $browser) -ArgumentList $argsList
} else {
  Start-Process $url
}
