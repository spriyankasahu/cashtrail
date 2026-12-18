# CashTrail — Money & Expenses Tracker

CashTrail is a mobile-first web application and installable Progressive Web App (PWA) for tracking personal and business finances. Every core action—creating accounts, logging expenses, income, or linked transfers, editing budgets, and viewing analytics—works instantly offline via IndexedDB (Dexie) and automatically syncs to PostgreSQL when signed in with Google.

> For deep-dive architecture, API reference, sync protocol, and UI preset details, see [`DOCUMENTATION.md`](./DOCUMENTATION.md). For contributor and coding-agent invariants, see [`AGENTS.md`](./AGENTS.md).

## Key Features

- **Offline-First Storage & Cloud Sync**
  - Local IndexedDB (`Dexie`) is the primary read/write store with an atomic outbox mutation queue (`UUIDv7` IDs + idempotency keys).
  - Signed-in users sync deltas bi-directionally via `/api/v1/sync/push` and `/api/v1/sync/pull` backed by PostgreSQL (Cloud SQL / Neon / Supabase) and Drizzle ORM, with resilient idle-connection recovery for scale-to-zero databases.
  - Conflict resolution enforces *delete-wins-over-edit*, with a dedicated **Settings → Sync Issues** panel to retry, restore as a new record, or discard conflicted mutations.
- **Multi-Workspace & Multi-Currency Money Math**
  - Separate **Personal** and **Business** workspaces with full isolation of accounts, records, budgets, rules, and analytics.
  - Amounts are stored as exact integer minor units (`BIGINT` paise/cents) with half-up rounding and entry-time FX rate snapshots.
  - Instant display currency toggle between **INR (₹)** (with Indian `en-IN` digit grouping), **USD ($)**, and **EUR (€)**—including offline cached rates.
- **Mobile-First UX & 5 Live-Preview UI Styles**
  - Top-bar **UI Style selector** lets you live-preview and compare 5 design presets across mobile and desktop (saved automatically in `localStorage`):
    1. **Plain Minimal** — calm off-white canvas, hairline borders, and uncluttered focus
    2. **Emerald Hero** — modern fintech hero balance card, color-filled account cards, and floating center `+` button
    3. **Warm Paper** — warm ivory surfaces, crisp flat dividers, and editorial ink hierarchy
    4. **Dense Ledger** — compact 4-metric summary strip, slim account chips, and expanded charts
    5. **Neo Monochrome** — stark high-contrast monochrome surfaces with a bold black/white hero balance card
  - Mobile & tablet record entry opens the **native device decimal keyboard** (`inputMode="decimal"`) with `visualViewport`-aware sheet sizing, paired with a fixed iOS-style mobile app shell, swipe-down bottom sheets, tap-to-edit mobile rows, and a 5-slot translucent bottom bar.
  - Installable PWA via `vite-plugin-pwa` with Workbox precaching, quick-entry home-screen shortcuts, original emerald Rupee ledger icons, and an in-app Install button (Android/Desktop `beforeinstallprompt` + iOS Safari install guide).
  - Light, Dark, and System theme modes plus configurable record list density (`Low`, `Medium`, `High`).
- **Modular Dashboard, Analytics & Automation**
  - Balance cards (Cash, Bank Accounts, Credit Cards) with derived balances (`openingBalanceMinor + signed records`) and archive toggle.
  - Clean core dashboard (**Recent Activity**, **Spending by Category**, **Cash Flow**, **Budgets & Upcoming**) with progressive disclosure (`More insights`) for **Balance Trend**, **Financial Health Gauges**, **Period Comparison**, and **Spending Calendar**—each supporting an accessible **Table** toggle.
  - **CSV Import & Export** with UTF-8 BOM support, duplicate detection, automatic keyword rules, and spreadsheet formula-injection neutralization.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, Dexie (`dexie-react-hooks`)
- **Backend**: Node.js, Express, Drizzle ORM, PostgreSQL (`pg`), Zod
- **Auth & PWA**: Firebase Authentication (Google Sign-In + Admin SDK server verification), `vite-plugin-pwa` (Workbox)
- **Testing**: Vitest, Testing Library, Supertest, `fake-indexeddb`

## Project Structure

