# AGENTS.md — CashTrail Engineering Guide

This guide defines the architecture invariants, coding conventions, security rules, and verification steps for coding agents working on **CashTrail**.

## Architecture Overview

- **Offline-First Client Store**: Local IndexedDB via Dexie (`src/local/db.ts`, database name `ClearLedgerDB_v1`) is the primary read/write store. Every write atomically updates the entity table and appends a `UUIDv7` mutation to `mutationQueue`.
- **Bi-Directional Cloud Sync**: `src/local/syncEngine.ts` pushes queued mutations in ordered chunks to `POST /api/v1/sync/push` and pulls server changes via `GET /api/v1/sync/pull?cursor=`.
- **Backend Server**: `server.ts` mounts `createApiApp()` from `src/server/app.ts` on port `3000` with Vite middleware in development and static `dist/` serving in production (`api/index.ts` exports the same Express app for Vercel). Database access uses Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`) over a resilient `pg.Pool`.
- **Authentication**: Firebase Authentication (Google Sign-In popup in `src/lib/firebase.ts`) with server-side ID token verification via Firebase Admin SDK (`src/middleware/auth.ts`).
- **UI Design Preset System**: `src/components/uiStyles.ts` defines 5 live-preview UI styles (`plain`, `fintech`, `editorial`, `compact`, `bold`) switched from the top-bar dropdown and persisted in `localStorage` (`cashtrail_ui_style_v1`).

## Non-Negotiable Domain Invariants

1. **Integer Minor Units Only**: Store and compute all monetary values as integer minor units (`amountMinor`, `openingBalanceMinor`, `limitMinor`). Never accumulate floats for balances or totals. Use `roundHalfUp`, `majorToMinor`, and `convertMinor` from `src/shared/money.ts`.
2. **Derived Balances**: Never store a mutable `balance` column. Always derive account balances from `openingBalanceMinor + signed sum of non-deleted records` (`deriveAccountBalanceMinor`).
3. **Linked Transfers**: Transfers consist of two records sharing `transferGroupId` (`transferDirection: 'out' | 'in'`). Exclude `type === 'transfer'` from income, expense, cash flow, spending breakdown, and budget calculations.
4. **Archived Accounts**: Exclude archived accounts from default totals and widgets while keeping historical records accessible when explicitly filtered.
5. **Delete-Wins Conflict Resolution**: Never overwrite a tombstoned (`deletedAt !== null`) server row on upsert. Restoring a conflicted entity must assign a fresh `UUIDv7` (`restoreEntityAsNewLocal`).
6. **Storage & Platform Naming Compatibility**: Keep all user-facing branding as **CashTrail**, but do **not** rename `metadata.json` (`"ClearLedger"`) or the IndexedDB database (`ClearLedgerDB_v1`) so existing browser data and platform metadata remain intact.
7. **Sandbox Privacy**: Never commit real personal names, personal emails, credentials, or reference screenshots (`public/assets/aistudio/` is gitignored). Keep default sandbox prefs set to **John Doe** (`john.doe@example.com`).

## UI & Mobile Ergonomics Conventions

- **Styling**: Tailwind CSS v4 (`@import "tailwindcss";` + `@custom-variant dark` in `src/index.css`). Keep numeric values formatted with `font-mono tabular-nums`.
- **5-Style Token Consumption**: Route surface/card/button styles through `getUiTokens(uiStyle)` from `src/components/uiStyles.ts`, preserving the safe fallback to `plain` when `uiStyle` is omitted in mocked tests. Maintain readable contrast in both Light and Dark modes across all 5 styles.
- **Native Mobile Keypad**: Keep amount entry in `AddRecordModal.tsx` using a real `<input inputMode="decimal" />` so phones and tablets open the native device keyboard—do not reintroduce an artificial on-screen numeric keypad overlay.
- **Touch Targets**: Keep mobile interactive buttons at `min-h-[44px]` where practical, and support tap-to-edit on mobile record rows without relying on hover-only controls.

## Code & Security Conventions

- **TypeScript & Imports**: Use strict TypeScript with `.ts` extensions on relative server/shared imports (`server.ts`, `src/server/*`, `src/db/*`, `src/middleware/*`).
- **Database Safety & Resilience**: Always use parameterized Drizzle ORM queries and scope every query/mutation to the authenticated `user.id`. Validate all numeric, enum, and ISO date fields on the server in `src/server/app.ts`. Keep `pg.Pool` idle-disconnect error handling in `src/db/index.ts` for scale-to-zero PostgreSQL instances.
- **Client Rendering**: Never use `dangerouslySetInnerHTML`, `innerHTML`, or `eval`.
- **CSV Safety**: Always pass exported cells through `sanitizeCsvCell` (`src/shared/csv.ts`) to neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Server Runtime**: Never start a blocking dev server (`npm run dev`, `tsx server.ts`) inside shell commands; rely on the environment's managed dev server lifecycle.
- **PWA Compatibility**: Keep `/api/*` excluded from Service Worker navigation fallbacks (`navigateFallbackDenylist: [/^\/api\//]` in `vite.config.ts`).

## Verification Checklist Before Committing

Run all checks after any code change:

```bash
npm test              # Vitest unit, API, middleware, and UI component tests
npm run lint          # TypeScript type-check (tsc --noEmit)
npm run build         # Production Vite + PWA bundle build
```
