<#
.SYNOPSIS
    Capture the live /dev/fb0 screen from kindl4g over SSH and convert to a 600x800 PNG.
.DESCRIPTION
    Idempotent tool for live visual inspection of the Kindle 4 display. Optionally
    restarts k4 via run-k4.sh using /usr/local/bin/setsid, dumps /dev/fb0, inverts
    the K4 8bpp grayscale buffer to standard PNG, and writes metadata to outputs/.
.PARAMETER SshHost
    Target SSH host (IP or alias). Defaults to 192.168.0.24.
.PARAMETER KeyPath
    Path to the Ed25519 SSH private key. Defaults to ~/.ssh/id_ed25519_k4.
.PARAMETER Restart
    Restart k4 via run-k4.sh before capturing.
.PARAMETER WaitSeconds
    Seconds to wait after restart before capturing /dev/fb0. Defaults to 6.
.EXAMPLE
    pwsh -File scripts/device/Capture-K4Live.ps1 -SshHost 192.168.0.24
    pwsh -File scripts/device/Capture-K4Live.ps1 -SshHost 192.168.0.24 -Restart
#>
param(
    [string]$SshHost = "192.168.0.24",
    [string]$KeyPath = (Join-Path $HOME ".ssh\id_ed25519_k4"),
    [switch]$Restart,
    [int]$WaitSeconds = 6
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$stamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
$outDir = Join-Path $repoRoot "outputs\capture-k4-live"
$pwDir = Join-Path $repoRoot ".playwright-mcp"
New-Item -ItemType Directory -Force -Path $outDir, $pwDir | Out-Null

$rawPath = Join-Path $outDir "$stamp.raw"
$pngPath = Join-Path $outDir "$stamp.png"
$latestPng = Join-Path $pwDir "k4_live.png"
$metaPath = Join-Path $outDir "$stamp.json"

if ($Restart) {
    & ssh -i $KeyPath -o BatchMode=yes "root@$SshHost" "killall k4-kindler 2>/dev/null || true; sleep 1; /usr/local/bin/setsid /mnt/us/k4/bin/run-k4.sh </dev/null >/mnt/us/k4/logs/kindler.log 2>&1 &"
    if ($LASTEXITCODE -ne 0) { throw "Remote restart failed with exit $LASTEXITCODE" }
    Start-Sleep -Seconds $WaitSeconds
}

$rawBytes = & ssh -i $KeyPath -o BatchMode=yes "root@$SshHost" "cat /dev/fb0" 2>$null
if ($LASTEXITCODE -ne 0) { throw "Framebuffer capture failed with exit $LASTEXITCODE" }
# Binary-safe capture via cmd redirection
cmd /c "ssh -i `"$KeyPath`" -o BatchMode=yes root@$SshHost `"cat /dev/fb0`" > `"$rawPath`""
if ($LASTEXITCODE -ne 0) { throw "Binary framebuffer capture failed with exit $LASTEXITCODE" }

$pyResult = python -c "
import json, sys
from PIL import Image
raw_path, png_path, latest_png = sys.argv[1], sys.argv[2], sys.argv[3]
raw = open(raw_path, 'rb').read()
frame = raw[:480000]
img = Image.frombytes('L', (600, 800), bytes(255 - b for b in frame))
img.save(png_path)
img.save(latest_png)
print(json.dumps({'bytes': len(raw), 'width': 600, 'height': 800, 'uniqueShades': len(set(frame)), 'png': png_path, 'latest': latest_png}))
" $rawPath $pngPath $latestPng
if ($LASTEXITCODE -ne 0) { throw "PNG conversion failed with exit $LASTEXITCODE" }

Set-Content -Path $metaPath -Value $pyResult
Write-Host $pyResult
Write-Host "Metadata saved to $metaPath"
