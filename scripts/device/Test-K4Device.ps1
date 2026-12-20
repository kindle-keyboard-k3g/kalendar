<#
.SYNOPSIS
    Runs end-to-end verification of the k4 native client on a real Kindle 4 (kindl4g) over SSH.

.DESCRIPTION
    Performs fail-fast pre-checks (SSH, battery >= 20%, charging, Wi-Fi state, >= 100 MB free,
    and /mnt/us/documents + KOReader snapshot), deploys verified ARM binaries and demo bundle via
    scp with SHA-256 verification, runs the KUAL launcher and k4-kindler, injects real Linux
    input_event key presses (OK=194, Right=106, Menu=139, Home=102), captures /dev/fb0 raw dumps,
    restores cvm and powerd state in try/finally + remote trap, converts raw dumps to 600x800
    16-level grayscale PNGs, verifies zero changes to books/KUAL/KOReader, and writes logs and
    summary.json under outputs/e2e-k4/<YYYY-MM-DD_HHMMSS>/.

.PARAMETER SshHost
    SSH host alias defined in ~/.ssh/config. Defaults to 'kindl4g'.

.PARAMETER Bundle
    Path to the K4P1 bundle to deploy for E2E verification. Defaults to 'server/demo.bundle'.

.PARAMETER Profile
    Target Kindle toolchain profile ('kindle5' for K4B). Defaults to 'kindle5'.

