# Claude Code - Doppler Secrets Setup Guide

**For:** Future Claude Code instances working with this project (or similar projects)  
**Purpose:** Automate secrets management via Doppler for all projects  
**Last Updated:** 2026-11-16

---

## 🎯 Quick Summary

This project uses **Doppler** for centralized secrets management. Instead of storing `.env` files locally, all secrets live in Doppler vault and are injected automatically.

**The flow:**
```
Doppler Vault (Source of Truth)
    ↓
Setup Script (./scripts/setup-secrets-from-doppler.sh)
    ↓
.env.local (Local, gitignored)
    ↓
npm run dev ✅
```

---

## 📋 For Claude Code - If You're Asked to Set Up Secrets

### Instructions for Claude Code Instances

If a user asks you to "set up secrets" or "add credentials" to this project:

1. **Check if Doppler is configured:**
   ```bash
   doppler whoami
   ```
   If logged in, proceed to step 3.

2. **If not logged in, ask user:**
   - "Is Doppler already set up for this project?"
   - If YES: `doppler login`
   - If NO: "Set up Doppler account at https://doppler.com/signup first"

3. **Once Doppler is ready, ask for secrets:**
   - Collect secrets from user (Firebase keys, API credentials, etc.)
   - **NEVER display secrets in chat or logs**
   - Add them to Doppler via CLI using `--stdin` method

4. **Example safe addition:**
   ```bash
   # Read secret securely (no display)
   echo "$SECRET_VALUE" | doppler secrets set SECRET_NAME --stdin --project myser --config dev
   ```

5. **Verify and test:**
   ```bash
   cd ~/myser
   ./scripts/setup-secrets-from-doppler.sh
   npm run validate-secrets
   npm run dev
   ```

---

## 🔄 For Other Projects - Template to Follow

### Create the Same Setup for Another Project

If you want to set up Doppler for another project (e.g., "itemaudit", "velocitill"):

**Step 1: Create Doppler Project**
```bash
# In Doppler Dashboard
# Create new project with your project name
# Create "dev" config
```

**Step 2: Copy Doppler Setup Files**
```bash
# In your new project directory
cp ~/myser/.env.example .env.example      # Template file
cp ~/myser/DOPPLER_SETUP.md DOPPLER_SETUP.md  # Documentation
cp ~/myser/DOPPLER_QUICK_START.md DOPPLER_QUICK_START.md
cp ~/myser/SECRETS.md SECRETS.md
```

**Step 3: Create Setup Scripts**

Create `scripts/setup-secrets-from-doppler.sh` (copy from myser and customize project name)

Replace `myser` with your project name:
```bash
sed -i 's/myser/YOUR_PROJECT_NAME/g' scripts/setup-secrets-from-doppler.sh
```

**Step 4: Update package.json**

Add validation to npm scripts (copy from myser package.json):
```json
{
  "scripts": {
    "dev": "node scripts/validate-secrets.js && <your-dev-command>",
    "build": "node scripts/validate-secrets.js && <your-build-command>",
    "validate-secrets": "node scripts/validate-secrets.js"
  }
}
```

**Step 5: Add Secrets to Doppler Dashboard**

Add all project-specific secrets via:
- https://dashboard.doppler.com (web UI), OR
- `doppler secrets set KEY VALUE --project YOUR_PROJECT_NAME --config dev`

**Step 6: Test**
```bash
./scripts/setup-secrets-from-doppler.sh
npm run validate-secrets
npm run dev
```

---

## 💻 Cloning This Repo on a New Machine

### What to Do When Cloning on a Different Computer

**Complete workflow for a fresh machine:**

#### Step 1: Initial Setup (One Time)
```bash
# Install Doppler CLI
brew install dopplerhq/cli/doppler        # macOS
# OR
choco install doppler                      # Windows
# OR
apt-get install doppler                    # Linux

# Login to Doppler
doppler login
# (Opens browser to authenticate)
```

#### Step 2: Clone Repository
```bash
git clone https://github.com/owais-PCC/myser.git
cd myser
```

#### Step 3: Inject Secrets from Doppler
```bash
# Run the setup script
./scripts/setup-secrets-from-doppler.sh
# or on Windows:
.\scripts\setup-secrets-from-doppler.ps1

# This creates .env.local with all secrets from Doppler
# .env.local is gitignored, only created locally
```

#### Step 4: Validate & Run
```bash
npm install
npm run validate-secrets
npm run dev
```

**That's it!** ✅ You now have all secrets injected.

---

## 🔐 Security Principles

### DO ✅
- [ ] Use Doppler for all secrets
- [ ] Commit `.env.example` (templates only)
- [ ] Gitignore `.env.local` (done)
- [ ] Use `--stdin` for CLI secret input
- [ ] Log in to Doppler on each machine
- [ ] Rotate secrets regularly

