import Dexie, { type Table } from 'dexie';
import type {
  AccountEntity,
  AutoRuleEntity,
  BudgetEntity,
  CategoryEntity,
  CurrencyCode,
  LabelEntity,
  PlannedPaymentEntity,
  RecordEntity,
  SyncEntityType,
  SyncMutation,
  TemplateEntity,
  UserPreferences,
  WorkspaceEntity,
} from '../shared/types.ts';
import { DEFAULT_FX_TO_INR, generateUuidV7 } from '../shared/money.ts';
import { advanceDueDate, getLocalTimezone } from '../shared/dates.ts';

export interface SyncMetaRecord {
  id: 'meta';
  ownerUid: string | null;
  lastCursor: string;
  lastSyncedAt: string | null;
  fxRatesToInr: Record<CurrencyCode, number>;
  fxUpdatedAt: string | null;
  seeded: boolean;
}

class ClearLedgerDexie extends Dexie {
  workspaces!: Table<WorkspaceEntity, string>;
  accounts!: Table<AccountEntity, string>;
  categories!: Table<CategoryEntity, string>;
  labels!: Table<LabelEntity, string>;
  records!: Table<RecordEntity, string>;
  templates!: Table<TemplateEntity, string>;
  autoRules!: Table<AutoRuleEntity, string>;
  budgets!: Table<BudgetEntity, string>;
  plannedPayments!: Table<PlannedPaymentEntity, string>;
  preferences!: Table<UserPreferences, string>;
  mutationQueue!: Table<SyncMutation, string>;
  syncMeta!: Table<SyncMetaRecord, string>;

  constructor() {
    super('ClearLedgerDB_v1');
    this.version(1).stores({
      workspaces: 'id, updatedAt, deletedAt',
      accounts: 'id, workspaceId, type, archived, updatedAt, deletedAt',
      categories: 'id, workspaceId, name, updatedAt, deletedAt',
      labels: 'id, workspaceId, name, updatedAt, deletedAt',
      records:
        'id, workspaceId, accountId, categoryId, occurredAt, type, transferGroupId, [workspaceId+occurredAt], [accountId+occurredAt], [workspaceId+categoryId+occurredAt], updatedAt, deletedAt',
      templates: 'id, workspaceId, name, updatedAt, deletedAt',
      autoRules: 'id, workspaceId, priority, updatedAt, deletedAt',
      budgets: 'id, workspaceId, categoryId, updatedAt, deletedAt',
      plannedPayments: 'id, workspaceId, nextDueDate, updatedAt, deletedAt',
      preferences: 'id',
      mutationQueue: 'id, entityType, entityId, status, createdAt',
      syncMeta: 'id',
    });
  }
}

export const localDb = new ClearLedgerDexie();

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported browsers
  }
  return false;
}

export function getEntityTable(entityType: SyncEntityType): Table<any, string> {
  switch (entityType) {
    case 'workspaces':
      return localDb.workspaces;
    case 'accounts':
      return localDb.accounts;
    case 'categories':
      return localDb.categories;
    case 'labels':
      return localDb.labels;
    case 'records':
      return localDb.records;
    case 'templates':
      return localDb.templates;
    case 'autoRules':
      return localDb.autoRules;
    case 'budgets':
      return localDb.budgets;
    case 'plannedPayments':
      return localDb.plannedPayments;
  }
}

/**
 * Atomically write entity to local IndexedDB and enqueue a mutation with UUIDv7 idempotency key.
 */
export async function upsertEntityLocal<T extends { id: string; version: number; updatedAt: string; createdAt: string; deletedAt: string | null }>(
  entityType: SyncEntityType,
  entity: T,
  enqueueSync = true,
): Promise<T> {
  const table = getEntityTable(entityType);
  const nowIso = new Date().toISOString();
  const existing = await table.get(entity.id);
  const baseVersion = existing ? existing.version : 0;
  const nextEntity: T = {
    ...entity,
    createdAt: existing ? existing.createdAt : entity.createdAt || nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    version: baseVersion + 1,
  };

  await localDb.transaction('rw', [table, localDb.mutationQueue], async () => {
    await table.put(nextEntity);
    if (enqueueSync) {
      const mutation: SyncMutation = {
        id: generateUuidV7(),
        entityType,
        entityId: nextEntity.id,
        operation: 'upsert',
        payload: nextEntity as unknown as Record<string, unknown>,
        baseVersion,
        createdAt: nowIso,
        status: 'pending',
      };
      await localDb.mutationQueue.put(mutation);
    }
  });

  return nextEntity;
}

