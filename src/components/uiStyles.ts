export type UiStyleId = 'plain' | 'fintech' | 'editorial' | 'compact' | 'bold';

export interface UiStyleOption {
  id: UiStyleId;
  label: string;
  shortLabel: string;
  description: string;
}

export const UI_STYLE_OPTIONS: UiStyleOption[] = [
  {
    id: 'plain',
    label: '1. Plain Minimal',
    shortLabel: 'Plain Minimal',
    description: 'Calm off-white canvas, hairline borders, and uncluttered focus',
  },
  {
    id: 'fintech',
    label: '2. Emerald Hero',
    shortLabel: 'Emerald Hero',
    description: 'Modern mobile fintech card hero, colored accounts, and floating + button',
  },
  {
    id: 'editorial',
    label: '3. Warm Paper',
    shortLabel: 'Warm Paper',
    description: 'Warm ivory paper tones, crisp flat hairlines, and understated ink',
  },
  {
    id: 'compact',
    label: '4. Dense Ledger',
    shortLabel: 'Dense Ledger',
    description: 'Compact high-density layout with tighter cards and expanded charts',
  },
  {
    id: 'bold',
    label: '5. Neo Monochrome',
    shortLabel: 'Neo Mono',
    description: 'Stark high-contrast monochrome surfaces with bold dark balance block',
  },
];

export interface UiStyleTokens {
  pageBg: string;
  headerBg: string;
  asideBg: string;
  bottomBarBg: string;
  navActive: string;
  navInactive: string;
  primaryCta: string;
  fabClass: string;
  card: string;
  cardPad: string;
  sectionGap: string;
  inputBase: string;
  mutedText: string;
  borderDivider: string;
  sheetSurface: string;
  accountMode: 'plain' | 'solid' | 'editorial' | 'compact' | 'bold';
  heroMode: 'plain' | 'emerald_card' | 'editorial' | 'compact_bar' | 'mono_card';
  expandInsightsDefault: boolean;
}

