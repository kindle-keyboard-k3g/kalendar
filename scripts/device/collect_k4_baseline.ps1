<#
.SYNOPSIS
    Collects read-only hardware/OS baseline facts from kindl4g over SSH and optionally enables
    USBNetwork auto-start at boot.

.DESCRIPTION
    Connects to the SSH alias (default 'kindl4g'), runs a read-only system inventory covering kernel,
    glibc, CPU, RAM, storage, framebuffer, input devices, RTC wakealarm, LIPC targets, battery,
    clock/TZ, and installed debug tools. Writes the full report to
    outputs/collect_k4_baseline/<YYYY-MM-DD_HHMMSS>.log.

.PARAMETER SshHost
    SSH host alias defined in ~/.ssh/config. Defaults to 'kindl4g'.

.PARAMETER EnableAutoBoot
    If set, creates /mnt/us/usbnet/auto so USBNetwork starts automatically on boot.

.EXAMPLE
    pwsh -File scripts/device/collect_k4_baseline.ps1 -EnableAutoBoot
#>
[CmdletBinding()]
param(
    [string]$SshHost = 'kindl4g',
    [switch]$EnableAutoBoot
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$OutDir = Join-Path $RepoRoot 'outputs\collect_k4_baseline'
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$LogPath = Join-Path $OutDir "$Timestamp.log"

$remoteScript = @'
export PATH="$PATH:/mnt/us/usbnet/bin:/mnt/us/usbnet/sbin"
echo "=== UNAME ==="
uname -a
echo "=== PRETTYVERSION ==="
cat /etc/prettyversion.txt
echo "=== VERSION ==="
cat /etc/version.txt
echo "=== LIBC ==="
ls -l /lib/libc-*.so /lib/libc.so.* 2>&1
/lib/libc.so.6 2>&1 | head -n 3
echo "=== CPU ==="
cat /proc/cpuinfo
echo "=== MEMORY ==="
free -m
echo "=== DISK ==="
df -h
echo "=== DATE_TZ ==="
date
ls -l /etc/localtime 2>&1
echo "=== BATTERY_POWER ==="
lipc-get-prop com.lab126.powerd status 2>&1
lipc-get-prop com.lab126.powerd battLevel 2>&1
lipc-get-prop com.lab126.powerd isCharging 2>&1
lipc-get-prop com.lab126.battery level 2>&1
lipc-get-prop com.lab126.wifid enable 2>&1
echo "=== FB0_SYSFS ==="
for f in virtual_size bits_per_pixel stride modes mode name pan; do
    [ -e "/sys/class/graphics/fb0/$f" ] && echo "$f: $(cat /sys/class/graphics/fb0/$f 2>&1)"
done
command -v fbset >/dev/null 2>&1 && fbset -i 2>&1
command -v fbdepth >/dev/null 2>&1 && fbdepth -q 2>&1
echo "=== INPUT_DEVICES ==="
cat /proc/bus/input/devices
echo "=== RTC ==="
ls -la /sys/class/rtc/ 2>&1
ls -la /sys/class/rtc/rtc0/ 2>&1
echo "=== LIPC_PROBES ==="
lipc-probe -l 2>&1
echo "=== TOOLS ==="
for t in fbink fbgrab fbdepth evtest evemu-event gdb gdbserver strace rsync jq tmux curl; do
    echo "$t: $(command -v "$t" 2>/dev/null || echo MISSING)"
done
echo "=== JAILBREAK_FILES ==="
ls -la /etc/uks/pubdevkey01.pem /var/local/java/keystore/developer.keystore /opt/amazon/ebook/lib/json_simple-1.1.jar 2>&1
echo "=== USBNET_AUTO_BEFORE ==="
ls -la /mnt/us/usbnet/auto /mnt/us/usbnet/DISABLED_auto 2>&1
echo "=== JAVA_RUNTIME ==="
ps w | grep -i -e cvm -e java -e framework -e volumd -e sshd | grep -v grep || true
'@ -replace "`r`n", "`n"

# Fail fast on SSH reachability
ssh -o BatchMode=yes -o ConnectTimeout=8 $SshHost "true"
if ($LASTEXITCODE -ne 0) { throw "SSH unreachable: $SshHost" }

$report = $remoteScript | ssh -o BatchMode=yes $SshHost "tr -d '\r' | sh -s"
if ($LASTEXITCODE -ne 0) { throw "Remote baseline script failed with exit code $LASTEXITCODE" }

if ($EnableAutoBoot) {
    $autoOut = ssh -o BatchMode=yes $SshHost "touch /mnt/us/usbnet/auto && ls -la /mnt/us/usbnet/auto && sync"
    $report += "`n=== USBNET_AUTO_ENABLED ===`n$autoOut"
}

$report | Out-File -LiteralPath $LogPath -Encoding utf8
Write-Host ($report -join "`n")
Write-Host "`nOutput log: $LogPath"
