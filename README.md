# Myser — Personal Budget & Expense Tracker

Myser is a cross-platform personal financial tracking application built with Next.js, React, SQLite (`sql.js`), Firebase, and Capacitor.

> **Direction (Dec 2026):** Myser is becoming a standalone accounting app (individuals, then small businesses) on Cloudflare Workers + D1, a React web app and a Flutter app for Android and iPhone. The Capacitor app in this repo is frozen as the beta (git tag `capacitor-beta-final`). See [ACCOUNTING_PLATFORM_PLAN.md](./ACCOUNTING_PLATFORM_PLAN.md).

## 📚 Project Guides & Documentation

- 🧭 **[Accounting Platform Plan](./ACCOUNTING_PLATFORM_PLAN.md)**: Current architecture, decisions and phased roadmap. Supersedes the desktop and iOS plans below where they conflict.

- 📐 **[Decisions (ADR)](./docs/ADR.md)**, **[Ledger data model](./docs/ledger-data-model.md)** and **[API contract](./docs/openapi.yaml)** for the new platform. Its code is in [`api/`](./api/README.md) and [`web/`](./web/README.md).

- 🛠️ **[Production Readiness, Audit & Feature Roadmap](./PRODUCTION_READINESS_ROADMAP.md)**: Master blueprint for fixing sign-in reliability, redesigning "AI-looking" welcome/uploading UI, Firebase cloud receipt sync, in-app PDF report preview, income tracking, itemized OCR, and monetization tiering.
- 📱 **[iOS Porting & App Store Submission Guide](./IOS_PORTING_GUIDE.md)**: Complete step-by-step guide to port Myser to Apple devices, configure GitHub Actions CI/CD for cloud builds, and submit to the Apple App Store.
- 💻 **[Desktop Web Expansion & Responsive Plan](./DESKTOP_WEB_EXPANSION_PLAN.md)**: Architectural roadmap for expanding Myser into a multi-column, full-screen desktop web application with drag-and-drop receipt batching and command palettes.
- 📄 **[Project Handoff Document](./HANDOFF.md)**: Database schema, secrets, architecture overview, and deployment commands.

## 🚀 Getting Started

Run the local development server:

```bash
npm run dev
```

Open [http://localhost:3002](http://localhost:3002) in your browser.