```text
├── server.ts                    # Dev/prod Express server on port 3000 with Vite middleware / dist serving
├── api/index.ts                 # Vercel serverless Express handler for /api/v1/*
├── DOCUMENTATION.md             # Full architecture, sync protocol, UI presets, and API reference
├── AGENTS.md                    # Engineering invariants & verification rules for coding agents
├── src/
│   ├── server/
│   │   ├── app.ts               # Express API factory (createApiApp), validation, rate limiter, sync routes
│   │   └── __tests__/           # Supertest API route tests
│   ├── shared/                  # Pure domain logic shared across client & server
│   │   ├── types.ts             # Domain & sync entity interfaces
│   │   ├── money.ts             # Integer minor-unit math, half-up rounding, INR/USD/EUR formatting, UUIDv7
│   │   ├── dates.ts             # Timezone formatting, recurrence due-date clamping, period windows
│   │   ├── csv.ts               # RFC 4180 parser, formula-safe exporter, priority auto-rule matcher
│   │   ├── schemas.ts           # Shared Zod validation schemas
│   │   └── __tests__/           # Vitest unit tests for core financial invariants
│   ├── db/                      # Drizzle PostgreSQL schema, resilient pg.Pool config, drizzle.config.ts
│   ├── lib/                     # Firebase client SDK & Firebase Admin SDK setup
│   ├── middleware/auth.ts       # Server-side Firebase ID token verification middleware
│   ├── local/                   # Dexie IndexedDB store, sandbox seed data, sync engine, analytics engine
│   ├── hooks/                   # iOS/mobile sheet, keyboard & haptic helpers (useMobileNative.ts) and PWA hooks (usePWAInstall.ts)
│   └── components/              # App shell, uiStyles.ts (5 presets), Dashboard, Accounts, Records, Analytics, Budgets, Imports, Settings, Modals
└── public/                      # Original emerald Rupee ledger SVG & PNG favicons / PWA icons
```

## Getting Started

### Prerequisites

- Node.js 20+
- PostgreSQL database (optional for local offline sandbox use; required for cloud sync)
- Firebase project configuration in `firebase-applet-config.json` (for Google Sign-In)

### Environment Variables

Copy `.env.example` to `.env` and fill in your server-side database credentials:

```bash
cp .env.example .env
```

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | Full PostgreSQL connection string (optional alternative to individual `SQL_*` vars) |
| `SQL_HOST` | PostgreSQL hostname or Cloud SQL socket path |
| `SQL_PORT` | PostgreSQL port (optional, defaults to `5432`) |
| `SQL_USER` | PostgreSQL username |
| `SQL_PASSWORD` | PostgreSQL password (server-side only) |
| `SQL_DB_NAME` | PostgreSQL database name |
| `SQL_SSL` | Set to `true` to enable SSL connections |
| `APP_URL` | Public base URL where the app is hosted |

### Scripts

```bash
npm install           # Install dependencies
npm run dev           # Start Express + Vite dev server on http://localhost:3000
npm run lint          # Run TypeScript type checks (tsc --noEmit)
npm test              # Run Vitest unit & component tests
npm run test:coverage # Run test suite with V8 coverage report
npm run build         # Build production SPA + PWA service worker into dist/
npm start             # Run production server (NODE_ENV=production)
```

## Deploying to Vercel

CashTrail is pre-configured for Vercel via `vercel.json` (Vite static + PWA output in `dist/` and Express serverless function at `api/index.ts` handling `/api/v1/*`).

1. Import the repository in Vercel (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
2. Add your PostgreSQL environment variables in **Vercel → Project Settings → Environment Variables**:
   - Either `DATABASE_URL` (e.g., Neon, Supabase, or Vercel Postgres with `?sslmode=require`), **or** `SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, and `SQL_SSL=true`.
   - Optionally set `FIREBASE_PROJECT_ID` (and `FIREBASE_SERVICE_ACCOUNT_JSON` if not using `firebase-applet-config.json`).
3. Add your deployed Vercel domain (`*.vercel.app` and any custom domain) to **Firebase Console → Authentication → Settings → Authorized domains** so Google Sign-In works in production.

## Security Highlights

- Every `/api/v1/*` protected endpoint verifies a Firebase ID token (`Authorization: Bearer`) on the server and scopes all queries strictly by authenticated `userId`.
- All database access uses parameterized Drizzle ORM queries with strict server-side numeric bounds, enum allowlists, and ISO timestamp validation.
- API routes enforce sliding-window rate limiting (`429 Too Many Requests`), `Cache-Control: no-store`, and security response headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`).
- CSV exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, tab, CR), and signing out wipes all local IndexedDB tables including user preferences.
