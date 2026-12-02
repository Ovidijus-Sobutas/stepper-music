<#
.SYNOPSIS
  Sends commands to the ESP8266 test console (over USB, or over Wi-Fi) and prints what both
  boards logged.

.DESCRIPTION
  Opens the boards' USB serial ports, waits for them to settle, then runs each step in turn:
  the command is typed into the ESP's console (115200 baud) and both boards' output is collected
  until the step's time is up or the ESP prints a line matching the step's stop pattern.
  Type "help" in the console (as a step) to list the ESP's commands.
  If the ESP's port does not open, the console and log are used over Wi-Fi instead
  (POST /api/console, GET /api/log); -EspPort wifi does that on purpose.

  Close tools\monitor.ps1 and any Arduino IDE serial monitor first: a COM port can be open in
  only one program at a time. Opening the GT2560's port may reset it (stops a playing song):
  -GtPort none leaves the GT2560 alone (no GT2560 log then).

.PARAMETER Steps
  One or more steps, each "command|seconds[|stop-regex]":
    command     a line for the ESP console, e.g. "play Fur Elise", "test all", "stat"
    seconds     how long to collect output at most
    stop-regex  optional; stop waiting as soon as the ESP's output matches it
                (the rest after the second "|" is the regex, so it may itself contain "|")

.PARAMETER GtPort
  COM port of the GT2560 (FTDI USB-serial). Default COM5. "none" = don't open it.

.PARAMETER EspPort
  COM port of the NodeMCU (CP2102 USB-serial). Default COM6. "wifi" = use Wi-Fi.

.PARAMETER Ip
  The player's address for Wi-Fi. Default: PLAYER_HOST from .env, else <PLAYER_NAME>.local.

.PARAMETER ResetEsp
  Restart the ESP first (USB: pulses RTS, which pulls the ESP's EN pin low; Wi-Fi:
  /api/restart), so its startup report is captured too.

.EXAMPLE
  .\tools\console.ps1 -Steps "test all|8|motor test done", "play Ode to Joy|45|finished|stopped"
.EXAMPLE
  .\tools\console.ps1 -EspPort wifi -GtPort none -Steps "stat|2", "wifi|2"
#>
param(
  [string[]]$Steps,
  [string]$GtPort = "COM5",
  [string]$EspPort = "COM6",
  [string]$Ip = "",
  [switch]$ResetEsp
)
. "$PSScriptRoot\DotEnv.ps1"

# Check the steps before opening the ports (opening the GT2560's port may reset it).
foreach ($step in $Steps) {
  $parts = $step -split '\|', 3
  if ($parts.Count -lt 2 -or $parts[1].Trim() -notmatch '^\d*\.?\d+$') {
    throw "Step '$step' is not ""command|seconds[|stop-regex]""."
  }
}

# DTR/RTS are kept low so opening the ports does not hold either board in reset.
$gtSerial = if ($GtPort -and $GtPort -ne "none") { Open-SerialPort $GtPort } else { $null }
try { $espSerial = Open-EspConsole $EspPort $Ip } catch { if ($gtSerial) { $gtSerial.Close() }; throw }
Write-Output "ESP8266 console over $($espSerial.Mode)"

# Everything received so far from each board; each step prints only its own part.
$script:gtLog = ""; $script:espLog = ""

function Read-BothBoards {
  if ($gtSerial) { $script:gtLog += $gtSerial.ReadExisting() }
  $script:espLog += $espSerial.ReadExisting()
}

# Runs one console command and collects output for up to $seconds, or until $stopPattern matches.
function Invoke-Step([string]$command, [double]$seconds, [string]$stopPattern) {
  $gtStart = $script:gtLog.Length; $espStart = $script:espLog.Length
  $espSerial.Write("$command`n")
  $timer = [Diagnostics.Stopwatch]::StartNew()
  while ($timer.Elapsed.TotalSeconds -lt $seconds) {
    Read-BothBoards
    if ($stopPattern -and $script:espLog.Substring($espStart) -match $stopPattern) {
      Start-Sleep -Milliseconds 500; Read-BothBoards   # pick up the lines that follow the match
      break
    }
    Start-Sleep -Milliseconds 50
  }
  Write-Output "`n########## $command  ($([math]::Round($timer.Elapsed.TotalSeconds,1)) s) ##########"
  Write-Output "--- ESP ---"; Write-Output $script:espLog.Substring($espStart).Trim()
  Write-Output "--- GT2560 ---"; Write-Output $script:gtLog.Substring($gtStart).Trim()
}

try {
  if ($ResetEsp) { $espSerial.Restart() }
  Start-Sleep -Seconds 3   # opening the GT2560's port may reset it; let both boards settle
  Read-BothBoards
  Write-Output "--- startup: ESP ---"; Write-Output $script:espLog.Trim()
  Write-Output "--- startup: GT2560 ---"; Write-Output $script:gtLog.Trim()

  foreach ($step in $Steps) {
    $parts = $step -split '\|', 3
    $stopPattern = if ($parts.Count -gt 2) { $parts[2] } else { "" }
    Invoke-Step $parts[0] ([double]$parts[1]) $stopPattern
  }
} finally {
  if ($gtSerial) { $gtSerial.Close() }; $espSerial.Close()   # also on Ctrl+C, so the ports are free again
}