/**
 * Atomically insert multiple new records in a single IndexedDB transaction and enqueue sync mutations.
 * Avoids N separate transactions and N live-query re-renders during CSV imports.
 */
export async function bulkInsertRecordsLocal(
  records: RecordEntity[],
  enqueueSync = true,
): Promise<RecordEntity[]> {
  if (records.length === 0) return [];
  const nowIso = new Date().toISOString();
  const prepared: RecordEntity[] = [];
  const mutations: SyncMutation[] = [];

  for (const rec of records) {
    const nextRec: RecordEntity = {
      ...rec,
      createdAt: rec.createdAt || nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    };
    prepared.push(nextRec);
    if (enqueueSync) {
      mutations.push({
        id: generateUuidV7(),
        entityType: 'records',
        entityId: nextRec.id,
        operation: 'upsert',
        payload: nextRec as unknown as Record<string, unknown>,
        baseVersion: 0,
        createdAt: nowIso,
        status: 'pending',
      });
    }
  }

  await localDb.transaction('rw', [localDb.records, localDb.mutationQueue], async () => {
    await localDb.records.bulkPut(prepared);
    if (mutations.length > 0) {
      await localDb.mutationQueue.bulkPut(mutations);
    }
  });

  return prepared;
}

export async function softDeleteEntityLocal(
  entityType: SyncEntityType,
  entityId: string,
  enqueueSync = true,
): Promise<Record<string, unknown> | null> {
  const table = getEntityTable(entityType);
  const existing = await table.get(entityId);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const baseVersion = existing.version ?? 1;
  const tombstoned = {
    ...existing,
    deletedAt: nowIso,
    updatedAt: nowIso,
    version: baseVersion + 1,
  };

  await localDb.transaction('rw', [table, localDb.mutationQueue], async () => {
    await table.put(tombstoned);
    if (enqueueSync) {
      await localDb.mutationQueue.put({
        id: generateUuidV7(),
        entityType,
        entityId,
        operation: 'delete',
        payload: tombstoned,
        baseVersion,
        createdAt: nowIso,
        status: 'pending',
      });
    }
  });

  return existing;
}

export async function restoreEntityLocal(
  entityType: SyncEntityType,
  previousSnapshot: Record<string, unknown>,
): Promise<void> {
  const table = getEntityTable(entityType);
  const nowIso = new Date().toISOString();
  const restored = {
    ...previousSnapshot,
    deletedAt: null,
    updatedAt: nowIso,
    version: Number(previousSnapshot['version'] ?? 1) + 1,
  };
  await localDb.transaction('rw', [table, localDb.mutationQueue], async () => {
    await table.put(restored);
    await localDb.mutationQueue.put({
      id: generateUuidV7(),
      entityType,
      entityId: String(previousSnapshot['id']),
      operation: 'upsert',
      payload: restored,
      baseVersion: Number(previousSnapshot['version'] ?? 1),
      createdAt: nowIso,
      status: 'pending',
    });
  });
}

/**
 * Atomically soft-delete multiple records (including linked transfer siblings)
 * in a single IndexedDB transaction and enqueue all sync tombstones together.
 */
export async function softDeleteRecordsBatchLocal(
  targets: RecordEntity[],
  enqueueSync = true,
): Promise<RecordEntity[]> {
  if (targets.length === 0) return [];

  const targetIds = new Set<string>(targets.map((r) => r.id));
  const transferGroups = new Set<string>();
  for (const r of targets) {
    if (r.transferGroupId) transferGroups.add(r.transferGroupId);
  }

  if (transferGroups.size > 0) {
    const siblings = await localDb.records
      .where('transferGroupId')
      .anyOf(Array.from(transferGroups))
      .filter((r) => !r.deletedAt)
      .toArray();
    for (const s of siblings) {
      targetIds.add(s.id);
    }
  }

  const existingRows = (await localDb.records.bulkGet(Array.from(targetIds))).filter(
    (r): r is RecordEntity => Boolean(r && !r.deletedAt),
  );
  if (existingRows.length === 0) return [];

  const nowIso = new Date().toISOString();
  const tombstonedRows: RecordEntity[] = [];
  const mutations: SyncMutation[] = [];

  for (const row of existingRows) {
    const baseVersion = Number(row.version ?? 1);
    const tombstoned: RecordEntity = {
      ...row,
      deletedAt: nowIso,
      updatedAt: nowIso,
      version: baseVersion + 1,
    };
    tombstonedRows.push(tombstoned);
    if (enqueueSync) {
      mutations.push({
        id: generateUuidV7(),
        entityType: 'records',
        entityId: row.id,
        operation: 'delete',
        payload: tombstoned as unknown as Record<string, unknown>,
        baseVersion,
        createdAt: nowIso,
        status: 'pending',
      });
    }
  }

  await localDb.transaction('rw', [localDb.records, localDb.mutationQueue], async () => {
    await localDb.records.bulkPut(tombstonedRows);
    if (mutations.length > 0) {
      await localDb.mutationQueue.bulkPut(mutations);
    }
  });

  return existingRows;
}

