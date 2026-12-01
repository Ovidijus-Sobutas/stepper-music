<#
.SYNOPSIS
  Measures which notes make each motor rattle on your guitar, and suggests MOTOR_AVOID for .env.

.DESCRIPTION
  Each motor plays every note of a range on its own (MIMIC's note tester, POST /api/test) while
  the PC's microphone records (Windows' own recorder, nothing to install). Per note it compares
  the sound at the note's pitch and its overtones with everything else: a motor that runs
  unevenly also makes sound at 1/2, 1/4 or 1.5x the pitch, which shakes the guitar body. A note
  is "rough" when less than 45 % of its sound is the note itself and the rest is loud.

  Put the microphone near the guitar, keep the room quiet, and stop the music first. The motors
  play: about 1.5 s per note and motor (default range 36-90 on 5 motors: ~7 minutes).
  The result is a suggestion: listen with the note tester (Advanced -> Motor test) before you
  put it in .env (MOTOR_AVOID, the defaults of a fresh player) or on the page (Notes each motor
  avoids). Recordings and a CSV land in logs\sweep-<date>\.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\motor_sweep.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\motor_sweep.ps1 -Motors 1,2 -From 55 -To 70
#>
param([int[]]$Motors = @(0, 1, 2, 3, 4), [int]$From = 36, [int]$To = 90, [int]$NoteMs = 700,
      [int]$StepMs = 1500, [string]$Ip = "")
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\DotEnv.ps1"
$player = if ($Ip) { $Ip } else { Get-PlayerHost (Read-DotEnv) }
$motorNames = 'X', 'Y', 'Z', 'E0', 'E1'
$outDir = Join-Path $ProjectRoot ("logs\sweep-" + (Get-Date -Format "yyyy-MM-dd-HHmm"))
New-Item -ItemType Directory -Force $outDir | Out-Null

