<#
.SYNOPSIS
  Builds the ESP firmware update file (.bin) for Settings -> Firmware update on the web page.
.DESCRIPTION
  Runs prepare_firmware.ps1 (LocalConfig.h from .env + the web page), compiles the ESP firmware
  and copies the result to build\mimic-esp-<version>.bin (the version is FW_VERSION in
  esp8266_player\src\config.h). Upload that file on MIMIC's page: Settings -> Firmware update.
  It updates the Wi-Fi board and the web page; the GT2560 is still updated over USB.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\build_update.ps1
#>
param(
  [string]$ArduinoCli = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

if (-not $ArduinoCli) {
  $onPath = Get-Command arduino-cli -ErrorAction SilentlyContinue
  $ArduinoCli = if ($onPath) { $onPath.Source } else {
    'C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe' }
}
if (-not (Test-Path $ArduinoCli)) { throw "arduino-cli not found; pass -ArduinoCli <path>" }

& powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'prepare_firmware.ps1')
if ($LASTEXITCODE) { throw 'prepare_firmware.ps1 failed' }

$config = Get-Content (Join-Path $root 'esp8266_player\src\config.h') -Raw
if ($config -notmatch '#define FW_VERSION "([^"]+)"') { throw 'FW_VERSION not found in config.h' }
$version = $Matches[1]

$outDir = Join-Path $root 'build\esp8266_player'
& $ArduinoCli compile --fqbn esp8266:esp8266:nodemcu --output-dir $outDir (Join-Path $root 'esp8266_player')
if ($LASTEXITCODE) { throw 'compile failed' }

$bin = Join-Path $root "build\mimic-esp-$version.bin"
Copy-Item (Join-Path $outDir 'esp8266_player.ino.bin') $bin -Force
$kb = [math]::Round((Get-Item $bin).Length / 1KB)
Write-Output ""
Write-Output "Update file: $bin ($kb KB, version $version)"
Write-Output "Install it on MIMIC's page: Settings -> Firmware update."
