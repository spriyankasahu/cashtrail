import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const workspaces = pgTable(
  'workspaces',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    baseCurrency: text('base_currency').notNull().default('INR'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_workspaces_user_updated').on(table.userId, table.updatedAt)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    currency: text('currency').notNull().default('INR'),
    openingBalanceMinor: bigint('opening_balance_minor', { mode: 'number' }).notNull().default(0),
    color: text('color').notNull().default('#2563EB'),
    institution: text('institution').notNull().default(''),
    archived: boolean('archived').notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_accounts_user_updated').on(table.userId, table.updatedAt)],
);

export const categories = pgTable(
  'categories',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull(),
    icon: text('icon').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_categories_user_updated').on(table.userId, table.updatedAt)],
);

export const labels = pgTable(
  'labels',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_labels_user_updated').on(table.userId, table.updatedAt)],
);

export const records = pgTable(
  'records',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    accountId: text('account_id').notNull(),
    type: text('type').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('INR'),
    fxRateAtEntry: doublePrecision('fx_rate_at_entry').notNull().default(1),
    categoryId: text('category_id').notNull(),
    occurredAt: text('occurred_at').notNull(),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    note: text('note').notNull().default(''),
    payer: text('payer').notNull().default(''),
    paymentType: text('payment_type').notNull().default('UPI / Mobile'),
    paymentStatus: text('payment_status').notNull().default('Cleared'),
    labelIdsJson: text('label_ids_json').notNull().default('[]'),
    transferGroupId: text('transfer_group_id'),
    transferDirection: text('transfer_direction'),
    plannedPaymentId: text('planned_payment_id'),
    plannedDueDate: text('planned_due_date'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('idx_records_user_updated').on(table.userId, table.updatedAt),
    index('idx_records_user_planned_due').on(table.userId, table.plannedPaymentId, table.plannedDueDate),
    index('idx_records_workspace_occurred').on(table.workspaceId, table.occurredAt),
    index('idx_records_account_occurred').on(table.accountId, table.occurredAt),
    index('idx_records_workspace_cat_occurred').on(table.workspaceId, table.categoryId, table.occurredAt),
  ],
);

export const templates = pgTable(
  'templates',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('INR'),
    categoryId: text('category_id').notNull(),
    accountId: text('account_id').notNull(),
    labelIdsJson: text('label_ids_json').notNull().default('[]'),
    payer: text('payer').notNull().default(''),
    note: text('note').notNull().default(''),
    paymentType: text('payment_type').notNull().default('UPI / Mobile'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_templates_user_updated').on(table.userId, table.updatedAt)],
);

export const autoRules = pgTable(
  'auto_rules',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    name: text('name').notNull(),
    keywordsJson: text('keywords_json').notNull().default('[]'),
    recordType: text('record_type').notNull().default('all'),
    categoryId: text('category_id').notNull(),
    labelIdsJson: text('label_ids_json').notNull().default('[]'),
    priority: integer('priority').notNull().default(10),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_auto_rules_user_updated').on(table.userId, table.updatedAt)],
);

export const budgets = pgTable(
  'budgets',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    categoryId: text('category_id').notNull(),
    period: text('period').notNull().default('monthly'),
    limitMinor: bigint('limit_minor', { mode: 'number' }).notNull(),
    rollover: boolean('rollover').notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_budgets_user_updated').on(table.userId, table.updatedAt)],
);

export const plannedPayments = pgTable(
  'planned_payments',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').notNull(),
    title: text('title').notNull(),
    type: text('type').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('INR'),
    accountId: text('account_id').notNull(),
    categoryId: text('category_id').notNull(),
    frequency: text('frequency').notNull().default('monthly'),
    nextDueDate: text('next_due_date').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (table) => [index('idx_planned_payments_user_updated').on(table.userId, table.updatedAt)],
);

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  responseJson: text('response_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
