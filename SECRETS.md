# Myser - Secrets Management Guide

**Project Name:** myser  
**Secrets Location:** `.env.local` (gitignored, never committed)  
**Template:** `.env.example` (safe to commit, no real values)  
**Sensitive Files:**
- Android signing key: `~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks`
- GitHub token: Store in credential manager or CI/CD secrets

---

## 📋 All Secrets Reference

### 1. Firebase Frontend Configuration (PUBLIC)
**Sensitivity:** 🟡 PUBLIC (client-side exposure is expected)  
**Where to get:** Firebase Console > Project Settings > Your apps > Web  
**Used by:** `src/lib/firebase.ts`

```
NEXT_PUBLIC_FIREBASE_API_KEY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
NEXT_PUBLIC_FIREBASE_PROJECT_ID
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID
```

**Note:** These are safe to expose - Firebase handles access control server-side via security rules.

---

### 2. Firebase Backend Service Account (SECRET)
**Sensitivity:** 🔴 HIGHLY SENSITIVE - Server-side only  
**Where to get:** Firebase Console > Project Settings > Service Accounts  
**Instructions:**
1. Go to Firebase Console
2. Click "Project Settings" (gear icon)
3. Switch to "Service Accounts" tab
4. Click "Generate New Private Key"
5. Copy the entire JSON output
6. Add to `.env.local` as single-line JSON: `FIREBASE_SERVICE_ACCOUNT={"type":"...","project_id":"...","private_key":"..."}`

**Used by:** `receipt-scan-api/lib/firebaseAdmin.ts`  
**Important:** 
- Never commit to git
- Regenerate if compromised
- Only needed for backend API

---

### 3. Android Signing Certificate (SECRET)
**Sensitivity:** 🔴 HIGHLY SENSITIVE - Controls app release signing  
**Location:** `~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks`

```
ANDROID_SIGNING_KEY_ALIAS=myser_release_key
ANDROID_SIGNING_KEY_PASSWORD=<from keystore backup>
ANDROID_SIGNING_STORE_PASSWORD=<from keystore backup>
```

**Important:**
- Keep `myser-release.jks` in `~/Documents/Myser-Signing-KEEP-SAFE/`
- Passwords stored in `.env.local` only
- Backup this keystore securely - losing it means you can't update the app
- Use `BACKUP_LOCATION` in notes below

**Gradle Build Usage:**
```gradle
// android/app/build.gradle (uses env vars at build time)
signingConfigs {
    release {
        storeFile file("../myser-release.jks")
        storePassword System.getenv("ANDROID_SIGNING_STORE_PASSWORD")
        keyAlias System.getenv("ANDROID_SIGNING_KEY_ALIAS")
        keyPassword System.getenv("ANDROID_SIGNING_KEY_PASSWORD")
    }
}
```

---

### 4. Receipt Scan API Endpoint
**Sensitivity:** 🟡 PUBLIC (but points to your backend)  
**Where to get:** Vercel deployment URL or your server  

```
NEXT_PUBLIC_RECEIPT_SCAN_API_URL=https://your-vercel-domain.vercel.app/api
```

---

## 🔧 Setup Instructions

### Initial Setup (First Time)

1. **Create `.env.local`** from template:
   ```bash
   cd ~/myser
   cp .env.example .env.local
   ```

