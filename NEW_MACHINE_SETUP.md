# New Machine Setup - Myser Project

**Quick checklist for setting up this project on a new computer**

⏱️ **Time required:** 5 minutes

---

## 🚀 One-Time Setup (New Machine Only)

### Step 1: Install Doppler CLI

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
apt-get install doppler
```

**Verify installation:**
```bash
doppler --version
```

### Step 2: Login to Doppler

```bash
doppler login
```

This opens your browser to authenticate. After login, you're all set!

**Verify:**
```bash
doppler whoami
```

---

## 📦 Clone & Setup (Every New Clone)

### Step 1: Clone Repository

```bash
git clone https://github.com/owais-PCC/myser.git
cd myser
```

### Step 2: Inject All Secrets from Doppler

**On macOS/Linux:**
```bash
./scripts/setup-secrets-from-doppler.sh
```

**On Windows (PowerShell):**
```powershell
.\scripts\setup-secrets-from-doppler.ps1
```

This script:
- ✅ Downloads all secrets from Doppler
- ✅ Creates `.env.local` (gitignored)
- ✅ Validates everything is correct
- ✅ Shows success message

### Step 3: Install Dependencies

```bash
npm install
```

### Step 4: Start Development Server

```bash
npm run dev
```

Opens at: http://localhost:3002

---

## ✅ You're Done!

All secrets are automatically injected. Start coding! 🚀

---

## 🆘 If Something Goes Wrong

### Error: "doppler: command not found"
→ Reinstall Doppler CLI (see Step 1 above)

### Error: "Not authenticated"
→ Run: `doppler login`

### Error: Secrets not found
→ Make sure you logged in: `doppler whoami`

### Script fails
→ Try manually:
```bash
doppler secrets download --project myser --config dev --no-file .env.local
npm run validate-secrets
```

---

## 📚 More Information

- **Full guide:** See `CLAUDE_DOPPLER_GUIDE.md`
- **Doppler details:** See `DOPPLER_SETUP.md`
- **Quick reference:** See `DOPPLER_QUICK_START.md`
- **All secrets:** See `SECRETS.md`

---

## 🎯 Summary

**On a new machine, just run:**

```bash
# 1. Install once
brew install dopplerhq/cli/doppler

# 2. Login once
doppler login

# 3. Then for any clone
git clone https://github.com/owais-PCC/myser.git
cd myser
./scripts/setup-secrets-from-doppler.sh
npm install
npm run dev
```

**Done! All secrets injected automatically.** ✅

No `.env` files to copy, no credentials to share, no manual setup.

---

**That's it!** Enjoy developing 🎉
