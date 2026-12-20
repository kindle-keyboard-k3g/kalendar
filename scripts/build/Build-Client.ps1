<#
@file Build-Client
@purpose Build client in an allow-listed temporary Docker context.
@author k4 contributors
@date 2026-12-19
@version 1.0.0
#>
param(
    [ValidateSet('host','arm')][string]$Target='host',
    [ValidateSet('kindle5','kindle')][string]$Profile='kindle5'
)
$ErrorActionPreference='Stop'
$root=Resolve-Path (Join-Path $PSScriptRoot '../..')
$prevBuildKit=$env:DOCKER_BUILDKIT
$env:DOCKER_BUILDKIT='0'
$stage=Join-Path $root "tmp/client-build-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $stage | Out-Null
try {
    foreach ($path in 'CMakeLists.txt','core','platform','tests/unit','tests/fixtures','docker/client') {
        $sourcePath=Join-Path $root $path
        if (-not (Test-Path -LiteralPath $sourcePath)) {
            if ($path -eq 'tests/fixtures') { continue }
            throw "Missing required build path: $sourcePath"
        }
        $destination=Join-Path $stage $path
        New-Item -ItemType Directory -Force (Split-Path $destination) | Out-Null
        Copy-Item -LiteralPath $sourcePath -Destination $destination -Recurse
    }
    docker.exe context inspect mc106475 | Out-Null
    if ($LASTEXITCODE) { throw 'Context inspection failed' }
    $tag='k4-client-'+$Target+':local'
    $arguments=@('--context','mc106475','build','--target',$Target,'-f',(Join-Path $stage 'docker/client/Dockerfile'))
    if ($Target -eq 'arm') {
        $checksum='4f519d30c6b041ba3e8a34f2b62437232b8b27e672c1b892c8d350c0f7706c98'
        if ($Profile -eq 'kindle') {
            $tag='k4-client-arm-k3:local'
            $checksum='4aa5751f5e29268d91999d4754d14ce0d6db5510e46b26bd7b2a8ce25fe09ad8'
        }
        $arguments+=@('--build-arg',"PROFILE=$Profile",'--build-arg',"SHA256=$checksum")
    }
    $arguments+=@('-t',$tag,$stage)
    docker.exe @arguments
    if ($LASTEXITCODE) { throw 'Client build failed' }
}
finally {
    if ($null -eq $prevBuildKit) { Remove-Item Env:DOCKER_BUILDKIT -ErrorAction SilentlyContinue }
    else { $env:DOCKER_BUILDKIT=$prevBuildKit }
    $resolved=(Resolve-Path -LiteralPath $stage).Path
    $expected=(Resolve-Path (Join-Path $root 'tmp')).Path
    if ($resolved.StartsWith($expected+[IO.Path]::DirectorySeparatorChar)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
