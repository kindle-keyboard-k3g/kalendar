<#
.SYNOPSIS
    Enable and verify the Google APIs used by k4's optional household providers.
.PARAMETER ProjectId
    Existing Google Cloud project ID. Requires an authenticated gcloud CLI with Service Usage permissions.
.DESCRIPTION
    Idempotently enables Calendar and Photos Picker APIs; writes the verified names and status under
    outputs/enable-google-apis/<timestamp>.json. OAuth web client registration is managed in Google Auth Platform.
.EXAMPLE
    ./scripts/server/Enable-GoogleApis.ps1 -ProjectId my-project
#>
param([Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9-]{4,28}[a-z0-9]$')][string]$ProjectId)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$directory=Join-Path $root 'outputs/enable-google-apis'
New-Item -ItemType Directory -Force -Path $directory | Out-Null
$resultPath=Join-Path $directory ((Get-Date -Format 'yyyy-MM-dd_HHmmss')+'.json')
$required=@('calendar-json.googleapis.com','photospicker.googleapis.com')
$result=@{projectId=$ProjectId; expected=$required; enabled=@(); status='failed'}
try {
    if (!(Get-Command gcloud -ErrorAction SilentlyContinue)) { throw 'Google Cloud CLI is unavailable' }
    gcloud services enable @required "--project=$ProjectId" --quiet | Out-Null
    if ($LASTEXITCODE) { throw 'Enabling Google APIs failed' }
    $filter='config.name:('+($required -join ' ')+')'
    $result.enabled=@(gcloud services list --enabled "--project=$ProjectId" "--filter=$filter" '--format=value(config.name)' --quiet)
    if ($LASTEXITCODE -or @($required | Where-Object { $_ -notin $result.enabled }).Count) { throw 'API verification failed' }
    $result.status='passed'
}
finally {
    $result | ConvertTo-Json | Set-Content -LiteralPath $resultPath -Encoding utf8
    Write-Output $resultPath
}
