import { auth, authFetch } from '../lib/firebase.ts';
import {
  clearLedgerDataOnly,
  getEntityTable,
  localDb,
  restoreEntityAsNewLocal,
} from './db.ts';
import { bootstrapCleanUserLedger } from './seed.ts';
import { DEFAULT_FX_TO_INR } from '../shared/money.ts';
import type { SyncEntityType, SyncMutation } from '../shared/types.ts';

export type SyncStateKind = 'offline' | 'local_only' | 'syncing' | 'synced' | 'issues';

export interface SyncStatusSnapshot {
  state: SyncStateKind;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  isFirstLoginCleanStart?: boolean;
}

const SYNC_ENTITY_ORDER: SyncEntityType[] = [
  'workspaces',
  'accounts',
  'categories',
  'labels',
  'records',
  'templates',
  'autoRules',
  'budgets',
  'plannedPayments',
];

let inFlightSync: Promise<SyncStatusSnapshot> | null = null;
let retryCount = 0;

/**
 * Apply pulled server changes across all affected entity tables inside a single
 * atomic IndexedDB transaction so Dexie live queries re-render once instead of up to 9 times.
 */
async function applySyncChangesAtomically(
  changes: Partial<Record<SyncEntityType, Array<Record<string, unknown>>>> | undefined,
): Promise<void> {
  if (!changes) return;
  const batches: Array<{ table: ReturnType<typeof getEntityTable>; items: Array<Record<string, unknown>> }> = [];
  for (const et of SYNC_ENTITY_ORDER) {
    const items = changes[et];
    if (Array.isArray(items) && items.length > 0) {
      batches.push({ table: getEntityTable(et), items });
    }
  }
  if (batches.length === 0) return;

  await localDb.transaction(
    'rw',
    batches.map((b) => b.table),
    async () => {
      await Promise.all(batches.map((b) => b.table.bulkPut(b.items)));
    },
  );
}

/**
 * Called on authentication transition.
 * - If local IndexedDB still holds sandbox demo data (or another user's data), clears ALL demo
 *   data and accounts first so sandbox sample rows NEVER mix into a real user's cloud ledger.
 * - If the signed-in cloud account already has workspaces, pulls and hydrates them locally.
 * - If the signed-in cloud account is brand-new (first login), starts completely clean with
 *   Personal & Business workspaces + default categories and ZERO accounts/records so the user
 *   can add their own accounts from scratch.
 */
