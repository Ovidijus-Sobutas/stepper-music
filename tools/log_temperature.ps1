<#
.SYNOPSIS
  Logs the player's temperature sensors (GT2560 thermistor inputs) with what is playing.
.DESCRIPTION
  Polls /status every few seconds over Wi-Fi and writes one CSV line per reading to
  logs/temperature-<date>.csv and to the screen: time, minutes since start, mode, song,
  T0/T1/bed temperature in °C (empty = no sensor), Wi-Fi signal. Stop it with Ctrl+C.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\log_temperature.ps1 -Minutes 60
#>
param(
  [string]$Ip = '',
  [int]$Minutes = 60,
  [int]$EverySeconds = 5
)
. "$PSScriptRoot\DotEnv.ps1"
$settings = Read-DotEnv
if (-not $Ip) { $Ip = Get-PlayerHost $settings }

$logDir = Join-Path $PSScriptRoot '..\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$file = Join-Path $logDir ('temperature-' + (Get-Date -Format 'yyyy-MM-dd_HH-mm') + '.csv')
'time,minutes,mode,song,t0,t1,bed,rssi' | Set-Content -Encoding utf8 $file

$start = Get-Date
$end = $start.AddMinutes($Minutes)
while ((Get-Date) -lt $end) {
  $now = Get-Date
  $line = $null
  try {
    $s = Invoke-RestMethod -Uri "http://$Ip/status" -TimeoutSec 8
    $temps = @($s.temps) | ForEach-Object { if ($null -eq $_) { '' } else { $_ } }
    while ($temps.Count -lt 3) { $temps += '' }
    $song = ($s.song -replace '[",]', ' ')
    $line = '{0},{1:N1},{2},"{3}",{4},{5},{6},{7}' -f $now.ToString('HH:mm:ss'),
      ($now - $start).TotalMinutes, $s.mode, $song, $temps[0], $temps[1], $temps[2], $s.rssi
  } catch {
    $line = '{0},{1:N1},no answer,,,,,' -f $now.ToString('HH:mm:ss'), ($now - $start).TotalMinutes
  }
  $line | Add-Content -Encoding utf8 $file
  Write-Output $line
  Start-Sleep -Seconds $EverySeconds
}
Write-Output "saved $file"
