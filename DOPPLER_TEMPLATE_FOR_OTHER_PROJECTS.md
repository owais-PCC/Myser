# Doppler Setup Template - For Your Other Projects

**Use this guide to set up Doppler for your other projects (itemaudit, velocitill, etc.)**

This is a copy of the workflow from Myser - apply it to any project!

---

## 📋 Quick Overview

You'll create the same Doppler + automation setup for other projects:

```
Other Project (e.g., itemaudit)
├── .env.example (template - commit to git)
├── .env.local (actual secrets - gitignored)
├── scripts/
│   ├── setup-secrets-from-doppler.sh (setup script)
│   ├── setup-secrets-from-doppler.ps1 (Windows version)
│   └── validate-secrets.js (validation)
├── DOPPLER_SETUP.md (documentation)
├── NEW_MACHINE_SETUP.md (quick guide)
└── Documentation files...
```

---

## 🚀 Step-by-Step Setup

### Step 1: Create Doppler Project

1. Go to https://dashboard.doppler.com
2. Click **Create Project**
3. Name: `itemaudit` (or your project name)
4. Create default `dev` configuration
5. Save project

### Step 2: Copy Files from Myser

Copy these files to your project:

```bash
# From myser to your project
cp ~/myser/.env.example ~/path/to/itemaudit/.env.example
cp ~/myser/scripts/setup-secrets-from-doppler.sh ~/path/to/itemaudit/scripts/
cp ~/myser/scripts/setup-secrets-from-doppler.ps1 ~/path/to/itemaudit/scripts/
cp ~/myser/scripts/validate-secrets.js ~/path/to/itemaudit/scripts/
```

### Step 3: Customize Setup Scripts

Replace `myser` with your project name in the setup scripts:

**On macOS/Linux:**
```bash
cd ~/path/to/itemaudit
sed -i 's/myser/itemaudit/g' scripts/setup-secrets-from-doppler.sh
```

**On Windows (PowerShell):**
```powershell
(Get-Content scripts/setup-secrets-from-doppler.ps1) -replace 'myser', 'itemaudit' | Set-Content scripts/setup-secrets-from-doppler.ps1
```

### Step 4: Update Validation Script

Edit `scripts/validate-secrets.js` - update the list of required secrets for your project.

Example for itemaudit:
```javascript
const firebasePublic = [
  'NEXT_PUBLIC_FIREBASE_API_KEY',
  'NEXT_PUBLIC_FIREBASE_PROJECT_ID',
  // ... add your specific secrets
];
```

### Step 5: Create Documentation Files

**Copy from myser and customize:**

```bash
cp ~/myser/DOPPLER_SETUP.md ~/path/to/itemaudit/
cp ~/myser/NEW_MACHINE_SETUP.md ~/path/to/itemaudit/
cp ~/myser/DOPPLER_QUICK_START.md ~/path/to/itemaudit/
cp ~/myser/SECRETS.md ~/path/to/itemaudit/
```

Then edit them to reference your project instead of myser.

### Step 6: Create `.env.example` Template

Create `.env.example` with your project's secrets (no real values):

```bash
# Example for itemaudit
# .env.example - Template only, no real secrets!

NEXT_PUBLIC_FIREBASE_API_KEY=your_api_key
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your_project_id
DATABASE_URL=your_database_url
API_KEY=your_api_key
GITHUB_TOKEN=your_github_token
```

### Step 7: Update package.json

Add validation to npm scripts:

```json
{
  "scripts": {
    "dev": "node scripts/validate-secrets.js && next dev",
    "build": "node scripts/validate-secrets.js && next build",
    "start": "next start",
    "validate-secrets": "node scripts/validate-secrets.js"
  }
}
```

### Step 8: Add Secrets to Doppler

Add all your project's secrets to Doppler:

**Via Web UI (easier for first time):**
1. https://dashboard.doppler.com
2. Select your project (e.g., `itemaudit`)
3. Click "Add Secret"
4. Enter each secret name and value

**Via CLI (faster for bulk):**
```bash
doppler secrets set NEXT_PUBLIC_FIREBASE_API_KEY "your_value" --project itemaudit --config dev
doppler secrets set NEXT_PUBLIC_FIREBASE_PROJECT_ID "your_value" --project itemaudit --config dev
# ... repeat for each secret
```

### Step 9: Update .gitignore

