<#
.SYNOPSIS
    Install a static ARMv7l BusyBox alongside the stock Kindle 4 BusyBox 1.7.2.
.DESCRIPTION
    Downloads official busybox-armv7l (1.31.0 musl static), installs it at
    /mnt/us/k4/bin/busybox, and creates symlinks in /usr/local/bin only for
    applets that do not already exist in the system PATH. Leaves /bin/busybox
    and all existing system commands completely untouched.
.PARAMETER SshHost
    Target SSH host (IP or alias). Defaults to 192.168.0.24.
.PARAMETER KeyPath
    Path to the Ed25519 SSH private key. Defaults to ~/.ssh/id_ed25519_k4.
.EXAMPLE
    pwsh -File scripts/device/Install-BusyboxExtras.ps1 -SshHost 192.168.0.24
#>
param(
    [string]$SshHost = "192.168.0.24",
    [string]$KeyPath = (Join-Path $HOME ".ssh\id_ed25519_k4"),
    [string]$BusyboxUrl = "https://busybox.net/downloads/binaries/1.31.0-defconfig-multiarch-musl/busybox-armv7l"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$stamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
$outDir = Join-Path $repoRoot "outputs\install-busybox-extras"
$tmpDir = Join-Path $repoRoot "tmp"
New-Item -ItemType Directory -Force -Path $outDir, $tmpDir | Out-Null
$logPath = Join-Path $outDir "$stamp.log"
$localBin = Join-Path $tmpDir "busybox-armv7l"

function Write-Log([string]$Message) {
    $line = "[$(Get-Date -Format 'o')] $Message"
    Add-Content -Path $logPath -Value $line
    Write-Host $line
}

if (-not (Test-Path $localBin)) {
    Write-Log "Downloading $BusyboxUrl -> $localBin"
    Invoke-WebRequest -Uri $BusyboxUrl -OutFile $localBin
} else {
    Write-Log "Using cached $localBin"
}
$size = (Get-Item $localBin).Length
$hash = (Get-FileHash $localBin -Algorithm SHA256).Hash.ToLower()
Write-Log "Binary ready: size=$size sha256=$hash"

Write-Log "Uploading to root@${SshHost}:/mnt/us/k4/bin/busybox"
& scp -i $KeyPath -o BatchMode=yes $localBin "root@${SshHost}:/mnt/us/k4/bin/busybox.new"
if ($LASTEXITCODE -ne 0) { throw "scp failed with exit $LASTEXITCODE" }

$remoteScript = @'
set -e
chmod 0755 /mnt/us/k4/bin/busybox.new
mv -f /mnt/us/k4/bin/busybox.new /mnt/us/k4/bin/busybox
BB="/mnt/us/k4/bin/busybox"
VER="$($BB --help 2>&1 | head -n 1)"
echo "NEW_BUSYBOX=$VER"
mntroot rw
trap 'mntroot ro >/dev/null 2>&1 || true' EXIT
mkdir -p /usr/local/bin
ADDED=0
SKIPPED=0
for app in $($BB --list); do
    if command -v "$app" >/dev/null 2>&1; then
        SKIPPED=$((SKIPPED + 1))
        continue
    fi
    ln -sf "$BB" "/usr/local/bin/$app"
    ADDED=$((ADDED + 1))
    echo "LINKED=$app"
done
if ! grep -q '/usr/local/bin' /etc/profile 2>/dev/null; then
    printf '\nexport PATH="/usr/local/bin:$PATH"\n' >> /etc/profile
    echo "UPDATED_PROFILE=1"
fi
echo "SUMMARY added=$ADDED skipped=$SKIPPED"
echo "TEST_SHA256=$(/usr/local/bin/sha256sum /mnt/us/k4/bin/busybox | awk '{print $1}')"
echo "TEST_STOCK=$(/bin/busybox --help 2>&1 | head -n 1)"
'@

Write-Log "Installing missing applet symlinks into /usr/local/bin on $SshHost"
$remoteOutput = $remoteScript | & ssh -i $KeyPath -o BatchMode=yes "root@$SshHost" "sh -s" 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Log "Remote install failed: $remoteOutput"
    throw "Remote install failed with exit $LASTEXITCODE"
}
$remoteOutput | ForEach-Object { Write-Log "$_" }
Write-Log "Log saved to $logPath"
