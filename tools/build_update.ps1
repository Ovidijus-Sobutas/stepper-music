<#
.SYNOPSIS
  Builds the ESP firmware update file (.bin) for Settings -> Firmware update on the web page.

.DESCRIPTION
  Runs prepare_firmware.ps1 (LocalConfig.h from .env + the web page), compiles the ESP firmware
  and copies the result to build\mimic-esp-<version>.bin (the version is FW_VERSION in
  esp8266_player\src\config.h). Upload that file on MIMIC's page: Settings -> Firmware update.
  It updates the Wi-Fi board and the web page; the GT2560 is still updated over USB.
  Nothing is sent to the player: this script only builds the file.

.PARAMETER ArduinoCli
  Path of arduino-cli.exe. Default: arduino-cli on the PATH, else the copy inside the Arduino IDE
  (C:\Program Files\Arduino IDE\...).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\build_update.ps1
#>
param(
  [string]$ArduinoCli = ''
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\DotEnv.ps1"

if (-not $ArduinoCli) {
  $onPath = Get-Command arduino-cli -ErrorAction SilentlyContinue
  $ArduinoCli = if ($onPath) { $onPath.Source } else {
    'C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe' }
}
if (-not (Test-Path $ArduinoCli)) { throw "arduino-cli not found at '$ArduinoCli'; pass -ArduinoCli <path>." }

& powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'prepare_firmware.ps1')
if ($LASTEXITCODE) { throw 'prepare_firmware.ps1 failed (see its message above).' }

$config = Get-Content (Join-Path $ProjectRoot 'esp8266_player\src\config.h') -Raw
if ($config -notmatch '#define FW_VERSION "([^"]+)"') { throw 'FW_VERSION not found in esp8266_player\src\config.h.' }
$version = $Matches[1]

$outDir = Join-Path $ProjectRoot 'build\esp8266_player'
& $ArduinoCli compile --fqbn esp8266:esp8266:nodemcu --output-dir $outDir (Join-Path $ProjectRoot 'esp8266_player')
if ($LASTEXITCODE) { throw 'Compiling the ESP firmware failed (see the compiler output above).' }

$bin = Join-Path $ProjectRoot "build\mimic-esp-$version.bin"
Copy-Item (Join-Path $outDir 'esp8266_player.ino.bin') $bin -Force
$kb = [math]::Round((Get-Item $bin).Length / 1KB)
Write-Output ""
Write-Output "Update file: $bin ($kb KB, version $version)"
Write-Output "Install it on MIMIC's page: Settings -> Firmware update."