/**
 * Atomically restore multiple soft-deleted records in a single IndexedDB transaction.
 */
export async function restoreRecordsBatchLocal(snapshots: RecordEntity[]): Promise<void> {
  if (snapshots.length === 0) return;
  const nowIso = new Date().toISOString();
  const restoredRows: RecordEntity[] = [];
  const mutations: SyncMutation[] = [];

  for (const snap of snapshots) {
    const baseVersion = Number(snap.version ?? 1);
    const restored: RecordEntity = {
      ...snap,
      deletedAt: null,
      updatedAt: nowIso,
      version: baseVersion + 1,
    };
    restoredRows.push(restored);
    mutations.push({
      id: generateUuidV7(),
      entityType: 'records',
      entityId: snap.id,
      operation: 'upsert',
      payload: restored as unknown as Record<string, unknown>,
      baseVersion,
      createdAt: nowIso,
      status: 'pending',
    });
  }

  await localDb.transaction('rw', [localDb.records, localDb.mutationQueue], async () => {
    await localDb.records.bulkPut(restoredRows);
    await localDb.mutationQueue.bulkPut(mutations);
  });
}

/**
 * Restore a delete-wins conflicted item under a fresh UUIDv7 so the server accepts it as a new row.
 */
export async function restoreEntityAsNewLocal(
  entityType: SyncEntityType,
  previousSnapshot: Record<string, unknown>,
): Promise<void> {
  const table = getEntityTable(entityType);
  const nowIso = new Date().toISOString();
  const newId = generateUuidV7();
  const cloned = {
    ...previousSnapshot,
    id: newId,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    version: 1,
  };
  await localDb.transaction('rw', [table, localDb.mutationQueue], async () => {
    await table.put(cloned);
    await localDb.mutationQueue.put({
      id: generateUuidV7(),
      entityType,
      entityId: newId,
      operation: 'upsert',
      payload: cloned,
      baseVersion: 0,
      createdAt: nowIso,
      status: 'pending',
    });
  });
}

/**
 * Create a linked two-leg transfer (source 'out' leg + destination 'in' leg)
 * sharing transferGroupId so both accounts update while income/expense/budgets exclude them.
 */
export async function createLinkedTransferLocal(params: {
  workspaceId: string;
  fromAccountId: string;
  toAccountId: string;
  fromAmountMinor: number;
  toAmountMinor?: number;
  fromCurrency: CurrencyCode;
  toCurrency: CurrencyCode;
  fxRatesToInr?: Record<CurrencyCode, number>;
  categoryId: string;
  occurredAt: string;
  note: string;
  payer: string;
  paymentType: RecordEntity['paymentType'];
  paymentStatus: RecordEntity['paymentStatus'];
  labelIds: string[];
}): Promise<[RecordEntity, RecordEntity]> {
  const nowIso = new Date().toISOString();
  const groupId = generateUuidV7();
  const tz = getLocalTimezone();
  const fx = params.fxRatesToInr ?? DEFAULT_FX_TO_INR;
  const outLeg: RecordEntity = {
    id: generateUuidV7(),
    workspaceId: params.workspaceId,
    accountId: params.fromAccountId,
    type: 'transfer',
    amountMinor: Math.abs(params.fromAmountMinor),
    currency: params.fromCurrency,
    fxRateAtEntry: fx[params.fromCurrency] ?? DEFAULT_FX_TO_INR[params.fromCurrency],
    categoryId: params.categoryId,
    occurredAt: params.occurredAt,
    timezone: tz,
    note: params.note || 'Account transfer',
    payer: params.payer,
    paymentType: params.paymentType,
    paymentStatus: params.paymentStatus,
    labelIds: params.labelIds,
    transferGroupId: groupId,
    transferDirection: 'out',
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    version: 1,
  };

  const inLeg: RecordEntity = {
    id: generateUuidV7(),
    workspaceId: params.workspaceId,
    accountId: params.toAccountId,
    type: 'transfer',
    amountMinor: Math.abs(params.toAmountMinor ?? params.fromAmountMinor),
    currency: params.toCurrency,
    fxRateAtEntry: fx[params.toCurrency] ?? DEFAULT_FX_TO_INR[params.toCurrency],
    categoryId: params.categoryId,
    occurredAt: params.occurredAt,
    timezone: tz,
    note: params.note || 'Account transfer',
    payer: params.payer,
    paymentType: params.paymentType,
    paymentStatus: params.paymentStatus,
    labelIds: params.labelIds,
    transferGroupId: groupId,
    transferDirection: 'in',
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    version: 1,
  };

  await localDb.transaction('rw', [localDb.records, localDb.mutationQueue], async () => {
    await localDb.records.bulkPut([outLeg, inLeg]);
    await localDb.mutationQueue.bulkPut([
      {
        id: generateUuidV7(),
        entityType: 'records',
        entityId: outLeg.id,
        operation: 'upsert',
        payload: outLeg as unknown as Record<string, unknown>,
        baseVersion: 0,
        createdAt: nowIso,
        status: 'pending',
      },
      {
        id: generateUuidV7(),
        entityType: 'records',
        entityId: inLeg.id,
        operation: 'upsert',
        payload: inLeg as unknown as Record<string, unknown>,
        baseVersion: 0,
        createdAt: nowIso,
        status: 'pending',
      },
    ]);
  });

  return [outLeg, inLeg];
}

