import compression from 'compression';
import express, { type Express, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { db as defaultDb } from '../db/index.ts';
import {
  accounts,
  auditLog,
  autoRules,
  budgets,
  categories,
  idempotencyKeys,
  labels,
  plannedPayments,
  records,
  templates,
  users,
  workspaces,
} from '../db/schema.ts';
import { requireAuth as defaultRequireAuth, type AuthRequest } from '../middleware/auth.ts';
import { syncPushBodySchema } from '../shared/schemas.ts';
import { DEFAULT_FX_TO_INR } from '../shared/money.ts';

const VALID_CURRENCIES = new Set(['INR', 'USD', 'EUR']);
const VALID_ACCOUNT_TYPES = new Set(['cash', 'bank', 'credit']);
const VALID_RECORD_TYPES = new Set(['expense', 'income', 'transfer']);
const VALID_RULE_TYPES = new Set(['all', 'expense', 'income', 'transfer']);
const VALID_PAYMENT_TYPES = new Set([
  'Cash',
  'Debit Card',
  'Credit Card',
  'Bank Transfer',
  'UPI / Mobile',
  'Voucher',
]);
const VALID_PAYMENT_STATUSES = new Set(['Cleared', 'Reconciled', 'Uncleared']);
const VALID_FREQUENCIES = new Set(['monthly', 'quarterly', 'yearly', 'one-time']);
const VALID_TRANSFER_DIRS = new Set(['out', 'in']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function safeEnum<T extends string>(raw: unknown, allowed: Set<string>, fallback: T): T {
  const s = typeof raw === 'string' ? raw : '';
  return allowed.has(s) ? (s as T) : fallback;
}

export function safeInt(raw: unknown, fallback = 0, allowNegative = true): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const truncated = Math.trunc(n);
  const clamped = Math.max(-9_000_000_000_000, Math.min(9_000_000_000_000, truncated));
  return allowNegative ? clamped : Math.abs(clamped);
}

export function safePositiveFloat(raw: unknown, fallback = 1): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) return fallback;
  return n;
}

export function safeIsoString(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || raw.length > 64) return fallback;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? fallback : d.toISOString();
}

export function safeDateKey(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return fallback;
}

export function safeColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw) ? raw : fallback;
}

export function safeStringArray(raw: unknown, maxItems = 50, maxLen = 128): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .slice(0, maxItems)
    .map((v) => v.slice(0, maxLen));
}

// Helper to map sync entityType -> Drizzle table
export const tableMap = {
  workspaces,
  accounts,
  categories,
  labels,
  records,
  templates,
  autoRules,
  budgets,
  plannedPayments,
} as const;

export type TableKey = keyof typeof tableMap;

