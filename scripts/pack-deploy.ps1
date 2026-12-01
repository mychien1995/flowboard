# Packs Flowboard into a ready-to-copy IIS deployment zip.
#
#   powershell -ExecutionPolicy Bypass -File scripts\pack-deploy.ps1
#
# Optional overrides (values default to server\.env):
#   -SqlServer sql.internal -SqlPort 1433 -SqlDatabase Flowboard
#   -SqlUser flowboard_app -SqlPassword '...'
#   -AdminPassword '...' -JwtSecret '...'
#   -TaskRetentionMonths 3 -TaskRetentionCheckMinutes 60
#   -NodePath 'C:\Program Files\nodejs\node.exe'
#   -SkipBuild -KeepStaging
[CmdletBinding()]
param(
  [string]$OutputDir = '',
  [string]$SqlServer = '',
  [int]$SqlPort = 0,
  [string]$SqlDatabase = '',
  [string]$SqlUser = '',
  [string]$SqlPassword = '',
  [string]$JwtSecret = '',
  [string]$AdminUsername = '',
  [string]$AdminPassword = '',
  [string]$TaskRetentionMonths = '',
  [string]$TaskRetentionCheckMinutes = '',
  [string]$NodePath = '',
  [switch]$SkipBuild,
  [switch]$KeepStaging
)

$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 leaves $PSScriptRoot unset while binding param defaults,
# so resolve the script location here in the body instead.
$scriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $OutputDir) { $OutputDir = Join-Path $scriptRoot '..\dist' }
$repoRoot = (Resolve-Path (Join-Path $scriptRoot '..')).Path
$sourceEnv = Join-Path $repoRoot 'server\.env'

function Read-DotEnv {
  param([string]$Path)

  $map = @{}
  if (-not (Test-Path $Path)) { return $map }

  foreach ($line in Get-Content -Path $Path) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
      $key = $Matches[1]
      $value = $Matches[2]
      if ($value.Length -ge 2 -and $value.StartsWith('"') -and $value.EndsWith('"')) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      $map[$key] = $value
    }
  }
  return $map
}

function Get-EnvValue {
  param([hashtable]$Map, [string]$Name, [string]$Default = '')
  if ($Map.ContainsKey($Name) -and $Map[$Name]) { return $Map[$Name] }
  return $Default
}

function Read-HostSecret {
  param([string]$Prompt)
  $secure = Read-Host -AsSecureString -Prompt $Prompt
  $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  } finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

function New-RandomSecret {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Write-Utf8NoBom {
  param([string]$Path, [string]$Content)
  $encoding = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path, $Content, $encoding)
}

