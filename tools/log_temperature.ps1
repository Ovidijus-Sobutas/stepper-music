<#
.SYNOPSIS
  Logs the player's temperature sensors (GT2560 thermistor inputs) with what is playing.

.DESCRIPTION
  Polls /status every few seconds over Wi-Fi and writes one CSV line per reading to
  logs\temperature-<date>.csv and to the console: time, minutes since start, mode, song,
  T0/T1/bed temperature in degrees C (empty = no sensor), Wi-Fi signal. A poll without an
  answer is logged as "no answer". Stop it with Ctrl+C. Only reads: nothing is played.

.PARAMETER Ip
  The player's address (IP or name). Default: PLAYER_HOST from .env, else <PLAYER_NAME>.local.
.PARAMETER Minutes
  How long to log. Default 60.
.PARAMETER EverySeconds
  Time between readings. Default 5.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\log_temperature.ps1 -Minutes 60
#>
param(
  [string]$Ip = '',
  [int]$Minutes = 60,
  [int]$EverySeconds = 5
)
. "$PSScriptRoot\DotEnv.ps1"
$player = Resolve-PlayerHost $Ip

$file = Join-Path (Get-LogDir) ('temperature-' + (Get-Date -Format 'yyyy-MM-dd_HH-mm') + '.csv')
'time,minutes,mode,song,t0,t1,bed,rssi' | Set-Content -Encoding utf8 $file

$start = Get-Date
$end = $start.AddMinutes($Minutes)
while ((Get-Date) -lt $end) {
  $now = Get-Date
  try {
    $status = Invoke-RestMethod -Uri "http://$player/status" -TimeoutSec 8
    # @(...) keeps it an array even for one value (a string would grow by += and never reach 3).
    $temps = @(@($status.temps) | ForEach-Object { if ($null -eq $_) { '' } else { $_ } })
    while ($temps.Count -lt 3) { $temps += '' }
    $song = ($status.song -replace '[",]', ' ')
    $line = '{0},{1:N1},{2},"{3}",{4},{5},{6},{7}' -f $now.ToString('HH:mm:ss'),
      ($now - $start).TotalMinutes, $status.mode, $song, $temps[0], $temps[1], $temps[2], $status.rssi
  } catch {
    $line = '{0},{1:N1},no answer,,,,,' -f $now.ToString('HH:mm:ss'), ($now - $start).TotalMinutes
  }
  $line | Add-Content -Encoding utf8 $file
  Write-Output $line
  Start-Sleep -Seconds $EverySeconds
}
Write-Output "saved $file"
