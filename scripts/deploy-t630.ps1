param(
  [string]$TargetHost = 'jan@t630',
  [string]$RemoteDir = '/var/www/html/lingua-play',
  [string]$CheckUrl = 'https://t630.local/lingua-play/'
)

$ErrorActionPreference = 'Stop'

# Validate parameters before executing any remote shell command
if (
  [string]::IsNullOrWhiteSpace($TargetHost) -or
  $TargetHost.StartsWith('-') -or
  $TargetHost -notmatch '^[a-zA-Z0-9._@-]+$'
) {
  throw "Invalid TargetHost: '$TargetHost'"
}
$cleanRemoteDir = $RemoteDir.TrimEnd('/')
$segments = $cleanRemoteDir -split '/'
if (
  [string]::IsNullOrWhiteSpace($cleanRemoteDir) -or
  -not $cleanRemoteDir.StartsWith('/') -or
  $cleanRemoteDir -eq '/' -or
  ($segments -contains '.') -or
  ($segments -contains '..') -or
  $cleanRemoteDir -notmatch '^/[a-zA-Z0-9._/-]+$'
) {
  throw "Unsafe RemoteDir: '$RemoteDir'"
}
if ([string]::IsNullOrWhiteSpace($CheckUrl) -or $CheckUrl -notmatch '^https?://[a-zA-Z0-9._:/-]+$') {
  throw "Invalid CheckUrl: '$CheckUrl'"
}

function Invoke-Checked {
  param([scriptblock]$Action, [string]$Label)
  $global:LASTEXITCODE = 0
  & $Action
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed with exit code $LASTEXITCODE"
  }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
  Write-Host '1/4 Running tests...'
  Invoke-Checked { npm.cmd test } 'npm test'

  Write-Host '2/4 Building production bundle...'
  Invoke-Checked { npm.cmd run build } 'npm run build'

  $stamp = Get-Date -Format 'yyyyMMddHHmmss'
  $stagingDir = "${cleanRemoteDir}.staging-${stamp}"
  $backupDir = "${cleanRemoteDir}.prev-${stamp}"

  Write-Host "3/4 Deploying dist/ with staged swap to ${TargetHost}:${cleanRemoteDir}..."
  Invoke-Checked { ssh -- $TargetHost "set -e; rm -rf '$stagingDir'; mkdir -p '$stagingDir'" } 'ssh stage prepare'
  try {
    Invoke-Checked { scp -r -- dist/. "${TargetHost}:${stagingDir}/" } 'scp upload'
    Invoke-Checked {
      ssh -- $TargetHost "set -e; find '$stagingDir' -type d -exec chmod 755 {} +; find '$stagingDir' -type f -exec chmod 644 {} +; rm -rf '$backupDir'; if [ -e '$cleanRemoteDir' ] || [ -L '$cleanRemoteDir' ]; then mv '$cleanRemoteDir' '$backupDir'; fi; mv '$stagingDir' '$cleanRemoteDir' || { if [ -e '$backupDir' ] || [ -L '$backupDir' ]; then mv '$backupDir' '$cleanRemoteDir'; fi; exit 1; }; rm -rf '$backupDir'"
    } 'ssh staged swap'
  } catch {
    # Clean up partial staging directory on failure without masking the original error
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      ssh -- $TargetHost "rm -rf '$stagingDir'" 2>$null | Out-Null
    } catch {
      # Best-effort cleanup
    } finally {
      $ErrorActionPreference = $prevPref
    }
    throw
  }

  Write-Host "4/4 Verifying $CheckUrl..."
  $rawStatus = Invoke-Checked { ssh -- $TargetHost "curl -sk -o /dev/null -w '%{http_code}' '$CheckUrl'" } 'curl check'
  $status = ($rawStatus -join "`n").Trim()
  if ($status -ne '200') {
    throw "Expected HTTP 200 from $CheckUrl, got '$status'"
  }

  Write-Host "Deployed successfully -> $CheckUrl (HTTP $status)"
} finally {
  Pop-Location
}
