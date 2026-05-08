Get-CimInstance Win32_Process |
  Where-Object {
    $_.Name -eq "node.exe" -and $_.CommandLine -like "*src/bot.js*"
  } |
  ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force
    Write-Host "Stopped bot process $($_.ProcessId)"
  }
