<#
.SYNOPSIS
  Converts the built-in songs' MIDI files to .stepper files with the web page's own converter
  (esp8266_player\web\converter.js), so they match what an upload would give.

.DESCRIPTION
  Two sets of songs:
  - songs\demos\*.mid (public domain, in git) -> songs\demos\<name>.stepper
  - every .mid / .midi below songs\private\ (your own songs, git-ignored, sub-folders included)
    -> songs\private\built-in\<name>.stepper. Names are shortened to the player's 23 characters:
    the part before " - " if that is too long, underscores become spaces, the first letter is
    made a capital. Song names listed in songs\private\skip.txt (one per line) are left out.
  Starts a small web server on http://localhost:8124 and opens tools\convert_demos.html in your
  browser. The page converts each file with the Convert card's default settings (all
  instruments except drums, "Spread" motor assignment, the default note range, no transpose,
  speed 100 %) and sends the result back here. Press Ctrl+C when the page says "done".
  Afterwards run tools\build_demos.ps1 to build them into the ESP8266 firmware.

.PARAMETER NoBrowser
  Only start the server; open the page yourself.
.PARAMETER Port
  Local port for the server (default 8124).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\convert_demos.ps1
#>
param([int]$Port = 8124, [switch]$NoBrowser)
. "$PSScriptRoot\DotEnv.ps1"

$demoDir = Join-Path $ProjectRoot "songs\demos"
$privateDir = Join-Path $ProjectRoot "songs\private"
$privateOutDir = Join-Path $privateDir "built-in"
$contentTypes = @{ ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8";
                   ".json" = "application/json"; ".mid" = "audio/midi"; ".midi" = "audio/midi" }

function Send-Response($context, [int]$status, [byte[]]$body, [string]$type = "text/plain; charset=utf-8") {
  $context.Response.StatusCode = $status
  $context.Response.ContentType = $type
  $context.Response.OutputStream.Write($body, 0, $body.Length)
  $context.Response.Close()
}
function Send-Text($context, [int]$status, [string]$text) {
  Send-Response $context $status ([Text.Encoding]::UTF8.GetBytes($text))
}

# A file name as a song name the player accepts (1-23 characters: letters, digits, space - _ ( ) .).
function Get-SongName([string]$baseName) {
  $name = ($baseName -replace '_', ' ' -replace '[^A-Za-z0-9 ().-]', '').Trim()
  if ($name.Length -gt 23 -and $name.Contains(' - ')) { $name = $name.Substring(0, $name.IndexOf(' - ')) }
  if ($name.Length -gt 23) { $name = $name.Substring(0, 23).Trim() }
  if (-not $name) { $name = 'song' }
  return $name.Substring(0, 1).ToUpper() + $name.Substring(1)
}

