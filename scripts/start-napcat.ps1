$ErrorActionPreference = "Stop"

$shell = "D:\Codex\napcat\shell"
$qq = "D:\qq\QQ.exe"
$main = (Join-Path $shell "napcat.mjs").Replace("\", "/")

Set-Content -LiteralPath (Join-Path $shell "loadNapCat.js") `
  -Value "(async () => {await import('file:///$main')})()" `
  -Encoding UTF8

$env:NAPCAT_PATCH_PACKAGE = Join-Path $shell "qqnt.json"
$env:NAPCAT_LOAD_PATH = Join-Path $shell "loadNapCat.js"
$env:NAPCAT_INJECT_PATH = Join-Path $shell "NapCatWinBootHook.dll"
$env:NAPCAT_LAUNCHER_PATH = Join-Path $shell "NapCatWinBootMain.exe"
$env:NAPCAT_MAIN_PATH = Join-Path $shell "napcat.mjs"

$log = Join-Path $shell "napcat.log"
$err = Join-Path $shell "napcat.err.log"

Start-Process `
  -FilePath (Join-Path $shell "NapCatWinBootMain.exe") `
  -ArgumentList @($qq, (Join-Path $shell "NapCatWinBootHook.dll"), "3848862515") `
  -WorkingDirectory $shell `
  -RedirectStandardOutput $log `
  -RedirectStandardError $err `
  -WindowStyle Hidden

Write-Host "NapCat started. Logs:"
Write-Host "  $log"
Write-Host "  $err"
