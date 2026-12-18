import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeDateRange } from '../../shared/dates.ts';
import { DEFAULT_FX_TO_INR, generateUuidV7 } from '../../shared/money.ts';
import type { AccountEntity, BudgetEntity, CategoryEntity, PlannedPaymentEntity, RecordEntity } from '../../shared/types.ts';
import {
  computeBalanceTrend,
  computeCashFlowSeries,
  computeHealthGauges,
  computePeriodComparison,
  computeSpendingByCategory,
  computeSpendingCalendar,
  filterRecordsForWindow,
} from '../analytics.ts';
import {
  clearLedgerDataOnly,
  createLinkedTransferLocal,
  deleteCategoryWithReassignLocal,
  localDb,
  markPlannedPaymentPaidLocal,
  requestPersistentStorage,
  restoreEntityAsNewLocal,
  restoreEntityLocal,
  softDeleteEntityLocal,
  updateLinkedTransferLocal,
  upsertEntityLocal,
  wipeLocalDatabase,
} from '../db.ts';
import { bootstrapCleanUserLedger, seedDemoDataIfEmpty } from '../seed.ts';

const authState = {
  currentUser: null as { uid: string; getIdToken: () => Promise<string> } | null,
};
const authFetchMock = vi.fn();

vi.mock('../../lib/firebase.ts', () => ({
  auth: {
    get currentUser() {
      return authState.currentUser;
    },
    authStateReady: async () => {},
  },
  authFetch: (...args: unknown[]) => authFetchMock(...args),
}));

import {
  discardFailedMutation,
  getNextBackoffMs,
  initializeSignedInSession,
  restoreFailedConflictAsNew,
  retryFailedMutation,
  runCloudSync,
} from '../syncEngine.ts';

