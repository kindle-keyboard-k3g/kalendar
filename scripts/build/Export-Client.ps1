<#
@file Export-Client
@purpose Export verified executables, ABI reports and sample ARM captures.
@author k4 contributors
@date 2026-12-19
@version 1.0.0
#>
param(
    [Parameter(Mandatory)][string]$Bundle,
    [ValidateSet('kindle5','kindle')][string]$Profile='kindle5',
    [switch]$IncludeFixtures
)
$ErrorActionPreference='Stop'
$root=Resolve-Path (Join-Path $PSScriptRoot '../..')
$demo=(Resolve-Path $Bundle).Path
$output=Join-Path $root ('outputs/export-client/'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+$Profile)
New-Item -ItemType Directory -Force -Path $output | Out-Null
$image='k4-client-arm:local'
$cpu='cortex-a8'
if ($Profile -eq 'kindle') { $image='k4-client-arm-k3:local'; $cpu='arm1136' }
$container='k4-client-export-'+[guid]::NewGuid()
docker.exe context inspect mc106475 | Out-Null
if ($LASTEXITCODE) { throw 'Context inspection failed' }
$command='mkdir /captures; readelf -h -A -l /arm/k4-kindler; qemu-arm -cpu '+$cpu+' /arm/k4-tests && qemu-arm -cpu '+$cpu+' /arm/k4-simulator /demo.bundle /captures --one-frame && sha256sum /captures/0-0.pgm'
try {
    docker.exe --context mc106475 create --name $container --network none --entrypoint /bin/sh $image -c $command
    if ($LASTEXITCODE) { throw 'Container create failed' }
    docker.exe --context mc106475 cp $demo ("${container}:/demo.bundle")
    if ($LASTEXITCODE) { throw 'Bundle copy failed' }
    docker.exe --context mc106475 start -a $container | Tee-Object (Join-Path $output 'arm-abi.txt')
    if ($LASTEXITCODE) { throw 'ARM simulator failed' }
    $artifacts=@('k4-kindler','k4-simulator','k4-tests')
    if ($IncludeFixtures) {
        $artifacts+=@('k4-fixture-v2','k4-fixture-crash','k4-fixture-bad-selftest')
    }
    foreach ($artifact in $artifacts) {
        docker.exe --context mc106475 cp ("${container}:/arm/"+$artifact) (Join-Path $output $artifact)
        if ($LASTEXITCODE) { throw 'Artifact copy failed' }
    }
    docker.exe --context mc106475 cp ("${container}:/captures/0-0.pgm") (Join-Path $output 'arm-0-0.pgm')
    if ($LASTEXITCODE) { throw 'Capture copy failed' }
    Get-ChildItem -File $output | Get-FileHash -Algorithm SHA256 | Format-Table | Out-String | Set-Content -Encoding utf8 (Join-Path $output 'SHA256.txt')
    Write-Output $output
}
finally {
    docker.exe --context mc106475 rm $container | Out-Null
}