# dotenv treats an unquoted # as a comment, so quote values containing
# whitespace, #, quotes or backslashes (passwords such as P@ss#word).
function Format-DotEnvValue {
  param([string]$Value)
  if ($Value -eq '' -or $Value -match '[\s#"''\\]') {
    return '"' + $Value.Replace('\', '\\').Replace('"', '\"') + '"'
  }
  return $Value
}

# ---------------------------------------------------------------------------
# Resolve configuration (script parameters override server\.env)
# ---------------------------------------------------------------------------
$envMap = Read-DotEnv -Path $sourceEnv

if (-not $SqlServer) { $SqlServer = Get-EnvValue $envMap 'SQL_SERVER' 'localhost' }
if (-not $SqlPort) { $SqlPort = [int](Get-EnvValue $envMap 'SQL_PORT' '1433') }
if (-not $SqlDatabase) { $SqlDatabase = Get-EnvValue $envMap 'SQL_DATABASE' 'Flowboard' }
if (-not $SqlUser) { $SqlUser = Get-EnvValue $envMap 'SQL_USER' 'flowboard_app' }
if (-not $SqlPassword) { $SqlPassword = Get-EnvValue $envMap 'SQL_PASSWORD' '' }
if (-not $JwtSecret) { $JwtSecret = Get-EnvValue $envMap 'JWT_SECRET' '' }
if (-not $AdminUsername) { $AdminUsername = Get-EnvValue $envMap 'ADMIN_USERNAME' 'admin' }
if (-not $AdminPassword) { $AdminPassword = Get-EnvValue $envMap 'ADMIN_PASSWORD' '' }
if (-not $TaskRetentionMonths) { $TaskRetentionMonths = Get-EnvValue $envMap 'TASK_RETENTION_MONTHS' '3' }
if (-not $TaskRetentionCheckMinutes) { $TaskRetentionCheckMinutes = Get-EnvValue $envMap 'TASK_RETENTION_CHECK_MINUTES' '60' }

if (-not $SqlPassword) {
  $SqlPassword = Read-HostSecret "SQL Server password for '$SqlUser'"
}
if (-not $AdminPassword) {
  $AdminPassword = Read-HostSecret 'Seed admin password (only used for a fresh database)'
}
if (-not $JwtSecret -or $JwtSecret -like 'change-me*') {
  $JwtSecret = New-RandomSecret
  Write-Host 'Generated a new random JWT secret.' -ForegroundColor Cyan
}

if (-not $NodePath) {
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  $NodePath = if ($nodeCommand) { $nodeCommand.Source } else { 'C:\Program Files\nodejs\node.exe' }
}

if ($AdminPassword -eq '123456') {
  Write-Warning 'The seed admin password is the built-in default (123456). Pass -AdminPassword to choose a stronger one.'
}
if (-not (Test-Path $NodePath)) {
  Write-Warning "Node was not found at '$NodePath' on this machine. Verify the path on the IIS server."
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

# ---------------------------------------------------------------------------
# Build the client
# ---------------------------------------------------------------------------
Push-Location $repoRoot
try {
  if ($SkipBuild) {
    Write-Host 'Skipping client build (-SkipBuild).' -ForegroundColor Yellow
  } else {
    Write-Host 'Building the React client...' -ForegroundColor Cyan
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build failed.' }
  }
} finally {
  Pop-Location
}

$clientDist = Join-Path $repoRoot 'client\dist'
if (-not (Test-Path (Join-Path $clientDist 'index.html'))) {
  throw "client\dist\index.html is missing. Run the build without -SkipBuild."
}

# ---------------------------------------------------------------------------
# Stage the deployment
# ---------------------------------------------------------------------------
$staging = Join-Path $OutputDir 'staging'
if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }

New-Item -ItemType Directory -Force -Path (Join-Path $staging 'server') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $staging 'client') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $staging 'logs') | Out-Null

Copy-Item (Join-Path $repoRoot 'server\src') (Join-Path $staging 'server\src') -Recurse
Copy-Item (Join-Path $repoRoot 'server\package.json') (Join-Path $staging 'server\package.json')
if (Test-Path (Join-Path $repoRoot 'server\.env.example')) {
  Copy-Item (Join-Path $repoRoot 'server\.env.example') (Join-Path $staging 'server\.env.example')
}
Copy-Item $clientDist (Join-Path $staging 'client\dist') -Recurse
Copy-Item (Join-Path $repoRoot 'deploy\README-DEPLOY.md') (Join-Path $staging 'README-DEPLOY.md')

New-Item -ItemType Directory -Force -Path (Join-Path $staging 'server\uploads') | Out-Null
Write-Utf8NoBom -Path (Join-Path $staging 'server\uploads\.gitkeep') -Content ''
Write-Utf8NoBom -Path (Join-Path $staging 'logs\.gitkeep') -Content ''

# web.config with the Node path substituted
$webConfig = Get-Content (Join-Path $repoRoot 'deploy\web.config.template') -Raw
$escapedNodePath = [System.Security.SecurityElement]::Escape($NodePath)
Write-Utf8NoBom -Path (Join-Path $staging 'web.config') -Content $webConfig.Replace('__NODE_PATH__', $escapedNodePath)