describe('Analytics Engine (100% coverage of widgets & period math)', () => {
  const anchor = new Date('2026-06-20T12:00:00Z');
  const accounts: AccountEntity[] = [
    {
      id: 'acc-1',
      workspaceId: 'ws-1',
      name: 'Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 500000,
      color: '#2563EB',
      institution: 'HDFC',
      archived: false,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      deletedAt: null,
      version: 1,
    },
    {
      id: 'acc-arch',
      workspaceId: 'ws-1',
      name: 'Old Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 900000,
      color: '#64748B',
      institution: 'SBI',
      archived: true,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      deletedAt: null,
      version: 1,
    },
  ];
  const categories: CategoryEntity[] = [
    { id: 'cat-food', workspaceId: 'ws-1', name: 'Food', color: '#EF4444', icon: 'utensils', isDefault: true, createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z', deletedAt: null, version: 1 },
    { id: 'cat-inc', workspaceId: 'ws-1', name: 'Income', color: '#10B981', icon: 'coins', isDefault: true, createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z', deletedAt: null, version: 1 },
  ];

  const mk = (overrides: Partial<RecordEntity>): RecordEntity => ({
    id: generateUuidV7(),
    workspaceId: 'ws-1',
    accountId: 'acc-1',
    type: 'expense',
    amountMinor: 20000,
    currency: 'INR',
    fxRateAtEntry: 1,
    categoryId: 'cat-food',
    occurredAt: '2026-06-10T10:00:00Z',
    timezone: 'Asia/Kolkata',
    note: '',
    payer: '',
    paymentType: 'UPI / Mobile',
    paymentStatus: 'Cleared',
    labelIds: [],
    transferGroupId: null,
    transferDirection: null,
    createdAt: '2026-06-10T10:00:00Z',
    updatedAt: '2026-06-10T10:00:00Z',
    deletedAt: null,
    version: 1,
    ...overrides,
  });

  const allRecords: RecordEntity[] = [
    mk({ occurredAt: '2026-01-10T10:00:00Z', type: 'income', amountMinor: 400000, categoryId: 'cat-inc' }),
    mk({ occurredAt: '2026-05-10T10:00:00Z', type: 'expense', amountMinor: 80000 }),
    mk({ occurredAt: '2025-06-10T10:00:00Z', type: 'expense', amountMinor: 60000 }),
    mk({ occurredAt: '2026-06-05T10:00:00Z', type: 'income', amountMinor: 200000, categoryId: 'cat-inc' }),
    mk({ occurredAt: '2026-06-06T10:00:00Z', type: 'expense', amountMinor: 10000 }),
    mk({ occurredAt: '2026-06-07T10:00:00Z', type: 'expense', amountMinor: 35000 }),
    mk({ occurredAt: '2026-06-08T10:00:00Z', type: 'expense', amountMinor: 70000 }),
    mk({ occurredAt: '2026-06-09T10:00:00Z', type: 'expense', amountMinor: 120000 }),
    mk({ occurredAt: '2026-06-11T10:00:00Z', type: 'transfer', amountMinor: 50000, transferDirection: 'out' }),
    mk({ accountId: 'acc-arch', occurredAt: '2026-06-12T10:00:00Z', type: 'expense', amountMinor: 99999 }),
  ];

  it('filters archived accounts, computes daily & monthly trends/cashflow, comparisons, calendar heatmaps, and gauges', () => {
    const archivedIds = new Set(['acc-arch']);
    const monthWin = computeDateRange('this_month', 0, undefined, undefined, anchor);
    const yearWin = computeDateRange('12M', 0, undefined, undefined, anchor);

    const winRecs = filterRecordsForWindow(allRecords, monthWin, [], null, archivedIds);
    expect(winRecs.some((r) => r.accountId === 'acc-arch')).toBe(false);
    expect(filterRecordsForWindow(allRecords, monthWin, ['acc-arch'], 'cat-food', archivedIds)).toHaveLength(1);

    // Monthly (>95d) and daily trends
    const monthlyTrend = computeBalanceTrend(accounts, allRecords, yearWin, [], 'INR', DEFAULT_FX_TO_INR);
    expect(monthlyTrend.length).toBe(12);
    const dailyTrend = computeBalanceTrend(accounts, allRecords, monthWin, ['acc-1'], 'INR', DEFAULT_FX_TO_INR);
    expect(dailyTrend.length).toBe(30);

    // Monthly (>45d) and daily cashflow
    const monthlyCf = computeCashFlowSeries(allRecords, yearWin, 'INR', DEFAULT_FX_TO_INR);
    expect(monthlyCf.buckets.length).toBe(12);
    const dailyCf = computeCashFlowSeries(winRecs, monthWin, 'INR', DEFAULT_FX_TO_INR);
    expect(dailyCf.totalIncomeMinor).toBe(200000);
    expect(dailyCf.totalExpenseMinor).toBe(235000);

    // Category breakdown
    const catBreak = computeSpendingByCategory(winRecs, categories, 'INR', DEFAULT_FX_TO_INR);
    expect(catBreak.totalExpenseMinor).toBe(235000);

    // Period comparison across all 3 modes
    expect(computePeriodComparison(allRecords, monthWin, 'cashflow', [], archivedIds, 'INR').length).toBeGreaterThan(0);
    expect(computePeriodComparison(allRecords, monthWin, 'expense', [], archivedIds, 'INR').length).toBeGreaterThan(0);
    expect(computePeriodComparison(allRecords, monthWin, 'income', ['acc-1'], archivedIds, 'INR').length).toBeGreaterThan(0);

    // Spending calendar intensity levels 0..4
    const cal = computeSpendingCalendar(allRecords, anchor, [], archivedIds, 'INR');
    expect(cal.maxDailyMinor).toBe(120000);
    const intensities = new Set(cal.weeks.flatMap((w) => w.days.map((d) => d.intensity)));
    expect(intensities.has(4)).toBe(true);
    expect(intensities.has(1)).toBe(true);

    // Health gauges: with budgets (over-limit + deficit) and without budgets (trailing-3-month fallback + healthy)
    const budgets: BudgetEntity[] = [
      { id: 'b-1', workspaceId: 'ws-1', categoryId: 'cat-food', period: 'monthly', limitMinor: 100000, rollover: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', deletedAt: null, version: 1 },
    ];
    const gOver = computeHealthGauges({
      accounts,
      allRecords,
      windowRecords: winRecs,
      budgets,
      selectedAccountIds: [],
      displayCurrency: 'INR',
      fxToInr: DEFAULT_FX_TO_INR,
      warnPct: 80,
      alertPct: 100,
    });
    expect(gOver.spendingStatus).toBe('Over Limit');
    expect(gOver.cashFlowStatus).toBe('Deficit');

    const gFallback = computeHealthGauges({
      accounts: [{ ...accounts[0], openingBalanceMinor: -5000000 }],
      allRecords: [mk({ occurredAt: new Date().toISOString(), type: 'income', amountMinor: 500000 })],
      windowRecords: [mk({ occurredAt: new Date().toISOString(), type: 'income', amountMinor: 500000 })],
      budgets: [],
      selectedAccountIds: ['acc-1'],
      displayCurrency: 'INR',
      fxToInr: DEFAULT_FX_TO_INR,
      warnPct: 80,
      alertPct: 100,
    });
    expect(gFallback.balanceStatus).toBe('Alert');
    expect(gFallback.cashFlowStatus).toBe('Positive');
  });
});

describe('Local Dexie Store, Sandbox Seed & Clean-Login Sync Engine', () => {
  beforeEach(async () => {
    await wipeLocalDatabase();
    authState.currentUser = null;
    authFetchMock.mockReset();
    vi.restoreAllMocks();
  });

  it('seeds sandbox demo data, supports CRUD, linked transfers, planned payments dedupe, category reassignment, and full wipe', async () => {
    expect(await requestPersistentStorage()).toBe(false);

    await seedDemoDataIfEmpty(true);
    expect(await localDb.workspaces.count()).toBe(2);
    expect(await localDb.accounts.count()).toBeGreaterThan(0);
    expect((await localDb.syncMeta.get('meta'))?.ownerUid).toBeNull();

    // Idempotent second call when already seeded
    await seedDemoDataIfEmpty(false);

    const now = new Date().toISOString();
    const saved = await upsertEntityLocal('labels', {
      id: 'lbl-test-1',
      workspaceId: 'ws-personal-01',
      name: 'Vacation',
      color: '#10B981',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      version: 1,
    });
    expect(saved.version).toBe(1);

    const prev = await softDeleteEntityLocal('labels', 'lbl-test-1');
    expect(prev).not.toBeNull();
    expect(await softDeleteEntityLocal('labels', 'non-existent')).toBeNull();

    await restoreEntityLocal('labels', prev!);
    expect((await localDb.labels.get('lbl-test-1'))?.deletedAt).toBeNull();

    await restoreEntityAsNewLocal('labels', prev!);
    expect(await localDb.labels.count()).toBeGreaterThan(1);

    // Linked transfer creates 2 records sharing transferGroupId and uses live FX rates
    const liveFx = { INR: 1, USD: 85.25, EUR: 92.5 };
    const [outLeg, inLeg] = await createLinkedTransferLocal({
      workspaceId: 'ws-personal-01',
      fromAccountId: 'acc-p-hdfc',
      toAccountId: 'acc-p-cash',
      fromAmountMinor: 50000,
      fromCurrency: 'INR',
      toCurrency: 'INR',
      fxRatesToInr: liveFx,
      categoryId: 'cat-p-others',
      occurredAt: now,
      note: 'ATM',
      payer: 'Self',
      paymentType: 'Bank Transfer',
      paymentStatus: 'Cleared',
      labelIds: [],
    });
    expect(outLeg.transferGroupId).toBe(inLeg.transferGroupId);

    // Editing one leg of a same-currency transfer atomically syncs both legs
    await updateLinkedTransferLocal({
      ...outLeg,
      amountMinor: 75000,
      note: 'ATM Updated',
      paymentType: 'Cash',
    });
    const syncedOut = await localDb.records.get(outLeg.id);
    const syncedIn = await localDb.records.get(inLeg.id);
    expect(syncedOut?.amountMinor).toBe(75000);
    expect(syncedIn?.amountMinor).toBe(75000);
    expect(syncedIn?.note).toBe('ATM Updated');
    expect(syncedIn?.paymentType).toBe('Cash');

    // Cross-currency transfer keeps sibling leg amount intact while syncing metadata + live FX
    const [usdOut, inrIn] = await createLinkedTransferLocal({
      workspaceId: 'ws-personal-01',
      fromAccountId: 'acc-p-hdfc',
      toAccountId: 'acc-p-cash',
      fromAmountMinor: 10000,
      toAmountMinor: 852500,
      fromCurrency: 'USD',
      toCurrency: 'INR',
      fxRatesToInr: liveFx,
      categoryId: 'cat-p-others',
      occurredAt: now,
      note: 'USD Wire',
      payer: 'Self',
      paymentType: 'Bank Transfer',
      paymentStatus: 'Cleared',
      labelIds: [],
    });
    expect(usdOut.fxRateAtEntry).toBe(85.25);
    await updateLinkedTransferLocal({ ...usdOut, amountMinor: 12000, note: 'USD Wire Revised' });
    const crossSibling = await localDb.records.get(inrIn.id);
    expect(crossSibling?.amountMinor).toBe(852500);
    expect(crossSibling?.note).toBe('USD Wire Revised');

    // Planned payment pay + duplicate guard + one-time soft delete (with live FX)
    const plannedMonthly: PlannedPaymentEntity = {
      id: 'pp-test-m',
      workspaceId: 'ws-personal-01',
      title: 'Gym',
      type: 'expense',
      amountMinor: 150000,
      currency: 'USD',
      accountId: 'acc-p-hdfc',
      categoryId: 'cat-p-life',
      frequency: 'monthly',
      nextDueDate: '2026-01-31',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      version: 1,
    };
    await upsertEntityLocal('plannedPayments', plannedMonthly);
    const firstPay = await markPlannedPaymentPaidLocal(plannedMonthly, liveFx);
    expect(firstPay.created).toBe(true);
    expect(firstPay.record?.fxRateAtEntry).toBe(85.25);
    expect((await localDb.plannedPayments.get('pp-test-m'))?.nextDueDate).toBe('2026-02-28');
    // Calling again with same original dueDate deduplicates!
    const dupPay = await markPlannedPaymentPaidLocal(plannedMonthly, liveFx);
    expect(dupPay.created).toBe(false);

    const plannedOnce: PlannedPaymentEntity = { ...plannedMonthly, id: 'pp-test-once', frequency: 'one-time', nextDueDate: '2026-06-15' };
    await upsertEntityLocal('plannedPayments', plannedOnce);
    await markPlannedPaymentPaidLocal(plannedOnce, liveFx);
    expect((await localDb.plannedPayments.get('pp-test-once'))?.deletedAt).not.toBeNull();

    // Category delete with record & budget reassignment
    await deleteCategoryWithReassignLocal('cat-p-food', 'cat-p-others');
    expect((await localDb.categories.get('cat-p-food'))?.deletedAt).not.toBeNull();

    // Clear ledger only vs full wipe
    await clearLedgerDataOnly();
    expect(await localDb.accounts.count()).toBe(0);
    expect(await localDb.preferences.get('prefs')).toBeDefined();

    await wipeLocalDatabase();
    expect(await localDb.preferences.get('prefs')).toBeUndefined();
  });

  it('clears sandbox data on first login and starts with 0 accounts & 0 records, while returning users pull cloud data', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    await seedDemoDataIfEmpty(true);
    expect(await localDb.accounts.count()).toBeGreaterThan(0);

    // Local-only mode when logged out
    const localSnap = await runCloudSync();
    expect(localSnap.state).toBe('local_only');

    // First-time sign-in (empty cloud) -> clears ALL sandbox accounts/records and creates 2 clean workspaces + 22 categories
    authState.currentUser = { uid: 'uid-new-user', getIdToken: async () => 'tok' };

    // Offline guard check when signed in
    vi.stubGlobal('navigator', { onLine: false });
    const offlineSnap = await runCloudSync();
    expect(offlineSnap.state).toBe('offline');
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ratesToInr: DEFAULT_FX_TO_INR, updatedAt: '2026-06-15T00:00:00Z' }),
    }));

    authFetchMock
      // 1. Initial pull probe -> empty cloud
      .mockResolvedValueOnce({ ok: true, json: async () => ({ cursor: '2026-06-15T10:00:00Z', changes: { workspaces: [] } }) })
      // 2. Push clean workspaces + default categories
      .mockImplementationOnce(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { mutations: Array<{ id: string }> };
        return {
          ok: true,
          json: async () => ({ results: body.mutations.map((m) => ({ id: m.id, status: 'applied' })) }),
        };
      })
      // 3. Delta pull after push
      .mockResolvedValueOnce({ ok: true, json: async () => ({ cursor: '2026-06-15T10:00:05Z', changes: {} }) });

    const firstLoginSnap = await initializeSignedInSession('uid-new-user');
    expect(firstLoginSnap.isFirstLoginCleanStart).toBe(true);
    expect(firstLoginSnap.state).toBe('synced');
    expect(await localDb.accounts.count()).toBe(0);
    expect(await localDb.records.count()).toBe(0);
    expect(await localDb.workspaces.count()).toBe(2);
    expect((await localDb.syncMeta.get('meta'))?.ownerUid).toBe('uid-new-user');

    // Same user reload -> runs delta sync without wiping
    authFetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ cursor: '2026-06-15T10:01:00Z', changes: {} }) });
    const reloadSnap = await initializeSignedInSession('uid-new-user');
    expect(reloadSnap.state).toBe('synced');

    // Returning user logging in on a device that had sandbox data -> pulls existing cloud workspaces & accounts
    await seedDemoDataIfEmpty(true);
    authState.currentUser = { uid: 'uid-returning', getIdToken: async () => 'tok2' };
    authFetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        cursor: '2026-06-15T12:00:00Z',
        changes: {
          workspaces: [{ id: 'ws-cloud-1', name: 'Personal', baseCurrency: 'INR', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', deletedAt: null, version: 1 }],
          accounts: [{ id: 'acc-cloud-1', workspaceId: 'ws-cloud-1', name: 'Cloud Bank', type: 'bank', currency: 'INR', openingBalanceMinor: 10000, color: '#2563EB', institution: '', archived: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', deletedAt: null, version: 1 }],
        },
      }),
    });

    const retSnap = await initializeSignedInSession('uid-returning');
    expect(retSnap.isFirstLoginCleanStart).toBe(false);
    expect(await localDb.accounts.count()).toBe(1);
    expect((await localDb.accounts.get('acc-cloud-1'))?.name).toBe('Cloud Bank');

    // Conflict marking, retry, restore-as-new, discard, and backoff helper
    await bootstrapCleanUserLedger('uid-returning');
    const queued = await localDb.mutationQueue.toArray();
    const firstMut = queued[0];
    authFetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: queued.map((m, idx) =>
            idx === 0 ? { id: m.id, status: 'conflict_delete_wins', error: 'Deleted elsewhere' } : { id: m.id, status: 'applied' },
          ),
        }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ cursor: '2026-06-15T12:05:00Z', changes: {} }) });

    const conflictSnap = await runCloudSync();
    expect(conflictSnap.state).toBe('issues');
    expect(conflictSnap.failedCount).toBe(1);

    await retryFailedMutation(firstMut.id);
    expect((await localDb.mutationQueue.get(firstMut.id))?.status).toBe('pending');
    await restoreFailedConflictAsNew(firstMut);
    expect(await localDb.mutationQueue.get(firstMut.id)).toBeUndefined();

    await localDb.mutationQueue.put({ ...firstMut, id: 'mut-discard-1', status: 'failed' });
    await discardFailedMutation('mut-discard-1');
    expect(await localDb.mutationQueue.get('mut-discard-1')).toBeUndefined();

    // Error path increases backoff
    authFetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    const errSnap = await runCloudSync();
    expect(errSnap.state).toBe('offline');
    expect(getNextBackoffMs()).toBeGreaterThanOrEqual(2000);
  });
});
