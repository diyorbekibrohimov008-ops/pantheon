$ErrorActionPreference = 'Stop'
$launcherDir = $PSScriptRoot
$exePath = Join-Path $launcherDir "Pantheon.exe"
$icoPath = Join-Path $launcherDir "pantheon.ico"
$buildScript = Join-Path $launcherDir "build-launcher.ps1"

if (-not (Test-Path $exePath)) {
  & $buildScript
}

$startMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
New-Item -ItemType Directory -Force -Path $startMenuDir | Out-Null
$shortcutPath = Join-Path $startMenuDir "Pantheon.lnk"

$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = $exePath
$sc.Arguments = ""
$sc.WorkingDirectory = $launcherDir
$sc.IconLocation = "$icoPath,0"
$sc.Description = "Pantheon — Private Reading Room"
$sc.Save()

# Register lightweight silent background server autostart at Windows sign-in
# so clicking Pantheon opens instantly and Android remote access works right away.
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
New-ItemProperty -Path $runKey -Name "PantheonServer" -Value "`"$exePath`" --server-only" -PropertyType String -Force | Out-Null

Write-Host "Installed Start Menu shortcut: $shortcutPath -> $exePath"
Write-Host "Enabled silent background server startup at Windows sign-in (HKCU Run: PantheonServer)"