/**
 * Atomically update a linked transfer leg and keep its paired sibling leg synchronized
 * (shared date, note, payer, payment details, labels, category, plus amountMinor when
 * both legs share the same currency so account balances never drift).
 */
export async function updateLinkedTransferLocal(
  updatedLeg: RecordEntity,
  enqueueSync = true,
): Promise<RecordEntity[]> {
  if (!updatedLeg.transferGroupId) {
    const saved = await upsertEntityLocal('records', updatedLeg, enqueueSync);
    return [saved];
  }

  const nowIso = new Date().toISOString();
  const groupRows = await localDb.records
    .where('transferGroupId')
    .equals(updatedLeg.transferGroupId)
    .filter((r) => !r.deletedAt)
    .toArray();

  const existingPrimary = groupRows.find((r) => r.id === updatedLeg.id);
  const primaryBaseVersion = existingPrimary ? existingPrimary.version : 0;
  const nextPrimary: RecordEntity = {
    ...updatedLeg,
    amountMinor: Math.abs(updatedLeg.amountMinor),
    createdAt: existingPrimary ? existingPrimary.createdAt : updatedLeg.createdAt || nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    version: primaryBaseVersion + 1,
  };

  const rowsToSave: RecordEntity[] = [nextPrimary];
  const mutations: SyncMutation[] = [];

  if (enqueueSync) {
    mutations.push({
      id: generateUuidV7(),
      entityType: 'records',
      entityId: nextPrimary.id,
      operation: 'upsert',
      payload: nextPrimary as unknown as Record<string, unknown>,
      baseVersion: primaryBaseVersion,
      createdAt: nowIso,
      status: 'pending',
    });
  }

  for (const sibling of groupRows) {
    if (sibling.id === nextPrimary.id) continue;
    const siblingBaseVersion = Number(sibling.version ?? 1);
    const sameCurrency = sibling.currency === nextPrimary.currency;
    const nextSibling: RecordEntity = {
      ...sibling,
      amountMinor: sameCurrency ? nextPrimary.amountMinor : sibling.amountMinor,
      categoryId: nextPrimary.categoryId,
      occurredAt: nextPrimary.occurredAt,
      note: nextPrimary.note,
      payer: nextPrimary.payer,
      paymentType: nextPrimary.paymentType,
      paymentStatus: nextPrimary.paymentStatus,
      labelIds: nextPrimary.labelIds,
      updatedAt: nowIso,
      deletedAt: null,
      version: siblingBaseVersion + 1,
    };
    rowsToSave.push(nextSibling);
    if (enqueueSync) {
      mutations.push({
        id: generateUuidV7(),
        entityType: 'records',
        entityId: nextSibling.id,
        operation: 'upsert',
        payload: nextSibling as unknown as Record<string, unknown>,
        baseVersion: siblingBaseVersion,
        createdAt: nowIso,
        status: 'pending',
      });
    }
  }

  await localDb.transaction('rw', [localDb.records, localDb.mutationQueue], async () => {
    await localDb.records.bulkPut(rowsToSave);
    if (mutations.length > 0) {
      await localDb.mutationQueue.bulkPut(mutations);
    }
  });

  return rowsToSave;
}

/**
 * Mark a planned payment as paid: deduplicates per (plannedPaymentId, dueDate),
 * creates a real transaction, and advances nextDueDate (or soft-deletes if one-time).
 */
