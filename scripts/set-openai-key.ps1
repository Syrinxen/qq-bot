$ErrorActionPreference = "Stop"

$envPath = "D:\Codex\qq-maid-bot\.env"
$key = Read-Host "请输入 OPENAI_API_KEY"

if ([string]::IsNullOrWhiteSpace($key)) {
  throw "OPENAI_API_KEY 不能为空"
}

$content = Get-Content -LiteralPath $envPath -Raw
if ($content -match "(?m)^OPENAI_API_KEY=") {
  $content = $content -replace "(?m)^OPENAI_API_KEY=.*$", "OPENAI_API_KEY=$key"
} else {
  $content = $content.TrimEnd() + "`r`nOPENAI_API_KEY=$key`r`n"
}

Set-Content -LiteralPath $envPath -Value $content -Encoding UTF8
Write-Host "OPENAI_API_KEY 已写入 $envPath"
Write-Host "请重启机器人："
Write-Host "  powershell -NoProfile -ExecutionPolicy Bypass -File D:\Codex\qq-maid-bot\scripts\stop-bot.ps1"
Write-Host "  powershell -NoProfile -ExecutionPolicy Bypass -File D:\Codex\qq-maid-bot\scripts\start-bot.ps1"