export function buildDbRow(
  entityType: TableKey,
  userId: number,
  entityId: string,
  payload: Record<string, unknown>,
  nowIso: string,
  nextVersion: number,
  isDelete: boolean,
): Record<string, unknown> {
  const base = {
    id: entityId,
    userId,
    createdAt: safeIsoString(payload['createdAt'], nowIso),
    updatedAt: nowIso,
    deletedAt: isDelete
      ? nowIso
      : payload['deletedAt'] != null
        ? safeIsoString(payload['deletedAt'], nowIso)
        : null,
    version: nextVersion,
  };

  switch (entityType) {
    case 'workspaces':
      return {
        ...base,
        name: String(payload['name'] ?? 'Personal').trim().slice(0, 80) || 'Personal',
        baseCurrency: safeEnum(payload['baseCurrency'], VALID_CURRENCIES, 'INR'),
      };
    case 'accounts':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        name: String(payload['name'] ?? 'Account').trim().slice(0, 100) || 'Account',
        type: safeEnum(payload['type'], VALID_ACCOUNT_TYPES, 'bank'),
        currency: safeEnum(payload['currency'], VALID_CURRENCIES, 'INR'),
        openingBalanceMinor: safeInt(payload['openingBalanceMinor'], 0, true),
        color: safeColor(payload['color'], '#2563EB'),
        institution: String(payload['institution'] ?? '').slice(0, 100),
        archived: Boolean(payload['archived']),
      };
    case 'categories':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        name: String(payload['name'] ?? 'Category').trim().slice(0, 80) || 'Category',
        color: safeColor(payload['color'], '#64748B'),
        icon: String(payload['icon'] ?? 'tag').slice(0, 40),
        isDefault: Boolean(payload['isDefault']),
      };
    case 'labels':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        name: String(payload['name'] ?? 'Label').trim().slice(0, 60) || 'Label',
        color: safeColor(payload['color'], '#6366F1'),
      };
    case 'records':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        accountId: String(payload['accountId'] ?? '').slice(0, 128),
        type: safeEnum(payload['type'], VALID_RECORD_TYPES, 'expense'),
        amountMinor: safeInt(payload['amountMinor'], 0, false),
        currency: safeEnum(payload['currency'], VALID_CURRENCIES, 'INR'),
        fxRateAtEntry: safePositiveFloat(payload['fxRateAtEntry'], 1),
        categoryId: String(payload['categoryId'] ?? '').slice(0, 128),
        occurredAt: safeIsoString(payload['occurredAt'], nowIso),
        timezone: String(payload['timezone'] ?? 'Asia/Kolkata').slice(0, 64),
        note: String(payload['note'] ?? '').slice(0, 500),
        payer: String(payload['payer'] ?? '').slice(0, 160),
        paymentType: safeEnum(payload['paymentType'], VALID_PAYMENT_TYPES, 'UPI / Mobile'),
        paymentStatus: safeEnum(payload['paymentStatus'], VALID_PAYMENT_STATUSES, 'Cleared'),
        labelIdsJson: JSON.stringify(safeStringArray(payload['labelIds'])),
        transferGroupId:
          typeof payload['transferGroupId'] === 'string'
            ? payload['transferGroupId'].slice(0, 128)
            : null,
        transferDirection:
          typeof payload['transferDirection'] === 'string' &&
          VALID_TRANSFER_DIRS.has(payload['transferDirection'])
            ? payload['transferDirection']
            : null,
        plannedPaymentId:
          typeof payload['plannedPaymentId'] === 'string'
            ? payload['plannedPaymentId'].slice(0, 128)
            : null,
        plannedDueDate:
          typeof payload['plannedDueDate'] === 'string'
            ? safeDateKey(payload['plannedDueDate'], nowIso.slice(0, 10))
            : null,
      };
    case 'templates':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        name: String(payload['name'] ?? 'Template').trim().slice(0, 100) || 'Template',
        type: safeEnum(payload['type'], VALID_RECORD_TYPES, 'expense'),
        amountMinor: safeInt(payload['amountMinor'], 0, false),
        currency: safeEnum(payload['currency'], VALID_CURRENCIES, 'INR'),
        categoryId: String(payload['categoryId'] ?? '').slice(0, 128),
        accountId: String(payload['accountId'] ?? '').slice(0, 128),
        labelIdsJson: JSON.stringify(safeStringArray(payload['labelIds'])),
        payer: String(payload['payer'] ?? '').slice(0, 160),
        note: String(payload['note'] ?? '').slice(0, 500),
        paymentType: safeEnum(payload['paymentType'], VALID_PAYMENT_TYPES, 'UPI / Mobile'),
      };
    case 'autoRules':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        name: String(payload['name'] ?? 'Rule').trim().slice(0, 100) || 'Rule',
        keywordsJson: JSON.stringify(safeStringArray(payload['keywords'], 50, 80)),
        recordType: safeEnum(payload['recordType'], VALID_RULE_TYPES, 'all'),
        categoryId: String(payload['categoryId'] ?? '').slice(0, 128),
        labelIdsJson: JSON.stringify(safeStringArray(payload['labelIds'])),
        priority: Math.max(0, Math.min(10_000, safeInt(payload['priority'], 10, false))),
      };
    case 'budgets':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        categoryId: String(payload['categoryId'] ?? '').slice(0, 128),
        period: 'monthly',
        limitMinor: safeInt(payload['limitMinor'], 0, false),
        rollover: Boolean(payload['rollover']),
      };
    case 'plannedPayments':
      return {
        ...base,
        workspaceId: String(payload['workspaceId'] ?? '').slice(0, 128),
        title: String(payload['title'] ?? 'Planned payment').trim().slice(0, 120) || 'Planned payment',
        type: safeEnum(payload['type'], VALID_RECORD_TYPES, 'expense'),
        amountMinor: safeInt(payload['amountMinor'], 0, false),
        currency: safeEnum(payload['currency'], VALID_CURRENCIES, 'INR'),
        accountId: String(payload['accountId'] ?? '').slice(0, 128),
        categoryId: String(payload['categoryId'] ?? '').slice(0, 128),
        frequency: safeEnum(payload['frequency'], VALID_FREQUENCIES, 'monthly'),
        nextDueDate: safeDateKey(payload['nextDueDate'], nowIso.slice(0, 10)),
      };
  }
}