.PARAMETER Azw2Path
    Optional path to the signed k4.azw2 Kindlet package. Defaults to the latest
    outputs/kindlet/*/k4.azw2 (invoking scripts/build/Build-Kindlet.ps1 if none exists).

.PARAMETER Rebuild
    If set, forces re-exporting k4-kindler, rebuilding k4_inject_key, and rebuilding k4.azw2 before deployment.

.EXAMPLE
    pwsh -File scripts/device/Test-K4Device.ps1
#>
[CmdletBinding()]
param(
    [string]$SshHost = 'kindl4g',
    [string]$Bundle = 'server/demo.bundle',
    [ValidateSet('kindle5', 'kindle')]
    [string]$Profile = 'kindle5',
    [string]$Azw2Path = '',
    [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$BundlePath = (Resolve-Path (Join-Path $RepoRoot $Bundle)).Path
$Timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$RunDir = Join-Path $RepoRoot "outputs\e2e-k4\$Timestamp"
New-Item -ItemType Directory -Path $RunDir -Force | Out-Null

$HostLogPath = Join-Path $RunDir 'e2e.log'
$SummaryPath = Join-Path $RunDir 'summary.json'
$Script:TranscriptLines = New-Object System.Collections.Generic.List[string]

function Write-StepLog {
    param([string]$Message)
    $line = "[$(Get-Date -Format 'yyyy-MM-ddTHH:mm:ss')] $Message"
    $Script:TranscriptLines.Add($line)
    Write-Host $line
}

function Invoke-K4Ssh {
    param(
        [Parameter(Mandatory)][string]$Command,
        [switch]$AllowFailure
    )
    $normalized = $Command -replace "`r`n", "`n"
    $out = $normalized | ssh -o BatchMode=yes -o ConnectTimeout=10 $SshHost "tr -d '\r' | sh -s" 2>&1
    $code = $LASTEXITCODE
    if (-not $AllowFailure -and $code -ne 0) {
        $text = ($out | Out-String).Trim()
        throw "SSH command failed (exit $code): $text"
    }
    return [pscustomobject]@{
        ExitCode = $code
        Output   = ($out | Out-String).TrimEnd()
    }
}

function Get-LocalSha256 {
    param([Parameter(Mandatory)][string]$Path)
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Resolve-KindlerBinary {
    $exportRoot = Join-Path $RepoRoot 'outputs\export-client'
    $candidate = $null
    if (-not $Rebuild -and (Test-Path -LiteralPath $exportRoot)) {
        $dirs = Get-ChildItem -LiteralPath $exportRoot -Directory -Filter "*-$Profile" |
            Sort-Object LastWriteTime -Descending
        foreach ($d in $dirs) {
            $bin = Join-Path $d.FullName 'k4-kindler'
            if (Test-Path -LiteralPath $bin) {
                $candidate = $bin
                break
            }
        }
    }

    $sourceFiles = @(
        (Join-Path $RepoRoot 'platform\kindle\Kindle.cpp'),
        (Join-Path $RepoRoot 'core\include\k4\KindleProfile.hpp'),
        (Join-Path $RepoRoot 'core\src\Frame.cpp'),
        (Join-Path $RepoRoot 'core\src\Bundle.cpp')
    )
    $newestSource = ($sourceFiles | Where-Object { Test-Path -LiteralPath $_ } |
        ForEach-Object { (Get-Item -LiteralPath $_).LastWriteTime } |
        Sort-Object -Descending | Select-Object -First 1)

    if (-not $candidate -or ($newestSource -and (Get-Item -LiteralPath $candidate).LastWriteTime -lt $newestSource)) {
        Write-StepLog "Exporting ARM client binary via scripts/build/Export-Client.ps1 ($Profile)..."
        $exportScript = Join-Path $RepoRoot 'scripts\build\Export-Client.ps1'
        $outLines = & pwsh -File $exportScript -Bundle $BundlePath -Profile $Profile
        if ($LASTEXITCODE -ne 0) {
            throw "Export-Client.ps1 failed"
        }
        $exportedDir = ($outLines | Select-Object -Last 1).Trim()
        $candidate = Join-Path $exportedDir 'k4-kindler'
        if (-not (Test-Path -LiteralPath $candidate)) {
            throw "Exported k4-kindler not found at $candidate"
        }
    }
    return (Resolve-Path -LiteralPath $candidate).Path
}

function Resolve-InjectKeyBinary {
    $src = Join-Path $RepoRoot 'tests\e2e-k4\k4_inject_key.c'
    $bin = Join-Path $RepoRoot 'outputs\e2e-k4\bin\k4_inject_key'
    $needsBuild = $Rebuild -or (-not (Test-Path -LiteralPath $bin)) -or
        ((Get-Item -LiteralPath $src).LastWriteTime -gt (Get-Item -LiteralPath $bin).LastWriteTime)
    if ($needsBuild) {
        Write-StepLog "Building ARM k4_inject_key via tests/e2e-k4/build_inject_key.ps1..."
        $buildScript = Join-Path $RepoRoot 'tests\e2e-k4\build_inject_key.ps1'
        & pwsh -File $buildScript -Profile $Profile -OutPath $bin | Out-Null
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $bin)) {
            throw "Failed to build k4_inject_key"
        }
    }
    return (Resolve-Path -LiteralPath $bin).Path
}

function Resolve-Azw2Artifact {
    if ($Azw2Path) {
        $resolved = if ([System.IO.Path]::IsPathRooted($Azw2Path)) { $Azw2Path }
                    elseif (Test-Path -LiteralPath $Azw2Path) { $Azw2Path }
                    else { Join-Path $RepoRoot $Azw2Path }
        if (-not (Test-Path -LiteralPath $resolved)) {
            throw "Specified Azw2Path not found: $Azw2Path"
        }
        return (Resolve-Path -LiteralPath $resolved).Path
    }

    $kindletRoot = Join-Path $RepoRoot 'outputs\kindlet'
    $candidate = $null
    if (-not $Rebuild -and (Test-Path -LiteralPath $kindletRoot)) {
        $dirs = Get-ChildItem -LiteralPath $kindletRoot -Directory | Sort-Object LastWriteTime -Descending
        foreach ($d in $dirs) {
            $azw2 = Join-Path $d.FullName 'k4.azw2'
            if (Test-Path -LiteralPath $azw2) {
                $candidate = $azw2
                break
            }
        }
    }

    $sourceFiles = @(
        (Join-Path $RepoRoot 'wrapper-kindlet\src\org\k4\kindlet\K4Kindlet.java'),
        (Join-Path $RepoRoot 'wrapper-kindlet\res\MANIFEST.MF'),
        (Join-Path $RepoRoot 'docker\client\Dockerfile.kindlet')
    )
    $newestSource = ($sourceFiles | Where-Object { Test-Path -LiteralPath $_ } |
        ForEach-Object { (Get-Item -LiteralPath $_).LastWriteTime } |
        Sort-Object -Descending | Select-Object -First 1)

    if (-not $candidate -or ($newestSource -and (Get-Item -LiteralPath $candidate).LastWriteTime -lt $newestSource)) {
        Write-StepLog "Building Kindlet .azw2 via scripts/build/Build-Kindlet.ps1..."
        $buildKindletScript = Join-Path $RepoRoot 'scripts\build\Build-Kindlet.ps1'
        $outLines = & pwsh -File $buildKindletScript
        if ($LASTEXITCODE -ne 0) {
            throw "Build-Kindlet.ps1 failed"
        }
        $builtDir = ($outLines | Select-Object -Last 1).Trim()
        $candidate = Join-Path $builtDir 'k4.azw2'
        if (-not (Test-Path -LiteralPath $candidate)) {
            throw "Built k4.azw2 not found at $candidate"
        }
    }
    return (Resolve-Path -LiteralPath $candidate).Path
}

function Get-PreservedSnapshotSection {
    param([Parameter(Mandatory)][string]$SnapshotText)
    $marker = '=== DOCS_PRESERVED ==='
    $idx = $SnapshotText.IndexOf($marker, [System.StringComparison]::Ordinal)
    if ($idx -lt 0) { return $SnapshotText }
    return $SnapshotText.Substring($idx)
}

$SnapshotScript = @'
echo "=== DOCS ==="
ls -lA /mnt/us/documents/
echo "=== DOCS_PRESERVED ==="
for entry in /mnt/us/documents/* /mnt/us/documents/.*; do
    base=$(basename "$entry")
    [ "$base" = "." ] || [ "$base" = ".." ] || [ "$base" = "k4.azw2" ] && continue
    [ -e "$entry" ] || continue
    ls -ld "$entry"
done
echo "=== KUAL_AZW2 ==="
ls -l /mnt/us/documents/KUAL-KDK-1.0.azw2
echo "=== KOREADER_EXT ==="
ls -lA /mnt/us/extensions/koreader
echo "=== KOREADER_DIR_COUNT ==="
find /mnt/us/koreader -type f | wc -l
'@

# Safety invariant: never toggle Wi-Fi during USB E2E.
if ($env:K4_MANAGE_WIFI -eq '1') {
    throw "Refusing to run USB E2E with K4_MANAGE_WIFI=1; unset K4_MANAGE_WIFI to preserve SSH connectivity."
}

$summary = [ordered]@{
    timestamp          = $Timestamp
    sshHost            = $SshHost
    profile            = $Profile
    bundle             = $Bundle
    preCheck           = [ordered]@{}
    deployedArtifacts  = @()
    execution          = [ordered]@{}
    captures           = @()
    transitions        = @()
    documentsIntact    = $false
    koreaderIntact     = $false
    kualIntact         = $false
    cvmRestored        = $false
    passed             = $false
}

$beforeSnapshot = ''
$afterSnapshot = ''
$e2eSuccess = $false

try {
    # 1. Fail-fast pre-check
    Write-StepLog "Step 1: Running fail-fast pre-check on $SshHost..."
    ssh -o BatchMode=yes -o ConnectTimeout=8 $SshHost "true"
    if ($LASTEXITCODE -ne 0) {
        throw "SSH unreachable: $SshHost"
    }

    $preCmd = @'
set -e
export PATH="$PATH:/mnt/us/usbnet/bin:/mnt/us/usbnet/sbin"
BATT=$(lipc-get-prop com.lab126.powerd battLevel)
CHARGING=$(lipc-get-prop com.lab126.powerd isCharging)
WIFI=$(lipc-get-prop com.lab126.wifid enable)
AVAIL_MB=$(df -m /mnt/us | awk 'NR==2 {print $4}')
echo "BATT=$BATT"
echo "CHARGING=$CHARGING"
echo "WIFI=$WIFI"
echo "AVAIL_MB=$AVAIL_MB"
echo "CVM_COUNT=$(ps | grep -e ' cvm$' -e ' cvm ' | grep -v grep | wc -l)"
'@
    $preOut = (Invoke-K4Ssh -Command $preCmd).Output
    Write-StepLog "Pre-check values:`n$preOut"

    $preMap = @{}
    foreach ($line in ($preOut -split "`n")) {
        if ($line -match '^([A-Z0-9_]+)=(.*)$') {
            $preMap[$Matches[1]] = $Matches[2].Trim()
        }
    }

    $batt = [int]$preMap['BATT']
    $charging = [int]$preMap['CHARGING']
    $wifi = [int]$preMap['WIFI']
    $availMb = [int]$preMap['AVAIL_MB']

    if ($batt -lt 20) {
        throw "Battery too low for safe E2E ($batt% < 20%)"
    }
    if ($availMb -lt 100) {
        throw "Insufficient free space on /mnt/us (${availMb} MB < 100 MB)"
    }

    $summary.preCheck = [ordered]@{
        batteryPercent = $batt
        isCharging     = ($charging -eq 1)
        wifiEnabled    = ($wifi -eq 1)
        freeMb         = $availMb
    }

    $beforeSnapshot = (Invoke-K4Ssh -Command $SnapshotScript).Output
    $beforeSnapshot | Set-Content -LiteralPath (Join-Path $RunDir 'documents-before.txt') -Encoding utf8

    # 2. Prepare local ARM and Kindlet artifacts
    Write-StepLog "Step 2: Resolving ARM and Kindlet artifacts..."
    $kindlerPath = Resolve-KindlerBinary
    $injectKeyPath = Resolve-InjectKeyBinary
    $azw2ArtifactPath = Resolve-Azw2Artifact
    $kualDir = Join-Path $RepoRoot 'wrapper-kindlet\kual\k4'
    $kualFiles = @('config.xml', 'menu.json', 'run-k4.sh') | ForEach-Object { Join-Path $kualDir $_ }
    foreach ($kf in $kualFiles) {
        if (-not (Test-Path -LiteralPath $kf)) {
            throw "Missing KUAL file: $kf"
        }
    }

    $runK4Local = Join-Path $kualDir 'run-k4.sh'
    $runK4Raw = [System.IO.File]::ReadAllText($runK4Local)
    if ($runK4Raw.Contains("`r`n")) {
        $stagedDir = Join-Path $RunDir 'staged'
        New-Item -ItemType Directory -Path $stagedDir -Force | Out-Null
        $runK4Local = Join-Path $stagedDir 'run-k4.sh'
        [System.IO.File]::WriteAllText($runK4Local, ($runK4Raw -replace "`r`n", "`n"), (New-Object System.Text.UTF8Encoding($false)))
    }

    # 3. Deploy + SHA-256 verification
    Write-StepLog "Step 3: Deploying artifacts to $SshHost and verifying SHA-256..."
    Invoke-K4Ssh -Command "mkdir -p /mnt/us/k4/bin /mnt/us/k4/cache /mnt/us/k4/logs /mnt/us/extensions/k4 /mnt/us/documents" | Out-Null

    $deployItems = @(
        @{ Local = $kindlerPath;                     Remote = '/mnt/us/k4/bin/k4-kindler';         Exec = $true  },
        @{ Local = $BundlePath;                      Remote = '/mnt/us/k4/cache/demo.bundle';      Exec = $false },
        @{ Local = $BundlePath;                      Remote = '/mnt/us/k4/cache/current.bundle';   Exec = $false },
        @{ Local = (Join-Path $kualDir 'config.xml'); Remote = '/mnt/us/extensions/k4/config.xml'; Exec = $false },
        @{ Local = (Join-Path $kualDir 'menu.json');  Remote = '/mnt/us/extensions/k4/menu.json';  Exec = $false },
        @{ Local = $runK4Local;                      Remote = '/mnt/us/extensions/k4/run-k4.sh';  Exec = $true  },
        @{ Local = $runK4Local;                      Remote = '/mnt/us/k4/bin/run-k4.sh';         Exec = $true  },
        @{ Local = $azw2ArtifactPath;                Remote = '/mnt/us/documents/k4.azw2';         Exec = $false },
        @{ Local = $injectKeyPath;                   Remote = '/tmp/k4_inject_key';                Exec = $true  }
    )

    foreach ($item in $deployItems) {
        $localSha = Get-LocalSha256 -Path $item.Local
        $hashCmd = @"
export PATH="`$PATH:/mnt/us/usbnet/bin"
if command -v sha256sum >/dev/null 2>&1; then
    sha256sum '$($item.Remote)' | awk '{print tolower(`$1)}'
elif [ -x /mnt/us/usbnet/bin/openssl ]; then
    /mnt/us/usbnet/bin/openssl dgst -sha256 '$($item.Remote)' | awk '{print tolower(`$NF)}'
else
    /usr/bin/openssl dgst -sha256 '$($item.Remote)' | awk '{print tolower(`$NF)}'
fi
"@
        $existing = Invoke-K4Ssh -Command $hashCmd -AllowFailure
        if ($existing.ExitCode -ne 0 -or $existing.Output.Trim().ToLowerInvariant() -ne $localSha) {
            $stagedRemote = "$($item.Remote).k4-deploy-$Timestamp"
            try {
                & scp -o BatchMode=yes -q $item.Local "${SshHost}:$stagedRemote"
                if ($LASTEXITCODE -ne 0) { throw "scp failed for $($item.Local) -> $stagedRemote" }
                $stagedHashCmd = $hashCmd.Replace("'$($item.Remote)'", "'$stagedRemote'")
                $stagedSha = (Invoke-K4Ssh -Command $stagedHashCmd).Output.Trim().ToLowerInvariant()
                if ($stagedSha -ne $localSha) { throw "Staged SHA-256 mismatch for $($item.Remote)" }
                $chmod = if ($item.Exec) { "chmod +x '$stagedRemote' && " } else { "" }
                Invoke-K4Ssh -Command "${chmod}mv '$stagedRemote' '$($item.Remote)'" | Out-Null
            }
            finally {
                Invoke-K4Ssh -Command "rm -f '$stagedRemote'" -AllowFailure | Out-Null
            }
        } elseif ($item.Exec) {
            Invoke-K4Ssh -Command "chmod +x '$($item.Remote)'" | Out-Null
        }
        $remoteSha = (Invoke-K4Ssh -Command $hashCmd).Output.Trim().ToLowerInvariant()
        if ($remoteSha -ne $localSha) {
            throw "SHA-256 mismatch for $($item.Remote): local=$localSha remote=$remoteSha"
        }
        Write-StepLog "Verified SHA-256 $($item.Remote) ($localSha)"
        $summary.deployedArtifacts += [ordered]@{
            local  = $item.Local
            remote = $item.Remote
            sha256 = $localSha
        }
    }

    # 4. Controlled execution + input injection + /dev/fb0 capture
    Write-StepLog "Step 4: Executing the KUAL launcher on $SshHost with real input injection and /dev/fb0 capture..."
    $remoteExec = @'
set -e
export PATH="$PATH:/mnt/us/usbnet/bin:/mnt/us/usbnet/sbin"
unset K4_MANAGE_WIFI
K4_PID=""
RUNNER_PID=""

cleanup() {
    trap - EXIT INT TERM
    if [ -n "$RUNNER_PID" ] && kill -0 "$RUNNER_PID" 2>/dev/null; then
        kill -TERM "$RUNNER_PID" 2>/dev/null || true
        sleep 1
    fi
    if [ -n "$K4_PID" ] && kill -0 "$K4_PID" 2>/dev/null; then
        kill -TERM "$K4_PID" 2>/dev/null || true
        sleep 1
        kill -KILL "$K4_PID" 2>/dev/null || true
    fi
    killall -CONT cvm >/dev/null 2>&1 || true
    lipc-set-prop com.lab126.powerd preventScreenSaver 0 >/dev/null 2>&1 || true
    if [ -w /proc/keypad ]; then
        echo 'send 139' > /proc/keypad 2>/dev/null || true
        sleep 1
        echo 'send 139' > /proc/keypad 2>/dev/null || true
    fi
}
trap cleanup EXIT INT TERM

rm -f /tmp/fb_initial.raw /tmp/fb_detail.raw /tmp/fb_photo2.raw /tmp/fb_menu.raw
: > /mnt/us/k4/logs/e2e.log

K4_E2E=1 K4_STOP_CVM=1 /mnt/us/extensions/k4/run-k4.sh --kual </dev/null >/dev/null 2>&1 &
RUNNER_PID=$!

sleep 2
K4_PID=$(pidof k4-kindler)
kill -0 "$K4_PID"
dd if=/dev/fb0 of=/tmp/fb_initial.raw bs=600 count=800 >/dev/null 2>&1

PROC_STATUS=$(grep -e '^Name:' -e '^State:' -e '^VmRSS:' -e '^VmSize:' "/proc/$K4_PID/status" 2>/dev/null || true)
echo "=== PROC_INITIAL ==="
echo "$PROC_STATUS"

# Unlock controls defensively (Kindle.cpp also unlocks them)
[ -w /proc/keypad ] && echo unlock > /proc/keypad 2>/dev/null || true
[ -w /proc/fiveway ] && echo unlock > /proc/fiveway 2>/dev/null || true

# Step A: Inject fiveway OK (194) -> Detail + two-tone focus ring
/tmp/k4_inject_key /dev/input/event1 194
sleep 2
kill -0 "$K4_PID"
dd if=/dev/fb0 of=/tmp/fb_detail.raw bs=600 count=800 >/dev/null 2>&1

# Step B: Inject fiveway Right (106) -> Photo 2 (2x4 widget + focus ring)
/tmp/k4_inject_key /dev/input/event1 106
sleep 2
kill -0 "$K4_PID"
dd if=/dev/fb0 of=/tmp/fb_photo2.raw bs=600 count=800 >/dev/null 2>&1

# Step C: Inject tequila-keypad Menu (139) -> Frosted status/menu overlay
/tmp/k4_inject_key /dev/input/event0 139
sleep 2
kill -0 "$K4_PID"
dd if=/dev/fb0 of=/tmp/fb_menu.raw bs=600 count=800 >/dev/null 2>&1

# Step D: Inject tequila-keypad Home (102) -> Clean exit
/tmp/k4_inject_key /dev/input/event0 102
EXITED=0
for i in 1 2 3 4 5; do
    if ! kill -0 "$K4_PID" 2>/dev/null; then
        EXITED=1
        break
    fi
    sleep 1
done
if [ "$EXITED" -ne 1 ]; then
    echo "ERROR: k4-kindler did not exit after Home (102)" >&2
    exit 1
fi
wait "$RUNNER_PID"
RC=$?
K4_PID=""
RUNNER_PID=""
echo "K4_EXIT_CODE=$RC"

grep -q 'k4 wrapper exited cleanly' /mnt/us/k4/logs/e2e.log
CVM_PID=$(pidof cvm)
if grep -q '^State:[[:space:]]*T' "/proc/$CVM_PID/status"; then
    echo "ERROR: launcher left cvm paused" >&2
    exit 1
fi
echo "KUAL_LAUNCHER_RESTORED=1"

ZOMBIES=$(ps | grep k4-kindler | grep -v grep | wc -l)
echo "K4_REMAINING_PROCS=$ZOMBIES"
if [ "$ZOMBIES" -ne 0 ]; then
    echo "ERROR: stray k4-kindler process detected" >&2
    exit 1
fi
if [ "$RC" -ne 0 ]; then
    echo "ERROR: k4-kindler exited with non-zero code $RC" >&2
    exit 1
fi
'@
    $execResult = Invoke-K4Ssh -Command $remoteExec
    Write-StepLog "Remote execution output:`n$($execResult.Output)"

    if ($execResult.Output -match 'VmRSS:\s+(\d+\s+\S+)') {
        $summary.execution['vmRss'] = $Matches[1]
    }
    if ($execResult.Output -match 'K4_EXIT_CODE=(\d+)') {
        $summary.execution['exitCode'] = [int]$Matches[1]
    }
    if ($execResult.Output -match 'K4_REMAINING_PROCS=(\d+)') {
        $summary.execution['remainingProcesses'] = [int]$Matches[1]
    }

    # 5. Pull /dev/fb0 raw dumps and remote e2e.log before cleanup deletes /tmp/fb_*.raw
    Write-StepLog "Step 5: Downloading raw framebuffer captures and e2e.log..."
    foreach ($artifact in @('fb_initial.raw', 'fb_detail.raw', 'fb_photo2.raw', 'fb_menu.raw')) {
        & scp -o BatchMode=yes -q "${SshHost}:/tmp/${artifact}" (Join-Path $RunDir $artifact)
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to download /tmp/$artifact"
        }
    }
    & scp -o BatchMode=yes -q "${SshHost}:/mnt/us/k4/logs/e2e.log" (Join-Path $RunDir 'device-e2e.log')
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to download /mnt/us/k4/logs/e2e.log"
    }

    # Convert raw framebuffer dumps to 600x800 16-level grayscale PNGs
    Write-StepLog "Converting /dev/fb0 raw dumps to 600x800 PNGs..."
    $convertScript = Join-Path $RepoRoot 'tests\e2e-k4\convert_fb.py'
    $convJson = & python $convertScript $RunDir
    if ($LASTEXITCODE -ne 0) {
        throw "convert_fb.py failed"
    }
    Write-StepLog "Conversion & transition report:`n$convJson"
    $convData = $convJson | ConvertFrom-Json
    $summary.captures = $convData.conversions
    $summary.transitions = $convData.transitions

    foreach ($c in $convData.conversions) {
        if ($c.non_16_level_pixels -ne 0) {
            throw "Capture $($c.png) has $($c.non_16_level_pixels) pixels outside 16-level grayscale palette"
        }
    }
    foreach ($t in $convData.transitions) {
        if ($t.changed_pixels -le 0) {
            throw "Transition $($t.from) -> $($t.to) produced zero pixel changes"
        }
    }

    $e2eSuccess = $true
}
finally {
    Write-StepLog "Finally: Ensuring cvm, powerd, cleanup, and integrity snapshot on $SshHost..."
    $restoreCmd = @'
export PATH="$PATH:/mnt/us/usbnet/bin:/mnt/us/usbnet/sbin"
killall -TERM k4-kindler >/dev/null 2>&1 || true
killall -CONT cvm >/dev/null 2>&1 || true
lipc-set-prop com.lab126.powerd preventScreenSaver 0 >/dev/null 2>&1 || true
if [ -w /proc/keypad ]; then
    echo 'send 139' > /proc/keypad 2>/dev/null || true
    sleep 1
    echo 'send 139' > /proc/keypad 2>/dev/null || true
fi
rm -f /tmp/k4_inject_key /tmp/fb_initial.raw /tmp/fb_detail.raw /tmp/fb_photo2.raw /tmp/fb_menu.raw
CVM_AFTER=$(ps | grep -e ' cvm$' -e ' cvm ' | grep -v grep | wc -l)
SCREENSAVER_AFTER=$(lipc-get-prop com.lab126.powerd preventScreenSaver 2>/dev/null || echo 'unknown')
echo "CVM_AFTER=$CVM_AFTER"
echo "SCREENSAVER_AFTER=$SCREENSAVER_AFTER"
'@
    $restoreOut = Invoke-K4Ssh -Command $restoreCmd -AllowFailure
    Write-StepLog "Restore output:`n$($restoreOut.Output)"
    if ($restoreOut.Output -match 'CVM_AFTER=(\d+)' -and [int]$Matches[1] -ge 1) {
        $summary.cvmRestored = $true
    }

    if ($beforeSnapshot) {
        $afterOut = Invoke-K4Ssh -Command $SnapshotScript -AllowFailure
        if ($afterOut.ExitCode -eq 0) {
            $afterSnapshot = $afterOut.Output
            $afterSnapshot | Set-Content -LiteralPath (Join-Path $RunDir 'documents-after.txt') -Encoding utf8
            $intact = ((Get-PreservedSnapshotSection $afterSnapshot) -eq (Get-PreservedSnapshotSection $beforeSnapshot))
            $summary.documentsIntact = $intact
            $summary.koreaderIntact = $intact
            $summary.kualIntact = $intact
            if (-not $intact) {
                Write-StepLog "ERROR: Snapshot mismatch before vs after!"
                $e2eSuccess = $false
            } else {
                Write-StepLog "Verified /mnt/us/documents/ (user books + KUAL-KDK-1.0.azw2, allowing k4.azw2) and KOReader are intact."
            }
        }
    }

    $summary.passed = ($e2eSuccess -and $summary.cvmRestored -and $summary.documentsIntact)
    $summary | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $SummaryPath -Encoding utf8
    $Script:TranscriptLines | Set-Content -LiteralPath $HostLogPath -Encoding utf8
    Write-Host "E2E artifacts written to: $RunDir"
}

if (-not $summary.passed) {
    throw "kindl4g E2E verification did not pass cleanly. Inspect $HostLogPath and $SummaryPath"
}