# Path of a project file as a URL path ("/songs/demos/x.mid").
function Get-UrlPath([string]$fullPath) {
  return '/' + ($fullPath.Substring($ProjectRoot.Length).TrimStart('\') -replace '\\', '/')
}

# Per-song exceptions to the Convert card's defaults: <folder>\options.txt, one line per song,
# "<song name>: <key>=<value> ...", e.g. "My song: doubles=keep voices=5 transpose=-12".
# Keys: doubles=keep|held|all, voices=0|3|4|5, transpose=<semitones>, speed=<percent>.
function Read-SongOptions([string]$folder) {
  $options = @{}
  $file = Join-Path $folder "options.txt"
  if (-not (Test-Path $file)) { return $options }
  foreach ($line in Get-Content $file) {
    if ($line -match '^\s*#' -or $line -notmatch '^\s*(.+?)\s*:\s*(.+)$') { continue }
    $song = $Matches[1]; $values = @{}
    foreach ($pair in ($Matches[2] -split '\s+')) {
      if ($pair -match '^(doubles|voices|transpose|speed)=(.+)$') { $values[$Matches[1]] = $Matches[2] }
      else { Write-Host "options.txt: ignored '$pair' for $song" }
    }
    $options[$song] = $values
  }
  return $options
}

# GET /song-list -> [{ name, url, set: "demos" | "private", options: { doubles, voices, ... } }]
function Send-SongList($context) {
  $list = @()
  $demoOptions = Read-SongOptions $demoDir
  foreach ($file in Get-ChildItem $demoDir -Filter *.mid) {
    $list += @{ name = $file.BaseName; url = Get-UrlPath $file.FullName; set = 'demos'; options = $demoOptions[$file.BaseName] }
  }
  if (Test-Path $privateDir) {
    $privateOptions = Read-SongOptions $privateDir
    # songs\private\skip.txt: song names (one per line) that are not built in
    $skipFile = Join-Path $privateDir "skip.txt"
    $skip = if (Test-Path $skipFile) { @(Get-Content $skipFile | ForEach-Object { $_.Trim() } | Where-Object { $_ }) } else { @() }
    foreach ($file in Get-ChildItem $privateDir -Recurse -File | Where-Object { $_.Extension -match '^\.midi?$' }) {
      $name = Get-SongName $file.BaseName
      if ($skip -contains $name) { Write-Host "skipped $name (songs\private\skip.txt)"; continue }
      $list += @{ name = $name; url = Get-UrlPath $file.FullName; set = 'private'; options = $privateOptions[$name] }
    }
  }
  Send-Response $context 200 ([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $list))) "application/json"
}

# POST /save-stepper?name=<song>&set=demos|private with the .stepper bytes as the body
function Save-Stepper($context) {
  $name = $context.Request.QueryString["name"]
  $set = $context.Request.QueryString["set"]
  if (-not $name -or $name -notmatch '^[A-Za-z0-9 _().-]{1,23}$') { Send-Text $context 400 "bad song name"; return }
  # "lab": trial conversions for listening tests, kept out of the built-in songs
  $dir = if ($set -eq 'private') { $privateOutDir } elseif ($set -eq 'lab') { Join-Path $ProjectRoot "logs\lab" } else { $demoDir }
  New-Item -ItemType Directory -Force $dir | Out-Null
  $memory = New-Object IO.MemoryStream
  $context.Request.InputStream.CopyTo($memory)
  [IO.File]::WriteAllBytes((Join-Path $dir "$name.stepper"), $memory.ToArray())
  Write-Host ("saved {0}\{1}.stepper ({2} bytes)" -f $set, $name, $memory.Length)
  Send-Text $context 200 "saved"
}

# Any other GET: a file from the project folder (the page, converter.js, the MIDI files).
function Send-ProjectFile($context, [string]$path) {
  $file = Join-Path $ProjectRoot ($path.TrimStart('/') -replace '/', '\')
  $resolved = [IO.Path]::GetFullPath($file)
  if (-not $resolved.StartsWith($ProjectRoot) -or -not (Test-Path $resolved -PathType Leaf)) {
    Send-Text $context 404 "not found"; return
  }
  $type = $contentTypes[[IO.Path]::GetExtension($resolved).ToLower()]
  if (-not $type) { $type = "application/octet-stream" }
  Send-Response $context 200 ([IO.File]::ReadAllBytes($resolved)) $type
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
$pageUrl = "http://localhost:$Port/tools/convert_demos.html"
Write-Host "Converting the built-in songs: open $pageUrl  (Ctrl+C to stop when it says done)"
if (-not $NoBrowser) { Start-Process $pageUrl }
try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath)
    try {
      if ($path -eq "/song-list") { Send-SongList $context }
      elseif ($path -eq "/save-stepper" -and $context.Request.HttpMethod -eq "POST") { Save-Stepper $context }
      else { Send-ProjectFile $context $path }
    } catch { Write-Host "error on $path : $_"; try { $context.Response.Abort() } catch { } }
  }
} finally { $listener.Stop() }
