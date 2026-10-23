param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('lint', 'migration-list', 'dry-run', 'push')]
  [string]$Action
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$secretPath = Join-Path $projectRoot '.supabase-db-password'
$poolerPath = Join-Path $projectRoot 'supabase\.temp\pooler-url'

if (-not (Test-Path -LiteralPath $secretPath)) {
  throw 'Encrypted database password is missing. Run scripts\save-supabase-db-password.ps1 first.'
}
if (-not (Test-Path -LiteralPath $poolerPath)) {
  throw 'Supabase pooler metadata is missing. Link the project first.'
}

$securePassword = Get-Content -LiteralPath $secretPath -Raw | ConvertTo-SecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
  $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
  $poolerUrl = (Get-Content -LiteralPath $poolerPath -Raw).Trim()
  $escapedPassword = [Uri]::EscapeDataString($plainPassword)
  $databaseUrl = $poolerUrl -replace '(postgres(?:ql)?://[^:]+):?@', ('$1:' + $escapedPassword + '@')

  if ($Action -eq 'lint') {
    & npx supabase db lint --db-url $databaseUrl --schema public
  } elseif ($Action -eq 'dry-run') {
    & npx supabase db push --db-url $databaseUrl --dry-run
  } elseif ($Action -eq 'push') {
    & npx supabase db push --db-url $databaseUrl --yes
  } else {
    & npx supabase migration list --db-url $databaseUrl
  }
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  $plainPassword = $null
  $escapedPassword = $null
  $databaseUrl = $null
  $securePassword = $null
}
