#!/bin/bash

###############################################################################
# MYSER - SETUP SECRETS FROM DOPPLER
###############################################################################
#
# This script fetches all secrets from Doppler and injects them into the
# freshly cloned repository. Use this after cloning myser from GitHub.
#
# Usage:
#   bash scripts/setup-secrets-from-doppler.sh
#
# Prerequisites:
#   - Doppler account with myser project configured
#   - Doppler CLI installed: brew install dopplerhq/cli/doppler (Mac)
#                             choco install doppler (Windows)
#                             apt-get install doppler (Linux)
#   - Logged in to Doppler: doppler login
#
###############################################################################

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}═══════════════════════════════════════════════════════════════${NC}"
echo -e "${BLUE}  🔐 MYSER - DOPPLER SECRETS SETUP${NC}"
echo -e "${BLUE}═══════════════════════════════════════════════════════════════${NC}\n"

# Check if Doppler CLI is installed
if ! command -v doppler &> /dev/null; then
    echo -e "${RED}❌ Doppler CLI not found!${NC}"
    echo -e "${YELLOW}Install it:${NC}"
    echo -e "  macOS:   brew install dopplerhq/cli/doppler"
    echo -e "  Windows: choco install doppler"
    echo -e "  Linux:   apt-get install doppler"
    exit 1
fi

# Check if logged in to Doppler
if ! doppler whoami &> /dev/null; then
    echo -e "${RED}❌ Not logged in to Doppler!${NC}"
    echo -e "${YELLOW}Run:${NC} doppler login"
    exit 1
fi

echo -e "${GREEN}✓ Doppler CLI found and logged in${NC}\n"

# Get the project root directory
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_ROOT"

echo -e "${BLUE}📁 Project:${NC} $PROJECT_ROOT\n"

# =========================================================================
# FRONTEND SECRETS (.env.local)
# =========================================================================

echo -e "${BLUE}📝 Setting up frontend secrets (.env.local)...${NC}"

if [ -f ".env.local" ]; then
    echo -e "${YELLOW}⚠️  .env.local already exists!${NC}"
    read -p "   Overwrite? (y/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo -e "${YELLOW}⏭️  Skipping frontend secrets${NC}\n"
    else
        doppler secrets download --project myser --config dev --no-file .env.local
        echo -e "${GREEN}✓ Frontend secrets updated${NC}\n"
    fi
else
    doppler secrets download --project myser --config dev --no-file .env.local
    echo -e "${GREEN}✓ Frontend secrets created${NC}\n"
fi

# =========================================================================
# BACKEND SECRETS (receipt-scan-api/.env.local)
# =========================================================================

echo -e "${BLUE}📝 Setting up backend secrets (receipt-scan-api/.env.local)...${NC}"

if [ -f "receipt-scan-api/.env.local" ]; then
    echo -e "${YELLOW}⚠️  receipt-scan-api/.env.local already exists!${NC}"
    read -p "   Overwrite? (y/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo -e "${YELLOW}⏭️  Skipping backend secrets${NC}\n"
    else
        doppler secrets download --project myser --config api --no-file receipt-scan-api/.env.local
        echo -e "${GREEN}✓ Backend secrets updated${NC}\n"
    fi
else
    doppler secrets download --project myser --config api --no-file receipt-scan-api/.env.local
    echo -e "${GREEN}✓ Backend secrets created${NC}\n"
fi

# =========================================================================
# VALIDATION
# =========================================================================

echo -e "${BLUE}✅ Validating secrets...${NC}\n"

if [ -f "scripts/validate-secrets.js" ]; then
    node scripts/validate-secrets.js
    if [ $? -eq 0 ]; then
        echo -e "\n${GREEN}═══════════════════════════════════════════════════════════════${NC}"
        echo -e "${GREEN}✅ All secrets successfully injected from Doppler!${NC}"
        echo -e "${GREEN}═══════════════════════════════════════════════════════════════${NC}\n"
        echo -e "${BLUE}Next steps:${NC}"
        echo -e "  1. npm install           # Install dependencies"
        echo -e "  2. npm run dev           # Start development server"
        echo -e "\n"
    else
        echo -e "\n${RED}⚠️  Some secrets are invalid!${NC}\n"
        exit 1
    fi
else
    echo -e "${GREEN}✓ Secrets files created (validation script not found)${NC}\n"
fi
