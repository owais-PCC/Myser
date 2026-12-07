#############################################################################
# MYSER - SETUP SECRETS FROM DOPPLER (Windows PowerShell)
#############################################################################
#
# This script fetches all secrets from Doppler and injects them into the
# freshly cloned repository. Use this after cloning myser from GitHub.
#
# Usage:
#   .\scripts\setup-secrets-from-doppler.ps1
#
# Prerequisites:
#   - Doppler account with myser project configured
#   - Doppler CLI installed: choco install doppler
#   - Logged in to Doppler: doppler login
#
#############################################################################

# Stop on error
$ErrorActionPreference = "Stop"

# Color output
function Write-Success { Write-Host "✓ $args" -ForegroundColor Green }
function Write-Error-Custom { Write-Host "✗ $args" -ForegroundColor Red }
function Write-Warning-Custom { Write-Host "⚠️  $args" -ForegroundColor Yellow }
function Write-Info { Write-Host "ℹ️  $args" -ForegroundColor Cyan }
function Write-Header { Write-Host "`n$('='*60)" -ForegroundColor Blue; Write-Host "  🔐 $args" -ForegroundColor Blue; Write-Host "$('='*60)`n" -ForegroundColor Blue }

Write-Header "MYSER - DOPPLER SECRETS SETUP"

# Check if Doppler CLI is installed
try {
    $doppler = Get-Command doppler -ErrorAction Stop
    Write-Success "Doppler CLI found: $($doppler.Source)"
} catch {
    Write-Error-Custom "Doppler CLI not found!"
    Write-Info "Install from: https://docs.doppler.com/docs/cli"
    Write-Info "Or use: choco install doppler"
    exit 1
}

# Check if logged in
try {
    doppler whoami | Out-Null
    Write-Success "Logged into Doppler"
} catch {
    Write-Error-Custom "Not logged into Doppler!"
    Write-Info "Run: doppler login"
    exit 1
}

# Get project root
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path | Split-Path -Parent
Set-Location $ProjectRoot
Write-Info "Project: $ProjectRoot`n"

# =========================================================================
# FRONTEND SECRETS (.env.local)
# =========================================================================

Write-Header "Frontend Secrets (.env.local)"

if (Test-Path ".env.local") {
    Write-Warning-Custom ".env.local already exists!"
    $response = Read-Host "   Overwrite? (y/n)"
    if ($response -eq "y") {
        doppler secrets download --project myser --config dev --no-file .env.local
        Write-Success "Frontend secrets updated"
    } else {
        Write-Warning-Custom "Skipping frontend secrets"
    }
} else {
    doppler secrets download --project myser --config dev --no-file .env.local
    Write-Success "Frontend secrets created"
}

Write-Host ""

# =========================================================================
# BACKEND SECRETS (receipt-scan-api/.env.local)
# =========================================================================

Write-Header "Backend Secrets (receipt-scan-api/.env.local)"

if (Test-Path "receipt-scan-api/.env.local") {
    Write-Warning-Custom "receipt-scan-api/.env.local already exists!"
    $response = Read-Host "   Overwrite? (y/n)"
    if ($response -eq "y") {
        doppler secrets download --project myser --config api --no-file receipt-scan-api/.env.local
        Write-Success "Backend secrets updated"
    } else {
        Write-Warning-Custom "Skipping backend secrets"
    }
} else {
    doppler secrets download --project myser --config api --no-file receipt-scan-api/.env.local
    Write-Success "Backend secrets created"
}

Write-Host ""

# =========================================================================
# VALIDATION
# =========================================================================

Write-Header "Validating Secrets"

if (Test-Path "scripts/validate-secrets.js") {
    node scripts/validate-secrets.js
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`n$('='*60)" -ForegroundColor Green
        Write-Success "All secrets successfully injected from Doppler!"
        Write-Host "$('='*60)`n" -ForegroundColor Green

        Write-Info "Next steps:"
        Write-Host "  1. npm install           # Install dependencies" -ForegroundColor Cyan
        Write-Host "  2. npm run dev           # Start development server" -ForegroundColor Cyan
        Write-Host ""
    } else {
        Write-Error-Custom "Some secrets are invalid!"
        exit 1
    }
} else {
    Write-Success "Secrets files created"
}
