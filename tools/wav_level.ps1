# Peak and RMS level of a 16-bit mono WAV file, per second (to check that a recording has sound).
param([string]$Path)
$b = [IO.File]::ReadAllBytes((Resolve-Path $Path))
$data = 44  # standard header; find the "data" chunk to be safe
for ($i = 12; $i -lt [Math]::Min($b.Length - 8, 4096); $i++) {
  if ($b[$i] -eq 0x64 -and $b[$i+1] -eq 0x61 -and $b[$i+2] -eq 0x74 -and $b[$i+3] -eq 0x61) { $data = $i + 8; break }
}
$rate = [BitConverter]::ToInt32($b, 24)
$samples = [int](($b.Length - $data) / 2)
for ($s = 0; $s * $rate -lt $samples; $s++) {
  $peak = 0; $sum = 0.0; $n = 0
  $end = [Math]::Min(($s + 1) * $rate, $samples)
  for ($i = $s * $rate; $i -lt $end; $i++) {
    $v = [BitConverter]::ToInt16($b, $data + 2 * $i) / 32768.0
    $a = [Math]::Abs($v); if ($a -gt $peak) { $peak = $a }
    $sum += $v * $v; $n++
  }
  '{0,3} s  peak {1:N3}  rms {2:N4}' -f $s, $peak, [Math]::Sqrt($sum / [Math]::Max($n, 1))
}
