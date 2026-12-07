# Myser - Complete Setup & Secrets Management Guide

**Last Updated:** 2026-11-14  
**Project:** myser (com.owais.myser)  
**Developer:** Owais Khan (@owais-PCC)

---

## 🎯 Quick Start

```bash
# 1. Navigate to project
cd ~/myser

# 2. Create secrets file
cp .env.example .env.local

# 3. Fill in secrets (see SECRETS.md for details)
# - Firebase configuration
# - Android signing credentials
# - Service account key

# 4. Validate secrets
npm run validate-secrets

# 5. Run development server
npm run dev  # Starts on http://localhost:3002
```

---

## 📁 Project Structure

```
myser/
├── src/                          # Next.js frontend (React 19 + TypeScript)
│   ├── app/                     # Next.js app router
│   ├── components/              # React components
│   ├── context/                 # React context (auth, etc.)
│   └── lib/                     # Utilities (firebase.ts, etc.)
│
├── android/                     # Capacitor Android native
│   └── app/
│       └── build.gradle         # Android build config (uses env vars)
│
├── ios/                         # Capacitor iOS native
│
├── receipt-scan-api/            # Vercel serverless backend
│   └── api/
│       ├── ocr.ts              # Receipt OCR endpoint
│       └── firebaseAdmin.ts     # Firebase admin init
│
├── scripts/                     # Utility scripts
│   └── validate-secrets.js      # Secrets validation
│
├── .env.example                 # Frontend secrets template (SAFE)
├── .env.local                   # Frontend secrets (GITIGNORED)
├── receipt-scan-api/.env.example # Backend secrets template (SAFE)
├── SECRETS.md                   # Detailed secrets documentation
├── SETUP_GUIDE.md              # This file
├── package.json                 # Frontend dependencies + scripts
├── capacitor.config.ts         # Capacitor configuration
└── next.config.ts              # Next.js configuration
```

---

## 🔐 Secrets Setup (Step by Step)

### Phase 1: Frontend Setup

1. **Create `.env.local`:**
   ```bash
   cp .env.example .env.local
   ```