# Production server configuration
$envContent = @"
# Generated by scripts/pack-deploy.ps1 on $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
SQL_SERVER=$(Format-DotEnvValue $SqlServer)
SQL_PORT=$SqlPort
SQL_DATABASE=$(Format-DotEnvValue $SqlDatabase)
SQL_USER=$(Format-DotEnvValue $SqlUser)
SQL_PASSWORD=$(Format-DotEnvValue $SqlPassword)
SQL_TRUST_CERT=true
JWT_SECRET=$(Format-DotEnvValue $JwtSecret)
ADMIN_USERNAME=$(Format-DotEnvValue $AdminUsername)
ADMIN_PASSWORD=$(Format-DotEnvValue $AdminPassword)
ADMIN_DISPLAY_NAME=Admin
TASK_RETENTION_MONTHS=$TaskRetentionMonths
TASK_RETENTION_CHECK_MINUTES=$TaskRetentionCheckMinutes
"@
Write-Utf8NoBom -Path (Join-Path $staging 'server\.env') -Content $envContent

$buildInfo = @"
Flowboard deployment package
Built:       $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')
Node (build): $((Get-Command node -ErrorAction SilentlyContinue).Version)
IIS Node:    $NodePath
Database:    $SqlDatabase on $SqlServer`:$SqlPort
Admin:       $AdminUsername (seed only)
"@
Write-Utf8NoBom -Path (Join-Path $staging 'BUILD.txt') -Content $buildInfo

# ---------------------------------------------------------------------------
# Install production server dependencies into the package
# ---------------------------------------------------------------------------
Push-Location (Join-Path $staging 'server')
try {
  Write-Host 'Installing production server dependencies...' -ForegroundColor Cyan
  & npm install --omit=dev --no-audit --no-fund --package-lock=false
  if ($LASTEXITCODE -ne 0) { throw 'npm install --omit=dev failed.' }
} finally {
  Pop-Location
}

$requiredPackages = @('express', 'mssql', 'multer', 'bcryptjs', 'jsonwebtoken', 'dotenv', 'cors')
foreach ($package in $requiredPackages) {
  $marker = Join-Path $staging "server\node_modules\$package\package.json"
  if (-not (Test-Path $marker)) {
    throw "Production dependency '$package' was not installed."
  }
}

# ---------------------------------------------------------------------------
# Zip it
# ---------------------------------------------------------------------------
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zipName = "flowboard-deploy-$(Get-Date -Format 'yyyyMMdd-HHmmss').zip"
$zipPath = Join-Path $OutputDir $zipName

Write-Host 'Creating zip...' -ForegroundColor Cyan
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  $staging,
  $zipPath,
  [System.IO.Compression.CompressionLevel]::Optimal,
  $false
)

$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
try {
  $entries = @($zip.Entries | ForEach-Object { $_.FullName -replace '\\', '/' })
  $requiredEntries = @(
    'web.config',
    'server/.env',
    'server/src/index.js',
    'server/node_modules/mssql/package.json',
    'client/dist/index.html',
    'client/dist/sw.js',
    'client/dist/manifest.webmanifest',
    'README-DEPLOY.md'
  )
  foreach ($entry in $requiredEntries) {
    if ($entries -notcontains $entry) {
      throw "The zip is missing required entry: $entry"
    }
  }
} finally {
  $zip.Dispose()
}

$sizeMb = [math]::Round((Get-Item $zipPath).Length / 1MB, 1)

if (-not $KeepStaging) {
  Remove-Item $staging -Recurse -Force
}

Write-Host ''
Write-Host 'Flowboard deployment package created.' -ForegroundColor Green
Write-Host "  Zip:      $zipPath"
Write-Host "  Size:     $sizeMb MB"
Write-Host "  Database: $SqlDatabase on $SqlServer`:$SqlPort (login: $SqlUser)"
Write-Host "  Admin:    $AdminUsername (seeded only if the users table is empty)"
Write-Host "  Node:     $NodePath"
Write-Host ''
Write-Host 'Copy the zip to the IIS server and follow README-DEPLOY.md inside it.'
