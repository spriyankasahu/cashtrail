import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  ListOrdered,
  Lock,
  LogOut,
  Menu,
  Moon,
  PiggyBank,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { AppProvider, useApp, useToast, type AppTab } from './components/AppContext.tsx';
import { CashTrailLogo } from './components/CategoryIcon.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ChunkErrorBoundary, lazyWithRetry } from './components/LazyBoundary.tsx';
import { UI_STYLE_OPTIONS, getUiTokens, type UiStyleId } from './components/uiStyles.ts';
import {
  triggerHaptic,
  useBodyScrollLock,
  useSwipeDownToClose,
  useVisualViewportBounds,
} from './hooks/useMobileNative.ts';
import { usePWAInstall } from './hooks/usePWAInstall.ts';
import type { CurrencyCode, RecordType } from './shared/types.ts';

const AccountsView = lazyWithRetry(() =>
  import('./components/AccountsView.tsx').then((m) => ({ default: m.AccountsView })),
);
const RecordsView = lazyWithRetry(() =>
  import('./components/RecordsView.tsx').then((m) => ({ default: m.RecordsView })),
);
const AnalyticsView = lazyWithRetry(() =>
  import('./components/AnalyticsView.tsx').then((m) => ({ default: m.AnalyticsView })),
);
const BudgetsPlannedView = lazyWithRetry(() =>
  import('./components/BudgetsPlannedView.tsx').then((m) => ({ default: m.BudgetsPlannedView })),
);
const ImportsView = lazyWithRetry(() =>
  import('./components/ImportsView.tsx').then((m) => ({ default: m.ImportsView })),
);
const SettingsView = lazyWithRetry(() =>
  import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView })),
);
const AddRecordModal = lazyWithRetry(() =>
  import('./components/AddRecordModal.tsx').then((m) => ({ default: m.AddRecordModal })),
);
const AddAccountModal = lazyWithRetry(() =>
  import('./components/AddAccountModal.tsx').then((m) => ({ default: m.AddAccountModal })),
);

function ViewFallback() {
  return (
    <div className="py-16 flex items-center justify-center text-xs text-slate-400 dark:text-zinc-500">
      Loading view…
    </div>
  );
}

function ToastBanner() {
  const { toast, dismissToast } = useToast();
  if (!toast) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] sm:bottom-6 right-4 left-4 sm:left-auto z-50 max-w-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-3 rounded-xl shadow-2xl flex items-center justify-between gap-4 text-xs font-semibold"
    >
      <span>{toast.message}</span>
      <div className="flex items-center gap-2 shrink-0">
        {toast.undoAction && (
          <button
            type="button"
            onClick={async () => {
              await toast.undoAction?.();
              dismissToast();
            }}
            className="px-2.5 py-1 rounded-md bg-emerald-500 text-white font-bold cursor-pointer"
          >
            Undo
          </button>
        )}
        <button
          type="button"
          onClick={dismissToast}
          aria-label="Dismiss notification"
          className="opacity-70 hover:opacity-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

const DESKTOP_NAV: Array<{ id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'records', label: 'Records', icon: ListOrdered },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'budgets', label: 'Budgets', icon: PiggyBank },
  { id: 'imports', label: 'Imports', icon: FileSpreadsheet },
];

function PWAInstallTrigger() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOS, setShowIOS] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="h-9 px-3 rounded-lg border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOS(true)}
          className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
        >
          Install on iOS
        </button>
        {showIOS && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
              <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
                Install CashTrail on iOS
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOS(false)}
                className="mt-4 w-full h-10 rounded-full bg-[#009965] text-white text-sm font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

const TAB_TITLES: Record<AppTab, string> = {
  dashboard: 'CashTrail',
  accounts: 'Accounts',
  records: 'Records',
  analytics: 'Analytics',
  budgets: 'Budgets & Bills',
  imports: 'CSV Imports',
  settings: 'Settings',
};

