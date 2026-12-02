<#
.SYNOPSIS
  Shared helpers for the scripts in tools\: reads .env and talks to the player and the boards.

.DESCRIPTION
  Not run on its own: the other scripts dot-source it.
    . "$PSScriptRoot\DotEnv.ps1"
    $settings = Read-DotEnv               # hashtable from .env; missing keys are simply absent
    $player = Resolve-PlayerHost $Ip      # -Ip if given, else PLAYER_HOST, else <PLAYER_NAME>.local
    Invoke-PlayerPost $player "/api/stop" # POST with the X-MIMIC header the player requires
    $port = Open-SerialPort $EspPort      # USB serial port without touching DTR/RTS (reset lines)
    $esp = Open-EspConsole $EspPort $Ip   # ESP console + log: USB if the port opens, else Wi-Fi
    $logDir = Get-LogDir                  # <project>\logs, created if missing

.EXAMPLE
  . "$PSScriptRoot\DotEnv.ps1"
#>

$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path

# Both boards' USB debug/console speed (USB_BAUD in the two firmwares' config.h).
$UsbBaud = 115200

# Song and playlist names the player accepts (1-23 characters: letters, digits, space - _ ( ) .).
$SongNamePattern = '^[A-Za-z0-9 _().-]{1,23}$'

# ---------------------------------------------------------------------------------------------
# .env
# ---------------------------------------------------------------------------------------------

# Lines are KEY=value; "#" starts a comment line; empty values count as not set.
function Read-DotEnv([string]$Path = (Join-Path $ProjectRoot ".env")) {
  $settings = @{}
  if (-not (Test-Path $Path)) { return $settings }
  foreach ($line in Get-Content $Path) {
    $line = $line.Trim()
    if (-not $line -or $line.StartsWith("#") -or -not $line.Contains("=")) { continue }
    $key, $value = $line.Split("=", 2)
    $value = $value.Trim().Trim('"')
    if ($value) { $settings[$key.Trim()] = $value }
  }
  return $settings
}

# The player's address from .env: PLAYER_HOST, else <PLAYER_NAME>.local ("mimic.local").
function Get-PlayerHost($settings) {
  if ($settings.PLAYER_HOST) { return $settings.PLAYER_HOST }
  $name = if ($settings.PLAYER_NAME) { $settings.PLAYER_NAME } else { "mimic" }
  return "$name.local"
}

# The address a script should use: its -Ip parameter if given, else the one from .env.
function Resolve-PlayerHost([string]$Ip) {
  if ($Ip) { return $Ip }
  return Get-PlayerHost (Read-DotEnv)
}

function Get-ReferenceSongDir($settings) {
  if ($settings.REFERENCE_SONG_DIR) { return $settings.REFERENCE_SONG_DIR }
  return (Join-Path $ProjectRoot "songs\demos")
}

# <project>\logs (or a folder below it), created if missing.
function Get-LogDir([string]$SubFolder = "") {
  $dir = Join-Path $ProjectRoot "logs"
  if ($SubFolder) { $dir = Join-Path $dir $SubFolder }
  New-Item -ItemType Directory -Force $dir | Out-Null
  return $dir
}

# ---------------------------------------------------------------------------------------------
# The player's HTTP API
# ---------------------------------------------------------------------------------------------

# POSTs to an API path with curl.exe (part of Windows 10/11). Every POST carries the header
# "X-MIMIC: 1": the player refuses commands without it (no requests from other web pages).
# Returns "<body>|<HTTP code>", or with -CodeOnly just the HTTP code ("000" = no answer).
# -FormFile uploads that file as the multipart field "file" (an upload is a POST by itself).
# -TimeoutSec 0 = no time limit.
function Invoke-PlayerPost {
  param([string]$PlayerHost, [string]$Path, [int]$TimeoutSec = 0, [switch]$CodeOnly, [string]$FormFile = "")
  $curlArgs = @("-s", "-H", "X-MIMIC: 1")
  if ($TimeoutSec -gt 0) { $curlArgs += "-m", $TimeoutSec }
  if ($FormFile) { $curlArgs += "-F", "file=@$FormFile" } else { $curlArgs += "-X", "POST" }
  if ($CodeOnly) { $curlArgs += "-o", "NUL", "-w", "%{http_code}" } else { $curlArgs += "-o", "-", "-w", "|%{http_code}" }
  return (& curl.exe @curlArgs "http://$PlayerHost$Path")
}

# ---------------------------------------------------------------------------------------------
# USB serial ports
# ---------------------------------------------------------------------------------------------

# Opens a board's USB port with DTR and RTS low: they are wired to the boards' reset/boot pins.
# (The GT2560's FTDI + bootloader may still reset it once when the port opens.)
# Throws a clear error if the port is missing or held by another program.
function Open-SerialPort([string]$PortName, [int]$BaudRate = $UsbBaud) {
  $serial = New-Object System.IO.Ports.SerialPort $PortName, $BaudRate
  $serial.DtrEnable = $false; $serial.RtsEnable = $false
  try { $serial.Open() }
  catch {
    $reason = if ($_.Exception.InnerException) { $_.Exception.InnerException.Message } else { $_.Exception.Message }
    throw ("Cannot open $PortName ($reason) Check the port in Device Manager, " +
           "and close tools\monitor.ps1 and any Arduino IDE serial monitor.")
  }
  return $serial
}

