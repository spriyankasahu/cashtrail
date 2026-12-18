import { localDb } from './db.ts';
import { DEFAULT_FX_TO_INR, generateUuidV7 } from '../shared/money.ts';
import { getLocalTimezone } from '../shared/dates.ts';
import type {
  AccountEntity,
  AutoRuleEntity,
  BudgetEntity,
  CategoryEntity,
  LabelEntity,
  PlannedPaymentEntity,
  RecordEntity,
  TemplateEntity,
  UserPreferences,
  WidgetId,
  WorkspaceEntity,
} from '../shared/types.ts';

export const DEFAULT_WIDGETS: WidgetId[] = [
  'gauges',
  'balance_trend',
  'expenses_structure',
  'cash_flow',
  'period_comparison',
  'spending_calendar',
  'last_records',
  'budgets_planned',
];

export const DEFAULT_CATEGORY_SPECS = [
  { key: 'food', name: 'Food & Drinks', color: '#EF4444', icon: 'utensils' },
  { key: 'shopping', name: 'Shopping', color: '#38BDF8', icon: 'shopping-bag' },
  { key: 'housing', name: 'Housing', color: '#F59E0B', icon: 'home' },
  { key: 'transport', name: 'Transportation', color: '#64748B', icon: 'bus' },
  { key: 'vehicle', name: 'Vehicle', color: '#A855F7', icon: 'car' },
  { key: 'life', name: 'Life & Entertainment', color: '#65C918', icon: 'sparkles' },
  { key: 'comm', name: 'Communication, PC', color: '#4F46E5', icon: 'monitor' },
  { key: 'financial', name: 'Financial expenses', color: '#10B981', icon: 'landmark' },
  { key: 'investments', name: 'Investments', color: '#EC4899', icon: 'trending-up' },
  { key: 'income', name: 'Income', color: '#EAB308', icon: 'coins' },
  { key: 'others', name: 'Others', color: '#9CA3AF', icon: 'circle-ellipsis' },
] as const;

function makeDateIso(daysAgo: number, hour = 10, minute = 15): string {
  const now = new Date();
  const d = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysAgo,
    hour,
    minute,
    0,
    0,
  );
  return d.toISOString();
}

