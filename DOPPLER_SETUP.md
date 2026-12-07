# Doppler Secrets Management Setup for Myser

**Purpose:** Centralized secrets vault - get all credentials from one place, inject into fresh clones automatically

**Similar to GitHub:** Just like you `git clone` your code, you'll use Doppler to fetch your secrets

---

## 📋 Overview

### Before: Manual Setup ❌
```bash
git clone https://github.com/owais-PCC/myser.git
cd myser
# Manually create .env.local
# Manually paste 10+ secrets from password manager
# Run validation script
# Error: Missing Firebase key...
```

### After: Doppler Setup ✅
```bash
git clone https://github.com/owais-PCC/myser.git
cd myser
./scripts/setup-secrets-from-doppler.sh  # or .ps1 on Windows
# Done! All secrets injected automatically
npm run dev
```

---

## 🚀 Step-by-Step Setup

### Phase 1: Create Doppler Account

1. **Sign Up** (FREE)
   - Go to: https://doppler.com/signup
   - Use GitHub or email
   - Verify email

2. **Create Organization** (if prompted)
   - Name: Your name or company
   - Keep free tier

3. **Create Project**
   - Project Name: `myser`
   - Keep default settings

### Phase 2: Install Doppler CLI

**macOS:**
```bash
brew install dopplerhq/cli/doppler
```

**Windows (Chocolatey):**
```powershell
choco install doppler
```

**Windows (Scoop):**
```powershell
scoop bucket add doppler https://github.com/DopplerHQ/scoop-doppler.git
scoop install doppler
```

**Linux:**
```bash
apt-get install doppler  # or your package manager
```

**Verify:**
```bash
doppler --version
```

### Phase 3: Login to Doppler CLI

```bash
doppler login
```

This opens your browser to authenticate. After login, your credentials are saved locally.

Verify:
```bash
doppler whoami
```

### Phase 4: Add Secrets to Doppler Dashboard

**Web Dashboard:**
1. Go to https://dashboard.doppler.com
2. Select project: `myser`
3. Environment: `dev` (default)
4. Click "Add Secret" for each:

**Frontend Secrets (Doppler Web UI):**
```
NEXT_PUBLIC_FIREBASE_API_KEY = (your value)
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = (your value)
NEXT_PUBLIC_FIREBASE_PROJECT_ID = (your value)
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = (your value)
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID = (your value)
NEXT_PUBLIC_FIREBASE_APP_ID = (your value)
FIREBASE_SERVICE_ACCOUNT = (your JSON value)
ANDROID_SIGNING_KEY_ALIAS = myser_release_key
ANDROID_SIGNING_KEY_PASSWORD = (your password)
ANDROID_SIGNING_STORE_PASSWORD = (your password)
NEXT_PUBLIC_RECEIPT_SCAN_API_URL = (your URL)
```

**OR via CLI (bulk):**

Create a file `doppler-secrets.txt`:
```
NEXT_PUBLIC_FIREBASE_API_KEY=value1
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=value2
...
```

Then:
```bash
cat doppler-secrets.txt | while IFS='=' read -r key value; do
  doppler secrets set "$key" "$value" --project myser --config dev
done
```

### Phase 5: Create "api" Config for Backend (Optional)

If using receipt-scan-api backend:

1. **In Doppler Dashboard:**
   - Select project `myser`
   - Click "Add Configuration"
   - Name: `api` (for backend)
   - Copy secrets from `dev`, delete unnecessary ones

2. **Add backend-only secrets:**
   ```
   FIREBASE_SERVICE_ACCOUNT = (same as frontend)
   ALLOWED_ORIGINS = http://localhost:3002,https://myser-web.vercel.app
   ```

---

## 💻 Using Doppler with Myser

### Quick Start (After First Setup)

```bash
# Clone repo
git clone https://github.com/owais-PCC/myser.git
cd myser

# Inject all secrets from Doppler
./scripts/setup-secrets-from-doppler.sh
# or on Windows:
.\scripts\setup-secrets-from-doppler.ps1

# Install and run
npm install
npm run dev
```

### Manual Secret Injection

If the script doesn't work, manually sync:

```bash
# Download frontend secrets to .env.local
doppler secrets download --project myser --config dev --no-file .env.local

# Download backend secrets
doppler secrets download --project myser --config api --no-file receipt-scan-api/.env.local

# Validate
npm run validate-secrets
```

### Using Doppler with npm scripts

Instead of `.env.local`, run directly with Doppler:

```bash
# Option 1: Use doppler run to inject secrets
doppler run -- npm run dev
doppler run -- npm run build

# Option 2: Export to shell
eval $(doppler secrets download --project myser --config dev --plain)
npm run dev
```

### Using Doppler in CI/CD

**GitHub Actions Example:**

```yaml
name: Build & Deploy

on: [push]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - uses: dopplerhq/doppler-action@v3
        with:
          doppler-token: ${{ secrets.DOPPLER_TOKEN }}
          doppler-project: myser
          doppler-config: dev
      
      - name: Build
        run: npm run build
```