export function createRateLimiter(maxRequests: number, windowMs: number): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const MAX_TRACKED_KEYS = 10_000;

  const pruneExpired = (now: number) => {
    for (const [k, v] of hits.entries()) {
      if (v.resetAt <= now) hits.delete(k);
    }
  };

  // Periodic background sweep so non-returning IPs/UIDs do not accumulate in memory.
  const sweepTimer = setInterval(() => {
    if (hits.size > 0) pruneExpired(Date.now());
  }, Math.max(60_000, windowMs * 2));
  sweepTimer.unref?.();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (hits.size > 1_000) {
      pruneExpired(now);
      // Hard cap under extreme unique-IP burst to prevent unbounded memory growth
      while (hits.size >= MAX_TRACKED_KEYS) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey === undefined) break;
        hits.delete(oldestKey);
      }
    }

    const authReq = req as AuthRequest;
    const key = authReq.user?.uid ? `uid:${authReq.user.uid}` : `ip:${req.ip || 'unknown'}`;
    const entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    entry.count += 1;
    if (entry.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please slow down and try again.' });
      return;
    }

    next();
  };
}

function stripUserId<T extends { userId?: unknown }>(row: T): Omit<T, 'userId'> {
  const { userId: _omit, ...rest } = row;
  return rest;
}

export interface ApiAppOptions {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db?: any;
  authMiddleware?: RequestHandler;
  generalRateLimit?: number;
  writeRateLimit?: number;
}

