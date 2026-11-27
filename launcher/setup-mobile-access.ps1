# Prints the exact URLs & private Access Token to connect your Pantheon Android app
# from home Wi-Fi or anywhere via Tailscale, and checks Windows Firewall port 3456.

$ErrorActionPreference = 'SilentlyContinue'
$port = 3456
$appDataDir = Join-Path $env:LOCALAPPDATA "PantheonApp"
$tokenPath = Join-Path $appDataDir "mobile-token.txt"
New-Item -ItemType Directory -Force -Path $appDataDir | Out-Null

if (-not (Test-Path $tokenPath) -or [string]::IsNullOrWhiteSpace((Get-Content $tokenPath -Raw))) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $mobileToken = ([Convert]::ToBase64String($bytes) -replace '\+', '-' -replace '/', '_' -replace '=', '')
  Set-Content -Path $tokenPath -Value $mobileToken -NoNewline -Encoding UTF8
} else {
  $mobileToken = (Get-Content $tokenPath -Raw).Trim()
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor DarkYellow
Write-Host "  Pantheon Mobile Access Setup (Android -> Home Laptop)" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor DarkYellow
Write-Host ""

# Check Tailscale
$tsExe = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $tsExe -and (Test-Path "C:\Program Files\Tailscale\tailscale.exe")) {
  $tsExe = "C:\Program Files\Tailscale\tailscale.exe"
}

if ($tsExe) {
  $tsIp = (& $tsExe ip -4 2>$null | Select-Object -First 1)
  if ($tsIp) {
    Write-Host "  Anywhere (Tailscale VPN) URL:" -ForegroundColor Green
    Write-Host "    http://$($tsIp.Trim()):$port" -ForegroundColor White
  } else {
    Write-Host "  Tailscale is installed, but not signed in yet. Open Tailscale and sign in." -ForegroundColor Yellow
  }
} else {
  Write-Host "  Tailscale not installed yet (needed for office -> home access):" -ForegroundColor Yellow
  Write-Host "    1. Install Tailscale on Windows: https://tailscale.com/download/windows" -ForegroundColor Gray
  Write-Host "    2. Install Tailscale on Android (Play Store) and sign into the same account." -ForegroundColor Gray
  Write-Host "    3. Re-run this script to see your permanent private http://100.x.y.z:$port URL." -ForegroundColor Gray
}

# Check local LAN Wi-Fi IP
$lanIps = Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Select-Object -ExpandProperty IPAddress -Unique

if ($lanIps) {
  Write-Host ""
  Write-Host "  Same Home Wi-Fi URL:" -ForegroundColor Cyan
  foreach ($ip in $lanIps) {
    Write-Host "    http://${ip}:$port" -ForegroundColor White
  }
}

Write-Host ""
Write-Host "  Private Access Token (paste once into Android Settings):" -ForegroundColor Magenta
Write-Host "    $mobileToken" -ForegroundColor White
Write-Host ""

# Check firewall rule
$rule = Get-NetFirewallRule -DisplayName "Pantheon Mobile (TCP 3456)" -ErrorAction SilentlyContinue
if ($rule) {
  Write-Host "  Windows Firewall: Rule 'Pantheon Mobile (TCP 3456)' is active." -ForegroundColor Green
} else {
  Write-Host "  Windows Firewall: Opening TCP 3456 on Private networks requires Admin once." -ForegroundColor Yellow
  Write-Host "  Run this command in an Administrator PowerShell if phone cannot reach laptop:" -ForegroundColor Gray
  Write-Host "    New-NetFirewallRule -DisplayName 'Pantheon Mobile (TCP 3456)' -Direction Inbound -Protocol TCP -LocalPort 3456 -Profile Private -Action Allow" -ForegroundColor White
}
Write-Host ""
