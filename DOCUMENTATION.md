# CashTrail — Technical & Product Documentation

This document describes CashTrail's system architecture, financial domain model, offline-first sync protocol, UI design preset system, mobile/PWA behavior, backend API contract, and deployment setup.

---

## 1. System Architecture

CashTrail is an **offline-first full-stack TypeScript web app & PWA**:

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Browser / Installed PWA (React 19 + Tailwind CSS v4 + Recharts)      │
│                                                                      │
│  AppContext ──► Dexie IndexedDB ("ClearLedgerDB_v1")                 │
│     │             ├─ Entity tables (workspaces, accounts, records…)  │
│     │             ├─ preferences & syncMeta                          │
│     │             └─ mutationQueue (UUIDv7 ordered outbox)           │
│     │                                                                │
│     └──► syncEngine.ts (push/pull deltas when signed in + online)    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ HTTPS + Authorization: Bearer <Firebase ID Token>
┌───────────────────────────────▼──────────────────────────────────────┐
│ Express API Server (server.ts / api/index.ts -> src/server/app.ts)   │
│  ├─ Firebase Admin SDK Auth Middleware (src/middleware/auth.ts)      │
│  ├─ Zod Schema Validation & Server-Side Allowlists                   │
│  └─ Drizzle ORM + Resilient pg.Pool (src/db/index.ts, schema.ts)     │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────────┐
│ PostgreSQL (Cloud SQL / Neon / Supabase)                             │
└──────────────────────────────────────────────────────────────────────┘
```

### Runtime Entry Points
- **Local Development & Node Production (`server.ts`)**: Mounts `createApiApp()` from `src/server/app.ts` on port `3000`. In development it attaches Vite in middleware mode (`hmr: false, ws: false`); in production it serves `dist/` with an SPA fallback.
- **Vercel Serverless (`api/index.ts`)**: Exports the same Express app (`createApiApp()`) to handle `/api/v1/*` routes alongside static `dist/` assets configured in `vercel.json`.

---

## 2. Financial Domain Model & Invariants

All financial math lives in `src/shared/money.ts` and `src/local/analytics.ts` and obeys strict invariants:

1. **Integer Minor Units Only**:
   - All monetary values (`amountMinor`, `openingBalanceMinor`, `limitMinor`) are stored as integer minor units (e.g., paise or cents, `BIGINT` in PostgreSQL).
   - Floating-point numbers are never accumulated for totals or balances. Conversions use `roundHalfUp`, `majorToMinor`, and `convertMinor`.
2. **Derived Account Balances**:
   - Accounts have no mutable `balance` column. Balances are computed on the fly via `deriveAccountBalanceMinor(account, records, displayCurrency, fxRatesToInr)` as `openingBalanceMinor + signed sum of non-deleted records`.
3. **Linked Transfers**:
   - Transfers create two paired records (`transferDirection: 'out'` and `'in'`) sharing the same `transferGroupId`.
   - Transfer records (`type === 'transfer'`) are excluded from income, expense, cash flow, spending breakdown, and budget calculations so moving money between accounts never inflates spend or income.
4. **Archived Accounts**:
   - Archived accounts (`archived: true`) are excluded from default net-balance totals and dashboard strips, while remaining filterable in **Accounts** and **Records**.
5. **Multi-Currency & FX Snapshots**:
   - Supported currencies: `INR (₹)`, `USD ($)`, and `EUR (€)`.
   - Every record stores its entry currency and `fxRateAtEntry` snapshot. `INR` uses `en-IN` digit grouping.
6. **Workspaces**:
   - Users can switch between isolated workspaces (**Personal**, **Business**, or custom workspaces). Switching workspaces filters accounts, records, categories, budgets, planned payments, templates, and auto-rules.

---

## 3. Offline-First Storage & Cloud Sync Protocol

### Local Store (`src/local/db.ts`)
- Powered by Dexie (`ClearLedgerDB_v1` — intentionally preserved for backwards compatibility with existing browsers).
- Tables: `workspaces`, `accounts`, `categories`, `labels`, `records`, `templates`, `autoRules`, `budgets`, `plannedPayments`, `preferences`, `mutationQueue`, `syncMeta`.
- Every local write runs inside a Dexie transaction that updates the entity table and appends a `UUIDv7` mutation (`upsert` or `delete`) with a unique `idempotencyKey` to `mutationQueue`.
- **Sandbox Privacy**: When signed out, CashTrail runs in a local sandbox seeded with **John Doe** (`john.doe@example.com`). Signing out wipes all local IndexedDB tables to protect user data on shared devices.

### Bi-Directional Sync (`src/local/syncEngine.ts`)
- **Push (`POST /api/v1/sync/push`)**:
  - Sends pending mutations in ordered chunks.
  - Server deduplicates using `idempotency_keys` per user.
  - **Delete-Wins Conflict Resolution**: If a server row is already tombstoned (`deletedAt !== null`), incoming upserts will not overwrite it; instead, the server returns a conflict result.
  - Conflicted mutations surface in **Settings → Sync Issues**, where the user can retry, restore as a brand-new record (`restoreEntityAsNewLocal` with a fresh `UUIDv7`), or discard.
- **Pull (`GET /api/v1/sync/pull?cursor=<iso>`)**:
  - Fetches all rows across the 9 synced entity tables updated after `cursor`, scoped strictly to `userId`, and merges them into Dexie using monotonic `updatedAt` / tombstone precedence.

---

## 4. UI Design Preset System (5 Live-Preview Options)

CashTrail includes a top-bar **UI style dropdown** (`src/components/uiStyles.ts`) so layouts can be previewed live in both Light and Dark modes before finalizing a single theme. The selected preset persists in `localStorage` under `cashtrail_ui_style_v1` (default: `'plain'`).

| Option | ID | Visual Character & Layout Differences |
| --- | --- | --- |
| **1. Plain Minimal** | `plain` | Off-white canvas (`#FAFAFA` / `#09090B`), unboxed editorial balance header, neutral white account cards with color dots, flat hairline cards, extra charts collapsed under `More insights`. |
| **2. Emerald Hero** | `fintech` | Soft cool canvas (`#F3F5F8` / `#0B1120`), dark emerald gradient hero balance card with inline Expense/Income/Transfer buttons, full-color account cards with type icons, rounded-2xl shadowed surfaces, elevated floating `+` FAB. |
| **3. Warm Paper** | `editorial` | Warm ivory canvas (`#F6F4EE` / `#141311`), matte paper cards (`#FDFCF9` / `#1C1A17`), hairline rule under the balance header, crisp `rounded-md` buttons and cards, understated ink typography. |
| **4. Dense Ledger** | `compact` | Cool slate canvas (`#EEF2F6` / `#0A0F1A`), tight 4-metric KPI summary bar (Balance / Income / Expenses / Net), single-row compact account chips, denser card/row padding, and `More insights` expanded by default. |
| **5. Neo Monochrome** | `bold` | Stark white/black canvas, high-contrast solid black (or inverted white in dark mode) balance card, crisp `1.5px` card borders, and bold monochrome controls. |

`getUiTokens(uiStyle)` safely falls back to `plain` whenever `uiStyle` is undefined, ensuring backwards compatibility with component tests.

---

## 5. Mobile-First UX & PWA Capabilities

- **Native Device Decimal Keyboard**: In `AddRecordModal.tsx`, amount entry uses a real `<input type="number" inputMode="decimal" />` so phones and iPads immediately open their native numeric/decimal keypad instead of rendering a custom on-screen calculator overlay.
- **iOS-Style Mobile Shell & Touch Ergonomics**:
  - Desktop uses a clean top bar; tablet (`sm`–`lg`) uses a compact side rail; mobile (`< sm`) uses a fixed 3-row flex app shell with a 5-slot translucent bottom bar (**Home**, **Records**, center `+`, **Analytics**, **More** sheet) and swipe-down bottom sheets fitted above the open virtual keyboard via `window.visualViewport` (`src/hooks/useMobileNative.ts`).
  - Mobile record rows support direct tap-to-edit without hidden hover icons, and all primary controls meet a `44px` touch-target minimum.
- **Progressive Web App (`vite.config.ts`, `src/hooks/usePWAInstall.ts`)**:
  - Configured with `vite-plugin-pwa` (Workbox) for offline asset precaching and home-screen shortcuts (`Add Expense`, `Add Income`, `Transfer`).
  - `/api/*` routes are explicitly excluded from navigation fallbacks (`navigateFallbackDenylist: [/^\/api\//]`).
  - Handles Chromium `beforeinstallprompt` and offers an inline iOS Safari "Add to Home Screen" prompt.

---

## 6. Backend API Reference (`src/server/app.ts`)

All protected routes require `Authorization: Bearer <Firebase ID Token>` verified via Firebase Admin SDK (`src/middleware/auth.ts`). Write endpoints enforce sliding-window rate limiting (`429 Too Many Requests`).

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/v1/health` | Public | Health check returning `{ status: 'ok', timestamp }`. |
| `GET /api/v1/fx-rates` | Public | Returns cached FX conversion rates to `INR` (`USD`, `EUR`, `INR`). |
| `GET /api/v1/me` | Required | Upserts/returns the authenticated user's profile row. |
| `POST /api/v1/sync/push` | Required + Rate-limited | Applies a batch of idempotent client mutations with Zod validation and delete-wins conflict handling. |
| `GET /api/v1/sync/pull` | Required | Returns entity changes updated after `?cursor=` for the authenticated user. |
| `DELETE /api/v1/account` | Required + Rate-limited | Deletes the authenticated user's cloud data and account records. |

### Database Connection Resilience (`src/db/index.ts`)
`pg.Pool` is configured with keep-alive, short idle timeouts (`10s`), and a pool-level `error` handler that gracefully absorbs expected idle disconnects (`Connection terminated unexpectedly`, `ECONNRESET`, `57P01–57P03`) when scale-to-zero PostgreSQL instances (such as Cloud SQL Developer Edition or Neon) pause between requests.

---

## 7. CSV Import/Export, Auto-Rules & Security

- **RFC 4180 CSV Import (`src/shared/csv.ts`)**: Parses quoted fields, detects duplicates against existing records, and applies priority-ordered keyword `autoRules` to automatically assign categories and labels.
- **Formula-Safe CSV Export**: Exports UTF-8 with BOM and passes every cell through `sanitizeCsvCell` to neutralize spreadsheet formula injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Security Headers & Rendering**: Responses set `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. Client rendering never uses `dangerouslySetInnerHTML`, `innerHTML`, or `eval`.

---

## 8. Testing & Quality Verification

```bash
npm test              # Runs Vitest suite (shared math/dates/CSV, sync/analytics, auth middleware, API routes, UI components)
npm run test:coverage # Runs Vitest with V8 coverage reporting
npm run lint          # Strict TypeScript check (tsc --noEmit)
npm run build         # Production Vite + Workbox PWA bundle build
```