### DON'T ❌
- [ ] Commit `.env.local` to git
- [ ] Display secrets in terminal/chat
- [ ] Share doppler login credentials
- [ ] Hardcode secrets in code
- [ ] Email `.env` files

---

## 🆘 Troubleshooting

### "doppler: command not found"
```bash
# Reinstall CLI
brew install dopplerhq/cli/doppler
choco install doppler
apt-get install doppler
```

### "Not authenticated"
```bash
doppler login
```

### "Project not found: myser"
```bash
# Make sure project exists in Doppler dashboard
# Create if needed: https://dashboard.doppler.com
doppler projects list
```

### Script fails with "secrets not found"
```bash
# Check secrets exist in Doppler
doppler secrets list --project myser --config dev

# Add missing ones
doppler secrets set KEY VALUE --project myser --config dev
```

### .env.local not created
```bash
# Run script with verbose output
bash -x ./scripts/setup-secrets-from-doppler.sh

# Or manually download
doppler secrets download --project myser --config dev --no-file .env.local
```

---

## 📚 Key Files Reference

| File | Purpose | Commit? |
|------|---------|---------|
| `.env.example` | Secrets template (safe) | ✅ Yes |
| `.env.local` | Actual secrets (gitignored) | ❌ No |
| `DOPPLER_SETUP.md` | Full Doppler guide | ✅ Yes |
| `DOPPLER_QUICK_START.md` | Quick reference | ✅ Yes |
| `SECRETS.md` | Detailed secrets reference | ✅ Yes |
| `scripts/setup-secrets-from-doppler.sh` | Setup script (Linux/Mac) | ✅ Yes |
| `scripts/setup-secrets-from-doppler.ps1` | Setup script (Windows) | ✅ Yes |
| `scripts/validate-secrets.js` | Validation script | ✅ Yes |

---

## 🔄 Typical Workflows

### Local Development
```bash
# First time
./scripts/setup-secrets-from-doppler.sh
npm install
npm run dev

# Subsequent times (secrets already in .env.local)
npm run dev
```

### After Pulling New Code
```bash
# Just run dev, .env.local is already there
npm run dev
```

### After Updating Secrets in Doppler
```bash
# Re-inject to pick up new values
./scripts/setup-secrets-from-doppler.sh
npm run dev
```

### On New Machine
```bash
# Full setup
doppler login
git clone <repo>
cd <project>
./scripts/setup-secrets-from-doppler.sh
npm install
npm run dev
```

---

## 🎯 For Teams

### Adding New Team Members

1. **In Doppler Dashboard:**
   - Go to Team > Invite
   - Add team member email
   - They accept invitation

2. **New member setup:**
   ```bash
   doppler login
   git clone <repo>
   ./scripts/setup-secrets-from-doppler.sh
   npm run dev
   ```

3. **No need to share `.env` files!** ✅

---

## 📞 Reference Links

- **Doppler Docs:** https://docs.doppler.com
- **Doppler CLI:** https://docs.doppler.com/docs/cli
- **Project Docs:**
  - DOPPLER_SETUP.md - Complete setup guide
  - DOPPLER_QUICK_START.md - Quick reference
  - SECRETS.md - All secrets explained
  - SETUP_GUIDE.md - General setup

---

## ✅ Checklist for New Machines

When cloning on a new computer:

- [ ] Install Doppler CLI (`brew install dopplerhq/cli/doppler`)
- [ ] Login to Doppler (`doppler login`)
- [ ] Clone repository (`git clone https://github.com/owais-PCC/myser.git`)
- [ ] Inject secrets (`./scripts/setup-secrets-from-doppler.sh`)
- [ ] Validate (`npm run validate-secrets`)
- [ ] Install deps (`npm install`)
- [ ] Run dev (`npm run dev`)
- [ ] Verify it works (check http://localhost:3002)

---

## 🚀 Summary

**This project uses Doppler for secrets management:**

1. **Developer experience:** `./scripts/setup-secrets-from-doppler.sh` → All secrets injected ✅
2. **Security:** No `.env` files in git, all in encrypted Doppler vault ✅
3. **Scalability:** Add team members without sharing credentials ✅
4. **Multi-machine:** Same workflow on any computer ✅

**New machines just need:**
- Doppler CLI installed
- `doppler login` (authenticate once)
- `./scripts/setup-secrets-from-doppler.sh` (inject secrets)
- Ready to go! 🎉

---

**Questions?** See DOPPLER_SETUP.md for detailed guide or DOPPLER_QUICK_START.md for quick reference.
