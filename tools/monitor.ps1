<#
.SYNOPSIS
  Live serial monitor for both boards at once, with a log file per board.

.DESCRIPTION
  Prints every line from the GT2560 (yellow) and the ESP8266 (cyan) with a timestamp, and appends
  it to logs\gt2560.log and logs\esp8266.log (in the project folder).
  Opening the GT2560's port may reset it (FTDI auto-reset), which stops a playing song.
  A board whose port cannot be opened is skipped with a red message; the other is still shown.

  Stop it with Ctrl+C before uploading firmware or running any tools\test_*.ps1 script: while it
  runs it holds both COM ports, and a port can be open in only one program at a time (the same
  goes for the Arduino IDE serial monitor).

.PARAMETER GtPort
  COM port of the GT2560 (FTDI USB-serial). Default COM5. "none" = don't open it.
.PARAMETER GtBaud
  GT2560 USB baud rate. Default 115200 (USB_BAUD in gt2560_engine/src/config.h).
.PARAMETER EspPort
  COM port of the NodeMCU (CP2102 USB-serial). Default COM6. If it does not open (or with
  -EspPort wifi), the ESP's log is read over Wi-Fi (/api/log, about 3 times a second).
.PARAMETER Ip
  The player's address, for Wi-Fi. Default: PLAYER_HOST from .env, else <PLAYER_NAME>.local.
.PARAMETER EspBaud
  ESP8266 USB baud rate. Default 115200 (USB_BAUD in esp8266_player/src/config.h).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\monitor.ps1
.EXAMPLE
  .\tools\monitor.ps1 -GtPort COM3 -EspPort COM4
#>
param(
  [string]$GtPort = "COM5", [int]$GtBaud = 115200,
  [string]$EspPort = "COM6", [int]$EspBaud = 115200,
  [string]$Ip = ""
)
. "$PSScriptRoot\DotEnv.ps1"

$logDir = Get-LogDir
$gtLogFile = Join-Path $logDir "gt2560.log"
$espLogFile = Join-Path $logDir "esp8266.log"

# Opens a port without asserting DTR/RTS (they are wired to the boards' reset/boot pins).
# Returns $null if the port is missing or busy (e.g. held by the Arduino IDE): that board is skipped.
function Open-PortOrSkip([string]$portName, [int]$baudRate) {
  if (-not $portName -or $portName -eq "none") { return $null }   # -GtPort none: leave that board alone
  try { return Open-SerialPort $portName $baudRate }
  catch { Write-Host $_.Exception.Message -ForegroundColor Red; return $null }
}

# Adds newly received text to the board's line buffer, then prints and logs every complete line.
# $lineBuffer is passed by reference because a partial line must survive until the next call.
function Write-CompleteLines([ref]$lineBuffer, $newText, $tag, $color, $logFile) {
  $lineBuffer.Value += $newText
  while (($newlineAt = $lineBuffer.Value.IndexOf("`n")) -ge 0) {
    $line = $lineBuffer.Value.Substring(0, $newlineAt).TrimEnd("`r")
    $lineBuffer.Value = $lineBuffer.Value.Substring($newlineAt + 1)
    $stamp = (Get-Date).ToString("HH:mm:ss.fff")
    Write-Host "$stamp $tag $line" -ForegroundColor $color
    Add-Content -Path $logFile -Value "$stamp $line"
  }
}

$gtSerial = Open-PortOrSkip $GtPort $GtBaud
$espSerial = try { Open-EspConsole $EspPort $Ip $EspBaud } catch { Write-Host $_.Exception.Message -ForegroundColor Red; $null }
$espWhere = if ($espSerial -and $espSerial.Mode -eq "Wi-Fi") { "Wi-Fi ($($espSerial.PlayerHost))" } else { "$EspPort ($EspBaud)" }
$gtWhere = if ($gtSerial) { "$GtPort ($GtBaud)" } else { "-" }
Write-Host "Monitoring GT2560 on $gtWhere [yellow] and ESP8266 on $espWhere [cyan]. Ctrl+C to stop."
Write-Host "Logs: $gtLogFile , $espLogFile"
$gtPartialLine = ""; $espPartialLine = ""
try {
  while ($true) {
    if ($gtSerial) { Write-CompleteLines ([ref]$gtPartialLine) $gtSerial.ReadExisting() "[GT2560]" Yellow $gtLogFile }
    if ($espSerial) { Write-CompleteLines ([ref]$espPartialLine) $espSerial.ReadExisting() "[ESP]   " Cyan $espLogFile }
    Start-Sleep -Milliseconds 50
  }
} finally {
  # Runs on Ctrl+C too, so the ports are always released for the next upload.
  if ($gtSerial) { $gtSerial.Close() }; if ($espSerial) { $espSerial.Close() }
  Write-Host "Ports released."
}