export async function markPlannedPaymentPaidLocal(
  planned: PlannedPaymentEntity,
  fxRatesToInr?: Record<CurrencyCode, number>,
): Promise<{ created: boolean; record?: RecordEntity }> {
  const existingDup = await localDb.records
    .where('workspaceId')
    .equals(planned.workspaceId)
    .filter(
      (r) =>
        !r.deletedAt &&
        r.plannedPaymentId === planned.id &&
        r.plannedDueDate === planned.nextDueDate,
    )
    .first();

  if (existingDup) {
    return { created: false, record: existingDup };
  }

  const nowIso = new Date().toISOString();
  const fx = fxRatesToInr ?? DEFAULT_FX_TO_INR;
  const newRec: RecordEntity = {
    id: generateUuidV7(),
    workspaceId: planned.workspaceId,
    accountId: planned.accountId,
    type: planned.type,
    amountMinor: planned.amountMinor,
    currency: planned.currency,
    fxRateAtEntry: fx[planned.currency] ?? DEFAULT_FX_TO_INR[planned.currency],
    categoryId: planned.categoryId,
    occurredAt: nowIso,
    timezone: getLocalTimezone(),
    note: planned.title,
    payer: planned.title,
    paymentType: 'Bank Transfer',
    paymentStatus: 'Cleared',
    labelIds: [],
    transferGroupId: null,
    transferDirection: null,
    plannedPaymentId: planned.id,
    plannedDueDate: planned.nextDueDate,
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    version: 1,
  };

  await upsertEntityLocal('records', newRec);

  if (planned.frequency === 'one-time') {
    await softDeleteEntityLocal('plannedPayments', planned.id);
  } else {
    const nextDate = advanceDueDate(planned.nextDueDate, planned.frequency);
    await upsertEntityLocal('plannedPayments', {
      ...planned,
      nextDueDate: nextDate,
    });
  }

  return { created: true, record: newRec };
}

/**
 * Reassign all records & budgets from a deleted category to a target category, then soft-delete.
 */
export async function deleteCategoryWithReassignLocal(
  categoryId: string,
  targetCategoryId: string,
): Promise<void> {
  const affectedRecords = await localDb.records
    .filter((r) => !r.deletedAt && r.categoryId === categoryId)
    .toArray();
  const affectedBudgets = await localDb.budgets
    .filter((b) => !b.deletedAt && b.categoryId === categoryId)
    .toArray();

  for (const r of affectedRecords) {
    await upsertEntityLocal('records', { ...r, categoryId: targetCategoryId });
  }
  for (const b of affectedBudgets) {
    await softDeleteEntityLocal('budgets', b.id);
  }
  await softDeleteEntityLocal('categories', categoryId);
}

/**
 * Clear all financial ledger data and outbox mutations while preserving UI preferences.
 * Used when transitioning from sandbox demo mode to a signed-in user's clean or cloud ledger.
 */
export async function clearLedgerDataOnly(): Promise<void> {
  await localDb.transaction(
    'rw',
    [
      localDb.workspaces,
      localDb.accounts,
      localDb.categories,
      localDb.labels,
      localDb.records,
      localDb.templates,
      localDb.autoRules,
      localDb.budgets,
      localDb.plannedPayments,
      localDb.mutationQueue,
      localDb.syncMeta,
    ],
    async () => {
      await Promise.all([
        localDb.workspaces.clear(),
        localDb.accounts.clear(),
        localDb.categories.clear(),
        localDb.labels.clear(),
        localDb.records.clear(),
        localDb.templates.clear(),
        localDb.autoRules.clear(),
        localDb.budgets.clear(),
        localDb.plannedPayments.clear(),
        localDb.mutationQueue.clear(),
        localDb.syncMeta.clear(),
      ]);
    },
  );
}

/**
 * Wipe entire local IndexedDB cleanly (used on Sign-Out for device security).
 */
export async function wipeLocalDatabase(): Promise<void> {
  await localDb.transaction(
    'rw',
    [
      localDb.workspaces,
      localDb.accounts,
      localDb.categories,
      localDb.labels,
      localDb.records,
      localDb.templates,
      localDb.autoRules,
      localDb.budgets,
      localDb.plannedPayments,
      localDb.preferences,
      localDb.mutationQueue,
      localDb.syncMeta,
    ],
    async () => {
      await Promise.all([
        localDb.workspaces.clear(),
        localDb.accounts.clear(),
        localDb.categories.clear(),
        localDb.labels.clear(),
        localDb.records.clear(),
        localDb.templates.clear(),
        localDb.autoRules.clear(),
        localDb.budgets.clear(),
        localDb.plannedPayments.clear(),
        localDb.preferences.clear(),
        localDb.mutationQueue.clear(),
        localDb.syncMeta.clear(),
      ]);
    },
  );
}
