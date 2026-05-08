$ErrorActionPreference = "Stop"

$project = Resolve-Path (Join-Path $PSScriptRoot "..")
$log = Join-Path $project "bot.log"
$err = Join-Path $project "bot.err.log"

Start-Process `
  -FilePath "npm.cmd" `
  -ArgumentList @("start") `
  -WorkingDirectory $project `
  -RedirectStandardOutput $log `
  -RedirectStandardError $err `
  -WindowStyle Hidden

Write-Host "Bot started. Logs:"
Write-Host "  $log"
Write-Host "  $err"