const TOKENS: Record<UiStyleId, UiStyleTokens> = {
  plain: {
    pageBg: 'bg-[#FAFAFA] dark:bg-[#09090B] text-slate-900 dark:text-zinc-100',
    headerBg: 'bg-white/80 dark:bg-[#09090B]/80 ios-vibrancy border-b border-slate-200/70 dark:border-zinc-800/80',
    asideBg: 'bg-white dark:bg-[#09090B] border-r border-slate-200/80 dark:border-zinc-800/80',
    bottomBarBg: 'bg-white/82 dark:bg-[#09090B]/82 ios-vibrancy border-t border-slate-200/70 dark:border-zinc-800/80',
    navActive: 'border-b-2 border-slate-900 dark:border-white text-slate-950 dark:text-white font-semibold',
    navInactive: 'border-b-2 border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 font-medium',
    primaryCta: 'rounded-lg bg-[#009965] hover:bg-[#008256] text-white',
    fabClass: 'w-11 h-11 rounded-full bg-[#009965] hover:bg-[#008256] text-white',
    card: 'bg-white dark:bg-zinc-900 rounded-xl border border-slate-200/80 dark:border-zinc-800',
    cardPad: 'p-5',
    sectionGap: 'space-y-6',
    inputBase: 'rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-200',
    mutedText: 'text-slate-500 dark:text-zinc-400',
    borderDivider: 'divide-slate-100 dark:divide-zinc-800/80',
    sheetSurface: 'bg-white dark:bg-zinc-950 rounded-t-2xl border-t border-slate-200 dark:border-zinc-800',
    accountMode: 'plain',
    heroMode: 'plain',
    expandInsightsDefault: false,
  },
  fintech: {
    pageBg: 'bg-[#F3F5F8] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100',
    headerBg: 'bg-white/82 dark:bg-slate-900/82 ios-vibrancy border-b border-slate-200/70 dark:border-slate-800/80',
    asideBg: 'bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800',
    bottomBarBg: 'bg-white/82 dark:bg-slate-900/82 ios-vibrancy border-t border-slate-200/70 dark:border-slate-800/80 shadow-[0_-4px_20px_-8px_rgba(15,23,42,0.08)]',
    navActive: 'px-3 py-1.5 rounded-lg bg-[#E6F6EF] dark:bg-emerald-950/60 text-[#008256] dark:text-emerald-400 font-semibold',
    navInactive: 'px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium',
    primaryCta: 'rounded-full bg-[#009965] hover:bg-[#008256] text-white shadow-sm',
    fabClass: 'w-13 h-13 -mt-5 rounded-2xl bg-gradient-to-br from-[#00A870] to-[#008256] text-white shadow-lg shadow-emerald-600/35 ring-4 ring-[#F3F5F8] dark:ring-[#0B1120]',
    card: 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]',
    cardPad: 'p-5',
    sectionGap: 'space-y-5',
    inputBase: 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200',
    mutedText: 'text-slate-500 dark:text-slate-400',
    borderDivider: 'divide-slate-100 dark:divide-slate-800',
    sheetSurface: 'bg-white dark:bg-slate-900 rounded-t-3xl border-t border-slate-200 dark:border-slate-800',
    accountMode: 'solid',
    heroMode: 'emerald_card',
    expandInsightsDefault: false,
  },
  editorial: {
    pageBg: 'bg-[#F6F4EE] dark:bg-[#141311] text-stone-900 dark:text-stone-100',
    headerBg: 'bg-[#F6F4EE]/85 dark:bg-[#141311]/85 ios-vibrancy border-b border-stone-300/70 dark:border-stone-800',
    asideBg: 'bg-[#F6F4EE] dark:bg-[#141311] border-r border-stone-300/70 dark:border-stone-800',
    bottomBarBg: 'bg-[#F6F4EE]/85 dark:bg-[#141311]/85 ios-vibrancy border-t border-stone-300/70 dark:border-stone-800',
    navActive: 'border-b border-stone-900 dark:border-stone-100 text-stone-950 dark:text-stone-50 font-semibold',
    navInactive: 'border-b border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 font-normal',
    primaryCta: 'rounded-md bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-stone-50 dark:text-stone-950',
    fabClass: 'w-10 h-10 rounded-md bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-950',
    card: 'bg-[#FDFCF9] dark:bg-[#1C1A17] rounded-md border border-stone-200/90 dark:border-stone-800/90',
    cardPad: 'p-5',
    sectionGap: 'space-y-6',
    inputBase: 'rounded-md border border-stone-300/80 dark:border-stone-700 bg-[#FDFCF9] dark:bg-[#1C1A17] text-stone-900 dark:text-stone-100',
    mutedText: 'text-stone-500 dark:text-stone-400',
    borderDivider: 'divide-stone-200/70 dark:divide-stone-800/80',
    sheetSurface: 'bg-[#FDFCF9] dark:bg-[#1C1A17] rounded-t-xl border-t border-stone-300 dark:border-stone-800',
    accountMode: 'editorial',
    heroMode: 'editorial',
    expandInsightsDefault: false,
  },
  compact: {
    pageBg: 'bg-[#EEF2F6] dark:bg-[#0A0F1A] text-slate-900 dark:text-slate-100',
    headerBg: 'bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800',
    asideBg: 'bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800',
    bottomBarBg: 'bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800',
    navActive: 'px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 font-semibold',
    navInactive: 'px-2.5 py-1 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 font-medium',
    primaryCta: 'rounded-md bg-[#009965] hover:bg-[#008256] text-white',
    fabClass: 'w-10 h-10 rounded-lg bg-[#009965] text-white',
    card: 'bg-white dark:bg-slate-900/90 rounded-lg border border-slate-200 dark:border-slate-800',
    cardPad: 'p-3.5 sm:p-4',
    sectionGap: 'space-y-3.5',
    inputBase: 'rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200',
    mutedText: 'text-slate-500 dark:text-slate-400',
    borderDivider: 'divide-slate-100 dark:divide-slate-800',
    sheetSurface: 'bg-white dark:bg-slate-950 rounded-t-2xl border-t border-slate-200 dark:border-slate-800',
    accountMode: 'compact',
    heroMode: 'compact_bar',
    expandInsightsDefault: true,
  },
  bold: {
    pageBg: 'bg-white dark:bg-black text-slate-950 dark:text-white',
    headerBg: 'bg-white/82 dark:bg-black/82 ios-vibrancy border-b border-slate-200 dark:border-zinc-800',
    asideBg: 'bg-white dark:bg-black border-r border-slate-200 dark:border-zinc-800',
    bottomBarBg: 'bg-white/82 dark:bg-black/82 ios-vibrancy border-t border-slate-200 dark:border-zinc-800',
    navActive: 'border-b-2 border-slate-950 dark:border-white text-slate-950 dark:text-white font-bold',
    navInactive: 'border-b-2 border-transparent text-slate-500 dark:text-zinc-500 hover:text-slate-950 dark:hover:text-white font-medium',
    primaryCta: 'rounded-xl bg-slate-950 hover:bg-slate-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-black',
    fabClass: 'w-11 h-11 rounded-xl bg-slate-950 dark:bg-white text-white dark:text-black',
    card: 'bg-white dark:bg-zinc-950 rounded-2xl border-[1.5px] border-slate-200 dark:border-zinc-800',
    cardPad: 'p-5',
    sectionGap: 'space-y-6',
    inputBase: 'rounded-xl border-[1.5px] border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-950 dark:text-white',
    mutedText: 'text-slate-500 dark:text-zinc-400',
    borderDivider: 'divide-slate-200/80 dark:divide-zinc-800',
    sheetSurface: 'bg-white dark:bg-zinc-950 rounded-t-3xl border-t-[1.5px] border-slate-200 dark:border-zinc-800',
    accountMode: 'bold',
    heroMode: 'mono_card',
    expandInsightsDefault: false,
  },
};

export function getUiTokens(styleId?: UiStyleId): UiStyleTokens {
  return TOKENS[styleId ?? 'plain'] ?? TOKENS.plain;
}
