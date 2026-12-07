# Doppler Quick Start - Myser

**Keep this handy for frequent reference**

---

## 🚀 Fresh Clone Workflow (60 seconds)

```bash
git clone https://github.com/owais-PCC/myser.git
cd myser
./scripts/setup-secrets-from-doppler.sh  # (or .ps1 on Windows)
npm install
npm run dev
```

---

## 📌 Common Commands

### View All Secrets
```bash
doppler secrets list --project myser --config dev
```

### Update a Secret
```bash
doppler secrets set NEXT_PUBLIC_FIREBASE_API_KEY "new_value" \
  --project myser --config dev
```

### Download Secrets Locally
```bash
doppler secrets download --project myser --config dev --no-file .env.local
```

### Run with Doppler (without .env file)
```bash
doppler run -- npm run dev
doppler run -- npm run build
```

### Login Again
```bash
doppler login
doppler whoami  # Verify
```

---

## 📍 Files & Locations

| What | Where | Committed? | Purpose |
|------|-------|-----------|---------|
| Setup script (Linux/Mac) | `scripts/setup-secrets-from-doppler.sh` | ✅ Yes | Auto-inject secrets |
| Setup script (Windows) | `scripts/setup-secrets-from-doppler.ps1` | ✅ Yes | Auto-inject secrets |
| Doppler guide | `DOPPLER_SETUP.md` | ✅ Yes | Full documentation |
| Secrets template | `.env.example` | ✅ Yes | No real values |
| Actual secrets | `.env.local` | ❌ No (gitignored) | Temporary, not needed |
| Doppler vault | https://dashboard.doppler.com | 🔐 Private | Source of truth |

---

## 🔑 Secrets in Doppler Dashboard

### Frontend Config (`dev`)
```
NEXT_PUBLIC_FIREBASE_API_KEY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
NEXT_PUBLIC_FIREBASE_PROJECT_ID
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID
FIREBASE_SERVICE_ACCOUNT
ANDROID_SIGNING_KEY_ALIAS
ANDROID_SIGNING_KEY_PASSWORD
ANDROID_SIGNING_STORE_PASSWORD
NEXT_PUBLIC_RECEIPT_SCAN_API_URL
```

### Backend Config (`api`) - Optional
```
FIREBASE_SERVICE_ACCOUNT
ALLOWED_ORIGINS
```

---

## ❓ Common Issues

| Problem | Solution |
|---------|----------|
| "doppler: command not found" | Install: `brew install dopplerhq/cli/doppler` |
| "Not authenticated" | Run: `doppler login` |
| "Project not found" | Create in Doppler dashboard |
| "No secrets" | Add them in Doppler web UI |
| Script won't run (Windows) | `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` |
| Secrets not updating | Restart: `npm run dev` |

---

## 🎯 One-Time Setup Checklist

- [ ] Sign up: https://doppler.com/signup
- [ ] Install CLI: `brew install dopplerhq/cli/doppler` (macOS)
- [ ] Login: `doppler login`
- [ ] Create project: `myser` (in Doppler dashboard)
- [ ] Add all secrets (in Doppler dashboard)
- [ ] Test script: `./scripts/setup-secrets-from-doppler.sh`
- [ ] Verify: `npm run validate-secrets`
- [ ] Save this file for reference!

---

## 🔄 Recurring Tasks

### Weekly
- Nothing! Doppler handles it

### Monthly
- Review who has access (Doppler Team settings)
- Check for any security warnings

### Quarterly (Every 3 months)
- Rotate Firebase keys: `doppler secrets set` in Doppler
- Review secret usage logs in Doppler

### Annually
- Regenerate Android signing key (if needed)
- Review all team members' access

---

## 💾 Backup Checklist

**Critical:** Back up in secure location
- [ ] `~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks` (Android key)
- [ ] Doppler account (use 2FA)
- [ ] Original Firebase service account JSON (download from Firebase)

---

**Need help?** See `DOPPLER_SETUP.md` for full guide