function CashTrailShell() {
  const {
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
    prefs,
    updatePrefs,
    uiStyle,
    setUiStyle,
    workspaces,
    activeWorkspace,
    openAddRecord,
    recordModalOpen,
    closeRecordModal,
    accountModalOpen,
    closeAccountModal,
    isLocked,
    unlockApp,
  } = useApp();

  const ui = getUiTokens(uiStyle);

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const shortcutHandledRef = useRef(false);
  const prevNavOverlayRef = useRef(false);
  const prevActiveTabRef = useRef<AppTab>(activeTab);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(mobileMoreOpen);
  const moreSwipe = useSwipeDownToClose(() => setMobileMoreOpen(false));
  const shellViewport = useVisualViewportBounds(true, 640);

  // Scroll mobile main pane back to top when switching tabs
  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  // Handle PWA Home-Screen Shortcut Launch (?action=add&type=expense|income|transfer)
  useEffect(() => {
    if (!ready || shortcutHandledRef.current || typeof window === 'undefined') return;
    shortcutHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'add') {
      const rawType = params.get('type');
      const validType: RecordType =
        rawType === 'income' || rawType === 'transfer' ? rawType : 'expense';
      openAddRecord(undefined, validType);
      const cleanUrl = window.location.pathname + window.location.hash;
      window.history.replaceState(null, '', cleanUrl);
    }
  }, [ready, openAddRecord]);

  // Native-style Back button / swipe-back support for sheets, modals, and sub-tabs
  const navOverlayOpen = mobileMoreOpen || recordModalOpen || accountModalOpen;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (mobileMoreOpen) {
        setMobileMoreOpen(false);
      } else if (recordModalOpen) {
        closeRecordModal();
      } else if (accountModalOpen) {
        closeAccountModal();
      } else if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [
    mobileMoreOpen,
    recordModalOpen,
    accountModalOpen,
    activeTab,
    closeRecordModal,
    closeAccountModal,
    setActiveTab,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const enteredOverlay = navOverlayOpen && !prevNavOverlayRef.current;
    const enteredSubTab = activeTab !== 'dashboard' && prevActiveTabRef.current === 'dashboard';
    if (enteredOverlay || enteredSubTab) {
      window.history.pushState({ cashtrail: true }, '');
    }
    prevNavOverlayRef.current = navOverlayOpen;
    prevActiveTabRef.current = activeTab;
  }, [navOverlayOpen, activeTab]);

  // Keep Safari / iOS status-bar theme-color synchronized with active theme
  const isDarkTheme =
    prefs.theme === 'dark' ||
    (prefs.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    const darkHex = uiStyle === 'bold' ? '#000000' : uiStyle === 'fintech' ? '#0B1120' : '#09090B';
    const lightHex = uiStyle === 'editorial' ? '#F6F4EE' : uiStyle === 'fintech' ? '#F3F5F8' : '#FFFFFF';
    meta.setAttribute('content', isDarkTheme ? darkHex : lightHex);
  }, [isDarkTheme, uiStyle]);

  if (!ready) {
    return (
      <div className="min-h-[100dvh] bg-[#F3F4F6] dark:bg-[#0B1120] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <CashTrailLogo size={44} />
          <div className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Loading CashTrail...
          </div>
        </div>
      </div>
    );
  }

  if (isLocked) {
    return (
      <div className="min-h-[100dvh] bg-[#F3F4F6] dark:bg-[#0B1120] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-7 text-center space-y-4 shadow-xl">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 mx-auto flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white font-display">
            CashTrail is locked
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Unlock to access your personal and business financial ledger.
          </p>
          <button
            type="button"
            onClick={() => void unlockApp()}
            className="w-full h-11 rounded-full bg-[#009965] hover:bg-[#008256] text-white text-sm font-semibold cursor-pointer"
          >
            Unlock CashTrail
          </button>
        </div>
      </div>
    );
  }

  const isDark =
    prefs.theme === 'dark' ||
    (prefs.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const syncLabel = !isOnline
    ? 'Offline'
    : syncStatus.state === 'syncing'
      ? 'Syncing…'
      : failedMutations.length > 0
        ? `${failedMutations.length} Sync Issue`
        : firebaseUser
          ? 'Synced'
          : 'Local';

  return (
    <div
      style={shellViewport.backdropStyle}
      className={`fixed inset-0 overflow-hidden sm:static sm:min-h-[100dvh] sm:overflow-visible flex flex-col transition-colors duration-200 ${ui.pageBg}`}
    >
      {/* Responsive Top Bar with iOS Mobile Title & Back Navigation */}
      <header className={`shrink-0 sm:sticky sm:top-0 z-30 pt-safe transition-colors duration-200 select-none ${ui.headerBg}`}>
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-[52px] md:h-14 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Mobile iOS Back + Brand Wordmark */}
          <div className="flex items-center gap-1.5 min-w-0 shrink-0">
            {activeTab !== 'dashboard' ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab('dashboard');
                }}
                aria-label="Back to Home"
                className="sm:hidden min-h-[44px] -ml-2 px-1.5 inline-flex items-center gap-0.5 text-[#009965] dark:text-emerald-400 text-[16px] font-medium active:opacity-60 transition-opacity shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" strokeWidth={2.3} />
                <span>Home</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`${activeTab !== 'dashboard' ? 'hidden sm:flex' : 'flex'} items-center gap-2 shrink-0 cursor-pointer`}
            >
              <CashTrailLogo size={28} />
              <span className="font-display font-bold text-[17px] sm:text-[15px] tracking-tight whitespace-nowrap">
                CashTrail
              </span>
            </button>
          </div>

          {/* Mobile Flex-Centered iOS Navigation Title on Sub-Views (never overlaps right controls) */}
          {activeTab !== 'dashboard' && (
            <div className="sm:hidden flex-1 min-w-0 px-1 text-center truncate text-[17px] font-semibold font-display tracking-tight">
              {TAB_TITLES[activeTab]}
            </div>
          )}

          {/* Zone 2: Desktop Navigation */}
          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-5">
            {DESKTOP_NAV.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? ui.navActive : ui.navInactive
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: UI Style Picker + Primary Action + Account Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <select
              aria-label="UI design style"
              title="Switch UI design style"
              value={uiStyle}
              onChange={(e) => setUiStyle(e.target.value as UiStyleId)}
              className={`h-9 px-2 sm:px-2.5 text-sm sm:text-xs font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                activeTab !== 'dashboard' ? 'max-w-[112px]' : 'max-w-[138px]'
              } sm:max-w-none ${ui.inputBase}`}
            >
              {UI_STYLE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => openAddRecord()}
              className={`hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${ui.primaryCta}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add record</span>
            </button>

            {/* Profile & Quick Controls Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-label="Account and settings menu"
                className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-9 px-1.5 sm:px-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-900 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <span className="w-7 h-7 rounded-full bg-slate-900 dark:bg-zinc-200 text-white dark:text-zinc-900 text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                  {(prefs.firstName[0] || 'C').toUpperCase()}
                  {(prefs.lastName[0] || 'T').toUpperCase()}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 top-11 z-40 w-64 rounded-xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 shadow-lg p-2.5 space-y-2">
                  <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-zinc-800/80">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {prefs.firstName} {prefs.lastName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                      {activeWorkspace?.name ?? 'Personal'} · {firebaseUser ? syncLabel : 'Local'}
                    </div>
                  </div>

                  {/* Workspace Switcher */}
                  {workspaces.length > 1 && (
                    <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-zinc-900">
                      {workspaces.map((ws) => (
                        <button
                          key={ws.id}
                          type="button"
                          onClick={() => {
                            void updatePrefs({ activeWorkspaceId: ws.id });
                            setProfileMenuOpen(false);
                          }}
                          className={`flex-1 py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                            ws.id === activeWorkspace?.id
                              ? 'bg-white dark:bg-zinc-800 text-slate-950 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          {ws.name === 'Business' ? <Briefcase className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                          <span>{ws.name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Currency & Theme Row */}
                  <div className="flex items-center gap-1.5 px-0.5">
                    <select
                      aria-label="Display currency"
                      value={prefs.displayCurrency}
                      onChange={(e) => void updatePrefs({ displayCurrency: e.target.value as CurrencyCode })}
                      className="flex-1 h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs font-mono font-semibold text-slate-800 dark:text-zinc-200 cursor-pointer"
                    >
                      <option value="INR">₹ INR</option>
                      <option value="USD">$ USD</option>
                      <option value="EUR">€ EUR</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void updatePrefs({ theme: isDark ? 'light' : 'dark' })}
                      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                      className="h-9 px-3 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                      <span>{isDark ? 'Light' : 'Dark'}</span>
                    </button>
                  </div>

                  <div className="space-y-0.5 pt-1 border-t border-slate-100 dark:border-zinc-800/80">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('settings');
                        setProfileMenuOpen(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer"
                    >
                      <Settings className="w-4 h-4 text-slate-400" /> Settings &amp; Rules
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        if (!firebaseUser) void signIn();
                        else void triggerSync(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer"
                    >
                      {!isOnline ? (
                        <CloudOff className="w-4 h-4 text-amber-500" />
                      ) : syncStatus.state === 'syncing' ? (
                        <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
                      ) : (
                        <Cloud className="w-4 h-4 text-emerald-600" />
                      )}
                      <span>{firebaseUser ? `Sync now (${syncLabel})` : 'Sign in to Sync'}</span>
                    </button>
                    {firebaseUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void signOutAndWipe();
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" /> Log out
                      </button>
                    )}
                  </div>
                  <div className="px-1">
                    <PWAInstallTrigger />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Tablet Collapsible Rail (640px – 1024px) + Main Content Viewport */}
      <div className="flex-1 min-h-0 flex max-w-[1200px] w-full mx-auto">
        <aside className={`hidden sm:flex lg:hidden flex-col items-center gap-1.5 py-4 px-2 shrink-0 ${ui.asideBg}`}>
          {DESKTOP_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={item.label}
                aria-label={item.label}
                className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-zinc-900'
                    : 'text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            title="Settings"
            aria-label="Settings"
            className={`mt-auto w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-zinc-900'
                : 'text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>
        </aside>

        <main
          ref={mainScrollRef}
          className={`flex-1 min-w-0 min-h-0 overflow-y-auto overflow-x-hidden ios-scroll sm:overflow-visible px-4 sm:px-6 pb-8 sm:pb-10 ${uiStyle === 'compact' ? 'pt-3.5 sm:pt-4' : 'pt-5 sm:pt-7'}`}
        >
          {/* Non-intrusive Offline Banner when disconnected */}
          {!isOnline && (
            <div className="mb-5 px-3.5 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60 text-xs font-medium text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <CloudOff className="w-4 h-4 shrink-0" />
              <span>Offline mode — changes are saved locally and will sync when you reconnect.</span>
            </div>
          )}

          <div key={activeTab} className="animate-view-in">
            <ChunkErrorBoundary resetKey={activeTab}>
              <Suspense fallback={<ViewFallback />}>
                {activeTab === 'dashboard' && <DashboardView />}
                {activeTab === 'accounts' && <AccountsView />}
                {activeTab === 'records' && <RecordsView />}
                {activeTab === 'analytics' && <AnalyticsView />}
                {activeTab === 'budgets' && <BudgetsPlannedView />}
                {activeTab === 'imports' && <ImportsView />}
                {activeTab === 'settings' && <SettingsView />}
              </Suspense>
            </ChunkErrorBoundary>
          </div>
        </main>
      </div>

      {/* Mobile iOS Translucent Tab Bar (< 640px) — pinned flex footer so page content never bleeds underneath */}
      <nav
        aria-label="Mobile navigation"
        className={`sm:hidden shrink-0 relative z-40 pt-1 pb-safe select-none ${ui.bottomBarBg} ${
          shellViewport.keyboardOpen
            ? 'hidden'
            : navOverlayOpen
              ? 'invisible pointer-events-none'
              : 'block'
        }`}
      >
        <div className="grid grid-cols-5 items-center h-[54px] px-2">
          {[
            { id: 'dashboard' as AppTab, label: 'Home', Icon: LayoutDashboard },
            { id: 'records' as AppTab, label: 'Records', Icon: ListOrdered },
          ].map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab(id);
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform cursor-pointer ${
                  active
                    ? 'text-[#009965] dark:text-emerald-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.25 : 1.75} />
                <span className={`text-[11px] leading-tight tracking-tight ${active ? 'font-semibold' : 'font-medium'}`}>
                  {label}
                </span>
              </button>
            );
          })}

          {/* Style-Aware Center + Action */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                openAddRecord();
              }}
              aria-label="Add record"
              className={`flex items-center justify-center active:scale-90 transition-transform cursor-pointer ${ui.fabClass}`}
            >
              <Plus className="w-5 h-5" strokeWidth={2.4} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('analytics');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform cursor-pointer ${
              activeTab === 'analytics'
                ? 'text-[#009965] dark:text-emerald-400'
                : 'text-slate-400 dark:text-zinc-500'
            }`}
          >
            <BarChart3 className="w-[22px] h-[22px]" strokeWidth={activeTab === 'analytics' ? 2.25 : 1.75} />
            <span className={`text-[11px] leading-tight tracking-tight ${activeTab === 'analytics' ? 'font-semibold' : 'font-medium'}`}>
              Analytics
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setMobileMoreOpen(true);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform cursor-pointer ${
              ['accounts', 'budgets', 'imports', 'settings'].includes(activeTab)
                ? 'text-[#009965] dark:text-emerald-400'
                : 'text-slate-400 dark:text-zinc-500'
            }`}
          >
            <Menu
              className="w-[22px] h-[22px]"
              strokeWidth={['accounts', 'budgets', 'imports', 'settings'].includes(activeTab) ? 2.25 : 1.75}
            />
            <span
              className={`text-[11px] leading-tight tracking-tight ${
                ['accounts', 'budgets', 'imports', 'settings'].includes(activeTab) ? 'font-semibold' : 'font-medium'
              }`}
            >
              More
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile iOS Grouped "More" Action Sheet Drawer */}
      {mobileMoreOpen && (
        <div
          className="sm:hidden fixed inset-0 z-50 flex items-end bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMoreOpen(false);
          }}
        >
          <div
            style={{
              transform: moreSwipe.offsetY > 0 ? `translate3d(0, ${moreSwipe.offsetY}px, 0)` : undefined,
              transition: moreSwipe.isDragging ? 'none' : 'transform 220ms cubic-bezier(0.32, 0.72, 0, 1)',
            }}
            className={`animate-sheet-up w-full rounded-t-[26px] pb-safe space-y-4 shadow-2xl ${ui.sheetSurface}`}
          >
            {/* Swipe-Down Grab Handle + Sheet Header */}
            <div {...moreSwipe.dragHandlers} className="pt-2.5 pb-1 px-5 select-none touch-none">
              <div className="w-9 h-1.5 rounded-full bg-slate-300/90 dark:bg-zinc-700 mx-auto" />
              <div className="mt-3 flex items-center justify-between">
                <span className="text-sm font-bold font-display text-slate-900 dark:text-white">
                  Menu
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMoreOpen(false)}
                  className="min-h-[36px] px-2 text-sm font-semibold text-[#009965] dark:text-emerald-400 cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>

            <div className="px-5 pb-3 space-y-4">
              {/* iOS Segmented Workspace Switcher */}
              {workspaces.length > 1 && (
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-zinc-900">
                  {workspaces.map((ws) => {
                    const active = ws.id === activeWorkspace?.id;
                    return (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          void updatePrefs({ activeWorkspaceId: ws.id });
                          setMobileMoreOpen(false);
                        }}
                        className={`flex-1 min-h-[38px] rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-zinc-800 text-slate-950 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-zinc-400'
                        }`}
                      >
                        {ws.name === 'Business' ? <Briefcase className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                        <span>{ws.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* iOS Inset Grouped Navigation List */}
              <div className="divide-y divide-slate-200/70 dark:divide-zinc-800/80 border border-slate-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden bg-white dark:bg-zinc-900/70">
                {[
                  { id: 'accounts' as AppTab, label: 'Accounts', Icon: Wallet },
                  { id: 'budgets' as AppTab, label: 'Budgets & Bills', Icon: PiggyBank },
                  { id: 'imports' as AppTab, label: 'CSV Imports', Icon: FileSpreadsheet },
                  { id: 'settings' as AppTab, label: 'Settings & Rules', Icon: Settings },
                ].map(({ id, label, Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setActiveTab(id);
                        setMobileMoreOpen(false);
                      }}
                      className={`w-full min-h-[50px] px-4 flex items-center justify-between text-[15px] active:bg-slate-100 dark:active:bg-zinc-800/80 transition-colors cursor-pointer ${
                        active
                          ? 'text-[#009965] dark:text-emerald-400 font-semibold'
                          : 'text-slate-800 dark:text-zinc-200 font-medium'
                      }`}
                    >
                      <span className="inline-flex items-center gap-3">
                        <Icon className={`w-[18px] h-[18px] ${active ? 'text-[#009965] dark:text-emerald-400' : 'text-slate-500 dark:text-zinc-400'}`} />
                        <span>{label}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 dark:text-zinc-600" />
                    </button>
                  );
                })}
              </div>

              {/* Utility Controls Row: Currency + Theme + Sync */}
              <div className="flex items-center gap-2">
                <select
                  aria-label="Mobile display currency"
                  value={prefs.displayCurrency}
                  onChange={(e) => void updatePrefs({ displayCurrency: e.target.value as CurrencyCode })}
                  className="h-11 px-3 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 text-xs font-mono font-semibold text-slate-800 dark:text-zinc-200"
                >
                  <option value="INR">₹ INR</option>
                  <option value="USD">$ USD</option>
                  <option value="EUR">€ EUR</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    void updatePrefs({ theme: isDark ? 'light' : 'dark' });
                  }}
                  className="h-11 px-3.5 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-300 inline-flex items-center gap-1.5"
                >
                  {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  <span>{isDark ? 'Light' : 'Dark'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setMobileMoreOpen(false);
                    if (!firebaseUser) void signIn();
                    else void triggerSync(false);
                  }}
                  className="flex-1 h-11 px-3 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 text-xs font-semibold text-slate-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5"
                >
                  {!isOnline ? <CloudOff className="w-4 h-4 text-amber-500" /> : <Cloud className="w-4 h-4 text-emerald-600" />}
                  <span className="truncate">{firebaseUser ? syncLabel : 'Sign in'}</span>
                </button>
              </div>

              {firebaseUser && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    void signOutAndWipe();
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" /> Log out
                </button>
              )}
              <div className="flex justify-center">
                <PWAInstallTrigger />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Modals — only downloaded & mounted when opened */}
      {recordModalOpen && (
        <ChunkErrorBoundary resetKey="record-modal">
          <Suspense fallback={null}>
            <AddRecordModal />
          </Suspense>
        </ChunkErrorBoundary>
      )}
      {accountModalOpen && (
        <ChunkErrorBoundary resetKey="account-modal">
          <Suspense fallback={null}>
            <AddAccountModal />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      {/* Isolated Toast Banner — showing/dismissing toasts does not re-render views */}
      <ToastBanner />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <CashTrailShell />
    </AppProvider>
  );
}