2. **Fill in Firebase Frontend Values:**
   - Go to [Firebase Console](https://console.firebase.google.com)
   - Select your Myser project
   - Go to Project Settings (⚙️)
   - Copy each public value into `.env.local`

3. **Fill in Firebase Service Account:**
   - Same Firebase Console > Project Settings
   - Switch to "Service Accounts" tab
   - Click "Generate New Private Key"
   - Copy entire JSON as single line (use `jq -c .` to compact)

4. **Fill in Android Signing Credentials:**
   - Open `~/Documents/Myser-Signing-KEEP-SAFE/` 
   - Look for any backup notes or password files (if they exist)
   - Add to `.env.local`

5. **Test Setup:**
   ```bash
   npm install
   npm run dev  # Should start without errors
   ```

---

## 🚀 For Different Environments

### Local Development
- Use `.env.local` (gitignored)
- Reload with `npm run dev`

### Staging/Production Vercel Deployment
- Set environment variables in Vercel Dashboard:
  1. Go to Vercel > myser project > Settings > Environment Variables
  2. Add each secret individually (Vercel will handle them securely)
  3. No `.env.local` needed on Vercel

### CI/CD (GitHub Actions)
- Store secrets in GitHub > Repository > Settings > Secrets and variables
- Use `${{ secrets.VARIABLE_NAME }}` in workflow files
- Never log or expose secrets in CI output

---

## ⚠️ Security Checklist

- [ ] `.env.local` is in `.gitignore` ✓ (already configured)
- [ ] No secrets in `.env.example`
- [ ] Never commit `myser-release.jks` to git (it's backed up separately)
- [ ] Android keystore has a backup in a secure location
- [ ] Firebase service account key is regenerated annually
- [ ] Vercel environment variables are set (don't copy `.env.local` there)
- [ ] No secrets in logs or error messages
- [ ] Sensitive files are not shared in Slack/email

---

## 🔄 Rotating Secrets

### Rotating Firebase API Key
If compromised:
1. Firebase Console > Project Settings > API keys
2. Delete compromised key
3. Create new key
4. Update `.env.local` and Vercel

### Rotating Android Signing Key
If compromised:
1. Generate new keystore: `keytool -genkey -v -keystore myser-release-new.jks ...`
2. Update build.gradle to use new keystore
3. Update passwords in `.env.local`
4. Store backup securely

### Rotating Firebase Service Account
If compromised:
1. Firebase Console > Service Accounts
2. Disable old key
3. Generate new private key
4. Update `FIREBASE_SERVICE_ACCOUNT` in all environments

---

## 📍 Backup & Recovery

### Critical Backup: Android Signing Key
**Location:** `~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks`  
**Backup To:** 
- Encrypted external drive
- Secure password manager (1Password, Bitwarden, etc.)
- Corporate vault if applicable

**Recovery Steps:**
1. Restore `myser-release.jks` from backup
2. Restore passwords from password manager
3. Update `.env.local`

### Critical Backup: Firebase Service Account
**Location:** `.env.local` (FIREBASE_SERVICE_ACCOUNT)  
**Backup To:** 
- Secure password manager
- Corporate vault
- Keep original JSON from Firebase Console backup

---

## 🧪 Verifying Secrets Are Correct

```bash
# Test Firebase connectivity
npm run dev
# Should connect without auth errors

# Test Android build (requires Android SDK)
npx cap sync android
cd android
./gradlew assembleDebug  # Should succeed

# Check env vars are loaded (dev only)
node -e "console.log(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID)"
```

---

## 📞 Troubleshooting

### "FIREBASE_SERVICE_ACCOUNT env var is not set"
- Check `.env.local` exists with `FIREBASE_SERVICE_ACCOUNT` value
- Restart `npm run dev`

### Android build fails: "keystore not found"
- Check `ANDROID_SIGNING_KEY_PASSWORD` and `ANDROID_SIGNING_STORE_PASSWORD` are set
- Verify `~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks` exists
- Run: `export $(cat .env.local | xargs) && ./gradlew assembleDebug`

### Firebase auth not working
- Verify all `NEXT_PUBLIC_FIREBASE_*` values are correct
- Check Firebase project has Authentication enabled
- Verify security rules allow your domain

---

## 📝 Notes

- **Never** use `console.log()` to debug secrets
- **Never** share `.env.local` or keystore files in Slack/email
- **Always** use environment variables - never hardcode secrets
- **Review** this file quarterly for security updates
- **Rotate** Firebase service account annually as best practice

---

**Last Updated:** 2026-11-14  
**Maintained By:** Owais Khan (owais-PCC)
