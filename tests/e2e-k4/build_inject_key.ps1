<#
.SYNOPSIS
    Cross-compiles tests/e2e-k4/k4_inject_key.c statically for Kindle ARM (kindle5/kindle).

.DESCRIPTION
    Uses the pre-built Docker image on context mc106475 (k4-client-arm:local or k4-client-arm-k3:local)
    to cross-compile k4_inject_key.c as a static ARM binary and smoke-tests it under qemu-arm.
    Outputs the compiled binary to outputs/e2e-k4/bin/k4_inject_key (or -OutPath).

.PARAMETER Profile
    Target Kindle profile: 'kindle5' (K4/Touch/PW1, default) or 'kindle' (K3).

.PARAMETER OutPath
    Destination path for the compiled ARM binary. Defaults to outputs/e2e-k4/bin/k4_inject_key.

.EXAMPLE
    pwsh -File tests/e2e-k4/build_inject_key.ps1 -Profile kindle5
#>
[CmdletBinding()]
param(
    [ValidateSet('kindle5', 'kindle')]
    [string]$Profile = 'kindle5',
    [string]$OutPath
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Source = Join-Path $PSScriptRoot 'k4_inject_key.c'
if (-not (Test-Path -LiteralPath $Source)) {
    throw "Missing source file: $Source"
}

if (-not $OutPath) {
    $OutPath = Join-Path $RepoRoot 'outputs\e2e-k4\bin\k4_inject_key'
}
$OutDir = Split-Path -Parent $OutPath
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

$image = if ($Profile -eq 'kindle') { 'k4-client-arm-k3:local' } else { 'k4-client-arm:local' }
$cpu = if ($Profile -eq 'kindle') { 'arm1136' } else { 'cortex-a8' }

docker.exe context inspect mc106475 | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Docker context mc106475 unavailable"
}

$container = "k4-inject-build-" + [guid]::NewGuid()
$buildCmd = @'
set -eu
compiler=$(find /opt/koxtoolchain -type f -name '*-gcc' | head -n 1)
test -n "$compiler"
"$compiler" -O2 -Wall -Wextra -Werror -static /tmp/k4_inject_key.c -o /tmp/k4_inject_key
readelf -h /tmp/k4_inject_key | grep -e Machine -e Class
qemu-arm -cpu __CPU__ /tmp/k4_inject_key 2>&1 || true
'@ -replace '__CPU__', $cpu -replace "`r`n", "`n"

try {
    docker.exe --context mc106475 create --name $container --network none --entrypoint /bin/sh $image -c $buildCmd | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Failed to create build container" }

    docker.exe --context mc106475 cp $Source "${container}:/tmp/k4_inject_key.c"
    if ($LASTEXITCODE -ne 0) { throw "Failed to copy k4_inject_key.c into container" }

    docker.exe --context mc106475 start -a $container
    if ($LASTEXITCODE -ne 0) { throw "ARM cross-compile of k4_inject_key failed" }

    docker.exe --context mc106475 cp "${container}:/tmp/k4_inject_key" $OutPath
    if ($LASTEXITCODE -ne 0) { throw "Failed to extract compiled k4_inject_key binary" }

    Write-Output $OutPath
}
finally {
    docker.exe --context mc106475 rm -f $container | Out-Null
}
