<#
.SYNOPSIS
  Tiny local web server for trying the player page and the tool pages in a browser.

.DESCRIPTION
  Serves (no installs needed, nothing is sent to the player):
    /         -> this project folder; the page's own files (/app.js, ...) from esp8266_player\web
    /ref/     -> REFERENCE_SONG_DIR from .env (MIDI files + .stepper files made by the Python converter)
    /ref-list -> JSON list of the songs there that have both a .mid and a .stepper (converter_test.html)
  Stop it with Ctrl+C.

.PARAMETER Port
  Local port. Default 8123.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\serve.ps1
  then open http://localhost:8123/tools/converter_test.html
#>
param([int]$Port = 8123)
. "$PSScriptRoot\DotEnv.ps1"

$roots = @{ "/ref/" = (Get-ReferenceSongDir (Read-DotEnv)); "/" = $ProjectRoot }
$types = @{ ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8"; ".css" = "text/css";
            ".json" = "application/json"; ".mid" = "audio/midi"; ".stepper" = "application/octet-stream"; ".mp4" = "video/mp4" }
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Serving http://localhost:$Port/  (Ctrl+C to stop)"
try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
    $prefix = if ($path.StartsWith("/ref/")) { "/ref/" } else { "/" }
    $rel = $path.Substring($prefix.Length) -replace '/', '\'
    $file = Join-Path $roots[$prefix] $rel
    # Files of the player page asked for at the top level (/app.js, /style.css, ...) come from the web folder.
    $webFile = Join-Path $roots["/"] ("esp8266_player\web\" + $rel)
    if ($prefix -eq "/" -and -not (Test-Path $file -PathType Leaf) -and (Test-Path $webFile -PathType Leaf)) { $file = $webFile }
    $full = [IO.Path]::GetFullPath($file)
    $res = $ctx.Response
    # Allow the player's own page (another address) to fetch test files from here.
    $res.Headers.Add("Access-Control-Allow-Origin", "*")
    $res.Headers.Add("Access-Control-Allow-Private-Network", "true")
    if ($ctx.Request.HttpMethod -eq "OPTIONS") { $res.StatusCode = 204; $res.Close(); continue }
    if ($path -eq "/ref-list") {
      $names = @(Get-ChildItem $roots["/ref/"] -Filter *.mid | Where-Object { Test-Path ([IO.Path]::ChangeExtension($_.FullName, ".stepper")) } |
                 ForEach-Object { $_.BaseName })
      $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $names -Compress))
      $res.ContentType = "application/json"
      try { $res.OutputStream.Write($bytes, 0, $bytes.Length); $res.Close() } catch { try { $res.Abort() } catch { } }
      continue
    }
    # A browser that leaves the page while a file is still being sent closes the connection:
    # skip that request instead of stopping the server.
    try {
      if ($full.StartsWith($roots[$prefix]) -and (Test-Path $full -PathType Leaf)) {
        $bytes = [IO.File]::ReadAllBytes($full)
        $ext = [IO.Path]::GetExtension($full).ToLower()
        $res.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { "application/octet-stream" }
        $res.Headers.Add("Cache-Control", "no-store")
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        $res.StatusCode = 404
      }
      $res.Close()
    } catch {
      Write-Host "request for $path aborted by the browser"
      try { $res.Abort() } catch { }
    }
  }
} finally { $listener.Stop() }
