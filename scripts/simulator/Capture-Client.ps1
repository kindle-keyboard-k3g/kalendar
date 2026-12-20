<#
@file Capture-Client
@purpose Generate 600x800 PNG captures using the isolated client container.
@author Kalendar contributors
@date 2026-12-19
@version 1.0.0
#>
param([Parameter(Mandatory)][string]$Bundle)
$ErrorActionPreference='Stop'
$root=Resolve-Path (Join-Path $PSScriptRoot '../..')
$inputFile=(Resolve-Path -LiteralPath $Bundle).Path
$output=Join-Path $root ('outputs/client-'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $output | Out-Null
$container='k4-client-capture-'+[guid]::NewGuid()
docker.exe context inspect mc106475 | Out-Null
if ($LASTEXITCODE) { throw 'Context inspection failed' }
try {
    $command=@'
mkdir /captures && /release/k4-simulator --pairing /captures/pairing.pgm && /release/k4-simulator /demo.bundle /captures && python3 -c "from PIL import Image; from pathlib import Path; p=Path('/captures'); [Image.open(f).save(f.with_suffix('.png')) for f in p.glob('*.pgm')]"
'@
    docker.exe --context mc106475 create --name $container --network none --entrypoint /bin/sh k4-client-host:local -c $command
    if ($LASTEXITCODE) { throw 'Container creation failed' }
    docker.exe --context mc106475 cp $inputFile ("${container}:/demo.bundle")
    if ($LASTEXITCODE) { throw 'Bundle input copy failed' }
    docker.exe --context mc106475 start -a $container
    if ($LASTEXITCODE) { throw 'Simulator failed' }
    docker.exe --context mc106475 cp ("${container}:/captures/.") $output
    if ($LASTEXITCODE) { throw 'Capture export failed' }
    Write-Output $output
}
finally {
    docker.exe --context mc106475 rm $container | Out-Null
}
