<#
.SYNOPSIS
  Records the PC's default microphone to a WAV file (Windows' own winmm recorder, nothing to
  install), optionally while MIMIC plays a song.

.DESCRIPTION
  With -Song, the song is started on MIMIC right after the recording starts and stopped when it
  ends (POST /api/play and /api/stop with the X-MIMIC header). Everything runs in this one
  process: the winmm recorder did not record when started as a background job.

.PARAMETER Seconds
  Recording length. Default 5.
.PARAMETER Path
  WAV file to write (relative to the current folder). Default logs\recording.wav.
.PARAMETER Song
  Song to play on MIMIC during the recording. Default: none (only record).
.PARAMETER Ip
  The player's address (IP or name). Default: PLAYER_HOST from .env, else <PLAYER_NAME>.local.
  -Player is accepted as another name for it.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\record_audio.ps1 -Seconds 18 -Path logs\sound\x.wav -Song "Fur Elise"
#>
param([int]$Seconds = 5, [string]$Path = "logs\recording.wav", [string]$Song = "",
      [Alias("Player")][string]$Ip = "")
. "$PSScriptRoot\DotEnv.ps1"
$player = Resolve-PlayerHost $Ip

# Through curl.exe (a separate program): an Invoke-WebRequest in this process stopped the winmm
# recording after the first second.
function Send-Command([string]$apiPath) {
  return (Invoke-PlayerPost $player $apiPath -TimeoutSec 10 -CodeOnly)
}

$full = [IO.Path]::GetFullPath((Join-Path (Get-Location) $Path))
New-Item -ItemType Directory -Force (Split-Path $full) | Out-Null
Invoke-Mci "open new type waveaudio alias mimicrec"
try {
  Invoke-Mci "set mimicrec bitspersample 16 channels 1 samplespersec 22050"
  Invoke-Mci "record mimicrec"
  if ($Song) {
    Start-Sleep -Milliseconds 800
    $played = Send-Command ("/api/play?song=" + [uri]::EscapeDataString($Song))
  }
  Start-Sleep -Seconds $Seconds
  Invoke-Mci "stop mimicrec"
  Invoke-Mci "save mimicrec `"$full`""
} finally {
  Invoke-Mci "close mimicrec"
  if ($Song) { Send-Command "/api/stop" | Out-Null }
}
$kb = [math]::Round((Get-Item $full).Length / 1KB)
if ($Song) { Write-Output ("{0}: play {1}, saved {2} ({3} KB)" -f $Song, $played, $full, $kb) }
else { Write-Output ("saved {0} ({1} KB)" -f $full, $kb) }
