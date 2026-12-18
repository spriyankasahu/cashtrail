// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';

const mockUpsertEntityLocal = vi.fn().mockResolvedValue(undefined);
const mockBulkInsertRecordsLocal = vi.fn().mockResolvedValue([]);
const mockUseApp = vi.fn();

vi.mock('../../local/db.ts', () => ({
  upsertEntityLocal: (...args: unknown[]) => mockUpsertEntityLocal(...args),
  bulkInsertRecordsLocal: (...args: unknown[]) => mockBulkInsertRecordsLocal(...args),
}));

vi.mock('../AppContext.tsx', () => ({
  useApp: () => mockUseApp(),
}));

import {
  AccountTypeIcon,
  CashTrailLogo,
  CategoryGlyph,
  CategoryIconCircle,
} from '../CategoryIcon.tsx';
import { AddAccountModal } from '../AddAccountModal.tsx';
import { AccountsView } from '../AccountsView.tsx';
import { ImportsView } from '../ImportsView.tsx';
import { DEFAULT_FX_TO_INR } from '../../shared/money.ts';
import type {
  AccountEntity,
  AutoRuleEntity,
  CategoryEntity,
  LabelEntity,
  RecordEntity,
  WorkspaceEntity,
} from '../../shared/types.ts';

const WORKSPACE: WorkspaceEntity = {
  id: 'ws-personal',
  name: 'Personal',
  baseCurrency: 'INR',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  version: 1,
};