function makeFutureDateKey(daysAhead: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function seedDemoDataIfEmpty(forceReset = false): Promise<void> {
  const meta = await localDb.syncMeta.get('meta');
  const wsCount = await localDb.workspaces.count();
  if (!forceReset && meta?.seeded && wsCount > 0) return;

  const nowIso = new Date().toISOString();
  const tz = getLocalTimezone();

  const personalWsId = 'ws-personal-01';
  const businessWsId = 'ws-business-01';

  const workspaces: WorkspaceEntity[] = [
    { id: personalWsId, name: 'Personal', baseCurrency: 'INR', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: businessWsId, name: 'Business', baseCurrency: 'INR', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  // Build categories for both workspaces
  const categories: CategoryEntity[] = [];
  const pCat: Record<string, string> = {};
  const bCat: Record<string, string> = {};
  for (const spec of DEFAULT_CATEGORY_SPECS) {
    const pid = `cat-p-${spec.key}`;
    const bid = `cat-b-${spec.key}`;
    pCat[spec.key] = pid;
    bCat[spec.key] = bid;
    categories.push(
      { id: pid, workspaceId: personalWsId, name: spec.name, color: spec.color, icon: spec.icon, isDefault: true, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
      { id: bid, workspaceId: businessWsId, name: spec.name, color: spec.color, icon: spec.icon, isDefault: true, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    );
  }

  const accounts: AccountEntity[] = [
    // Personal workspace
    { id: 'acc-p-cash', workspaceId: personalWsId, name: 'Cash Wallet', type: 'cash', currency: 'INR', openingBalanceMinor: 1850000, color: '#059669', institution: 'Pocket Cash', archived: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'acc-p-hdfc', workspaceId: personalWsId, name: 'HDFC Savings', type: 'bank', currency: 'INR', openingBalanceMinor: 42500000, color: '#1D4ED8', institution: 'HDFC Bank', archived: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'acc-p-icici', workspaceId: personalWsId, name: 'ICICI Salary', type: 'bank', currency: 'INR', openingBalanceMinor: 21500000, color: '#0284C7', institution: 'ICICI Bank', archived: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'acc-p-axis', workspaceId: personalWsId, name: 'Axis Magnus Card', type: 'credit', currency: 'INR', openingBalanceMinor: -1200000, color: '#1E293B', institution: 'Axis Bank', archived: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'acc-p-archived', workspaceId: personalWsId, name: 'SBI Old Savings', type: 'bank', currency: 'INR', openingBalanceMinor: 4500000, color: '#64748B', institution: 'State Bank of India', archived: true, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    // Business workspace
    { id: 'acc-b-cash', workspaceId: businessWsId, name: 'Office Petty Cash', type: 'cash', currency: 'INR', openingBalanceMinor: 3500000, color: '#0D9488', institution: 'Office Safe', archived: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'acc-b-kotak', workspaceId: businessWsId, name: 'Kotak Current', type: 'bank', currency: 'INR', openingBalanceMinor: 88000000, color: '#2563EB', institution: 'Kotak Mahindra', archived: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'acc-b-amex', workspaceId: businessWsId, name: 'Amex Corporate', type: 'credit', currency: 'INR', openingBalanceMinor: -2450000, color: '#334155', institution: 'American Express', archived: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  const labels: LabelEntity[] = [
    { id: 'lbl-p-essential', workspaceId: personalWsId, name: 'Essential', color: '#059669', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'lbl-p-family', workspaceId: personalWsId, name: 'Family', color: '#C026D3', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'lbl-p-recurring', workspaceId: personalWsId, name: 'Recurring', color: '#2563EB', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'lbl-p-health', workspaceId: personalWsId, name: 'Health', color: '#0D9488', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'lbl-b-client', workspaceId: businessWsId, name: 'Client Billable', color: '#0284C7', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'lbl-b-tax', workspaceId: businessWsId, name: 'GST Deductible', color: '#D97706', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  const records: RecordEntity[] = [];
  const pushRec = (
    wsId: string,
    accountId: string,
    type: 'expense' | 'income',
    majorInr: number,
    categoryId: string,
    daysAgo: number,
    note: string,
    payer: string,
    paymentType: RecordEntity['paymentType'],
    labelIds: string[] = [],
    hour = 11,
    min = 20,
  ) => {
    records.push({
      id: generateUuidV7(),
      workspaceId: wsId,
      accountId,
      type,
      amountMinor: Math.round(majorInr * 100),
      currency: 'INR',
      fxRateAtEntry: 1,
      categoryId,
      occurredAt: makeDateIso(daysAgo, hour, min),
      timezone: tz,
      note,
      payer,
      paymentType,
      paymentStatus: 'Cleared',
      labelIds,
      transferGroupId: null,
      transferDirection: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    });
  };

  // Current month dense Personal transactions (realistic Indian household expenses & salary)
  pushRec(personalWsId, 'acc-p-icici', 'income', 165000, pCat.income, 10, 'Monthly Salary Credit', 'Employer Payroll', 'Bank Transfer', ['lbl-p-recurring'], 9, 5);
  pushRec(personalWsId, 'acc-p-hdfc', 'expense', 32000, pCat.housing, 9, 'Apartment Rent — December', 'Landlord UPI', 'Bank Transfer', ['lbl-p-essential', 'lbl-p-recurring'], 10, 0);
  pushRec(personalWsId, 'acc-p-axis', 'expense', 6450, pCat.life, 8, 'Health consultation & lab tests', 'Apollo Clinic', 'Credit Card', ['lbl-p-health'], 10, 31);
  pushRec(personalWsId, 'acc-p-cash', 'expense', 1247, pCat.life, 8, 'Pharmacy prescription refill', 'MedPlus', 'Cash', ['lbl-p-health'], 10, 48);
  pushRec(personalWsId, 'acc-p-hdfc', 'expense', 4850, pCat.shopping, 6, 'Winter jacket & running shoes', 'Myntra', 'UPI / Mobile', ['lbl-p-family'], 18, 15);
  pushRec(personalWsId, 'acc-p-hdfc', 'expense', 2480, pCat.transport, 5, 'Airport cab & Metro smartcard', 'Uber India', 'UPI / Mobile', ['lbl-p-essential'], 8, 40);
  pushRec(personalWsId, 'acc-p-axis', 'expense', 3120, pCat.food, 4, 'Weekend family dinner', 'Burma Burma', 'Credit Card', ['lbl-p-family'], 20, 45);
  pushRec(personalWsId, 'acc-p-cash', 'expense', 840, pCat.food, 3, 'Fresh fruits, milk & groceries', 'Local Mart', 'Cash', ['lbl-p-essential'], 8, 25);
  pushRec(personalWsId, 'acc-p-hdfc', 'expense', 1499, pCat.comm, 2, 'Fiber broadband monthly plan', 'ACT Fibernet', 'UPI / Mobile', ['lbl-p-recurring'], 14, 12);
  pushRec(personalWsId, 'acc-p-axis', 'expense', 3600, pCat.vehicle, 2, 'Full tank petrol refill', 'IndianOil', 'Credit Card', ['lbl-p-essential'], 17, 30);
  pushRec(personalWsId, 'acc-p-hdfc', 'expense', 25000, pCat.investments, 1, 'Nifty 50 Index SIP', 'Zerodha Coin', 'Bank Transfer', ['lbl-p-recurring'], 9, 30);
  pushRec(personalWsId, 'acc-p-cash', 'expense', 590, pCat.food, 1, 'Specialty coffee & bakery', 'Blue Tokai', 'UPI / Mobile', [], 16, 10);
  pushRec(personalWsId, 'acc-p-hdfc', 'expense', 1890, pCat.food, 0, 'Weekly vegetables & pantry', 'Blinkit', 'UPI / Mobile', ['lbl-p-essential'], 11, 5);
  pushRec(personalWsId, 'acc-p-hdfc', 'income', 14500, pCat.income, 3, 'Design advisory payout', 'Freelance Client', 'Bank Transfer', [], 15, 22);

  // Linked transfer between ICICI Salary -> HDFC Savings (excluded from income/expense)
  const trGroup = generateUuidV7();
  records.push(
    {
      id: generateUuidV7(),
      workspaceId: personalWsId,
      accountId: 'acc-p-icici',
      type: 'transfer',
      amountMinor: 5000000,
      currency: 'INR',
      fxRateAtEntry: 1,
      categoryId: pCat.financial,
      occurredAt: makeDateIso(7, 12, 0),
      timezone: tz,
      note: 'Transfer to HDFC Savings',
      payer: 'Self Transfer',
      paymentType: 'Bank Transfer',
      paymentStatus: 'Reconciled',
      labelIds: [],
      transferGroupId: trGroup,
      transferDirection: 'out',
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    },
    {
      id: generateUuidV7(),
      workspaceId: personalWsId,
      accountId: 'acc-p-hdfc',
      type: 'transfer',
      amountMinor: 5000000,
      currency: 'INR',
      fxRateAtEntry: 1,
      categoryId: pCat.financial,
      occurredAt: makeDateIso(7, 12, 0),
      timezone: tz,
      note: 'Transfer from ICICI Salary',
      payer: 'Self Transfer',
      paymentType: 'Bank Transfer',
      paymentStatus: 'Reconciled',
      labelIds: [],
      transferGroupId: trGroup,
      transferDirection: 'in',
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    },
  );

  // Historical 12-month Personal records (for 12M Cash Flow, Balance Trend & Year-Ago comparisons)
  for (let m = 1; m <= 13; m++) {
    const baseDay = m * 30;
    pushRec(personalWsId, 'acc-p-icici', 'income', 158000 + (m % 3) * 4000, pCat.income, baseDay + 2, `Monthly Salary — M-${m}`, 'Employer Payroll', 'Bank Transfer', ['lbl-p-recurring'], 9, 10);
    pushRec(personalWsId, 'acc-p-hdfc', 'expense', 32000, pCat.housing, baseDay + 1, 'Apartment Rent', 'Landlord UPI', 'Bank Transfer', ['lbl-p-essential', 'lbl-p-recurring'], 10, 0);
    pushRec(personalWsId, 'acc-p-hdfc', 'expense', 11200 + (m % 4) * 1450, pCat.food, baseDay + 6, 'Monthly groceries & dining', 'Swiggy & Local Mart', 'UPI / Mobile', ['lbl-p-essential'], 19, 0);
    pushRec(personalWsId, 'acc-p-axis', 'expense', 7800 + (m % 5) * 2900, pCat.shopping, baseDay + 10, 'Home & apparel shopping', 'Amazon India', 'Credit Card', ['lbl-p-family'], 15, 30);
    pushRec(personalWsId, 'acc-p-hdfc', 'expense', 4200 + (m % 3) * 1100, pCat.transport, baseDay + 14, 'Commute & travel', 'Uber / Metro', 'UPI / Mobile', [], 9, 45);
    pushRec(personalWsId, 'acc-p-axis', 'expense', 6500 + (m % 4) * 1800, pCat.life, baseDay + 18, 'Movies, fitness & health', 'Cult.fit & PVR', 'Credit Card', [], 18, 20);
    pushRec(personalWsId, 'acc-p-hdfc', 'expense', 25000, pCat.investments, baseDay + 4, 'Monthly SIP Investment', 'Zerodha Coin', 'Bank Transfer', ['lbl-p-recurring'], 10, 15);
    pushRec(personalWsId, 'acc-p-hdfc', 'expense', 1499, pCat.comm, baseDay + 12, 'Broadband & Mobile bill', 'ACT / Airtel', 'UPI / Mobile', ['lbl-p-recurring'], 13, 0);
  }

  // Business workspace transactions
  pushRec(businessWsId, 'acc-b-kotak', 'income', 345000, bCat.income, 8, 'Retainer Invoice #INV-209', 'Apex SaaS Pvt Ltd', 'Bank Transfer', ['lbl-b-client'], 11, 0);
  pushRec(businessWsId, 'acc-b-kotak', 'income', 180000, bCat.income, 2, 'Product Audit Milestone', 'Verve Systems', 'Bank Transfer', ['lbl-b-client'], 14, 30);
  pushRec(businessWsId, 'acc-b-amex', 'expense', 28400, bCat.comm, 6, 'Cloud hosting & CI servers', 'Google Cloud', 'Credit Card', ['lbl-b-tax'], 12, 10);
  pushRec(businessWsId, 'acc-b-kotak', 'expense', 45000, bCat.housing, 9, 'Co-working studio lease', 'WeWork Bengaluru', 'Bank Transfer', ['lbl-b-tax'], 10, 0);
  pushRec(businessWsId, 'acc-b-amex', 'expense', 18600, bCat.transport, 4, 'Client travel flights', 'IndiGo Airlines', 'Credit Card', ['lbl-b-client'], 16, 40);
  pushRec(businessWsId, 'acc-b-cash', 'expense', 4200, bCat.food, 1, 'Team working lunch', 'Third Wave Coffee', 'Cash', [], 13, 20);
  for (let m = 1; m <= 6; m++) {
    const baseDay = m * 30;
    pushRec(businessWsId, 'acc-b-kotak', 'income', 385000 + (m % 2) * 55000, bCat.income, baseDay + 5, `Client Retainers M-${m}`, 'Enterprise Clients', 'Bank Transfer', ['lbl-b-client']);
    pushRec(businessWsId, 'acc-b-kotak', 'expense', 45000, bCat.housing, baseDay + 2, 'Co-working lease', 'WeWork', 'Bank Transfer', ['lbl-b-tax']);
    pushRec(businessWsId, 'acc-b-amex', 'expense', 31000 + m * 1200, bCat.comm, baseDay + 8, 'Cloud & SaaS tools', 'GCP / Linear / Figma', 'Credit Card', ['lbl-b-tax']);
    pushRec(businessWsId, 'acc-b-kotak', 'expense', 65000, bCat.financial, baseDay + 15, 'Contractor & GST filing', 'CA Advisory', 'Bank Transfer', ['lbl-b-tax']);
  }

  const budgets: BudgetEntity[] = [
    { id: 'bud-p-food', workspaceId: personalWsId, categoryId: pCat.food, period: 'monthly', limitMinor: 1500000, rollover: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'bud-p-shopping', workspaceId: personalWsId, categoryId: pCat.shopping, period: 'monthly', limitMinor: 1000000, rollover: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'bud-p-life', workspaceId: personalWsId, categoryId: pCat.life, period: 'monthly', limitMinor: 900000, rollover: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'bud-p-transport', workspaceId: personalWsId, categoryId: pCat.transport, period: 'monthly', limitMinor: 600000, rollover: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'bud-p-housing', workspaceId: personalWsId, categoryId: pCat.housing, period: 'monthly', limitMinor: 3500000, rollover: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'bud-b-comm', workspaceId: businessWsId, categoryId: bCat.comm, period: 'monthly', limitMinor: 4000000, rollover: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'bud-b-housing', workspaceId: businessWsId, categoryId: bCat.housing, period: 'monthly', limitMinor: 5000000, rollover: false, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  const plannedPayments: PlannedPaymentEntity[] = [
    { id: 'plan-p-1', workspaceId: personalWsId, title: 'Electricity & Maintenance', type: 'expense', amountMinor: 485000, currency: 'INR', accountId: 'acc-p-hdfc', categoryId: pCat.housing, frequency: 'monthly', nextDueDate: makeFutureDateKey(4), createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'plan-p-2', workspaceId: personalWsId, title: 'Airtel Postpaid Family', type: 'expense', amountMinor: 119900, currency: 'INR', accountId: 'acc-p-axis', categoryId: pCat.comm, frequency: 'monthly', nextDueDate: makeFutureDateKey(7), createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'plan-p-3', workspaceId: personalWsId, title: 'Term Insurance Premium', type: 'expense', amountMinor: 1450000, currency: 'INR', accountId: 'acc-p-hdfc', categoryId: pCat.financial, frequency: 'quarterly', nextDueDate: makeFutureDateKey(14), createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'plan-b-1', workspaceId: businessWsId, title: 'Google Workspace Business', type: 'expense', amountMinor: 680000, currency: 'INR', accountId: 'acc-b-amex', categoryId: bCat.comm, frequency: 'monthly', nextDueDate: makeFutureDateKey(5), createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  const templates: TemplateEntity[] = [
    { id: 'tpl-p-coffee', workspaceId: personalWsId, name: 'Morning Coffee', type: 'expense', amountMinor: 32000, currency: 'INR', categoryId: pCat.food, accountId: 'acc-p-cash', labelIds: [], payer: 'Blue Tokai', note: 'Flat white & croissant', paymentType: 'UPI / Mobile', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'tpl-p-commute', workspaceId: personalWsId, name: 'Office Cab', type: 'expense', amountMinor: 45000, currency: 'INR', categoryId: pCat.transport, accountId: 'acc-p-hdfc', labelIds: ['lbl-p-essential'], payer: 'Uber India', note: 'Office commute', paymentType: 'UPI / Mobile', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'tpl-p-rent', workspaceId: personalWsId, name: 'Monthly Rent', type: 'expense', amountMinor: 3200000, currency: 'INR', categoryId: pCat.housing, accountId: 'acc-p-hdfc', labelIds: ['lbl-p-essential', 'lbl-p-recurring'], payer: 'Landlord', note: 'Apartment monthly rent', paymentType: 'Bank Transfer', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  const autoRules: AutoRuleEntity[] = [
    { id: 'rule-p-1', workspaceId: personalWsId, name: 'Food Delivery & Groceries', keywords: ['swiggy', 'zomato', 'blinkit', 'zepto', 'coffee', 'milk', 'chicken'], recordType: 'expense', categoryId: pCat.food, labelIds: ['lbl-p-essential'], priority: 1, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'rule-p-2', workspaceId: personalWsId, name: 'Ride Hailing & Transit', keywords: ['uber', 'ola', 'rapido', 'metro', 'flight', 'indigo'], recordType: 'expense', categoryId: pCat.transport, labelIds: [], priority: 2, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'rule-p-3', workspaceId: personalWsId, name: 'E-Commerce Shopping', keywords: ['amazon', 'flipkart', 'myntra', 'ikea'], recordType: 'expense', categoryId: pCat.shopping, labelIds: [], priority: 3, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: 'rule-b-1', workspaceId: businessWsId, name: 'Cloud & Dev Infrastructure', keywords: ['gcp', 'google cloud', 'aws', 'vercel', 'github'], recordType: 'expense', categoryId: bCat.comm, labelIds: ['lbl-b-tax'], priority: 1, createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  const defaultPrefs: UserPreferences = {
    id: 'prefs',
    activeWorkspaceId: personalWsId,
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
      localDb.syncMeta,
      localDb.mutationQueue,
    ],
    async () => {
      if (forceReset) {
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
        ]);
      }
      await localDb.workspaces.bulkPut(workspaces);
      await localDb.accounts.bulkPut(accounts);
      await localDb.categories.bulkPut(categories);
      await localDb.labels.bulkPut(labels);
      await localDb.records.bulkPut(records);
      await localDb.templates.bulkPut(templates);
      await localDb.autoRules.bulkPut(autoRules);
      await localDb.budgets.bulkPut(budgets);
      await localDb.plannedPayments.bulkPut(plannedPayments);
      const existingPrefs = await localDb.preferences.get('prefs');
      if (!existingPrefs || forceReset) {
        await localDb.preferences.put(defaultPrefs);
      }
      await localDb.syncMeta.put({
        id: 'meta',
        ownerUid: null,
        lastCursor: '',
        lastSyncedAt: null,
        fxRatesToInr: { ...DEFAULT_FX_TO_INR },
        fxUpdatedAt: nowIso,
        seeded: true,
      });
    },
  );
}

/**
 * Initialize a completely clean ledger for a newly signed-in user:
 * - Clears all sandbox demo data and demo accounts
 * - Creates fresh Personal & Business workspaces with unique UUIDv7 IDs
 * - Creates the 11 default categories per workspace so they can add accounts & records right away
 * - Zero accounts, zero records, zero budgets, zero planned payments
 */
export async function bootstrapCleanUserLedger(ownerUid: string): Promise<string> {
  const nowIso = new Date().toISOString();
  const personalWsId = generateUuidV7();
  const businessWsId = generateUuidV7();

  const workspaces: WorkspaceEntity[] = [
    { id: personalWsId, name: 'Personal', baseCurrency: 'INR', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
    { id: businessWsId, name: 'Business', baseCurrency: 'INR', createdAt: nowIso, updatedAt: nowIso, deletedAt: null, version: 1 },
  ];

  const categories: CategoryEntity[] = [];
  for (const spec of DEFAULT_CATEGORY_SPECS) {
    categories.push(
      {
        id: generateUuidV7(),
        workspaceId: personalWsId,
        name: spec.name,
        color: spec.color,
        icon: spec.icon,
        isDefault: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        version: 1,
      },
      {
        id: generateUuidV7(),
        workspaceId: businessWsId,
        name: spec.name,
        color: spec.color,
        icon: spec.icon,
        isDefault: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        version: 1,
      },
    );
  }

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
      localDb.syncMeta,
      localDb.mutationQueue,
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
      ]);

      await localDb.workspaces.bulkPut(workspaces);
      await localDb.categories.bulkPut(categories);

      await localDb.mutationQueue.bulkPut([
        ...workspaces.map((ws) => ({
          id: generateUuidV7(),
          entityType: 'workspaces' as const,
          entityId: ws.id,
          operation: 'upsert' as const,
          payload: ws as unknown as Record<string, unknown>,
          baseVersion: 0,
          createdAt: nowIso,
          status: 'pending' as const,
        })),
        ...categories.map((cat) => ({
          id: generateUuidV7(),
          entityType: 'categories' as const,
          entityId: cat.id,
          operation: 'upsert' as const,
          payload: cat as unknown as Record<string, unknown>,
          baseVersion: 0,
          createdAt: nowIso,
          status: 'pending' as const,
        })),
      ]);

      const existingPrefs = await localDb.preferences.get('prefs');
      if (existingPrefs) {
        await localDb.preferences.put({
          ...existingPrefs,
          activeWorkspaceId: personalWsId,
        });
      }

      await localDb.syncMeta.put({
        id: 'meta',
        ownerUid,
        lastCursor: '',
        lastSyncedAt: null,
        fxRatesToInr: { ...DEFAULT_FX_TO_INR },
        fxUpdatedAt: nowIso,
        seeded: true,
      });
    },
  );

  return personalWsId;
}
