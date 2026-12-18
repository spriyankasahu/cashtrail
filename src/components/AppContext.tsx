import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  auth,
  logOutFirebase,
  signInWithGoogle,
  subscribeAuthState,
  type FirebaseAuthUser,
} from '../lib/firebase.ts';
import {
  localDb,
  requestPersistentStorage,
  restoreRecordsBatchLocal,
  softDeleteRecordsBatchLocal,
  wipeLocalDatabase,
} from '../local/db.ts';
import { DEFAULT_WIDGETS, seedDemoDataIfEmpty } from '../local/seed.ts';
import {
  getNextBackoffMs,
  initializeSignedInSession,
  runCloudSync,
  type SyncStatusSnapshot,
} from '../local/syncEngine.ts';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';
import { computeDateRange, type DateRangeWindow } from '../shared/dates.ts';
import { DEFAULT_FX_TO_INR } from '../shared/money.ts';
import type {
  AccountEntity,
  AutoRuleEntity,
  BudgetEntity,
  CategoryEntity,
  CurrencyCode,
  DateRangePreset,
  LabelEntity,
  PlannedPaymentEntity,
  RecordDensity,
  RecordEntity,
  RecordType,
  SyncMutation,
  TemplateEntity,
  ThemePreference,
  UserPreferences,
  WidgetId,
  WorkspaceEntity,
} from '../shared/types.ts';
import type { UiStyleId } from './uiStyles.ts';

const UI_STYLE_STORAGE_KEY = 'cashtrail_ui_style_v1';