const BASE_ACCOUNTS: AccountEntity[] = [
  {
    id: 'acc-cash',
    workspaceId: 'ws-personal',
    name: 'Cash Wallet',
    type: 'cash',
    currency: 'INR',
    openingBalanceMinor: 50000,
    color: '#059669',
    institution: '',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
  {
    id: 'acc-bank',
    workspaceId: 'ws-personal',
    name: 'HDFC Savings',
    type: 'bank',
    currency: 'INR',
    openingBalanceMinor: 200000,
    color: '#1D4ED8',
    institution: 'HDFC Bank',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
  {
    id: 'acc-credit',
    workspaceId: 'ws-personal',
    name: 'Visa Signature',
    type: 'credit',
    currency: 'INR',
    openingBalanceMinor: -10000,
    color: '#1E293B',
    institution: 'ICICI',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
  {
    id: 'acc-archived',
    workspaceId: 'ws-personal',
    name: 'Old Salary Account',
    type: 'bank',
    currency: 'INR',
    openingBalanceMinor: 99900,
    color: '#7C3AED',
    institution: 'Axis',
    archived: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
];

const BASE_CATEGORIES: CategoryEntity[] = [
  {
    id: 'cat-food',
    workspaceId: 'ws-personal',
    name: 'Food & Drinks',
    icon: 'utensils',
    color: '#F43F5E',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
  {
    id: 'cat-transport',
    workspaceId: 'ws-personal',
    name: 'Transportation',
    icon: 'bus',
    color: '#6366F1',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
  {
    id: 'cat-others',
    workspaceId: 'ws-personal',
    name: 'Others',
    icon: 'circle-ellipsis',
    color: '#64748B',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
];

const BASE_LABELS: LabelEntity[] = [
  {
    id: 'lbl-work',
    workspaceId: 'ws-personal',
    name: 'Work',
    color: '#0D9488',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
];

const BASE_RULES: AutoRuleEntity[] = [
  {
    id: 'rule-uber',
    workspaceId: 'ws-personal',
    name: 'Uber Transport',
    keywords: ['uber'],
    recordType: 'expense',
    categoryId: 'cat-transport',
    labelIds: ['lbl-work'],
    priority: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
];

const BASE_RECORDS: RecordEntity[] = [
  {
    id: 'rec-existing',
    workspaceId: 'ws-personal',
    accountId: 'acc-bank',
    type: 'expense',
    amountMinor: 45000,
    currency: 'INR',
    fxRateAtEntry: 1,
    categoryId: 'cat-food',
    occurredAt: '2026-05-10T12:00:00.000Z',
    timezone: 'UTC',
    note: 'Swiggy lunch bowl',
    payer: 'Swiggy',
    paymentType: 'UPI / Mobile',
    paymentStatus: 'Cleared',
    labelIds: ['lbl-work'],
    transferGroupId: null,
    transferDirection: null,
    createdAt: '2026-05-10T12:00:00.000Z',
    updatedAt: '2026-05-10T12:00:00.000Z',
    deletedAt: null,
    version: 1,
  },
];

function makeAppState(overrides: Record<string, unknown> = {}) {
  return {
    activeWorkspace: WORKSPACE,
    accounts: BASE_ACCOUNTS,
    categories: BASE_CATEGORIES,
    labels: BASE_LABELS,
    records: BASE_RECORDS,
    autoRules: BASE_RULES,
    prefs: { displayCurrency: 'INR' as const },
    fxRatesToInr: DEFAULT_FX_TO_INR,
    accountModalOpen: true,
    editingAccount: null,
    openAddAccount: vi.fn(),
    openEditAccount: vi.fn(),
    closeAccountModal: vi.fn(),
    setSelectedAccountIds: vi.fn(),
    setActiveTab: vi.fn(),
    showToast: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  mockUpsertEntityLocal.mockClear();
  mockBulkInsertRecordsLocal.mockClear();
  mockUseApp.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CategoryIcon components', () => {
  it('renders CashTrailLogo, AccountTypeIcon, CategoryIconCircle, and all CategoryGlyph variants', () => {
    const icons = [
      'utensils',
      'shopping-bag',
      'home',
      'bus',
      'car',
      'sparkles',
      'monitor',
      'landmark',
      'trending-up',
      'coins',
      'circle-ellipsis',
      'unknown-fallback',
    ];

    const { container } = render(
      <div>
        <CashTrailLogo size={48} />
        <CashTrailLogo />
        <AccountTypeIcon type="cash" />
        <AccountTypeIcon type="credit" />
        <AccountTypeIcon type="bank" />
        <CategoryIconCircle icon="utensils" color="#10B981" size="sm" />
        <CategoryIconCircle icon="home" color="#0EA5E9" size="md" />
        <CategoryIconCircle icon="coins" color="#F59E0B" size="lg" />
        {icons.map((ic) => (
          <CategoryGlyph key={ic} icon={ic} />
        ))}
      </div>,
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBe(2 + 3 + 3 + icons.length);
    expect(svgs[0]).toHaveAttribute('width', '48');
    expect(svgs[1]).toHaveAttribute('width', '34');
  });
});

describe('AddAccountModal', () => {
  it('returns null when closed', () => {
    mockUseApp.mockReturnValue(makeAppState({ accountModalOpen: false }));
    const { container } = render(<AddAccountModal />);
    expect(container.firstChild).toBeNull();
  });

  it('creates a new account, updates fields/color, and closes modal', async () => {
    const user = userEvent.setup();
    const state = makeAppState({ accountModalOpen: true, editingAccount: null });
    mockUseApp.mockReturnValue(state);

    render(<AddAccountModal />);
    expect(screen.getByRole('heading', { name: 'Add Account' })).toBeInTheDocument();

    // Whitespace-only name should not submit
    const nameInput = screen.getByLabelText(/Account Name/i);
    await user.type(nameInput, '   ');
    fireEvent.submit(nameInput.closest('form')!);
    expect(mockUpsertEntityLocal).not.toHaveBeenCalled();

    await user.clear(nameInput);
    await user.type(nameInput, 'Travel Card');
    await user.selectOptions(screen.getByLabelText(/^Type$/i), 'credit');
    await user.selectOptions(screen.getByLabelText(/^Currency$/i), 'USD');
    const openingInput = screen.getByLabelText(/Opening Balance/i);
    await user.clear(openingInput);
    await user.type(openingInput, '125.50');
    await user.type(screen.getByLabelText(/Institution/i), 'Chase');
    await user.click(screen.getByRole('button', { name: 'Select color #059669' }));

    await user.click(screen.getByRole('button', { name: 'Create Account' }));

    await waitFor(() => expect(mockUpsertEntityLocal).toHaveBeenCalledTimes(1));
    const [table, saved] = mockUpsertEntityLocal.mock.calls[0];
    expect(table).toBe('accounts');
    expect(saved).toMatchObject({
      workspaceId: 'ws-personal',
      name: 'Travel Card',
      type: 'credit',
      currency: 'USD',
      openingBalanceMinor: 12550,
      institution: 'Chase',
      color: '#059669',
      archived: false,
    });
    expect(state.showToast).toHaveBeenCalledWith('Account "Travel Card" created.', 'success');
    expect(state.closeAccountModal).toHaveBeenCalled();
  });

  it('populates fields when editing an account, toggles archive, and closes on backdrop click', async () => {
    const user = userEvent.setup();
    const state = makeAppState({ accountModalOpen: true, editingAccount: BASE_ACCOUNTS[1] });
    mockUseApp.mockReturnValue(state);

    render(<AddAccountModal />);
    expect(screen.getByRole('heading', { name: 'Edit Account' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Account Name/i)).toHaveValue('HDFC Savings');
    expect(screen.getByLabelText(/Opening Balance/i)).toHaveValue(2000);

    const archiveCheckbox = screen.getByRole('checkbox');
    await user.click(archiveCheckbox);
    await user.click(screen.getByRole('button', { name: 'Save Account' }));

    await waitFor(() => expect(mockUpsertEntityLocal).toHaveBeenCalledTimes(1));
    const [, saved] = mockUpsertEntityLocal.mock.calls[0];
    expect(saved.id).toBe('acc-bank');
    expect(saved.archived).toBe(true);
    expect(state.showToast).toHaveBeenCalledWith('Account updated.', 'success');

    // Clicking backdrop closes modal
    fireEvent.click(screen.getByRole('dialog'));
    expect(state.closeAccountModal).toHaveBeenCalledTimes(2);
  });
});

describe('AccountsView', () => {
  it('renders totals, toggles archived accounts, edits, archives/restores, and navigates to records', async () => {
    const user = userEvent.setup();
    const state = makeAppState();
    mockUseApp.mockReturnValue(state);

    render(<AccountsView />);

    // Archived account hidden initially
    expect(screen.getByText('Cash Wallet')).toBeInTheDocument();
    expect(screen.getByText('HDFC Savings')).toBeInTheDocument();
    expect(screen.getByText('Visa Signature')).toBeInTheDocument();
    expect(screen.queryByText('Old Salary Account')).not.toBeInTheDocument();

    // Toggle Show Archived switch
    const toggle = screen.getByRole('switch');
    await user.click(toggle);
    expect(screen.getByText(/Old Salary Account/)).toBeInTheDocument();

    // Edit account
    await user.click(screen.getByRole('button', { name: 'Edit HDFC Savings' }));
    expect(state.openEditAccount).toHaveBeenCalledWith(BASE_ACCOUNTS[1]);

    // Archive active account
    await user.click(screen.getByRole('button', { name: 'Archive Cash Wallet' }));
    await waitFor(() => expect(mockUpsertEntityLocal).toHaveBeenCalledWith('accounts', expect.objectContaining({ id: 'acc-cash', archived: true })));
    expect(state.showToast).toHaveBeenCalledWith(expect.stringContaining('Archived "Cash Wallet"'), 'info');

    // Restore archived account
    await user.click(screen.getByRole('button', { name: 'Restore Old Salary Account' }));
    await waitFor(() => expect(mockUpsertEntityLocal).toHaveBeenCalledWith('accounts', expect.objectContaining({ id: 'acc-archived', archived: false })));
    expect(state.showToast).toHaveBeenCalledWith(expect.stringContaining('Restored "Old Salary Account"'), 'info');

    // Navigate to account records
    await user.click(screen.getByRole('button', { name: 'View records for HDFC Savings' }));
    expect(state.setSelectedAccountIds).toHaveBeenCalledWith(['acc-bank']);
    expect(state.setActiveTab).toHaveBeenCalledWith('records');
  });

  it('renders empty state when no accounts exist', async () => {
    const user = userEvent.setup();
    const state = makeAppState({ accounts: [] });
    mockUseApp.mockReturnValue(state);

    render(<AccountsView />);
    expect(screen.getByText('No accounts match this view.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ Create Account' }));
    expect(state.openAddAccount).toHaveBeenCalledTimes(1);
  });
});

describe('ImportsView', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  it('validates file type and size caps, previews CSV with duplicates/errors, and commits import with AutoRules', async () => {
    const user = userEvent.setup();
    const state = makeAppState();
    mockUseApp.mockReturnValue(state);

    const { container } = render(<ImportsView />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    // 1. Invalid file extension / MIME type
    const badFile = new File(['hello'], 'receipt.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(state.showToast).toHaveBeenCalledWith('Please select a valid .csv file.', 'error');

    // 2. Oversized CSV file (> 2 MB)
    const hugeFile = new File(['a'], 'huge.csv', { type: 'text/csv' });
    Object.defineProperty(hugeFile, 'size', { value: 3 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [hugeFile] } });
    expect(state.showToast).toHaveBeenCalledWith('File exceeds the 2 MB CSV import limit.', 'error');

    // 3. Valid CSV with 1 duplicate, 1 auto-rule expense, 1 income, and 1 invalid row
    const csvBody = [
      'Date,Type,Amount,Currency,Category,Payer,Note,Payment Type',
      '2026-05-10,expense,-450.00,INR,Food & Drinks,Swiggy,Swiggy lunch bowl,UPI / Mobile',
      '2026-05-11,expense,-850.00,INR,UnknownCat,Uber India,Uber airport ride,Credit Card',
      '2026-05-12,income,15000.00,INR,Others,ClientCo,Invoice #10,Bank Transfer',
      'invalid-date,expense,0,INR,Others,Bad,Zero amount,Cash',
    ].join('\n');
    const validFile = new File([csvBody], 'may-statement.csv', { type: 'text/csv' });
    // jsdom File.prototype.text fallback if missing
    Object.defineProperty(validFile, 'text', { value: async () => csvBody });

    await user.selectOptions(screen.getByLabelText(/Target Account/i), 'acc-bank');
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    await waitFor(() => expect(screen.getByText('Preview: may-statement.csv')).toBeInTheDocument());
    expect(screen.getByText(/2 ready to import · 1 duplicates skipped · 1 invalid rows/)).toBeInTheDocument();
    expect(screen.getByText(/Skipped rows \(1\)/)).toBeInTheDocument();

    // Commit import
    await user.click(screen.getByRole('button', { name: /Import 2 Records/i }));

    await waitFor(() => expect(mockBulkInsertRecordsLocal).toHaveBeenCalledTimes(1));
    const insertedBatch = mockBulkInsertRecordsLocal.mock.calls[0][0] as RecordEntity[];
    expect(insertedBatch).toHaveLength(2);
    const [firstRecord, secondRecord] = insertedBatch;

    // AutoRule matched "uber" -> Transportation + Work label
    expect(firstRecord).toMatchObject({
      accountId: 'acc-bank',
      categoryId: 'cat-transport',
      labelIds: ['lbl-work'],
      amountMinor: 85000,
      type: 'expense',
    });
    expect(secondRecord).toMatchObject({
      accountId: 'acc-bank',
      categoryId: 'cat-others',
      amountMinor: 1500000,
      type: 'income',
    });
    expect(state.showToast).toHaveBeenCalledWith(
      'Imported 2 records (1 duplicates skipped).',
      'success',
    );
  });

  it('downloads sample CSV, exports all records CSV, cancels preview, and warns when no account exists', async () => {
    const user = userEvent.setup();
    const state = makeAppState({ accounts: [] });
    mockUseApp.mockReturnValue(state);

    const { container } = render(<ImportsView />);

    await user.click(screen.getByRole('button', { name: /Download Sample CSV/i }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Export All Records CSV/i }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
    expect(state.showToast).toHaveBeenCalledWith('Exported full formula-safe CSV backup.', 'success');

    // Upload CSV when there are no active accounts
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const csv = 'Date,Type,Amount,Currency,Category,Payer,Note\n2026-05-15,expense,200,INR,Food & Drinks,Cafe,Coffee';
    const file = new File([csv], 'coffee.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: async () => csv });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText('Preview: coffee.csv')).toBeInTheDocument());

    // Clicking import without any account warns user
    await user.click(screen.getByRole('button', { name: /Import 1 Records/i }));
    expect(state.showToast).toHaveBeenCalledWith('Create an account before importing records.', 'warning');

    // Cancel clears preview back to upload prompt
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Import CSV transactions')).toBeInTheDocument();
  });
});
