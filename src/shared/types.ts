// Shared domain types for CashTrail (Client Dexie + Express/PostgreSQL sync)

export type CurrencyCode = 'INR' | 'USD' | 'EUR';
export type AccountType = 'cash' | 'bank' | 'credit';
export type RecordType = 'expense' | 'income' | 'transfer';
export type PaymentType =
  | 'Cash'
  | 'Debit Card'
  | 'Credit Card'
  | 'Bank Transfer'
  | 'UPI / Mobile'
  | 'Voucher';
export type PaymentStatus = 'Cleared' | 'Reconciled' | 'Uncleared';
export type RecurrenceFrequency = 'monthly' | 'quarterly' | 'yearly' | 'one-time';
export type RecordDensity = 'low' | 'medium' | 'high';
export type ThemePreference = 'system' | 'light' | 'dark';
export type DateRangePreset = '7D' | '30D' | '12M' | 'this_month' | 'custom';

export type WidgetId =
  | 'gauges'
  | 'balance_trend'
  | 'expenses_structure'
  | 'cash_flow'
  | 'period_comparison'
  | 'spending_calendar'
  | 'last_records'
  | 'budgets_planned';

export interface BaseEntity {
  id: string; // UUIDv7
  workspaceId: string;
  createdAt: string; // ISO UTC
  updatedAt: string; // ISO UTC
  deletedAt: string | null; // Tombstone ISO UTC
  version: number;
}

export interface WorkspaceEntity {
  id: string;
  name: string;
  baseCurrency: CurrencyCode;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
}

export interface AccountEntity extends BaseEntity {
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  openingBalanceMinor: number; // Integer minor units (paise/cents)
  color: string;
  institution: string;
  archived: boolean;
}

export interface CategoryEntity extends BaseEntity {
  name: string;
  color: string;
  icon: string;
  isDefault: boolean;
}

export interface LabelEntity extends BaseEntity {
  name: string;
  color: string;
}

export interface RecordEntity extends BaseEntity {
  accountId: string;
  type: RecordType;
  /** Always signed in storage? We store positive amountMinor + type ('expense'|'income'|'transfer') and for transfers use transferDirection ('out'|'in') */
  amountMinor: number; // Positive integer minor units in `currency`
  currency: CurrencyCode;
  fxRateAtEntry: number; // Rate to INR (e.g. INR=1, USD=84.5, EUR=91.2)
  categoryId: string;
  occurredAt: string; // ISO UTC timestamp
  timezone: string; // IANA timezone at entry
  note: string;
  payer: string;
  paymentType: PaymentType;
  paymentStatus: PaymentStatus;
  labelIds: string[];
  transferGroupId: string | null;
  transferDirection?: 'out' | 'in' | null;
  plannedPaymentId?: string | null;
  plannedDueDate?: string | null; // YYYY-MM-DD for deduplication
}

export interface TemplateEntity extends BaseEntity {
  name: string;
  type: RecordType;
  amountMinor: number;
  currency: CurrencyCode;
  categoryId: string;
  accountId: string;
  labelIds: string[];
  payer: string;
  note: string;
  paymentType: PaymentType;
}

export interface AutoRuleEntity extends BaseEntity {
  name: string;
  keywords: string[];
  recordType: RecordType | 'all';
  categoryId: string;
  labelIds: string[];
  priority: number;
}

export interface BudgetEntity extends BaseEntity {
  categoryId: string;
  period: 'monthly';
  limitMinor: number; // In INR minor units
  rollover: boolean;
}

export interface PlannedPaymentEntity extends BaseEntity {
  title: string;
  type: 'expense' | 'income';
  amountMinor: number; // In `currency` minor units
  currency: CurrencyCode;
  accountId: string;
  categoryId: string;
  frequency: RecurrenceFrequency;
  nextDueDate: string; // YYYY-MM-DD
}

export interface UserPreferences {
  id: 'prefs';
  activeWorkspaceId: string;
  displayCurrency: CurrencyCode;
  theme: ThemePreference;
  recordDensity: RecordDensity;
  firstName: string;
  lastName: string;
  email: string;
  budgetWarnPct: number; // default 80
  budgetAlertPct: number; // default 100
  visibleWidgets: WidgetId[];
  widgetOrder: WidgetId[];
  appLockEnabled: boolean;
  appLockCredentialId: string | null;
  inactivityMinutes: number;
}

export type SyncEntityType =
  | 'workspaces'
  | 'accounts'
  | 'categories'
  | 'labels'
  | 'records'
  | 'templates'
  | 'autoRules'
  | 'budgets'
  | 'plannedPayments';

export interface SyncMutation {
  id: string; // Idempotency key (UUIDv7)
  entityType: SyncEntityType;
  entityId: string;
  operation: 'upsert' | 'delete';
  payload: Record<string, unknown>;
  baseVersion: number;
  createdAt: string;
  status: 'pending' | 'failed';
  errorMessage?: string;
  conflictServerCopy?: Record<string, unknown>;
}