# The ESP8266's console and log, over USB if its port opens, else over Wi-Fi (GET /api/log,
# POST /api/console): handy when the NodeMCU's USB socket is not reachable or broken.
# Either way the result has the same methods, so a script uses it like a serial port:
#   $esp.Write("stat`n")   one or more console lines
#   $esp.ReadExisting()    the log since the last read
#   $esp.Restart()         restarts the ESP (USB: RTS pulse; Wi-Fi: /api/restart, waits until back)
#   $esp.Close()
#   $esp.Mode              "USB" or "Wi-Fi"
# -PortName "wifi" (or "") skips USB. Over Wi-Fi, reads closer together than 300 ms return "",
# so a fast polling loop does not flood the player.
function Open-EspConsole([string]$PortName, [string]$Ip = "", [int]$BaudRate = $UsbBaud) {
  if ($PortName -and $PortName -ne "wifi") {
    try {
      $serial = Open-SerialPort $PortName $BaudRate
      $serial | Add-Member NoteProperty Mode "USB"
      # On the NodeMCU, RTS drives the ESP's EN (chip enable) pin: a short pulse restarts it.
      $serial | Add-Member ScriptMethod Restart { $this.RtsEnable = $true; Start-Sleep -Milliseconds 100; $this.RtsEnable = $false }
      return $serial
    } catch {
      Write-Host "ESP8266 on USB ($PortName) not available: using Wi-Fi." -ForegroundColor DarkYellow
    }
  }
  $esp = [pscustomobject]@{ Mode = "Wi-Fi"; PlayerHost = (Resolve-PlayerHost $Ip); Next = 0; LastReadMs = 0 }
  $esp | Add-Member ScriptMethod Fetch {
    param([uint32]$from)
    $response = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 "http://$($this.PlayerHost)/api/log?from=$from"
    $this.Next = [uint32]$response.Headers["X-Log-Next"]
    return $response.Content
  }
  $esp | Add-Member ScriptMethod ReadExisting {
    $now = [Environment]::TickCount
    if ($now - $this.LastReadMs -lt 300) { return "" }
    $this.LastReadMs = $now
    try { return $this.Fetch($this.Next) } catch { return "" }   # weak Wi-Fi: try again next time
  }
  $esp | Add-Member ScriptMethod Write {
    param([string]$text)
    foreach ($line in ($text -split "`r?`n" | Where-Object { $_.Trim() })) {
      for ($try = 0; $try -lt 20; $try++) {   # 409 "Busy" until the previous line has run
        $answer = Invoke-PlayerPost $this.PlayerHost ("/api/console?cmd=" + [uri]::EscapeDataString($line)) -TimeoutSec 10
        if ($answer -match '\|200$') { break }
        if ($answer -notmatch 'Busy') { throw "Console command '$line' refused: $answer" }
        Start-Sleep -Milliseconds 100
      }
    }
  }
  $esp | Add-Member ScriptMethod Restart {
    Invoke-PlayerPost $this.PlayerHost "/api/restart" -TimeoutSec 10 | Out-Null
    Start-Sleep -Seconds 3
    for ($try = 0; $try -lt 30; $try++) {
      try { [void]$this.Fetch(0); $this.Next = 0; return } catch { Start-Sleep -Seconds 1 }
    }
    throw "The ESP8266 did not come back on Wi-Fi after the restart."
  }
  $esp | Add-Member ScriptMethod Close { }
  [void]$esp.Fetch(4294967295)   # start at the end of the log, like a freshly opened port
  return $esp
}

# ---------------------------------------------------------------------------------------------
# Microphone (Windows' own winmm recorder, nothing to install)
# ---------------------------------------------------------------------------------------------

# Sends one MCI command string, e.g. "record rec". Throws if winmm reports an error.
function Invoke-Mci([string]$Command) {
  if (-not ("Win32.Mci" -as [type])) {
    Add-Type -Namespace Win32 -Name Mci -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("winmm.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int mciSendString(string command, System.Text.StringBuilder result, int length, System.IntPtr callback);
'@
  }
  $result = New-Object Text.StringBuilder 256
  $code = [Win32.Mci]::mciSendString($Command, $result, 256, [IntPtr]::Zero)
  if ($code -ne 0) { throw "MCI error $code on: $Command" }
}

# A file name as a song name the player accepts (1-23 characters: letters, digits, space - _ ( ) .).
function Get-SongName([string]$baseName) {
  $name = ($baseName -replace '_', ' ' -replace '[^A-Za-z0-9 ().-]', '').Trim()
  if ($name.Length -gt 23 -and $name.Contains(' - ')) { $name = $name.Substring(0, $name.IndexOf(' - ')) }
  if ($name.Length -gt 23) { $name = $name.Substring(0, 23).Trim() }
  if (-not $name) { $name = 'song' }
  return $name.Substring(0, 1).ToUpper() + $name.Substring(1)
}
