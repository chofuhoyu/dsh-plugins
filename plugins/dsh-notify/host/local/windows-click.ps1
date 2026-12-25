param(
  [string]$Uri = ''
)

$ErrorActionPreference = 'Stop'

function Focus-Dsh {
  try {
    Start-Process 'dsh://open'
  } catch {
    # Focusing is best effort when DSH is not available.
  }
  exit 0
}

try {
  if ([string]::IsNullOrWhiteSpace($Uri)) { Focus-Dsh }
  $parsed = [Uri]$Uri
  if ($parsed.Scheme -ne 'dsh-notify-local') { exit 0 }
  Add-Type -AssemblyName System.Web
  $query = [System.Web.HttpUtility]::ParseQueryString($parsed.Query)
  $session = [string]$query['session']
  if ([string]::IsNullOrEmpty($session)) { Focus-Dsh }

  if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    $stateDir = Join-Path $env:USERPROFILE 'AppData\Local\dsh-notify-local'
  } else {
    $stateDir = Join-Path $env:LOCALAPPDATA 'dsh-notify-local'
  }
  $statePath = Join-Path $stateDir 'state.json'
  if (-not (Test-Path -LiteralPath $statePath)) { Focus-Dsh }
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json

  $port = 0
  if (-not [int]::TryParse([string]$state.port, [ref]$port)) { Focus-Dsh }
  if ($port -lt 1 -or $port -gt 65535) { Focus-Dsh }
  $token = [string]$state.token
  if ([string]::IsNullOrWhiteSpace($token)) { Focus-Dsh }

  $url = 'http://127.0.0.1:{0}/click?token={1}' -f $port, [Uri]::EscapeDataString($token)
  $body = @{ sessionId = $session } | ConvertTo-Json -Compress
  try {
    Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $body -TimeoutSec 5 | Out-Null
  } catch {
    Focus-Dsh
  }
  exit 0
} catch {
  exit 0
}