1. Create GitHub secret: `DOPPLER_TOKEN` = your Doppler API token
2. Get token from Doppler Dashboard > Access > Service Tokens

---

## 🔄 Updating Secrets

### In Doppler Web UI

1. Go to https://dashboard.doppler.com
2. Select `myser` project
3. Find secret > click edit
4. Update value
5. **Automatically propagates to all apps using Doppler CLI**

### Via CLI

```bash
# Set or update a secret
doppler secrets set NEXT_PUBLIC_FIREBASE_API_KEY "new_value" --project myser --config dev

# View a secret
doppler secrets get NEXT_PUBLIC_FIREBASE_API_KEY --project myser --config dev

# List all secrets
doppler secrets list --project myser --config dev

# Delete a secret
doppler secrets delete NEXT_PUBLIC_FIREBASE_API_KEY --project myser --config dev
```

---

## 🔐 Security & Access Control

### Personal Use (You Only)
✅ Free tier is perfect
- Just keep your Doppler password secure
- Don't share `doppler login` credentials

### Team Use (Multiple People)
1. In Doppler Dashboard > Team
2. Add team members by email
3. Control permissions per person
4. Each person does: `doppler login` with their own account

### Restrict CI/CD Access
1. Create Service Token (read-only)
2. Use only in GitHub Actions
3. Rotate tokens periodically

---

## 🆘 Troubleshooting

### "Command not found: doppler"
```bash
# Reinstall CLI
# macOS
brew install dopplerhq/cli/doppler

# Windows
choco install doppler

# Linux
apt-get install doppler
```

### "Not authenticated"
```bash
doppler login  # Re-authenticate
doppler whoami # Verify
```

### "Project not found: myser"
```bash
# List all your projects
doppler projects list

# Make sure you created "myser" project in Doppler
```

### Script not running on Windows
```powershell
# Allow script execution
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser

# Then run
.\scripts\setup-secrets-from-doppler.ps1
```

### "No secrets found" when trying to download
```bash
# Make sure you added secrets to Doppler dashboard
doppler secrets list --project myser --config dev

# If empty, add them via web UI or CLI
doppler secrets set KEY "value" --project myser --config dev
```

---

## 📊 Doppler vs Other Tools

| Tool | Cost | Self-Hosted | CLI | GitHub Integration | Best For |
|------|------|-------------|-----|-------------------|----------|
| **Doppler** | Free + paid | ❌ No | ✅ Yes | ✅ Good | General purpose, teams |
| 1Password | Paid | ❌ No | ✅ Yes | ⚠️ Limited | Existing 1Password users |
| Bitwarden | Free | ✅ Yes | ✅ Yes | ⚠️ Limited | Self-hosted preference |
| Vault | Free | ✅ Yes | ✅ Yes | ⚠️ Limited | Enterprise |
| GitHub Secrets | Free | N/A | ❌ No | ✅ Perfect | CI/CD only |
| Git-crypt | Free | ✅ Yes | ✅ Yes | ✅ Good | Minimal dependencies |

---

## ✅ Complete Workflow

### Initial Setup (One Time)
```bash
# 1. Sign up at https://doppler.com/signup
# 2. Install CLI
brew install dopplerhq/cli/doppler
# 3. Login
doppler login
# 4. Create project "myser" in dashboard
# 5. Add all secrets to Doppler
```

### Getting Secrets (Repeat)
```bash
# Clone repo fresh
git clone https://github.com/owais-PCC/myser.git
cd myser

# Inject secrets
./scripts/setup-secrets-from-doppler.sh

# Done!
npm run dev
```

### Updating Secrets (As Needed)
```bash
# In Doppler dashboard or CLI
doppler secrets set KEY "new_value" --project myser --config dev

# Your running apps pick it up immediately if using:
# doppler run -- npm run dev
```

---

## 🎯 Best Practices

### DO ✅
- [ ] Store all secrets in Doppler (don't keep local copies)
- [ ] Use different configs for `dev`, `staging`, `production`
- [ ] Rotate secrets every 90 days
- [ ] Use Service Tokens (read-only) for CI/CD
- [ ] Enable 2FA on Doppler account
- [ ] Audit access logs in Doppler

### DON'T ❌
- [ ] Share your `doppler login` credentials
- [ ] Store secrets in .env files when using Doppler
- [ ] Commit `.env.local` (it's gitignored, good!)
- [ ] Use your personal token in CI/CD (use Service Token)
- [ ] Store plaintext in Slack/email

---

## 📞 Support & Resources

- **Doppler Docs:** https://docs.doppler.com
- **Doppler CLI Reference:** https://docs.doppler.com/docs/cli
- **Doppler Support:** https://doppler.com/support
- **GitHub Integration:** https://docs.doppler.com/docs/github-actions

---

**Next Steps:**
1. Sign up at https://doppler.com/signup
2. Create project: `myser`
3. Add your secrets to Doppler
4. Run: `./scripts/setup-secrets-from-doppler.sh`
5. Start working: `npm run dev`

**Questions?** Check SECRETS.md or SETUP_GUIDE.md
