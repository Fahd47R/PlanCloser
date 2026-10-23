$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$secretPath = Join-Path $projectRoot '.supabase-db-password'

$securePassword = Read-Host 'Enter the Supabase database password' -AsSecureString
if ($securePassword.Length -eq 0) {
  throw 'No password was entered.'
}

$encryptedPassword = ConvertFrom-SecureString $securePassword
Set-Content -LiteralPath $secretPath -Value $encryptedPassword -NoNewline
Write-Host 'Password saved locally with Windows DPAPI encryption.' -ForegroundColor Green
Write-Host 'You may close this window.'
