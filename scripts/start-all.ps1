$ErrorActionPreference = "Stop"

$project = Resolve-Path (Join-Path $PSScriptRoot "..")
$powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"

& $powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $project "scripts\start-napcat.ps1")
Start-Sleep -Seconds 8
& $powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $project "scripts\start-bot.ps1")

Write-Host "All services requested. Check $(Join-Path $project 'bot.log') for bot status."