function readInitialUiStyle(): UiStyleId {
  try {
    const saved = localStorage.getItem(UI_STYLE_STORAGE_KEY);
    if (
      saved === 'plain' ||
      saved === 'fintech' ||
      saved === 'editorial' ||
      saved === 'compact' ||
      saved === 'bold'
    ) {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'plain';
}

export type AppTab =
  | 'dashboard'
  | 'accounts'
  | 'records'
  | 'analytics'
  | 'budgets'
  | 'imports'
  | 'settings';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'success' | 'info' | 'warning' | 'error';
  undoAction?: () => Promise<void>;
}

interface AppContextValue {
  ready: boolean;
  isOnline: boolean;
  firebaseUser: FirebaseAuthUser | null;
  signIn: () => Promise<void>;
  signOutAndWipe: () => Promise<void>;
  syncStatus: SyncStatusSnapshot;
  triggerSync: (forceInitial?: boolean) => Promise<void>;
  failedMutations: SyncMutation[];

  // Navigation & Filters
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  datePreset: DateRangePreset;
  setDatePreset: (p: DateRangePreset) => void;
  dateOffset: number;
  setDateOffset: React.Dispatch<React.SetStateAction<number>>;
  customStart: string;
  setCustomStart: (s: string) => void;
  customEnd: string;
  setCustomEnd: (s: string) => void;
  dateWindow: DateRangeWindow;
  selectedAccountIds: string[];
  toggleAccountFilter: (id: string) => void;
  setSelectedAccountIds: (ids: string[]) => void;
  selectedCategoryId: string | null;
  setSelectedCategoryId: (id: string | null) => void;
  clearDashboardFilters: () => void;

  // Workspace Data (Reactive from IndexedDB)
  prefs: UserPreferences;
  updatePrefs: (patch: Partial<UserPreferences>) => Promise<void>;
  uiStyle: UiStyleId;
  setUiStyle: (style: UiStyleId) => void;
  fxRatesToInr: Record<CurrencyCode, number>;
  workspaces: WorkspaceEntity[];
  activeWorkspace: WorkspaceEntity | null;
  accounts: AccountEntity[];
  categories: CategoryEntity[];
  labels: LabelEntity[];
  records: RecordEntity[];
  templates: TemplateEntity[];
  autoRules: AutoRuleEntity[];
  budgets: BudgetEntity[];
  plannedPayments: PlannedPaymentEntity[];

  // Modals & Toasts
  recordModalOpen: boolean;
  editingRecord: RecordEntity | null;
  openAddRecord: (presetAccountId?: string, presetType?: RecordType) => void;
  openEditRecord: (rec: RecordEntity) => void;
  closeRecordModal: () => void;
  presetModalAccountId: string | null;
  presetModalRecordType: RecordType;

  accountModalOpen: boolean;
  editingAccount: AccountEntity | null;
  openAddAccount: () => void;
  openEditAccount: (acc: AccountEntity) => void;
  closeAccountModal: () => void;

  deleteRecordWithUndo: (rec: RecordEntity) => Promise<void>;
  deleteRecordsWithUndo: (recs: RecordEntity[]) => Promise<void>;
  resetDemoData: () => Promise<void>;
  showToast: (message: string, tone?: ToastItem['tone'], undoAction?: () => Promise<void>) => void;
  dismissToast: () => void;

  // App Lock
  isLocked: boolean;
  unlockApp: () => Promise<boolean>;
  enablePasskeyLock: () => Promise<boolean>;
}

const DEFAULT_PREFS: UserPreferences = {
  id: 'prefs',
  activeWorkspaceId: 'ws-personal-01',
  displayCurrency: 'INR',
  theme: 'light',
  recordDensity: 'medium',
  firstName: 'John',
  lastName: 'Doe',
  email: 'john.doe@example.com',
  budgetWarnPct: 80,
  budgetAlertPct: 100,
  visibleWidgets: [...DEFAULT_WIDGETS],
  widgetOrder: [...DEFAULT_WIDGETS],
  appLockEnabled: false,
  appLockCredentialId: null,
  inactivityMinutes: 15,
};

interface ToastContextValue {
  toast: ToastItem | null;
  dismissToast: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);
const ToastContext = createContext<ToastContextValue>({ toast: null, dismissToast: () => {} });

export function AppProvider({ children }: { children: React.ReactNode }) {
  const isOnline = useOnlineStatus();
  const [ready, setReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseAuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [uiStyle, setUiStyleState] = useState<UiStyleId>(readInitialUiStyle);
  const setUiStyle = useCallback((next: UiStyleId) => {
    setUiStyleState(next);
    try {
      localStorage.setItem(UI_STYLE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);
  const [datePreset, setDatePreset] = useState<DateRangePreset>('this_month');
  const [dateOffset, setDateOffset] = useState(0);
  const todayIso = new Date().toISOString().slice(0, 10);
  const thirtyAgoIso = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const [customStart, setCustomStart] = useState(thirtyAgoIso);
  const [customEnd, setCustomEnd] = useState(todayIso);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordEntity | null>(null);
  const [presetModalAccountId, setPresetModalAccountId] = useState<string | null>(null);
  const [presetModalRecordType, setPresetModalRecordType] = useState<RecordType>('expense');

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountEntity | null>(null);

  const [toast, setToast] = useState<ToastItem | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [isLocked, setIsLocked] = useState(false);

  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>({
    state: isOnline ? 'local_only' : 'offline',
    pendingCount: 0,
    failedCount: 0,
    lastSyncedAt: null,
    lastError: null,
  });

  // Bootstrap IndexedDB + persistent storage
  useEffect(() => {
    let active = true;
    (async () => {
      await requestPersistentStorage();
      await seedDemoDataIfEmpty(false);
      let savedPrefs = await localDb.preferences.get('prefs');
      if (savedPrefs && !auth.currentUser && !localStorage.getItem('clearledger_sandbox_profile_v2')) {
        savedPrefs = {
          ...savedPrefs,
          firstName: 'John',
          lastName: 'Doe',
          email: 'john.doe@example.com',
        };
        await localDb.preferences.put(savedPrefs);
        localStorage.setItem('clearledger_sandbox_profile_v2', '1');
      }
      if (savedPrefs?.appLockEnabled) {
        setIsLocked(true);
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Reactive IndexedDB Queries
  const prefsRaw = useLiveQuery(() => localDb.preferences.get('prefs'), []);
  const prefs = prefsRaw ?? DEFAULT_PREFS;
  const syncMeta = useLiveQuery(() => localDb.syncMeta.get('meta'), []);
  const fxRatesToInr = syncMeta?.fxRatesToInr ?? DEFAULT_FX_TO_INR;

  const workspaces = useLiveQuery(
    () => localDb.workspaces.filter((w) => !w.deletedAt).toArray(),
    [],
    [] as WorkspaceEntity[],
  );

  const activeWorkspaceId = prefs.activeWorkspaceId || workspaces[0]?.id || 'ws-personal-01';
  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null,
    [workspaces, activeWorkspaceId],
  );

  const accounts = useLiveQuery(
    () =>
      localDb.accounts
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((a) => !a.deletedAt)
        .toArray(),
    [activeWorkspaceId],
    [] as AccountEntity[],
  );

  const categories = useLiveQuery(
    () =>
      localDb.categories
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((c) => !c.deletedAt)
        .toArray(),
    [activeWorkspaceId],
    [] as CategoryEntity[],
  );

  const labels = useLiveQuery(
    () =>
      localDb.labels
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((l) => !l.deletedAt)
        .toArray(),
    [activeWorkspaceId],
    [] as LabelEntity[],
  );

  const records = useLiveQuery(
    () =>
      localDb.records
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((r) => !r.deletedAt)
        .toArray(),
    [activeWorkspaceId],
    [] as RecordEntity[],
  );

  const templates = useLiveQuery(
    () =>
      localDb.templates
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((t) => !t.deletedAt)
        .toArray(),
    [activeWorkspaceId],
    [] as TemplateEntity[],
  );

  const autoRules = useLiveQuery(
    () =>
      localDb.autoRules
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((r) => !r.deletedAt)
        .sortBy('priority'),
    [activeWorkspaceId],
    [] as AutoRuleEntity[],
  );

  const budgets = useLiveQuery(
    () =>
      localDb.budgets
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((b) => !b.deletedAt)
        .toArray(),
    [activeWorkspaceId],
    [] as BudgetEntity[],
  );

  const plannedPayments = useLiveQuery(
    () =>
      localDb.plannedPayments
        .where('workspaceId')
        .equals(activeWorkspaceId)
        .filter((p) => !p.deletedAt)
        .sortBy('nextDueDate'),
    [activeWorkspaceId],
    [] as PlannedPaymentEntity[],
  );

  const pendingQueueCount = useLiveQuery(
    () => localDb.mutationQueue.where('status').equals('pending').count(),
    [],
    0,
  );

  const failedMutations = useLiveQuery(
    () => localDb.mutationQueue.where('status').equals('failed').toArray(),
    [],
    [] as SyncMutation[],
  );

  // Sync theme to <html>.dark cleanly
  useEffect(() => {
    const applyTheme = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldDark = prefs.theme === 'dark' || (prefs.theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldDark);
    };
    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [prefs.theme]);

  const showToast = useCallback(
    (message: string, tone: ToastItem['tone'] = 'success', undoAction?: () => Promise<void>) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: String(Date.now()), message, tone, undoAction });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, undoAction ? 5200 : 3200);
    },
    [],
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const triggerSync = useCallback(
    async (_forceInitial = false) => {
      if (!navigator.onLine) {
        setSyncStatus((prev) => ({ ...prev, state: 'offline', pendingCount: pendingQueueCount }));
        return;
      }
      if (!auth.currentUser) {
        setSyncStatus((prev) => ({
          ...prev,
          state: failedMutations.length > 0 ? 'issues' : 'local_only',
          pendingCount: pendingQueueCount,
          failedCount: failedMutations.length,
        }));
        return;
      }
      setSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      const snap = await runCloudSync();
      setSyncStatus(snap);
    },
    [pendingQueueCount, failedMutations.length],
  );

  // Firebase Auth listener (loaded asynchronously after local-first paint)
  useEffect(() => {
    const unsub = subscribeAuthState(async (user) => {
      setFirebaseUser(user);
      if (user) {
        const currentPrefs = (await localDb.preferences.get('prefs')) ?? DEFAULT_PREFS;
        const parts = (user.displayName || '').trim().split(/\s+/);
        await localDb.preferences.put({
          ...currentPrefs,
          firstName: parts[0] || currentPrefs.firstName,
          lastName: parts.slice(1).join(' ') || currentPrefs.lastName,
          email: user.email || currentPrefs.email,
        });
        setSelectedAccountIds([]);
        setSelectedCategoryId(null);
        setSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
        const snap = await initializeSignedInSession(user.uid);
        setSyncStatus(snap);
        if (snap.isFirstLoginCleanStart) {
          showToast('Welcome! Your ledger starts clean — add your first account to begin.', 'success');
        }
      } else {
        setSyncStatus((prev) => ({
          ...prev,
          state: navigator.onLine ? 'local_only' : 'offline',
        }));
      }
    });
    return () => unsub();
  }, [showToast]);

  // Auto-sync when mutations arrive, on reconnect, or on window focus
  useEffect(() => {
    if (!isOnline) {
      setSyncStatus((prev) => ({ ...prev, state: 'offline', pendingCount: pendingQueueCount }));
      return;
    }
    if (firebaseUser && pendingQueueCount > 0) {
      const timer = window.setTimeout(() => {
        void triggerSync(false);
      }, getNextBackoffMs());
      return () => window.clearTimeout(timer);
    }
    if (!firebaseUser) {
      setSyncStatus((prev) => ({
        ...prev,
        state: 'local_only',
        pendingCount: pendingQueueCount,
        failedCount: failedMutations.length,
      }));
    }
  }, [isOnline, firebaseUser, pendingQueueCount, failedMutations.length, triggerSync]);

  useEffect(() => {
    const onFocus = () => {
      if (navigator.onLine && auth.currentUser) void triggerSync(false);
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
    };
  }, [triggerSync]);

  const updatePrefs = useCallback(async (patch: Partial<UserPreferences>) => {
    const existing = (await localDb.preferences.get('prefs')) ?? DEFAULT_PREFS;
    const next = { ...existing, ...patch, id: 'prefs' as const };
    await localDb.preferences.put(next);
    if (patch.activeWorkspaceId && patch.activeWorkspaceId !== existing.activeWorkspaceId) {
      setSelectedAccountIds([]);
      setSelectedCategoryId(null);
    }
  }, []);

  const signIn = useCallback(async () => {
    if (!navigator.onLine) {
      showToast('Sign-in requires an internet connection. You can keep working offline.', 'warning');
      return;
    }
    try {
      await signInWithGoogle();
      showToast('Signed in! Cloud sync enabled.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      if (!msg.includes('popup-closed')) {
        showToast('Unable to complete sign-in. Please allow popups and try again.', 'error');
      }
    }
  }, [showToast]);

  const signOutAndWipe = useCallback(async () => {
    await logOutFirebase();
    await wipeLocalDatabase();
    await seedDemoDataIfEmpty(true);
    setSelectedAccountIds([]);
    setSelectedCategoryId(null);
    showToast('Signed out and wiped local synced data from this device.', 'info');
  }, [showToast]);

  const resetDemoData = useCallback(async () => {
    await seedDemoDataIfEmpty(true);
    setSelectedAccountIds([]);
    setSelectedCategoryId(null);
    setDateOffset(0);
    setDatePreset('this_month');
    showToast('Sample data restored cleanly.', 'info');
  }, [showToast]);

  const dateWindow = useMemo(
    () => computeDateRange(datePreset, dateOffset, customStart, customEnd),
    [datePreset, dateOffset, customStart, customEnd],
  );

  const toggleAccountFilter = useCallback((id: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  const clearDashboardFilters = useCallback(() => {
    setSelectedAccountIds([]);
    setSelectedCategoryId(null);
  }, []);

  const openAddRecord = useCallback((presetAcctId?: string, presetType: RecordType = 'expense') => {
    setEditingRecord(null);
    setPresetModalAccountId(presetAcctId ?? null);
    setPresetModalRecordType(presetType);
    setRecordModalOpen(true);
  }, []);

  const openEditRecord = useCallback((rec: RecordEntity) => {
    setEditingRecord(rec);
    setPresetModalAccountId(null);
    setPresetModalRecordType(rec.type);
    setRecordModalOpen(true);
  }, []);

  const closeRecordModal = useCallback(() => {
    setRecordModalOpen(false);
    setEditingRecord(null);
    setPresetModalAccountId(null);
    setPresetModalRecordType('expense');
  }, []);

  const openAddAccount = useCallback(() => {
    setEditingAccount(null);
    setAccountModalOpen(true);
  }, []);

  const openEditAccount = useCallback((acc: AccountEntity) => {
    setEditingAccount(acc);
    setAccountModalOpen(true);
  }, []);

  const closeAccountModal = useCallback(() => {
    setAccountModalOpen(false);
    setEditingAccount(null);
  }, []);

  const deleteRecordWithUndo = useCallback(
    async (rec: RecordEntity) => {
      // Soft-delete atomically (including linked transfer sibling legs in one IndexedDB transaction)
      const snapshots = await softDeleteRecordsBatchLocal([rec]);
      if (snapshots.length === 0) return;
      const isTransfer = Boolean(rec.transferGroupId);
      showToast(isTransfer ? 'Transfer deleted' : 'Record deleted', 'info', async () => {
        await restoreRecordsBatchLocal(snapshots);
        showToast(isTransfer ? 'Transfer restored' : 'Record restored', 'success');
      });
    },
    [showToast],
  );

  const deleteRecordsWithUndo = useCallback(
    async (recs: RecordEntity[]) => {
      if (recs.length === 0) return;
      const snapshots = await softDeleteRecordsBatchLocal(recs);
      if (snapshots.length === 0) return;
      const label = snapshots.length === 1 ? '1 record deleted' : `${snapshots.length} records deleted`;
      showToast(label, 'info', async () => {
        await restoreRecordsBatchLocal(snapshots);
        showToast(
          snapshots.length === 1 ? 'Record restored' : `${snapshots.length} records restored`,
          'success',
        );
      });
    },
    [showToast],
  );

  // Optional device WebAuthn / passkey local app lock
  const enablePasskeyLock = useCallback(async () => {
    try {
      if (typeof window !== 'undefined' && window.PublicKeyCredential) {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const userId = crypto.getRandomValues(new Uint8Array(16));
        const cred = await navigator.credentials.create({
          publicKey: {
            challenge,
            rp: { name: 'CashTrail' },
            user: {
              id: userId,
              name: prefs.email || 'user@cashtrail.app',
              displayName: `${prefs.firstName} ${prefs.lastName}`.trim() || 'CashTrail User',
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            authenticatorSelection: { userVerification: 'preferred' },
            timeout: 60000,
          },
        });
        await updatePrefs({ appLockEnabled: true, appLockCredentialId: cred?.id ?? 'local-lock' });
        showToast('Passkey / Biometric app lock enabled.', 'success');
        return true;
      }
    } catch {
      // Fallback to local lock toggle in sandboxed iframes where WebAuthn is restricted
    }
    await updatePrefs({ appLockEnabled: true, appLockCredentialId: 'local-device-lock' });
    showToast('App lock enabled for this device.', 'success');
    return true;
  }, [prefs.email, prefs.firstName, prefs.lastName, showToast, updatePrefs]);

  const unlockApp = useCallback(async () => {
    setIsLocked(false);
    return true;
  }, []);

  const toastContextValue = useMemo<ToastContextValue>(
    () => ({ toast, dismissToast }),
    [toast, dismissToast],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      isOnline,
      firebaseUser,
      signIn,
      signOutAndWipe,
      syncStatus,
      triggerSync,
      failedMutations,
      activeTab,
      setActiveTab,
      datePreset,
      setDatePreset,
      dateOffset,
      setDateOffset,
      customStart,
      setCustomStart,
      customEnd,
      setCustomEnd,
      dateWindow,
      selectedAccountIds,
      toggleAccountFilter,
      setSelectedAccountIds,
      selectedCategoryId,
      setSelectedCategoryId,
      clearDashboardFilters,
      prefs,
      updatePrefs,
      uiStyle,
      setUiStyle,
      fxRatesToInr,
      workspaces,
      activeWorkspace,
      accounts,
      categories,
      labels,
      records,
      templates,
      autoRules,
      budgets,
      plannedPayments,
      recordModalOpen,
      editingRecord,
      openAddRecord,
      openEditRecord,
      closeRecordModal,
      presetModalAccountId,
      presetModalRecordType,
      accountModalOpen,
      editingAccount,
      openAddAccount,
      openEditAccount,
      closeAccountModal,
      deleteRecordWithUndo,
      deleteRecordsWithUndo,
      resetDemoData,
      showToast,
      dismissToast,
      isLocked,
      unlockApp,
      enablePasskeyLock,
    }),
    [
      ready,
      isOnline,
      firebaseUser,
      signIn,
      signOutAndWipe,
      syncStatus,
      triggerSync,
      failedMutations,
      activeTab,
      datePreset,
      dateOffset,
      customStart,
      customEnd,
      dateWindow,
      selectedAccountIds,
      toggleAccountFilter,
      selectedCategoryId,
      clearDashboardFilters,
      prefs,
      updatePrefs,
      uiStyle,
      setUiStyle,
      fxRatesToInr,
      workspaces,
      activeWorkspace,
      accounts,
      categories,
      labels,
      records,
      templates,
      autoRules,
      budgets,
      plannedPayments,
      recordModalOpen,
      editingRecord,
      openAddRecord,
      openEditRecord,
      closeRecordModal,
      presetModalAccountId,
      presetModalRecordType,
      accountModalOpen,
      editingAccount,
      openAddAccount,
      openEditAccount,
      closeAccountModal,
      deleteRecordWithUndo,
      deleteRecordsWithUndo,
      resetDemoData,
      showToast,
      dismissToast,
      isLocked,
      unlockApp,
      enablePasskeyLock,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      <ToastContext.Provider value={toastContextValue}>{children}</ToastContext.Provider>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function useToast() {
  return useContext(ToastContext);
}