export async function initializeSignedInSession(uid: string): Promise<SyncStatusSnapshot> {
  const meta = await localDb.syncMeta.get('meta');

  // Same signed-in user reloading the app: preserve offline edits and run normal delta sync
  if (meta?.ownerUid === uid) {
    return runCloudSync();
  }

  // Transitioning from sandbox demo mode (ownerUid === null) or a different user:
  // Always clear all sandbox data & accounts first.
  await clearLedgerDataOnly();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await bootstrapCleanUserLedger(uid);
    return {
      state: 'offline',
      pendingCount: await localDb.mutationQueue.where('status').equals('pending').count(),
      failedCount: 0,
      lastSyncedAt: null,
      lastError: null,
      isFirstLoginCleanStart: true,
    };
  }

  try {
    const pullResp = await authFetch('/api/v1/sync/pull');
    if (!pullResp.ok) {
      throw new Error(`Initial cloud check failed (${pullResp.status})`);
    }
    const pullData = (await pullResp.json()) as {
      cursor: string;
      changes: Record<SyncEntityType, Array<Record<string, unknown>>>;
    };

    const cloudWorkspaces = (pullData.changes?.workspaces ?? []).filter((w) => !w['deletedAt']);
    if (cloudWorkspaces.length > 0) {
      // Returning user: hydrate their existing cloud ledger cleanly in one atomic transaction
      await applySyncChangesAtomically(pullData.changes);

      const firstWsId = String(cloudWorkspaces[0]['id']);
      const existingPrefs = await localDb.preferences.get('prefs');
      if (existingPrefs) {
        await localDb.preferences.put({
          ...existingPrefs,
          activeWorkspaceId: firstWsId,
        });
      }

      const nowIso = new Date().toISOString();
      await localDb.syncMeta.put({
        id: 'meta',
        ownerUid: uid,
        lastCursor: pullData.cursor || nowIso,
        lastSyncedAt: nowIso,
        fxRatesToInr: meta?.fxRatesToInr ?? { ...DEFAULT_FX_TO_INR },
        fxUpdatedAt: meta?.fxUpdatedAt ?? nowIso,
        seeded: true,
      });

      return {
        state: 'synced',
        pendingCount: 0,
        failedCount: 0,
        lastSyncedAt: nowIso,
        lastError: null,
        isFirstLoginCleanStart: false,
      };
    }

    // First-time sign-in: empty cloud account -> start clean with 0 accounts & 0 records
    await bootstrapCleanUserLedger(uid);
    const snap = await runCloudSync();
    return { ...snap, isFirstLoginCleanStart: true };
  } catch (error) {
    // Even if initial cloud fetch transiently fails, never keep sandbox data under a logged-in user
    await bootstrapCleanUserLedger(uid);
    return {
      state: 'offline',
      pendingCount: await localDb.mutationQueue.where('status').equals('pending').count(),
      failedCount: 0,
      lastSyncedAt: null,
      lastError: error instanceof Error ? error.message : 'Sync paused',
      isFirstLoginCleanStart: true,
    };
  }
}

/**
 * Push pending mutations to PostgreSQL via /api/v1/sync/push (idempotent),
 * then pull delta changes via /api/v1/sync/pull?cursor= and apply tombstones locally.
 */