2. **Get Firebase Frontend Keys:**
   - Go to [Firebase Console](https://console.firebase.google.com)
   - Select your "Myser" project
   - Click ⚙️ Project Settings
   - Go to "Your apps" section
   - Click Web app (should see your domain)
   - Copy these values into `.env.local`:
     - `apiKey` → `NEXT_PUBLIC_FIREBASE_API_KEY`
     - `authDomain` → `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
     - `projectId` → `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
     - `storageBucket` → `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
     - `messagingSenderId` → `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
     - `appId` → `NEXT_PUBLIC_FIREBASE_APP_ID`

3. **Run development server:**
   ```bash
   npm run dev
   ```
   Should see: `✓ Ready in X ms` without authentication errors

### Phase 2: Backend Setup (Optional, needed for receipt scanning)

1. **Create `receipt-scan-api/.env.local`:**
   ```bash
   cp receipt-scan-api/.env.example receipt-scan-api/.env.local
   ```

2. **Get Firebase Service Account:**
   - Firebase Console > Project Settings > Service Accounts tab
   - Click "Generate New Private Key"
   - You'll get a JSON file with:
     ```json
     {
       "type": "service_account",
       "project_id": "...",
       "private_key": "...",
       ...
     }
     ```
   - Convert to single line: `jq -c . serviceAccountKey.json`
   - Copy to `receipt-scan-api/.env.local`:
     ```
     FIREBASE_SERVICE_ACCOUNT={"type":"service_account",...}
     ```

### Phase 3: Android Setup (Optional, needed for APK builds)

1. **Locate signing key:**
   ```
   ~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks
   ```

2. **Add to `.env.local`:**
   ```
   ANDROID_SIGNING_KEY_ALIAS=myser_release_key
   ANDROID_SIGNING_KEY_PASSWORD=<your_password>
   ANDROID_SIGNING_STORE_PASSWORD=<your_password>
   ```

3. **Verify keystore:**
   ```bash
   keytool -list -v -keystore ~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks
   # Should list your signing key
   ```

---

## ✅ Validation

### Run Secrets Validation

```bash
npm run validate-secrets
```

Should output:
```
============================================================
🔐 MYSER SECRETS VALIDATION
============================================================

Firebase Frontend Configuration (PUBLIC)
  ✓ NEXT_PUBLIC_FIREBASE_API_KEY: ...
  ✓ NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: ...
  ...

Firebase Backend Service Account (SECRET)
  ✓ FIREBASE_SERVICE_ACCOUNT: Valid JSON

Android Signing Configuration (SECRET)
  ✓ ANDROID_SIGNING_KEY_ALIAS: ***
  ✓ ANDROID_SIGNING_KEY_PASSWORD: ***
  ✓ Keystore file found: ...

============================================================
VALIDATION SUMMARY
✅ All required secrets are properly configured!
```

### Manual Verification

```bash
# Test frontend
npm run dev
# Should start without errors on http://localhost:3002

# Test backend (if using receipt-scan-api)
cd receipt-scan-api
npm install
npm run dev  # Should start serverless function

# Test Android build
npx cap sync android
cd android
./gradlew assembleDebug  # Should succeed
```

---

## 🚀 Development Workflow

### Local Development

```bash
# Start frontend dev server
npm run dev
# Opens http://localhost:3002

# In another terminal, start backend (optional)
cd receipt-scan-api
npm run dev

# To sync changes to Android/iOS native code:
npx cap sync
```

### Building for Production

```bash
# Validate secrets first
npm run validate-secrets

# Build Next.js for production
npm run build

# Build Android APK
npx cap sync android
cd android
./gradlew assembleRelease  # Uses ANDROID_SIGNING_* env vars

# Built APK location: android/app/build/outputs/apk/release/app-release.apk
```

### Deploying to Vercel

1. **Connect GitHub repository:**
   - Go to [Vercel Dashboard](https://vercel.com)
   - Import > Connect GitHub repo (owais-PCC/myser)

2. **Set environment variables:**
   - Project Settings > Environment Variables
   - Add all secrets from `.env.local`
   - One per variable (no `.env` file needed)

3. **Deploy:**
   ```bash
   git push origin main
   # Vercel automatically deploys on push
   ```

---

## 📱 Mobile Testing

### Android Device Testing

```bash
# Build debug APK
npx cap sync android
cd android
./gradlew assembleDebug

# Install on connected device
adb install -r android/app/build/outputs/apk/debug/app-debug.apk

# Or use Capacitor's live reload
npx cap run android  # Hot reload on file changes
```

### iOS Simulator

```bash
# Sync to iOS
npx cap sync ios

# Open Xcode and run
open ios/App/App.xcworkspace

# Or use Capacitor CLI
npx cap run ios
```

---

## 🔄 Updating Secrets

### Rotating Firebase Keys (if compromised)

1. Go to Firebase Console > Project Settings > API keys
2. Delete the compromised key
3. Create a new key
4. Update `.env.local` with new values
5. Update Vercel environment variables
6. Restart services: `npm run dev`

### Rotating Android Signing Key

If compromised, you need a new keystore:

```bash
# Generate new keystore
keytool -genkey -v -keystore myser-release-new.jks \
  -keyalg RSA -keysize 2048 -validity 36500 \
  -alias myser_release_key

# Backup old keystore securely first!
cp ~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks \
   ~/Documents/Myser-Signing-KEEP-SAFE/myser-release-OLD-BACKUP.jks

# Use new keystore
mv myser-release-new.jks ~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks

# Update passwords in .env.local
```

⚠️ **Critical:** Losing the keystore means you can't update the app on Google Play. Always backup!

---

## ⚠️ Security Best Practices

### DO ✅

- [ ] Use `.env.local` for all secrets (gitignored)
- [ ] Use `.env.example` for templates only (committed)
- [ ] Rotate Firebase keys annually
- [ ] Backup Android keystore to secure location
- [ ] Use environment variables in CI/CD
- [ ] Review SECRETS.md regularly
- [ ] Never share `.env.local` or keystore files
- [ ] Keep secrets out of logs and error messages

### DON'T ❌

- [ ] Commit `.env.local` to git
- [ ] Hardcode secrets in source code
- [ ] Share secrets in Slack, email, or chat
- [ ] Log sensitive values to console
- [ ] Use the same secrets across multiple projects
- [ ] Store keystore in cloud drives without encryption
- [ ] Share Firebase service account with frontend code
- [ ] Commit keystore file to git

---

## 🆘 Troubleshooting

### "FIREBASE_SERVICE_ACCOUNT env var is not set"

```bash
# Check .env.local exists
ls -la .env.local

# Check it has the variable
grep FIREBASE_SERVICE_ACCOUNT .env.local

# Restart dev server
npm run dev
```

### Android build fails: "keystore not found" or wrong password

```bash
# Check keystore exists
ls ~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks

# Verify password with keytool
keytool -list -v -keystore ~/Documents/Myser-Signing-KEEP-SAFE/myser-release.jks

# Check .env.local has passwords
grep ANDROID_SIGNING .env.local
```

### Firebase says "Invalid API key"

```bash
# Re-copy values from Firebase Console
# Make sure you got:
# - apiKey (NOT project_id)
# - authDomain (NOT projectId)

# Test with curl
curl "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=YOUR_API_KEY"
# Should get a proper response
```

---

## 📚 Additional Resources

- **Firebase Setup:** [Firebase Console](https://console.firebase.google.com)
- **Capacitor Docs:** [capacitorjs.com](https://capacitorjs.com)
- **Next.js Docs:** [nextjs.org](https://nextjs.org)
- **Android Build:** See `android/app/build.gradle`
- **Vercel Deployment:** [vercel.com](https://vercel.com)

---

## 📝 Files to Review

1. **SECRETS.md** - Detailed secrets reference and rotating guide
2. **HANDOFF.md** - Project handoff documentation
3. **.env.example** - Frontend secrets template
4. **receipt-scan-api/.env.example** - Backend secrets template
5. **scripts/validate-secrets.js** - Validation script

---

**Questions?** See SECRETS.md or refer to HANDOFF.md for project context.