export function createApiApp(options: ApiAppOptions = {}): Express {
  const db = options.db ?? defaultDb;
  const requireAuth = options.authMiddleware ?? defaultRequireAuth;

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const generalApiLimiter = createRateLimiter(options.generalRateLimit ?? 120, 60_000);
  const writeApiLimiter = createRateLimiter(options.writeRateLimit ?? 30, 60_000);
  app.use('/api/v1', generalApiLimiter);

  type CachedUser = { id: number; uid: string; email: string; displayName: string };
  const USER_CACHE_TTL_MS = 60_000;
  const userCache = new Map<string, { user: CachedUser; expiresAt: number }>();

  async function getOrCreateUser(
    uid: string,
    email: string,
    displayName: string,
    options?: { bypassCache?: boolean },
  ): Promise<CachedUser> {
    const now = Date.now();
    if (!options?.bypassCache) {
      const cached = userCache.get(uid);
      if (
        cached &&
        cached.expiresAt > now &&
        cached.user.email === email &&
        cached.user.displayName === displayName
      ) {
        return cached.user;
      }
    }

    try {
      const result = await db
        .insert(users)
        .values({ uid, email, displayName })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, displayName },
        })
        .returning();
      const user = result[0] as CachedUser;
      if (user) {
        userCache.set(uid, { user, expiresAt: now + USER_CACHE_TTL_MS });
      }
      return user;
    } catch (error) {
      console.error('Database user upsert failed:', error);
      throw new Error('Database request failed. Please try again.', { cause: error });
    }
  }

  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true, serverTime: new Date().toISOString() });
  });

  app.get('/api/v1/fx-rates', (_req, res) => {
    res.json({
      base: 'INR',
      ratesToInr: DEFAULT_FX_TO_INR,
      updatedAt: new Date().toISOString(),
    });
  });

  app.get('/api/v1/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        typeof req.user!.name === 'string' ? req.user!.name : '',
        { bypassCache: true },
      );
      res.json({ user: { uid: user.uid, email: user.email, displayName: user.displayName } });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load profile';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/v1/sync/push', requireAuth, writeApiLimiter, async (req: AuthRequest, res) => {
    try {
      const parsed = syncPushBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid sync payload' });
        return;
      }

      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        typeof req.user!.name === 'string' ? req.user!.name : '',
      );

      const mutations = parsed.data.mutations;
      if (mutations.length === 0) {
        res.json({ results: [], serverTime: new Date().toISOString() });
        return;
      }

      type PushResult = {
        id: string;
        status: 'applied' | 'deduplicated' | 'conflict_delete_wins' | 'rejected';
        version?: number;
        error?: string;
      };
      type ExistingRow = { id: string; userId: number; deletedAt: string | null; version: number };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const runBatch = async (tx: any): Promise<PushResult[]> => {
        // 1. Batch-fetch existing idempotency keys in a single query
        const allIdemKeys = Array.from(new Set(mutations.map((m) => `${user.id}:${m.id}`)));
        const existingIdemRows = (await tx
          .select({ key: idempotencyKeys.key })
          .from(idempotencyKeys)
          .where(and(eq(idempotencyKeys.userId, user.id), inArray(idempotencyKeys.key, allIdemKeys)))) as Array<{
          key: string;
        }>;
        const seenIdemKeys = new Set(existingIdemRows.map((r) => r.key));

        // 2. Batch-fetch existing entities grouped by table (at most 9 queries per 100-item chunk)
        const idsByTable = new Map<TableKey, Set<string>>();
        const plannedPaymentIdsToCheck = new Set<string>();
        for (const mut of mutations) {
          if (seenIdemKeys.has(`${user.id}:${mut.id}`)) continue;
          let set = idsByTable.get(mut.entityType);
          if (!set) {
            set = new Set<string>();
            idsByTable.set(mut.entityType, set);
          }
          set.add(mut.entityId);

          if (
            mut.entityType === 'records' &&
            mut.operation === 'upsert' &&
            typeof mut.payload['plannedPaymentId'] === 'string' &&
            typeof mut.payload['plannedDueDate'] === 'string'
          ) {
            plannedPaymentIdsToCheck.add(mut.payload['plannedPaymentId']);
          }
        }

        const existingByTable = new Map<TableKey, Map<string, ExistingRow>>();
        for (const [entityType, idSet] of idsByTable.entries()) {
          const tbl = tableMap[entityType];
          const rows = (await tx
            .select({
              id: tbl.id,
              userId: tbl.userId,
              deletedAt: tbl.deletedAt,
              version: tbl.version,
            })
            .from(tbl)
            .where(inArray(tbl.id, Array.from(idSet)))) as ExistingRow[];
          existingByTable.set(entityType, new Map(rows.map((r) => [r.id, r])));
        }

        // 3. Batch-fetch existing planned-payment records if needed (at most 1 query)
        const existingPlannedPairs = new Set<string>();
        if (plannedPaymentIdsToCheck.size > 0) {
          const plannedRows = (await tx
            .select({
              plannedPaymentId: records.plannedPaymentId,
              plannedDueDate: records.plannedDueDate,
            })
            .from(records)
            .where(
              and(
                eq(records.userId, user.id),
                inArray(records.plannedPaymentId, Array.from(plannedPaymentIdsToCheck)),
              ),
            )) as Array<{ plannedPaymentId: string | null; plannedDueDate: string | null }>;
          for (const row of plannedRows) {
            if (row.plannedPaymentId && row.plannedDueDate) {
              existingPlannedPairs.add(`${row.plannedPaymentId}|${row.plannedDueDate}`);
            }
          }
        }

        const results: PushResult[] = [];
        const idemRowsToInsert: Array<{ key: string; userId: number; responseJson: string }> = [];
        const auditRowsToInsert: Array<{
          userId: number;
          action: string;
          entityType: string;
          entityId: string;
        }> = [];

        for (const mut of mutations) {
          const idemKey = `${user.id}:${mut.id}`;
          if (seenIdemKeys.has(idemKey)) {
            results.push({ id: mut.id, status: 'deduplicated' });
            continue;
          }

          const tbl = tableMap[mut.entityType];
          const tableCache = existingByTable.get(mut.entityType) ?? new Map<string, ExistingRow>();
          const existing = tableCache.get(mut.entityId);

          if (existing && existing.userId !== user.id) {
            results.push({ id: mut.id, status: 'rejected', error: 'Forbidden entity access' });
            continue;
          }

          if (existing && existing.deletedAt && mut.operation === 'upsert') {
            results.push({
              id: mut.id,
              status: 'conflict_delete_wins',
              error: 'Record was deleted on another device',
            });
            continue;
          }

          const plannedId =
            typeof mut.payload['plannedPaymentId'] === 'string' ? mut.payload['plannedPaymentId'] : null;
          const plannedDue =
            typeof mut.payload['plannedDueDate'] === 'string' ? mut.payload['plannedDueDate'] : null;

          if (mut.entityType === 'records' && mut.operation === 'upsert' && plannedId && plannedDue && !existing) {
            const pairKey = `${plannedId}|${plannedDue}`;
            if (existingPlannedPairs.has(pairKey)) {
              results.push({ id: mut.id, status: 'deduplicated' });
              seenIdemKeys.add(idemKey);
              idemRowsToInsert.push({
                key: idemKey,
                userId: user.id,
                responseJson: JSON.stringify({ status: 'deduplicated' }),
              });
              continue;
            }
            existingPlannedPairs.add(pairKey);
          }

          const nowIso = new Date().toISOString();
          const nextVersion = existing ? existing.version + 1 : 1;
          const rowData = buildDbRow(
            mut.entityType,
            user.id,
            mut.entityId,
            mut.payload,
            nowIso,
            nextVersion,
            mut.operation === 'delete',
          );

          if (existing) {
            await tx
              .update(tbl)
              .set(rowData as never)
              .where(and(eq(tbl.id, mut.entityId), eq(tbl.userId, user.id)));
          } else {
            await tx.insert(tbl).values(rowData as never);
          }

          tableCache.set(mut.entityId, {
            id: mut.entityId,
            userId: user.id,
            deletedAt: (rowData['deletedAt'] as string | null) ?? null,
            version: nextVersion,
          });
          seenIdemKeys.add(idemKey);

          idemRowsToInsert.push({
            key: idemKey,
            userId: user.id,
            responseJson: JSON.stringify({ status: 'applied', version: nextVersion }),
          });
          auditRowsToInsert.push({
            userId: user.id,
            action: mut.operation,
            entityType: mut.entityType,
            entityId: mut.entityId,
          });

          results.push({ id: mut.id, status: 'applied', version: nextVersion });
        }

        // 4. Bulk-insert idempotency keys & audit log entries in 2 queries total
        if (idemRowsToInsert.length > 0) {
          await tx.insert(idempotencyKeys).values(idemRowsToInsert).onConflictDoNothing();
        }
        if (auditRowsToInsert.length > 0) {
          await tx.insert(auditLog).values(auditRowsToInsert);
        }

        return results;
      };

      const results =
        typeof db.transaction === 'function' ? await db.transaction(runBatch) : await runBatch(db);

      res.json({
        results,
        serverTime: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Sync push error:', error);
      res.status(500).json({ error: 'Sync push failed. Changes remain safely queued offline.' });
    }
  });

  app.get('/api/v1/sync/pull', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rawCursor = typeof req.query['cursor'] === 'string' ? req.query['cursor'].trim() : '';
      let cursor = '';
      if (rawCursor) {
        const parsedCursor = new Date(rawCursor);
        if (Number.isNaN(parsedCursor.getTime()) || rawCursor.length > 64) {
          res.status(400).json({ error: 'Invalid sync cursor parameter' });
          return;
        }
        cursor = parsedCursor.toISOString();
      }

      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        typeof req.user!.name === 'string' ? req.user!.name : '',
      );

      const filterFor = <T extends { userId: unknown; updatedAt: unknown }>(tbl: T) =>
        cursor
          ? and(eq(tbl.userId as never, user.id), gt(tbl.updatedAt as never, cursor))
          : eq(tbl.userId as never, user.id);

      const [
        wsRows,
        accRows,
        catRows,
        lblRows,
        recRows,
        tplRows,
        ruleRows,
        budRows,
        planRows,
      ] = await Promise.all([
        db.select().from(workspaces).where(filterFor(workspaces)),
        db.select().from(accounts).where(filterFor(accounts)),
        db.select().from(categories).where(filterFor(categories)),
        db.select().from(labels).where(filterFor(labels)),
        db.select().from(records).where(filterFor(records)),
        db.select().from(templates).where(filterFor(templates)),
        db.select().from(autoRules).where(filterFor(autoRules)),
        db.select().from(budgets).where(filterFor(budgets)),
        db.select().from(plannedPayments).where(filterFor(plannedPayments)),
      ]);

      const parseJsonArr = (raw: string): string[] => {
        try {
          const v = JSON.parse(raw);
          return Array.isArray(v) ? v.map(String) : [];
        } catch {
          return [];
        }
      };

      res.json({
        cursor: new Date().toISOString(),
        changes: {
          workspaces: wsRows.map(stripUserId),
          accounts: accRows.map(stripUserId),
          categories: catRows.map(stripUserId),
          labels: lblRows.map(stripUserId),
          records: recRows.map(({ userId: _u, labelIdsJson, ...rest }: Record<string, unknown>) => ({
            ...rest,
            labelIds: parseJsonArr(String(labelIdsJson ?? '[]')),
          })),
          templates: tplRows.map(({ userId: _u, labelIdsJson, ...rest }: Record<string, unknown>) => ({
            ...rest,
            labelIds: parseJsonArr(String(labelIdsJson ?? '[]')),
          })),
          autoRules: ruleRows.map(
            ({ userId: _u, keywordsJson, labelIdsJson, ...rest }: Record<string, unknown>) => ({
              ...rest,
              keywords: parseJsonArr(String(keywordsJson ?? '[]')),
              labelIds: parseJsonArr(String(labelIdsJson ?? '[]')),
            }),
          ),
          budgets: budRows.map(stripUserId),
          plannedPayments: planRows.map(stripUserId),
        },
      });
    } catch (error) {
      console.error('Sync pull error:', error);
      res.status(500).json({ error: 'Sync pull failed. Using local offline data.' });
    }
  });

  app.delete('/api/v1/account', requireAuth, writeApiLimiter, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      await db.delete(users).where(eq(users.uid, uid));
      userCache.delete(uid);
      res.json({ deleted: true });
    } catch (error) {
      console.error('Account deletion failed:', error);
      res.status(500).json({ error: 'Failed to delete cloud account data.' });
    }
  });

  return app;
}
