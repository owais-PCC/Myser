#!/usr/bin/env node

/**
 * Myser Secrets Validation Script
 *
 * Validates that all required secrets are properly configured
 * Run with: node scripts/validate-secrets.js
 */

const fs = require('fs');
const path = require('path');

// ANSI color codes
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function logHeader(title) {
  console.log('\n' + '='.repeat(60));
  log(title, 'blue');
  console.log('='.repeat(60));
}

function checkSecret(name, value, isSensitive = false) {
  if (!value) {
    log(`  ✗ ${name}: NOT SET`, 'red');
    return false;
  }

  const displayValue = isSensitive ? '***' : value.substring(0, 20) + '...';
  log(`  ✓ ${name}: ${displayValue}`, 'green');
  return true;
}

function validateJSON(jsonString, name) {
  try {
    JSON.parse(jsonString);
    log(`  ✓ ${name}: Valid JSON`, 'green');
    return true;
  } catch (e) {
    log(`  ✗ ${name}: Invalid JSON - ${e.message}`, 'red');
    return false;
  }
}

function main() {
  logHeader('🔐 MYSER SECRETS VALIDATION');

  // Load env file if it exists
  const envPath = path.join(__dirname, '..', '.env.local');
  const envExists = fs.existsSync(envPath);

  if (!envExists) {
    log('\n⚠️  .env.local not found!', 'yellow');
    log('   Create it with: cp .env.example .env.local\n', 'yellow');
    return false;
  }

  // Load env vars from .env.local
  const envContent = fs.readFileSync(envPath, 'utf-8');
  const envVars = {};

  envContent.split('\n').forEach(line => {
    if (line.trim() && !line.startsWith('#')) {
      const [key, ...valueParts] = line.split('=');
      if (key && valueParts.length > 0) {
        envVars[key.trim()] = valueParts.join('=').trim();
      }
    }
  });

  let allValid = true;

  // Check Firebase Frontend Secrets
  logHeader('Firebase Frontend Configuration (PUBLIC)');
  const firebasePublic = [
    'NEXT_PUBLIC_FIREBASE_API_KEY',
    'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN',
    'NEXT_PUBLIC_FIREBASE_PROJECT_ID',
    'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET',
    'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
    'NEXT_PUBLIC_FIREBASE_APP_ID',
  ];

  firebasePublic.forEach(key => {
    if (!checkSecret(key, envVars[key])) allValid = false;
  });

  // Check Firebase Service Account
  logHeader('Firebase Backend Service Account (SECRET)');
  const serviceAccount = envVars['FIREBASE_SERVICE_ACCOUNT'];
  if (!serviceAccount) {
    log('  ✗ FIREBASE_SERVICE_ACCOUNT: NOT SET', 'red');
    allValid = false;
  } else if (!validateJSON(serviceAccount, 'FIREBASE_SERVICE_ACCOUNT')) {
    allValid = false;
  }

  // Check Android Signing
  logHeader('Android Signing Configuration (SECRET)');
  const androidSecrets = [
    'ANDROID_SIGNING_KEY_ALIAS',
    'ANDROID_SIGNING_KEY_PASSWORD',
    'ANDROID_SIGNING_STORE_PASSWORD',
  ];

  androidSecrets.forEach(key => {
    if (!checkSecret(key, envVars[key], true)) allValid = false;
  });

  // Check Android Keystore File
  const keystorePath = path.join(process.env.USERPROFILE || process.env.HOME,
    'Documents', 'Myser-Signing-KEEP-SAFE', 'myser-release.jks');

  if (fs.existsSync(keystorePath)) {
    log(`  ✓ Keystore file found: ${keystorePath}`, 'green');
  } else {
    log(`  ✗ Keystore file not found: ${keystorePath}`, 'red');
    allValid = false;
  }

  // Check API Endpoints
  logHeader('API Configuration');
  checkSecret('NEXT_PUBLIC_RECEIPT_SCAN_API_URL', envVars['NEXT_PUBLIC_RECEIPT_SCAN_API_URL']);

  // Summary
  logHeader('VALIDATION SUMMARY');

  if (allValid) {
    log('\n✅ All required secrets are properly configured!\n', 'green');
    log('You can now run: npm run dev\n', 'cyan');
    return true;
  } else {
    log('\n❌ Some secrets are missing or invalid!\n', 'red');
    log('See SECRETS.md for setup instructions\n', 'yellow');
    return false;
  }
}

// Run validation
const success = main();
process.exit(success ? 0 : 1);