Add-Type -Namespace Win32 -Name Mci -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("winmm.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int mciSendString(string command, System.Text.StringBuilder result, int length, System.IntPtr callback);
'@
Add-Type -TypeDefinition @'
using System;
public static class SweepSpectrum {
  // Power spectrum of x[start..start+n) (n a power of two), Hann window.
  public static double[] Power(short[] x, int start, int n) {
    double[] re = new double[n], im = new double[n];
    for (int i = 0; i < n; i++) { double w = 0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (n - 1)); re[i] = (start + i < x.Length ? x[start + i] : 0) * w; }
    for (int i = 1, j = 0; i < n; i++) { int bit = n >> 1; for (; (j & bit) != 0; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { double t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (int len = 2; len <= n; len <<= 1) {
      double a = -2 * Math.PI / len, wr = Math.Cos(a), wi = Math.Sin(a);
      for (int i = 0; i < n; i += len) { double cr = 1, ci = 0;
        for (int k = 0; k < len / 2; k++) { int p = i + k, q = p + len / 2;
          double tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
          re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
          double nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } } }
    double[] pw = new double[n / 2];
    for (int i = 0; i < n / 2; i++) pw[i] = re[i] * re[i] + im[i] * im[i];
    return pw;
  }
}
'@
function Mci([string]$command) {
  $result = New-Object Text.StringBuilder 256
  $code = [Win32.Mci]::mciSendString($command, $result, 256, [IntPtr]::Zero)
  if ($code -ne 0) { throw "MCI error $code on: $command" }
}

# Records one motor's sweep; returns @{ note = sent ms } for the notes MIMIC accepted.
function Record-Sweep([int]$motor, [string]$wav) {
  $sent = @{}
  Mci "open new type waveaudio alias sweeprec"
  try {
    Mci "set sweeprec bitspersample 16 channels 1 samplespersec 22050"
    Mci "record sweeprec"
    $clock = [Diagnostics.Stopwatch]::StartNew()
    Start-Sleep -Milliseconds 1000  # the first second stays quiet: the room's own noise
    for ($n = $From; $n -le $To; $n++) {
      $at = $clock.ElapsedMilliseconds
      # curl.exe (a separate program): a web request in this process stopped the recording
      $code = & curl.exe -s -o NUL -m 4 -X POST -H "X-MIMIC: 1" -w "%{http_code}" "http://$player/api/test?motor=$motor&note=$n&ms=$NoteMs"
      if ($code -eq "200") { $sent[$n] = $at }
      $wait = $StepMs - ($clock.ElapsedMilliseconds - $at)
      if ($wait -gt 0) { Start-Sleep -Milliseconds $wait }
    }
    Start-Sleep -Milliseconds 800
    Mci "stop sweeprec"
    Mci "save sweeprec `"$wav`""
  } finally { Mci "close sweeprec" }
  return $sent
}

# Per note: level, share of the sound at the pitch and its overtones, loudness of the rest.
function Measure-Sweep([string]$wav, $sent) {
  $bytes = [IO.File]::ReadAllBytes($wav)
  $pos = 12; $rate = 22050
  while ($pos -lt $bytes.Length - 8) {
    $id = [Text.Encoding]::ASCII.GetString($bytes, $pos, 4); $size = [BitConverter]::ToInt32($bytes, $pos + 4)
    if ($id -eq 'fmt ') { $rate = [BitConverter]::ToInt32($bytes, $pos + 12) }
    if ($id -eq 'data') { $dataStart = $pos + 8; $dataLen = $size; break }
    $pos += 8 + $size
  }
  $samples = [Array]::CreateInstance([int16], [int]($dataLen / 2))
  [Buffer]::BlockCopy($bytes, $dataStart, $samples, 0, $dataLen)
  $n = 8192; $binHz = $rate / $n
  $quiet = [SweepSpectrum]::Power($samples, 0, $n)
  foreach ($note in ($sent.Keys | Sort-Object)) {
    $f0 = 440 * [math]::Pow(2, ($note - 69) / 12)
    $p = [SweepSpectrum]::Power($samples, [int](($sent[$note] + 250) * $rate / 1000), $n)
    $total = 0.0; $harm = 0.0; $other = 0.0
    for ($i = 2; $i -lt $p.Length -and $i * $binHz -le 5000; $i++) {
      $f = $i * $binHz
      $v = [math]::Max([double]0, $p[$i] - $quiet[$i])
      $total += $v
      $k = [math]::Round($f / $f0)
      if ($k -ge 1 -and [math]::Abs($f - $k * $f0) -le [math]::Max(3 * $binHz, 0.03 * $f0)) { $harm += $v }
      elseif ($f -ge 60) { $other += $v }
    }
    [pscustomobject]@{ note = $note; levelDb = 10 * [math]::Log10($total + 1)
                       notePercent = 100 * $harm / ($total + 1); otherDb = 10 * [math]::Log10($other + 1) }
  }
}

# 41,44,45,46 -> "41,44-46"
function Format-Notes([int[]]$notes) {
  $parts = @(); $i = 0
  while ($i -lt $notes.Count) {
    $j = $i; while ($j + 1 -lt $notes.Count -and $notes[$j + 1] -eq $notes[$j] + 1) { $j++ }
    $parts += if ($j -gt $i) { "$($notes[$i])-$($notes[$j])" } else { "$($notes[$i])" }
    $i = $j + 1
  }
  return $parts -join ','
}

if ($StepMs -lt $NoteMs + 600) { throw "-StepMs must be at least -NoteMs + 600 (MIMIC waits 400 ms between test notes)" }
$status = curl.exe -s -m 10 "http://$player/status"
if (-not $status) { throw "No answer from $player (set PLAYER_HOST in .env or use -Ip)" }
if ($status -match '"mode":"song"') { throw "Stop the music first." }

$csv = @(); $avoid = @()
foreach ($motor in $Motors) {
  $name = $motorNames[$motor]
  Write-Host "motor $name : notes $From-$To ..."
  $wav = Join-Path $outDir "motor-$name.wav"
  $sent = Record-Sweep $motor $wav
  $rows = Measure-Sweep $wav $sent
  # Nearly silent windows are left out: usually a request that came too late.
  $rough = @($rows | Where-Object { $_.levelDb -ge 112 -and $_.notePercent -lt 45 -and $_.otherDb -ge 115 } | ForEach-Object { [int]$_.note })
  $rows | ForEach-Object { $csv += "{0},{1},{2:N1},{3:N0},{4:N1}" -f $name, $_.note, $_.levelDb, $_.notePercent, $_.otherDb }
  $missing = ($To - $From + 1) - $sent.Count
  Write-Host ("  rough: {0}{1}" -f $(if ($rough) { Format-Notes $rough } else { "none" }), $(if ($missing) { "  ($missing notes got no answer: run again for those)" } else { "" }))
  if ($rough) { $avoid += "$name=" + (Format-Notes $rough) }
}
Set-Content (Join-Path $outDir "sweep.csv") (@("motor,note,level_db,note_percent,other_db") + $csv)
Write-Host ""
Write-Host "Suggested line for .env (check it with the note tester first):"
Write-Host ("MOTOR_AVOID=" + ($avoid -join ';'))
Write-Host "Recordings and sweep.csv: $outDir"
