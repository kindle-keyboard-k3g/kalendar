<#
@file Build-Kindlet
@purpose Compile KDK 1.0 Kindlet (.azw2, JDK 8 -source 1.4 -target 1.4) and package KUAL fallback.
@author k4 contributors
@date 2026-12-19
@version 1.0.0
#>
param(
    [string]$OutputDir = ''
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$prevBuildKit = $env:DOCKER_BUILDKIT
$env:DOCKER_BUILDKIT = '0'

function Read-DotEnvValue([string]$envPath, [string]$key) {
    if (-not (Test-Path -LiteralPath $envPath)) { return '' }
    foreach ($line in Get-Content -LiteralPath $envPath) {
        if ($line -match "^\s*${key}\s*=\s*(.*)$") {
            return $matches[1].Trim().Trim('"').Trim("'")
        }
    }
    return ''
}

$envFile = Join-Path $root '.env'
$keystorePath = if ($env:K4_KEYSTORE_PATH) { $env:K4_KEYSTORE_PATH } else { Read-DotEnvValue $envFile 'K4_KEYSTORE_PATH' }
if ($keystorePath -and -not [System.IO.Path]::IsPathRooted($keystorePath) -and -not (Test-Path -LiteralPath $keystorePath)) {
    $keystorePath = Join-Path $root $keystorePath
}
$keystorePass = if ($env:K4_KEYSTORE_PASS) { $env:K4_KEYSTORE_PASS } else { Read-DotEnvValue $envFile 'K4_KEYSTORE_PASS' }

$stage = Join-Path $root "tmp/kindlet-build-$([guid]::NewGuid())"
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$outRoot = if ($OutputDir) { $OutputDir } else { Join-Path $root "outputs/kindlet/$stamp" }
New-Item -ItemType Directory -Force -Path $outRoot | Out-Null

$container = "k4-kindlet-sign-$([guid]::NewGuid())"
$containerCreated = $false

try {
    foreach ($path in 'wrapper-kindlet', 'docker/client/Dockerfile.kindlet') {
        $dest = Join-Path $stage $path
        New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
        Copy-Item -LiteralPath (Join-Path $root $path) -Destination $dest -Recurse
    }

    $sdkPath = if ($env:KDK_SDK_PATH) { $env:KDK_SDK_PATH } else { Read-DotEnvValue $envFile 'KDK_SDK_PATH' }
    if (-not $sdkPath) { $sdkPath = Join-Path $root 'tmp/kdk' }
    if (-not [System.IO.Path]::IsPathRooted($sdkPath)) { $sdkPath = Join-Path $root $sdkPath }
    $sdkStage = Join-Path $stage 'sdk'
    New-Item -ItemType Directory -Force -Path $sdkStage | Out-Null
    foreach ($file in 'Kindlet-1.3.jar', 'basis.jar') {
        $candidate = Join-Path $sdkPath $file
        if (Test-Path -LiteralPath $candidate) { Copy-Item -LiteralPath $candidate -Destination $sdkStage }
    }
    $frontend=if ($env:K4_KINDLET_JAILBREAK_JAR) { $env:K4_KINDLET_JAILBREAK_JAR } else { Read-DotEnvValue $envFile 'K4_KINDLET_JAILBREAK_JAR' }
    if (-not $frontend) {
        $frontend=Get-ChildItem -LiteralPath (Join-Path $root 'tmp/kual') -Filter 'KUAL-KDK-1.0.azw2' -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not $frontend) { throw 'Configure K4_KINDLET_JAILBREAK_JAR with the Kindlet Jailbreak frontend or KUAL KDK 1.0 archive' }
    if (-not [System.IO.Path]::IsPathRooted($frontend)) { $frontend=Join-Path $root $frontend }
    Copy-Item -LiteralPath $frontend -Destination (Join-Path $sdkStage 'jailbreak.jar')
    if (Test-Path -LiteralPath (Join-Path $sdkStage 'Kindlet-1.3.jar')) {
        Write-Host 'Compiling against extracted KDK 1.0 API'
    } else {
        Write-Host 'Compiling against KDK 1.0 stubs'
    }

    docker.exe context inspect mc106475 | Out-Null
    if ($LASTEXITCODE) { throw 'Docker context mc106475 inspection failed' }

    docker.exe --context mc106475 build -f (Join-Path $stage 'docker/client/Dockerfile.kindlet') -t 'k4-kindlet:local' $stage
    if ($LASTEXITCODE) { throw 'Kindlet Docker image build failed' }

    $useCustomKeystore = ($keystorePath -and (Test-Path -LiteralPath $keystorePath) -and $keystorePass)
    $signScript = @'
set -eu
cp /out/k4-unsigned.jar /out/k4.azw2
if [ ! -f /tmp/sign.keystore ]; then
  keytool -genkeypair -alias k4dev -keyalg RSA -keysize 2048 -validity 3650 \
    -keystore /tmp/sign.keystore -storetype JKS -storepass:file /tmp/pass.txt \
    -keypass:file /tmp/pass.txt -dname "CN=k4-dev, O=k4, C=BR" >/dev/null 2>&1
fi
aliases=$(keytool -list -keystore /tmp/sign.keystore -storepass:file /tmp/pass.txt | awk -F',' '/PrivateKeyEntry/ {print $1}' | tr -d ' ')
if [ -z "$aliases" ]; then
  echo "No PrivateKeyEntry aliases found in keystore" >&2
  exit 1
fi
if printf '%s\n' "$aliases" | grep -qx dktest && printf '%s\n' "$aliases" | grep -qx ditest && printf '%s\n' "$aliases" | grep -qx dntest; then
  # The current jailbreak and KUAL use this three-certificate set.
  aliases='dntest ditest dktest'
fi
for alias in $aliases; do
  jarsigner -keystore /tmp/sign.keystore -storepass:file /tmp/pass.txt \
    -keypass:file /tmp/pass.txt -digestalg SHA-256 /out/k4.azw2 "$alias"
done
jarsigner -verify /out/k4.azw2
rm -f /tmp/pass.txt /tmp/sign.keystore
'@
    $signScriptLf = $signScript -replace "`r`n", "`n"
    docker.exe --context mc106475 create --name $container --network none --entrypoint /bin/sh 'k4-kindlet:local' -c $signScriptLf | Out-Null
    if ($LASTEXITCODE) { throw 'Failed to create Kindlet signing container' }
    $containerCreated = $true

    $passFile = Join-Path $stage 'pass.txt'
    $effectivePass = if ($useCustomKeystore) { $keystorePass } else { [guid]::NewGuid().ToString('N') }
    [System.IO.File]::WriteAllText($passFile, $effectivePass, (New-Object System.Text.UTF8Encoding($false)))
    docker.exe --context mc106475 cp $passFile "${container}:/tmp/pass.txt"
    if ($LASTEXITCODE) { throw 'Failed to copy keystore pass file' }
    Remove-Item -LiteralPath $passFile -Force

    if ($useCustomKeystore) {
        docker.exe --context mc106475 cp (Resolve-Path -LiteralPath $keystorePath).Path "${container}:/tmp/sign.keystore"
        if ($LASTEXITCODE) { throw 'Failed to copy configured keystore' }
        Write-Host 'Signing .azw2 with configured K4_KEYSTORE_PATH'
    } else {
        Write-Host 'Signing .azw2 with ephemeral local dev keystore (configure K4_KEYSTORE_PATH/K4_KEYSTORE_PASS in .env for device keystore)'
    }

    docker.exe --context mc106475 start -a $container
    if ($LASTEXITCODE) { throw 'Kindlet signing failed' }

    docker.exe --context mc106475 cp "${container}:/out/k4.azw2" (Join-Path $outRoot 'k4.azw2')
    if ($LASTEXITCODE) { throw 'Failed to export k4.azw2' }

    $kualOut = Join-Path $outRoot 'kual/k4'
    New-Item -ItemType Directory -Force -Path $kualOut | Out-Null
    Copy-Item -Path (Join-Path $root 'wrapper-kindlet/kual/k4/*') -Destination $kualOut -Recurse -Force
    foreach ($requiredKual in 'config.xml', 'menu.json', 'run-k4.sh') {
        if (-not (Test-Path -LiteralPath (Join-Path $kualOut $requiredKual))) {
            throw "Missing required KUAL file in package: $requiredKual"
        }
    }
    foreach ($file in Get-ChildItem -Path $kualOut -Recurse -File) {
        if ($file.Extension -in '.sh', '.xml', '.json') {
            $raw = [System.IO.File]::ReadAllText($file.FullName) -replace "`r`n", "`n"
            [System.IO.File]::WriteAllText($file.FullName, $raw, (New-Object System.Text.UTF8Encoding($false)))
        }
    }

    $kualZip = Join-Path $outRoot 'k4-kual.zip'
    if (Test-Path -LiteralPath $kualZip) { Remove-Item -LiteralPath $kualZip -Force }
    Compress-Archive -Path (Join-Path $outRoot 'kual/k4') -DestinationPath $kualZip

    Get-ChildItem -File $outRoot | Get-FileHash -Algorithm SHA256 | Format-Table | Out-String | Set-Content -Encoding utf8 (Join-Path $outRoot 'SHA256.txt')
    Write-Output $outRoot
}
finally {
    if ($containerCreated) {
        docker.exe --context mc106475 rm -f $container | Out-Null
    }
    if ($null -eq $prevBuildKit) { Remove-Item Env:DOCKER_BUILDKIT -ErrorAction SilentlyContinue }
    else { $env:DOCKER_BUILDKIT = $prevBuildKit }
    $resolved = (Resolve-Path -LiteralPath $stage).Path
    $expected = (Resolve-Path (Join-Path $root 'tmp')).Path
    if ($resolved.StartsWith($expected + [IO.Path]::DirectorySeparatorChar)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
