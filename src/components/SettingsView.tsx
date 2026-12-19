import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Coins,
  FileText,
  GitBranch,
  Grid,
  Lock,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Sliders,
  Tag,
  Trash2,
} from 'lucide-react';
import { useApp } from './AppContext.tsx';
import {
  CATEGORY_ICON_OPTIONS,
  CategoryGlyph,
  CategoryIconCircle,
} from './CategoryIcon.tsx';
import { getUiTokens } from './uiStyles.ts';
import {
  deleteCategoryWithReassignLocal,
  softDeleteEntityLocal,
  upsertEntityLocal,
} from '../local/db.ts';
import {
  discardFailedMutation,
  restoreFailedConflictAsNew,
  retryFailedMutation,
} from '../local/syncEngine.ts';
import { authFetch } from '../lib/firebase.ts';
import { CURRENCY_META, formatMinor, generateUuidV7 } from '../shared/money.ts';
import type { CurrencyCode, RecordDensity, RecordType, ThemePreference } from '../shared/types.ts';

type SettingsSection =
  | 'general'
  | 'currencies'
  | 'categories'
  | 'templates'
  | 'labels'
  | 'rules'
  | 'sync'
  | 'issues'
  | 'security';

export function SettingsView() {
  const {
    activeWorkspace,
    categories,
    labels,
    templates,
    autoRules,
    records,
    prefs,
    updatePrefs,
    fxRatesToInr,
    firebaseUser,
    signIn,
    signOutAndWipe,
    syncStatus,
    triggerSync,
    failedMutations,
    resetDemoData,
    enablePasskeyLock,
    uiStyle,
    showToast,
  } = useApp();

  const ui = getUiTokens(uiStyle);
  const [section, setSection] = useState<SettingsSection>('general');

  const categoryCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of records) {
      if (r.deletedAt) continue;
      m.set(r.categoryId, (m.get(r.categoryId) ?? 0) + 1);
    }
    return m;
  }, [records]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // Custom category creation & reassignment delete
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#0EA5E9');
  const [newCatIcon, setNewCatIcon] = useState('tag');
  const [reassignDeleteId, setReassignDeleteId] = useState<string | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState('');

  // Label creation
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#059669');

  // Auto rule creation
  const [ruleName, setRuleName] = useState('');
  const [ruleKeywords, setRuleKeywords] = useState('');
  const [ruleType, setRuleType] = useState<'all' | RecordType>('expense');
  const [ruleCatId, setRuleCatId] = useState('');
  const [confirmCloudDelete, setConfirmCloudDelete] = useState(false);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !newCatName.trim()) return;
    const nowIso = new Date().toISOString();
    await upsertEntityLocal('categories', {
      id: generateUuidV7(),
      workspaceId: activeWorkspace.id,
      name: newCatName.trim(),
      color: newCatColor,
      icon: newCatIcon,
      isDefault: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    });
    setNewCatName('');
    setNewCatIcon('tag');
    showToast('Custom category created.', 'success');
  };

  const handleAddLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !newLabelName.trim()) return;
    const nowIso = new Date().toISOString();
    await upsertEntityLocal('labels', {
      id: generateUuidV7(),
      workspaceId: activeWorkspace.id,
      name: newLabelName.trim(),
      color: newLabelColor,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    });
    setNewLabelName('');
    showToast('Label added.', 'success');
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !ruleName.trim() || !ruleKeywords.trim() || !ruleCatId) return;
    const nowIso = new Date().toISOString();
    await upsertEntityLocal('autoRules', {
      id: generateUuidV7(),
      workspaceId: activeWorkspace.id,
      name: ruleName.trim(),
      keywords: ruleKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      recordType: ruleType,
      categoryId: ruleCatId,
      labelIds: [],
      priority: autoRules.length + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    });
    setRuleName('');
    setRuleKeywords('');
    showToast('Automatic rule created.', 'success');
  };

  const handleDeleteCloudAccount = async () => {
    if (!firebaseUser) return;
    try {
      const resp = await authFetch('/api/v1/account', { method: 'DELETE' });
      if (!resp.ok) throw new Error('Delete failed');
      await signOutAndWipe();
      showToast('Cloud account data deleted permanently.', 'info');
    } catch {
      showToast('Could not delete cloud data while offline.', 'error');
    }
  };

  const navBtn = (id: SettingsSection, label: string, Icon: React.ComponentType<{ className?: string }>, badge?: number) => {
    const active = section === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setSection(id)}
        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
          active
            ? 'bg-[#E6F6EF] dark:bg-emerald-950/60 text-[#009965] dark:text-emerald-400 font-semibold'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
        }`}
      >
        <span className="flex items-center gap-2.5 truncate">
          <Icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        {badge && badge > 0 ? (
          <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
            {badge}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6">
      {/* Left Two-Section Settings Sidebar */}
      <aside className={`lg:col-span-3 ${ui.card} ${ui.cardPad} h-fit space-y-5`}>
        <h1 className="text-xl font-bold font-display">
          Settings
        </h1>

        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-bold tracking-wider uppercase text-slate-400">
            LEDGER
          </div>
          {navBtn('currencies', 'Currencies', Coins)}
          {navBtn('categories', 'Categories', Grid)}
          {navBtn('templates', 'Templates', FileText)}
          {navBtn('labels', 'Labels', Tag)}
          {navBtn('rules', 'Automatic Rules', GitBranch)}
        </div>

        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-bold tracking-wider uppercase text-slate-400">
            GENERAL
          </div>
          {navBtn('general', 'General', Sliders)}
          {navBtn('sync', 'Sync & Cloud', Cloud)}
          {navBtn('issues', 'Sync Issues', AlertTriangle, failedMutations.length)}
          {navBtn('security', 'Security & Data', Shield)}
        </div>
      </aside>

      {/* Right Content Panel */}
      <section className={`lg:col-span-9 ${ui.card} p-5 sm:p-6 space-y-6`}>
        {/* GENERAL */}
        {section === 'general' && (
          <div className="space-y-6">
            <h2 className="text-lg font-bold font-display pb-3 border-b border-slate-100 dark:border-zinc-800">
              General
            </h2>

            {/* Profile */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={`block text-xs font-semibold mb-1.5 ${ui.mutedText}`}>
                  First name
                </label>
                <input
                  type="text"
                  value={prefs.firstName}
                  onChange={(e) => void updatePrefs({ firstName: e.target.value })}
                  className={`w-full h-10 px-3 text-sm ${ui.inputBase}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1.5 ${ui.mutedText}`}>
                  Last name
                </label>
                <input
                  type="text"
                  value={prefs.lastName}
                  onChange={(e) => void updatePrefs({ lastName: e.target.value })}
                  className={`w-full h-10 px-3 text-sm ${ui.inputBase}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1.5 ${ui.mutedText}`}>
                  Email
                </label>
                <input
                  type="email"
                  value={prefs.email}
                  onChange={(e) => void updatePrefs({ email: e.target.value })}
                  className={`w-full h-10 px-3 text-sm ${ui.inputBase}`}
                />
              </div>
            </div>

            {/* Appearance: Light & Dark Mode + Record List Density */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Light and dark mode
                </h3>
                {([
                  { id: 'system', label: 'Same as browser', preview: 'bg-gradient-to-r from-slate-100 via-slate-100 to-slate-900' },
                  { id: 'light', label: 'Light', preview: 'bg-slate-100' },
                  { id: 'dark', label: 'Dark', preview: 'bg-slate-900' },
                ] as Array<{ id: ThemePreference; label: string; preview: string }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void updatePrefs({ theme: opt.id })}
                    className={`w-full p-3.5 rounded-xl border flex items-center justify-between transition-colors cursor-pointer ${
                      prefs.theme === opt.id
                        ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <span className="flex items-center gap-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                          prefs.theme === opt.id ? 'border-emerald-600' : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {prefs.theme === opt.id && <span className="w-2 h-2 rounded-full bg-emerald-600" />}
                      </span>
                      {opt.label}
                    </span>
                    <span className={`w-16 h-9 rounded-md border border-slate-300 dark:border-slate-700 ${opt.preview}`} />
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Record list density
                </h3>
                {([
                  { id: 'low', label: 'Low — spacious', lines: 2 },
                  { id: 'medium', label: 'Medium — balanced', lines: 3 },
                  { id: 'high', label: 'High — compact', lines: 4 },
                ] as Array<{ id: RecordDensity; label: string; lines: number }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void updatePrefs({ recordDensity: opt.id })}
                    className={`w-full p-3.5 rounded-xl border flex items-center justify-between transition-colors cursor-pointer ${
                      prefs.recordDensity === opt.id
                        ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <span className="flex items-center gap-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                          prefs.recordDensity === opt.id ? 'border-emerald-600' : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {prefs.recordDensity === opt.id && <span className="w-2 h-2 rounded-full bg-emerald-600" />}
                      </span>
                      {opt.label}
                    </span>
                    <span className="w-16 h-9 p-1.5 rounded-md border border-slate-200 dark:border-slate-700 flex flex-col justify-between bg-slate-50 dark:bg-slate-950">
                      {Array.from({ length: opt.lines }).map((_, i) => (
                        <span key={i} className="h-1 rounded bg-slate-300 dark:bg-slate-700 w-full" />
                      ))}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Configurable Gauge & Budget Thresholds */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                Gauge &amp; Budget Alert Thresholds
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Amber warning (%)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={99}
                    value={prefs.budgetWarnPct}
                    onChange={(e) => void updatePrefs({ budgetWarnPct: Math.min(99, Math.max(50, Number(e.target.value) || 80)) })}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Red over-limit (%)
                  </label>
                  <input
                    type="number"
                    min={80}
                    max={200}
                    value={prefs.budgetAlertPct}
                    onChange={(e) => void updatePrefs({ budgetAlertPct: Math.min(200, Math.max(80, Number(e.target.value) || 100)) })}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CURRENCIES */}
        {section === 'currencies' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display pb-3 border-b border-slate-100 dark:border-slate-800">
              Currencies &amp; Offline FX Table
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every record stores its native integer minor amount and exchange rate at entry. Switch display currency anytime—even offline.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['INR', 'USD', 'EUR'] as CurrencyCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => void updatePrefs({ displayCurrency: code })}
                  className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                    prefs.displayCurrency === code
                      ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/40'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-bold font-mono text-slate-900 dark:text-white">
                      {CURRENCY_META[code].symbol} {code}
                    </span>
                    {prefs.displayCurrency === code && (
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">{CURRENCY_META[code].name}</div>
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-400 mt-2">
                    1 {code} = ₹{fxRatesToInr[code].toFixed(2)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* CATEGORIES (11 defaults + custom + reassign-on-delete) */}
        {section === 'categories' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display pb-3 border-b border-slate-100 dark:border-slate-800">
              Categories
            </h2>

            <form onSubmit={handleAddCategory} className="space-y-4 p-4 rounded-xl bg-slate-50/80 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2.5">
                <CategoryIconCircle icon={newCatIcon} color={newCatColor} size="md" />
                <input
                  required
                  type="text"
                  placeholder="New custom category name..."
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className={`flex-1 min-w-[180px] h-11 px-3 text-[16px] sm:text-sm ${ui.inputBase}`}
                />
                <input
                  type="color"
                  aria-label="Category color"
                  value={newCatColor}
                  onChange={(e) => setNewCatColor(e.target.value)}
                  className={`w-11 h-11 p-1 cursor-pointer shrink-0 ${ui.inputBase}`}
                />
                <button
                  type="submit"
                  className={`w-full sm:w-auto px-4 h-11 text-sm sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${ui.primaryCta}`}
                >
                  <Plus className="w-4 h-4" /> Add Category
                </button>
              </div>

              <div>
                <div className={`text-xs font-semibold mb-2 ${ui.mutedText}`}>
                  Color
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    '#EF4444',
                    '#F97316',
                    '#F59E0B',
                    '#10B981',
                    '#0D9488',
                    '#0EA5E9',
                    '#2563EB',
                    '#6366F1',
                    '#A855F7',
                    '#EC4899',
                    '#64748B',
                  ].map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setNewCatColor(swatch)}
                      aria-label={`Select color ${swatch}`}
                      style={{ backgroundColor: swatch }}
                      className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                        newCatColor.toLowerCase() === swatch.toLowerCase()
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-zinc-950 scale-110'
                          : 'hover:scale-105'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className={`text-xs font-semibold mb-2 ${ui.mutedText}`}>
                  Icon — {CATEGORY_ICON_OPTIONS.find((opt) => opt.id === newCatIcon)?.label ?? 'General'}
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-8 lg:grid-cols-10 gap-1.5">
                  {CATEGORY_ICON_OPTIONS.map((opt) => {
                    const selected = newCatIcon === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNewCatIcon(opt.id)}
                        title={opt.label}
                        aria-label={`Select icon ${opt.label}`}
                        aria-pressed={selected}
                        className={`w-full min-h-[42px] rounded-xl inline-flex items-center justify-center border transition-all cursor-pointer ${
                          selected
                            ? 'text-white border-transparent shadow-sm scale-[1.04]'
                            : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200/80 dark:border-zinc-800 hover:border-slate-400'
                        }`}
                        style={selected ? { backgroundColor: newCatColor } : undefined}
                      >
                        <CategoryGlyph icon={opt.id} className="w-[18px] h-[18px]" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </form>

            <div className={`divide-y ${ui.borderDivider}`}>
              {categories.map((cat) => {
                const count = categoryCounts.get(cat.id) ?? 0;
                return (
                  <div key={cat.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <CategoryIconCircle icon={cat.icon} color={cat.color} size="sm" />
                      <div>
                        <div className="text-sm font-semibold">
                          {cat.name}
                        </div>
                        <div className={`text-xs ${ui.mutedText}`}>
                          {cat.isDefault ? 'Default' : 'Custom'} · {count} records
                        </div>
                      </div>
                    </div>

                    {!cat.isDefault && (
                      <div className="flex items-center gap-2">
                        {reassignDeleteId === cat.id ? (
                          <div className="flex items-center gap-2">
                            <select
                              value={reassignTargetId}
                              onChange={(e) => setReassignTargetId(e.target.value)}
                              className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950"
                            >
                              <option value="">Reassign to...</option>
                              {categories
                                .filter((c) => c.id !== cat.id)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              disabled={!reassignTargetId}
                              onClick={async () => {
                                await deleteCategoryWithReassignLocal(cat.id, reassignTargetId);
                                setReassignDeleteId(null);
                                setReassignTargetId('');
                                showToast('Category deleted and records reassigned.', 'info');
                              }}
                              className="px-2.5 h-8 rounded bg-rose-600 text-white text-xs font-semibold disabled:opacity-40"
                            >
                              Confirm
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (count === 0) {
                                void softDeleteEntityLocal('categories', cat.id);
                                showToast('Category deleted.', 'info');
                              } else {
                                setReassignDeleteId(cat.id);
                                setReassignTargetId(categories.find((c) => c.id !== cat.id)?.id ?? '');
                              }
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TEMPLATES */}
        {section === 'templates' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display pb-3 border-b border-slate-100 dark:border-slate-800">
              Record Templates
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {templates.map((tpl) => (
                <div key={tpl.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{tpl.name}</div>
                    <div className="text-xs text-slate-500">
                      {tpl.type} · {formatMinor(tpl.amountMinor, tpl.currency)} · {tpl.note || tpl.payer}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await softDeleteEntityLocal('templates', tpl.id);
                      showToast('Template deleted.', 'info');
                    }}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {templates.length === 0 && (
                <p className="text-sm text-slate-500 py-4">
                  Save templates directly from the Add Record modal checkbox.
                </p>
              )}
            </div>
          </div>
        )}

        {/* LABELS */}
        {section === 'labels' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display pb-3 border-b border-slate-100 dark:border-slate-800">
              Labels
            </h2>
            <form onSubmit={handleAddLabel} className="flex flex-wrap gap-2.5">
              <input
                required
                type="text"
                placeholder="New label name..."
                value={newLabelName}
                onChange={(e) => setNewLabelName(e.target.value)}
                className="flex-1 min-w-[200px] h-10 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
              <input
                type="color"
                value={newLabelColor}
                onChange={(e) => setNewLabelColor(e.target.value)}
                className="w-11 h-10 p-1 rounded-lg border border-slate-200 dark:border-slate-700"
              />
              <button
                type="submit"
                className="px-4 h-10 rounded-lg bg-[#009965] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Label
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {labels.map((l) => (
                <div
                  key={l.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold text-white"
                  style={{ backgroundColor: l.color }}
                >
                  <span>{l.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await softDeleteEntityLocal('labels', l.id);
                      showToast('Label deleted.', 'info');
                    }}
                    aria-label={`Delete ${l.name}`}
                    className="opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AUTOMATIC RULES */}
        {section === 'rules' && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
                Automatic Rules
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Automatically assigns the selected category and labels when matching keywords appear in new records or CSV imports—without overriding manual choices.
              </p>
            </div>

            <form onSubmit={handleAddRule} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
              <input
                required
                type="text"
                placeholder="Rule name (e.g., Food Delivery)"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                className="sm:col-span-3 h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
              <input
                required
                type="text"
                placeholder="Keywords (comma separated)"
                value={ruleKeywords}
                onChange={(e) => setRuleKeywords(e.target.value)}
                className="sm:col-span-3 h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
              <select
                aria-label="Rule record type"
                value={ruleType}
                onChange={(e) => setRuleType(e.target.value as 'all' | RecordType)}
                className="sm:col-span-2 h-10 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="all">All types</option>
              </select>
              <select
                required
                value={ruleCatId}
                onChange={(e) => setRuleCatId(e.target.value)}
                className="sm:col-span-2 h-10 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                <option value="">Assign category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="sm:col-span-2 h-10 rounded-full bg-[#009965] hover:bg-[#008256] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2.5 pr-3">Priority</th>
                    <th className="py-2.5 pr-3">Rule name</th>
                    <th className="py-2.5 pr-3">Keywords</th>
                    <th className="py-2.5 pr-3">Category</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {autoRules.map((rule) => {
                    const cat = catMap.get(rule.categoryId);
                    return (
                      <tr key={rule.id} className="border-b border-slate-100 dark:border-zinc-800/70">
                        <td className="py-3 pr-3 font-mono text-slate-400">#{rule.priority}</td>
                        <td className="py-3 pr-3 font-semibold">{rule.name}</td>
                        <td className={`py-3 pr-3 ${ui.mutedText}`}>{rule.keywords.join(', ')}</td>
                        <td className="py-3 pr-3 font-medium">{cat?.name ?? '—'}</td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await softDeleteEntityLocal('autoRules', rule.id);
                              showToast('Rule removed.', 'info');
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SYNC & CLOUD */}
        {section === 'sync' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display pb-3 border-b border-slate-100 dark:border-slate-800">
              Offline Storage &amp; Cloud Sync
            </h2>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {firebaseUser ? `Signed in as ${firebaseUser.email}` : 'Working in Local Offline Mode'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Pending outbox mutations: <strong className="font-mono">{syncStatus.pendingCount}</strong>
                  {syncStatus.lastSyncedAt
                    ? ` · Last synced ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString()}`
                    : ' · Sign in with Google to sync across devices via PostgreSQL'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {firebaseUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void triggerSync(false)}
                      className="px-4 h-10 rounded-full bg-[#009965] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Sync Now
                    </button>
                    <button
                      type="button"
                      onClick={() => void signOutAndWipe()}
                      className="px-4 h-10 rounded-full border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Sign Out &amp; Clear Device
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void signIn()}
                    className="px-5 h-10 rounded-full bg-[#009965] hover:bg-[#008256] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" /> Sign in with Google to Sync
                  </button>
                )}
              </div>
            </div>

            {!firebaseUser && (
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void resetDemoData()}
                  className="px-4 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Sandbox Sample Dataset
                </button>
              </div>
            )}

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Data Storage, Privacy &amp; Disclaimer
              </div>
              <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5 list-disc pl-4">
                <li>
                  Your ledger stays locally on this device in IndexedDB until you choose to sign in with Google for multi-device PostgreSQL cloud sync.
                </li>
                <li>
                  Signing out wipes local device tables; when signed in, you can permanently delete your cloud account and synced rows at any time above.
                </li>
                <li>
                  Built-in currency conversion rates are offline reference estimates and all analytics are for personal record-keeping only—not financial, tax, or investment advice.
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* SYNC ISSUES */}
        {section === 'issues' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display pb-3 border-b border-slate-100 dark:border-slate-800">
              Sync Issues ({failedMutations.length})
            </h2>
            {failedMutations.length === 0 ? (
              <p className="text-sm text-slate-500 py-6">
                No sync conflicts or rejected mutations. All local changes are clean.
              </p>
            ) : (
              <div className="space-y-3">
                {failedMutations.map((mut) => (
                  <div key={mut.id} className="p-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {mut.entityType} · {mut.operation}
                      </div>
                      <div className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                        {mut.errorMessage || 'Conflict detected during sync'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await retryFailedMutation(mut.id);
                          await triggerSync(false);
                        }}
                        className="px-3 h-9 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await restoreFailedConflictAsNew(mut);
                          showToast('Restored item cleanly.', 'success');
                        }}
                        className="px-3 h-9 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => void discardFailedMutation(mut.id)}
                        className="px-3 h-9 rounded-lg text-rose-600 text-xs font-semibold cursor-pointer"
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SECURITY & DATA */}
        {section === 'security' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display pb-3 border-b border-slate-100 dark:border-slate-800">
              Security &amp; Privacy
            </h2>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    Device Passkey / Biometric App Lock
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Require unlock on app open using WebAuthn passkey or device lock.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (prefs.appLockEnabled) {
                    await updatePrefs({ appLockEnabled: false, appLockCredentialId: null });
                    showToast('App lock disabled.', 'info');
                  } else {
                    await enablePasskeyLock();
                  }
                }}
                className={`px-4 h-10 rounded-full text-xs font-semibold cursor-pointer ${
                  prefs.appLockEnabled
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                    : 'bg-[#009965] text-white'
                }`}
              >
                {prefs.appLockEnabled ? 'Disable Lock' : 'Enable Lock'}
              </button>
            </div>

            {firebaseUser && (
              <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-rose-700 dark:text-rose-400">
                    Delete Cloud Account &amp; Data
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Permanently removes your synced PostgreSQL records and clears this device.
                  </div>
                </div>
                {confirmCloudDelete ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmCloudDelete(false)}
                      className="px-3.5 h-10 rounded-full border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setConfirmCloudDelete(false);
                        await handleDeleteCloudAccount();
                      }}
                      className="px-4 h-10 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirm Permanent Delete
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmCloudDelete(true)}
                    className="px-4 h-10 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Delete Cloud Data
                  </button>
                )}
              </div>
            )}

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Data Storage, Privacy &amp; Disclaimer
              </div>
              <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5 list-disc pl-4">
                <li>
                  Your ledger stays locally on this device in IndexedDB until you choose to sign in with Google for multi-device PostgreSQL cloud sync.
                </li>
                <li>
                  Signing out wipes local device tables; when signed in, you can permanently delete your cloud account and synced rows at any time above.
                </li>
                <li>
                  Built-in currency conversion rates are offline reference estimates and all analytics are for personal record-keeping only—not financial, tax, or investment advice.
                </li>
              </ul>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