export async function runCloudSync(): Promise<SyncStatusSnapshot> {
  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      const meta = await localDb.syncMeta.get('meta');
      const pendingAll = await localDb.mutationQueue.where('status').equals('pending').sortBy('createdAt');
      const failedAll = await localDb.mutationQueue.where('status').equals('failed').toArray();

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          state: 'offline',
          pendingCount: pendingAll.length,
          failedCount: failedAll.length,
          lastSyncedAt: meta?.lastSyncedAt ?? null,
          lastError: null,
        };
      }

      await auth.authStateReady();
      if (!auth.currentUser) {
        return {
          state: 'local_only',
          pendingCount: pendingAll.length,
          failedCount: failedAll.length,
          lastSyncedAt: meta?.lastSyncedAt ?? null,
          lastError: null,
        };
      }

      const uid = auth.currentUser.uid;

      try {
      // 1. Ordered Push in chunks of 100 (reuse already-fetched pendingAll)
      const toPush = pendingAll;
      for (let i = 0; i < toPush.length; i += 100) {
        const chunk = toPush.slice(i, i + 100);
        const resp = await authFetch('/api/v1/sync/push', {
          method: 'POST',
          body: JSON.stringify({
            mutations: chunk.map((m) => ({
              id: m.id,
              entityType: m.entityType,
              entityId: m.entityId,
              operation: m.operation,
              payload: m.payload,
              baseVersion: m.baseVersion,
              createdAt: m.createdAt,
            })),
          }),
        });

        if (!resp.ok) {
          throw new Error(`Sync push failed (${resp.status})`);
        }

        const data = (await resp.json()) as {
          results: Array<{ id: string; status: string; error?: string }>;
        };

        const chunkById = new Map(chunk.map((m) => [m.id, m]));
        const ackIds: string[] = [];
        const failedUpdates: SyncMutation[] = [];

        for (const r of data.results) {
          if (r.status === 'applied' || r.status === 'deduplicated') {
            ackIds.push(r.id);
          } else {
            const orig = chunkById.get(r.id);
            if (orig) {
              failedUpdates.push({
                ...orig,
                status: 'failed',
                errorMessage: r.error || 'Rejected by server conflict rule',
              });
            }
          }
        }

        if (ackIds.length > 0 || failedUpdates.length > 0) {
          await localDb.transaction('rw', [localDb.mutationQueue], async () => {
            if (ackIds.length > 0) {
              await localDb.mutationQueue.bulkDelete(ackIds);
            }
            if (failedUpdates.length > 0) {
              await localDb.mutationQueue.bulkPut(failedUpdates);
            }
          });
        }
      }

      // 2. Pull delta changes using server cursor
      const currentCursor = meta?.lastCursor ?? '';
      const pullUrl = currentCursor
        ? `/api/v1/sync/pull?cursor=${encodeURIComponent(currentCursor)}`
        : '/api/v1/sync/pull';
      const pullResp = await authFetch(pullUrl);
      if (!pullResp.ok) {
        throw new Error(`Sync pull failed (${pullResp.status})`);
      }
      const pullData = (await pullResp.json()) as {
        cursor: string;
        changes: Record<SyncEntityType, Array<Record<string, unknown>>>;
      };

      await applySyncChangesAtomically(pullData.changes);

      // 3. Refresh FX rates at most once every 6 hours
      let fxRates = meta?.fxRatesToInr ?? { ...DEFAULT_FX_TO_INR };
      let fxUpdatedAt = meta?.fxUpdatedAt ?? null;
      const FX_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
      const fxStale =
        !fxUpdatedAt || Date.now() - new Date(fxUpdatedAt).getTime() >= FX_REFRESH_INTERVAL_MS;
      if (fxStale) {
        try {
          const fxResp = await fetch('/api/v1/fx-rates');
          if (fxResp.ok) {
            const fxJson = await fxResp.json();
            if (fxJson?.ratesToInr) {
              fxRates = fxJson.ratesToInr;
              fxUpdatedAt = fxJson.updatedAt ?? new Date().toISOString();
            }
          }
        } catch {
          // Keep cached offline FX rates
        }
      }

      const nowIso = new Date().toISOString();
      await localDb.syncMeta.put({
        id: 'meta',
        ownerUid: uid,
        lastCursor: pullData.cursor || nowIso,
        lastSyncedAt: nowIso,
        fxRatesToInr: fxRates,
        fxUpdatedAt,
        seeded: true,
      });

      retryCount = 0;
      const remainingPending = await localDb.mutationQueue.where('status').equals('pending').count();
      const remainingFailed = await localDb.mutationQueue.where('status').equals('failed').count();

      return {
        state: remainingFailed > 0 ? 'issues' : 'synced',
        pendingCount: remainingPending,
        failedCount: remainingFailed,
        lastSyncedAt: nowIso,
        lastError: null,
      };
    } catch (error) {
      retryCount = Math.min(retryCount + 1, 5);
      const remainingPending = await localDb.mutationQueue.where('status').equals('pending').count();
      const remainingFailed = await localDb.mutationQueue.where('status').equals('failed').count();
        return {
          state: remainingFailed > 0 ? 'issues' : 'offline',
          pendingCount: remainingPending,
          failedCount: remainingFailed,
          lastSyncedAt: meta?.lastSyncedAt ?? null,
          lastError: error instanceof Error ? error.message : 'Sync paused',
        };
      }
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

export async function retryFailedMutation(mutationId: string): Promise<void> {
  const mut = await localDb.mutationQueue.get(mutationId);
  if (!mut) return;
  await localDb.mutationQueue.update(mutationId, { status: 'pending', errorMessage: undefined });
}

export async function restoreFailedConflictAsNew(mutation: SyncMutation): Promise<void> {
  await restoreEntityAsNewLocal(mutation.entityType, mutation.payload);
  await localDb.mutationQueue.delete(mutation.id);
}

export async function discardFailedMutation(mutationId: string): Promise<void> {
  await localDb.mutationQueue.delete(mutationId);
}

export function getNextBackoffMs(): number {
  return Math.min(30000, 1000 * 2 ** retryCount);
}