Ensure your `.gitignore` includes:

```
# Environment variables (can opt-in for committing if needed)
.env*
!.env.example  # Template is safe to commit
```

### Step 10: Test & Commit

```bash
# Test the setup
./scripts/setup-secrets-from-doppler.sh
npm run validate-secrets

# If successful, commit to git
git add .
git commit -m "Add Doppler secrets management"
git push origin main
```

---

## 📝 Create a Similar README Section

Add this to your project's README.md:

```markdown
## Secrets Management

This project uses [Doppler](https://doppler.com) for centralized secrets management.

### First Time Setup

1. Install Doppler CLI: `brew install dopplerhq/cli/doppler`
2. Login: `doppler login`
3. Clone repo: `git clone <repo-url>`
4. Inject secrets: `./scripts/setup-secrets-from-doppler.sh`
5. Install & run: `npm install && npm run dev`

### On New Machine

```bash
doppler login
git clone <repo-url>
./scripts/setup-secrets-from-doppler.sh
npm install
npm run dev
```

See `NEW_MACHINE_SETUP.md` for detailed instructions.
```

---

## 🔄 Workflow for Your Projects

Once set up, the workflow is identical across all projects:

**First time on a machine:**
```bash
doppler login
git clone https://github.com/owais-PCC/itemaudit.git
./scripts/setup-secrets-from-doppler.sh
npm install
npm run dev
```

**Subsequent clones:**
```bash
git clone https://github.com/owais-PCC/another-project.git
./scripts/setup-secrets-from-doppler.sh
npm install
npm run dev
```

---

## 🎯 Projects to Set Up

Create a checklist for your projects:

- [ ] **itemaudit** - Android audit app
- [ ] **velocitill** - POS system
- [ ] **pcc-invoice-scanner** - Invoice processing
- [ ] **database-builder** - Data management
- [ ] Others as needed...

---

## 📚 Files Summary

### In Every Project

```
your-project/
├── .env.example                           # Template (commit)
├── .env.local                             # Actual secrets (gitignore)
├── scripts/
│   ├── setup-secrets-from-doppler.sh     # Setup script (commit)
│   ├── setup-secrets-from-doppler.ps1    # Windows version (commit)
│   └── validate-secrets.js               # Validation (commit)
├── DOPPLER_SETUP.md                      # Full guide (commit)
├── NEW_MACHINE_SETUP.md                  # Quick setup (commit)
├── DOPPLER_QUICK_START.md               # Reference (commit)
└── SECRETS.md                            # All secrets explained (commit)
```

All scripts and docs should be committed to git. Only `.env.local` is gitignored.

---

## ✅ Checklist

For each new project:

- [ ] Create Doppler project
- [ ] Copy setup scripts
- [ ] Customize script names (replace project name)
- [ ] Update validate-secrets.js for project's secrets
- [ ] Copy documentation files
- [ ] Create .env.example template
- [ ] Update package.json with validation
- [ ] Update .gitignore (ensure .env.local is ignored)
- [ ] Add secrets to Doppler (via UI or CLI)
- [ ] Test: `./scripts/setup-secrets-from-doppler.sh`
- [ ] Test: `npm run validate-secrets`
- [ ] Commit to git

---

## 🎯 Benefits

Once set up for all projects:

✅ **Same workflow everywhere** - Clone → Setup → Run  
✅ **No manual secret management** - Automatic injection  
✅ **Team-friendly** - Add members without sharing `.env` files  
✅ **Secure** - Secrets encrypted in Doppler, `.env.local` gitignored  
✅ **Scalable** - Works for 1 project or 100 projects  
✅ **Consistent** - Every project uses the same structure  

---

## 📞 Quick Reference

**For any Doppler issue:**
```bash
doppler whoami                    # Check login
doppler projects list             # List projects
doppler secrets list --project X  # List secrets
doppler login                     # Re-authenticate
```

**For any setup issue:**
```bash
./scripts/setup-secrets-from-doppler.sh  # Re-run setup
npm run validate-secrets                  # Validate
```

---

## 🚀 Next Steps

1. Set up Doppler for **itemaudit** first (smallest project)
2. Test the workflow
3. Roll out to other projects
4. Update your team on the new process

**Start with one project, then repeat for others!** 🎉

---

**Questions?** Refer to Myser's setup or CLAUDE_DOPPLER_GUIDE.md
