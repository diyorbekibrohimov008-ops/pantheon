$ErrorActionPreference = 'Stop'
$launcherDir = $PSScriptRoot
$csc = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
  throw "Could not find C# compiler at $csc"
}

$src = Join-Path $launcherDir "PantheonLauncher.cs"
$ico = Join-Path $launcherDir "pantheon.ico"
$out = Join-Path $launcherDir "Pantheon.exe"

& $csc /nologo /target:winexe /optimize+ "/win32icon:$ico" "/out:$out" $src
if ($LASTEXITCODE -ne 0) {
  throw "csc.exe failed with exit code $LASTEXITCODE"
}

Write-Host "Built instant launcher: $out"
