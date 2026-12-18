import { z } from 'zod';

export const currencyCodeSchema = z.enum(['INR', 'USD', 'EUR']);
export const accountTypeSchema = z.enum(['cash', 'bank', 'credit']);
export const recordTypeSchema = z.enum(['expense', 'income', 'transfer']);
export const paymentTypeSchema = z.enum([
  'Cash',
  'Debit Card',
  'Credit Card',
  'Bank Transfer',
  'UPI / Mobile',
  'Voucher',
]);
export const paymentStatusSchema = z.enum(['Cleared', 'Reconciled', 'Uncleared']);
export const frequencySchema = z.enum(['monthly', 'quarterly', 'yearly', 'one-time']);

export const syncEntityTypeSchema = z.enum([
  'workspaces',
  'accounts',
  'categories',
  'labels',
  'records',
  'templates',
  'autoRules',
  'budgets',
  'plannedPayments',
]);

export const syncMutationSchema = z.object({
  id: z.string().min(8).max(128),
  entityType: syncEntityTypeSchema,
  entityId: z.string().min(4).max(128),
  operation: z.enum(['upsert', 'delete']),
  payload: z.record(z.string(), z.unknown()),
  baseVersion: z.number().int().min(0),
  createdAt: z.string(),
});

export const syncPushBodySchema = z.object({
  mutations: z.array(syncMutationSchema).max(250),
});

export const recordInputSchema = z.object({
  type: recordTypeSchema,
  amountMinor: z.number().int().positive('Amount must be greater than zero'),
  currency: currencyCodeSchema,
  accountId: z.string().min(1, 'Account is required'),
  toAccountId: z.string().optional(),
  toAmountMinor: z.number().int().positive().optional(),
  categoryId: z.string().min(1, 'Category is required'),
  occurredAt: z.string().min(1),
  note: z.string().max(500).default(''),
  payer: z.string().max(160).default(''),
  paymentType: paymentTypeSchema.default('UPI / Mobile'),
  paymentStatus: paymentStatusSchema.default('Cleared'),
  labelIds: z.array(z.string()).default([]),
});
