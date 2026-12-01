<#
.SYNOPSIS
  Prints the peak and RMS level of a 16-bit mono WAV file, per second.

.DESCRIPTION
  A quick check that a recording (record_audio.ps1, motor_sweep.ps1) has sound in it.
  Levels are 0..1 of full scale. Reads the file only.

.PARAMETER Path
  The WAV file.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\wav_level.ps1 -Path logs\recording.wav
#>
param([string]$Path)
if (-not $Path) { throw "Pass the WAV file: -Path <file.wav>" }
if (-not (Test-Path $Path -PathType Leaf)) { throw "WAV file not found: $Path" }

$bytes = [IO.File]::ReadAllBytes((Resolve-Path $Path))
$dataStart = 44  # standard header; find the "data" chunk to be safe
for ($i = 12; $i -lt [Math]::Min($bytes.Length - 8, 4096); $i++) {
  if ($bytes[$i] -eq 0x64 -and $bytes[$i+1] -eq 0x61 -and $bytes[$i+2] -eq 0x74 -and $bytes[$i+3] -eq 0x61) { $dataStart = $i + 8; break }
}
$rate = [BitConverter]::ToInt32($bytes, 24)
$samples = [int](($bytes.Length - $dataStart) / 2)
for ($second = 0; $second * $rate -lt $samples; $second++) {
  $peak = 0; $sum = 0.0; $n = 0
  $end = [Math]::Min(($second + 1) * $rate, $samples)
  for ($i = $second * $rate; $i -lt $end; $i++) {
    $v = [BitConverter]::ToInt16($bytes, $dataStart + 2 * $i) / 32768.0
    $a = [Math]::Abs($v); if ($a -gt $peak) { $peak = $a }
    $sum += $v * $v; $n++
  }
  '{0,3} s  peak {1:N3}  rms {2:N4}' -f $second, $peak, [Math]::Sqrt($sum / [Math]::Max($n, 1))
}
