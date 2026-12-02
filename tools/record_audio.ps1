<#
.SYNOPSIS
  Records the PC's default microphone to a WAV file (Windows' own winmm recorder, nothing to
  install), optionally while MIMIC plays one or more songs.

.DESCRIPTION
  With -Song, each song is started on MIMIC right after its recording starts and stopped when it
  ends (POST /api/play and /api/stop with the X-MIMIC header), one song after another.
  Everything runs in this one process: the winmm recorder did not record when started as a
  background job.

.PARAMETER Seconds
  Recording length per song. Default 5.
.PARAMETER Path
  WAV file to write (relative to the current folder) when recording one song or none.
  Default logs\recording.wav.
.PARAMETER Song
  One or more songs to play on MIMIC during the recording. Default: none (only record).
.PARAMETER Tag
  With -Tag, or with more than one song, each song goes to logs\sound\<song>_<tag>.wav (spaces in
  the song name become _) and -Path is ignored. Default tag: the date and time.
.PARAMETER Ip
  The player's address (IP or name). Default: PLAYER_HOST from .env, else <PLAYER_NAME>.local.
  -Player is accepted as another name for it.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\record_audio.ps1 -Seconds 18 -Path logs\sound\x.wav -Song "Fur Elise"
.EXAMPLE
  .\tools\record_audio.ps1 -Seconds 18 -Tag before -Song "Fur Elise", "Ode to Joy"
#>
param([int]$Seconds = 5, [string]$Path = "logs\recording.wav", [string[]]$Song = @(), [string]$Tag = "",
      [Alias("Player")][string]$Ip = "")
. "$PSScriptRoot\DotEnv.ps1"
$player = Resolve-PlayerHost $Ip

# Through curl.exe (a separate program): an Invoke-WebRequest in this process stopped the winmm
# recording after the first second.
function Send-Command([string]$apiPath) {
  return (Invoke-PlayerPost $player $apiPath -TimeoutSec 10 -CodeOnly)
}

# Records $Seconds into $file; plays $songName on MIMIC meanwhile unless it is "".
function Save-Recording([string]$songName, [string]$file) {
  $full = [IO.Path]::GetFullPath((Join-Path (Get-Location) $file))
  New-Item -ItemType Directory -Force (Split-Path $full) | Out-Null
  $played = ""
  Invoke-Mci "open new type waveaudio alias mimicrec"
  try {
    Invoke-Mci "set mimicrec bitspersample 16 channels 1 samplespersec 22050"
    Invoke-Mci "record mimicrec"
    if ($songName) {
      Start-Sleep -Milliseconds 800
      $played = Send-Command ("/api/play?song=" + [uri]::EscapeDataString($songName))
    }
    Start-Sleep -Seconds $Seconds
    Invoke-Mci "stop mimicrec"
    Invoke-Mci "save mimicrec `"$full`""
  } finally {
    Invoke-Mci "close mimicrec"
    if ($songName) { Send-Command "/api/stop" | Out-Null }
  }
  $kb = [math]::Round((Get-Item $full).Length / 1KB)
  if ($songName) { Write-Output ("{0}: play {1}, saved {2} ({3} KB)" -f $songName, $played, $full, $kb) }
  else { Write-Output ("saved {0} ({1} KB)" -f $full, $kb) }
}

if (-not $Song) { Save-Recording "" $Path; return }
$perSongFiles = $Tag -or $Song.Count -gt 1
if (-not $Tag) { $Tag = Get-Date -Format "yyyy-MM-dd_HH-mm" }
foreach ($name in $Song) {
  $file = if ($perSongFiles) { "logs\sound\" + ($name -replace ' ', '_') + "_$Tag.wav" } else { $Path }
  Save-Recording $name $file
  if ($name -ne $Song[-1]) { Start-Sleep -Seconds 2 }   # let the motors stop before the next one
}
