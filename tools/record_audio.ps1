<#
.SYNOPSIS
  Records the PC's default microphone to a WAV file (Windows' own winmm recorder, nothing to
  install), optionally while MIMIC plays a song.
.DESCRIPTION
  With -Song, the song is started on MIMIC right after the recording starts and stopped when it
  ends (POST /api/play and /api/stop with the X-MIMIC header). Everything runs in this one
  process: the winmm recorder did not record when started as a background job.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\record_audio.ps1 -Seconds 18 -Path logs\sound\x.wav -Song "Fur Elise"
#>
param([int]$Seconds = 5, [string]$Path = "logs\recording.wav", [string]$Song = "",
      [string]$Player = "192.168.1.177")
Add-Type -Namespace Win32 -Name Mci -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("winmm.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int mciSendString(string command, System.Text.StringBuilder result, int length, System.IntPtr callback);
'@
function Mci([string]$command) {
  $result = New-Object Text.StringBuilder 256
  $code = [Win32.Mci]::mciSendString($command, $result, 256, [IntPtr]::Zero)
  if ($code -ne 0) { throw "MCI error $code on: $command" }
  return $result.ToString()
}
# Through curl.exe (a separate program): an Invoke-WebRequest in this process stopped the winmm
# recording after the first second.
function Send-Command([string]$apiPath) {
  return (& curl.exe -s -o NUL -m 10 -X POST -H "X-MIMIC: 1" -w "%{http_code}" "http://$Player$apiPath")
}
$full = [IO.Path]::GetFullPath((Join-Path (Get-Location) $Path))
New-Item -ItemType Directory -Force (Split-Path $full) | Out-Null
Mci "open new type waveaudio alias mimicrec" | Out-Null
try {
  Mci "set mimicrec bitspersample 16 channels 1 samplespersec 22050" | Out-Null
  Mci "record mimicrec" | Out-Null
  if ($Song) {
    Start-Sleep -Milliseconds 800
    $played = Send-Command ("/api/play?song=" + [uri]::EscapeDataString($Song))
  }
  Start-Sleep -Seconds $Seconds
  Mci "stop mimicrec" | Out-Null
  Mci "save mimicrec `"$full`"" | Out-Null
} finally {
  Mci "close mimicrec" | Out-Null
  if ($Song) { Send-Command "/api/stop" | Out-Null }
}
$kb = [math]::Round((Get-Item $full).Length / 1KB)
if ($Song) { Write-Output ("{0}: play {1}, saved {2} ({3} KB)" -f $Song, $played, $full, $kb) }
else { Write-Output ("saved {0} ({1} KB)" -f $full, $kb) }
