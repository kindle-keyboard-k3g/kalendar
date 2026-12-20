<#
.SYNOPSIS
    Capture the Kindle home screen or Kindlet after an optional sequence of physical-key events.
.DESCRIPTION
    Uses the existing injected-key binary and fbgrab via USB SSH. Captures are written to
    .playwright-mcp/kindlet-home-<timestamp>/screen.png, metadata to outputs/kindlet-home/.
    No credentials are needed beyond the configured SSH alias.
.EXAMPLE
    ./scripts/device/Capture-K4Screen.ps1 -KeyCode 102
#>
param(
    [string]$SshHost='kindl4g',
    [ValidateSet(102,103,104,105,106,108,109,116,139,158,194)][int[]]$KeyCode=@()
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$stamp=Get-Date -Format 'yyyy-MM-dd_HHmmss'
$capture=Join-Path $root ".playwright-mcp/kindlet-home-$stamp"
$report=Join-Path $root "outputs/kindlet-home/$stamp"
New-Item -ItemType Directory -Force -Path $capture,$report | Out-Null
$remoteCapture="/tmp/k4-screen-$stamp.png"
$remoteHelper="/tmp/k4-key-$stamp"

function Invoke-Device([string]$Command) {
    $output=ssh -o BatchMode=yes -o ConnectTimeout=8 $SshHost $Command
    if ($LASTEXITCODE) { throw 'Kindle SSH command failed' }
    return $output
}

try {
    if ($KeyCode.Count) {
        $helper=Join-Path $root 'outputs/e2e-k4/bin/k4_inject_key'
        if (!(Test-Path -LiteralPath $helper)) { throw 'Build the key injector via Test-K4Device.ps1 first' }
        scp -q -o BatchMode=yes $helper "${SshHost}:$remoteHelper"
        if ($LASTEXITCODE) { throw 'Could not copy key injector' }
        Invoke-Device "chmod +x $remoteHelper" | Out-Null
        foreach ($key in $KeyCode) {
            $event=if ($key -in 103,105,106,108,194) { 'event1' } else { 'event0' }
            Invoke-Device "$remoteHelper /dev/input/$event $key" | Out-Null
            Start-Sleep -Seconds 1
        }
        Start-Sleep -Seconds 2
    }
    Invoke-Device "/mnt/us/usbnet/bin/fbgrab $remoteCapture >/dev/null 2>&1" | Out-Null
    $imagePath=Join-Path $capture 'screen.png'
    scp -q -o BatchMode=yes "${SshHost}:$remoteCapture" $imagePath
    if ($LASTEXITCODE) { throw 'Could not retrieve framebuffer capture' }
    $native=Invoke-Device 'pidof k4-kindler || true'
    $cvm=Invoke-Device 'pidof cvm || true'
    @{ image=$imagePath; keys=$KeyCode; nativePid=$native; cvmPid=$cvm } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $report 'report.json')
    Write-Output $imagePath
    Write-Output (Join-Path $report 'report.json')
}
finally {
    Invoke-Device "rm -f $remoteCapture $remoteHelper" | Out-Null
}
