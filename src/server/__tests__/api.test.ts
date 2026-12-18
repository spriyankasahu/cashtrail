import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { RequestHandler } from 'express';
import {
  buildDbRow,
  createApiApp,
  safeColor,
  safeDateKey,
  safeEnum,
  safeInt,
  safeIsoString,
  safePositiveFloat,
  safeStringArray,
} from '../app.ts';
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
} from '../../db/schema.ts';
import type { AuthRequest } from '../../middleware/auth.ts';

/**
 * In-memory Drizzle-like mock DB for full Express route integration testing without external I/O.
 */
function createFakeDb() {
  const store = new Map<unknown, Array<Record<string, unknown>>>([
    [users, []],
    [workspaces, []],
    [accounts, []],
    [categories, []],
    [labels, []],
    [records, []],
    [templates, []],
    [autoRules, []],
    [budgets, []],
    [plannedPayments, []],
    [idempotencyKeys, []],
    [auditLog, []],
  ]);

  let nextUserId = 1;
  let throwOnNext: Error | null = null;

  const getTableRows = (tbl: unknown) => {
    if (!store.has(tbl)) store.set(tbl, []);
    return store.get(tbl)!;
  };

  // Very lightweight helper: evaluates Drizzle select calls deterministically via test hooks
  let selectOverrides: Array<Array<Record<string, unknown>>> = [];

  const db = {
    store,
    setThrowOnNext(err: Error | null) {
      throwOnNext = err;
    },
    queueSelectResults(batches: Array<Array<Record<string, unknown>>>) {
      selectOverrides = [...batches];
    },
    insert(tbl: unknown) {
      return {
        values(val: Record<string, unknown> | Array<Record<string, unknown>>) {
          const checkErr = () => {
            if (throwOnNext) {
              const e = throwOnNext;
              throwOnNext = null;
              throw e;
            }
          };

          const items = Array.isArray(val) ? val : [val];

          const execInsert = () => {
            checkErr();
            const rows = getTableRows(tbl);
            const inserted: Array<Record<string, unknown>> = [];
            for (const item of items) {
              if (tbl === users) {
                const existing = rows.find((r) => r['uid'] === item['uid']);
                if (existing) {
                  Object.assign(existing, { email: item['email'], displayName: item['displayName'] });
                  inserted.push(existing);
                  continue;
                }
                const created = { id: nextUserId++, ...item };
                rows.push(created);
                inserted.push(created);
                continue;
              }
              const copy = { ...item };
              rows.push(copy);
              inserted.push(copy);
            }
            return inserted;
          };

          return {
            onConflictDoUpdate() {
              return {
                returning: async () => execInsert(),
              };
            },
            onConflictDoNothing: async () => {
              checkErr();
              const rows = getTableRows(tbl);
              for (const item of items) {
                if (tbl === idempotencyKeys && rows.some((r) => r['key'] === item['key'])) {
                  continue;
                }
                rows.push({ ...item });
              }
            },
            then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
              try {
                resolve(execInsert());
              } catch (e) {
                if (reject) reject(e);
              }
            },
          };
        },
      };
    },
    select() {
      return {
        from(tbl: unknown) {
          const resolveRows = () => {
            if (throwOnNext) {
              const e = throwOnNext;
              throwOnNext = null;
              throw e;
            }
            if (selectOverrides.length > 0) {
              return selectOverrides.shift()!;
            }
            return [...getTableRows(tbl)];
          };
          return {
            where() {
              return {
                limit: async (n: number) => resolveRows().slice(0, n),
                then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
                  try {
                    resolve(resolveRows());
                  } catch (e) {
                    if (reject) reject(e);
                  }
                },
              };
            },
          };
        },
      };
    },
    update(tbl: unknown) {
      return {
        set(patch: Record<string, unknown>) {
          return {
            where: async () => {
              if (throwOnNext) {
                const e = throwOnNext;
                throwOnNext = null;
                throw e;
              }
              const rows = getTableRows(tbl);
              const idx = rows.findIndex((r) => r['id'] === patch['id']);
              if (idx >= 0) rows[idx] = { ...rows[idx], ...patch };
            },
          };
        },
      };
    },
    delete(tbl: unknown) {
      return {
        where: async () => {
          if (throwOnNext) {
            const e = throwOnNext;
            throwOnNext = null;
            throw e;
          }
          store.set(tbl, []);
        },
      };
    },
  };

  return db;
}

function makeFakeAuth(uid = 'uid-john', email = 'john.doe@example.com', name = 'John Doe'): RequestHandler {
  return (req, _res, next) => {
    (req as AuthRequest).user = { uid, email, name } as unknown as AuthRequest['user'];
    next();
  };
}

describe('Backend sanitization helpers', () => {
  it('sanitizes enums, finite integers, floats, ISO dates, colors, and string arrays', () => {
    expect(safeEnum('USD', new Set(['INR', 'USD']), 'INR')).toBe('USD');
    expect(safeEnum('BTC', new Set(['INR', 'USD']), 'INR')).toBe('INR');
    expect(safeEnum(123, new Set(['INR']), 'INR')).toBe('INR');

    expect(safeInt('NaN', 5)).toBe(5);
    expect(safeInt(Infinity, 0)).toBe(0);
    expect(safeInt(-500.9, 0, false)).toBe(500);
    expect(safeInt(-500.9, 0, true)).toBe(-500);
    expect(safeInt(99_000_000_000_000, 0, true)).toBe(9_000_000_000_000);

    expect(safePositiveFloat(84.5, 1)).toBe(84.5);
    expect(safePositiveFloat(-5, 1)).toBe(1);
    expect(safePositiveFloat('bad', 1)).toBe(1);

    expect(safeIsoString('2026-06-15T10:00:00Z', 'fallback')).toBe('2026-06-15T10:00:00.000Z');
    expect(safeIsoString('not-a-date', 'fallback')).toBe('fallback');
    expect(safeIsoString(42, 'fallback')).toBe('fallback');

    expect(safeDateKey('2026-06-15', '2026-01-01')).toBe('2026-06-15');
    expect(safeDateKey('bad', '2026-01-01')).toBe('2026-01-01');

    expect(safeColor('#059669', '#000000')).toBe('#059669');
    expect(safeColor('red;drop', '#000000')).toBe('#000000');

    expect(safeStringArray(['a', '', 123, 'b'])).toEqual(['a', 'b']);
    expect(safeStringArray('not-array')).toEqual([]);
  });

  it('builds sanitized DB rows for all 9 sync entity types', () => {
    const now = '2026-06-15T10:00:00.000Z';
    expect(buildDbRow('workspaces', 1, 'ws1', { name: '', baseCurrency: 'EUR' }, now, 1, false)['name']).toBe('Personal');
    expect(buildDbRow('accounts', 1, 'a1', { type: 'bad', color: 'bad', openingBalanceMinor: 'NaN' }, now, 1, false)['type']).toBe('bank');
    expect(buildDbRow('categories', 1, 'c1', { name: 'Food', color: '#EF4444' }, now, 1, false)['color']).toBe('#EF4444');
    expect(buildDbRow('labels', 1, 'l1', { name: 'Tax', color: '#10B981' }, now, 1, false)['name']).toBe('Tax');
    expect(
      buildDbRow(
        'records',
        1,
        'r1',
        {
          amountMinor: -4500,
          currency: 'BTC',
          transferGroupId: 'tg1',
          transferDirection: 'out',
          plannedPaymentId: 'pp1',
          plannedDueDate: '2026-06-01',
          deletedAt: now,
        },
        now,
        2,
        false,
      ),
    ).toMatchObject({ amountMinor: 4500, currency: 'INR', transferDirection: 'out', plannedDueDate: '2026-06-01' });
    expect(buildDbRow('templates', 1, 't1', { name: 'Rent', amountMinor: 1000 }, now, 1, false)['name']).toBe('Rent');
    expect(buildDbRow('autoRules', 1, 'ar1', { keywords: ['swiggy'], priority: 5 }, now, 1, false)['priority']).toBe(5);
    expect(buildDbRow('budgets', 1, 'b1', { limitMinor: 50000, rollover: true }, now, 1, false)['rollover']).toBe(true);
    expect(buildDbRow('plannedPayments', 1, 'p1', { frequency: 'quarterly', nextDueDate: '2026-07-01' }, now, 1, false)['frequency']).toBe('quarterly');
  });
});

describe('Express Backend API Integration (Supertest)', () => {
  it('serves /api/v1/health and /api/v1/fx-rates with security & no-store headers', async () => {
    const db = createFakeDb();
    const app = createApiApp({ db, authMiddleware: makeFakeAuth() });

    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['referrer-policy']).toBe('no-referrer');
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['x-powered-by']).toBeUndefined();

    const fx = await request(app).get('/api/v1/fx-rates');
    expect(fx.status).toBe(200);
    expect(fx.body.base).toBe('INR');
    expect(fx.body.ratesToInr.USD).toBeGreaterThan(0);
  });

  it('returns user profile on /api/v1/me and handles DB errors gracefully', async () => {
    const db = createFakeDb();
    const app = createApiApp({ db, authMiddleware: makeFakeAuth() });

    const me = await request(app).get('/api/v1/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toEqual({
      uid: 'uid-john',
      email: 'john.doe@example.com',
      displayName: 'John Doe',
    });

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.setThrowOnNext(new Error('pg down'));
    const fail = await request(app).get('/api/v1/me');
    expect(fail.status).toBe(500);
    errSpy.mockRestore();
  });

  it('handles sync push: validation 400, upsert, update, delete, deduplication, IDOR rejection, delete-wins conflict, and planned payment dedupe', async () => {
    const db = createFakeDb();
    const app = createApiApp({ db, authMiddleware: makeFakeAuth() });

    // 1. Invalid schema -> 400
    const bad = await request(app).post('/api/v1/sync/push').send({ mutations: 'nope' });
    expect(bad.status).toBe(400);

    // 2. Clean insert (no idem key, no existing entity)
    db.queueSelectResults([[], []]);
    const push1 = await request(app)
      .post('/api/v1/sync/push')
      .send({
        mutations: [
          {
            id: 'mut-00000001',
            entityType: 'accounts',
            entityId: 'acc-1001',
            operation: 'upsert',
            payload: { workspaceId: 'ws-1', name: 'HDFC', type: 'bank', currency: 'INR', openingBalanceMinor: 50000 },
            baseVersion: 0,
            createdAt: '2026-06-15T10:00:00.000Z',
          },
        ],
      });
    expect(push1.status).toBe(200);
    expect(push1.body.results[0]).toEqual({ id: 'mut-00000001', status: 'applied', version: 1 });

    // 3. Duplicate idempotency key -> deduplicated
    db.queueSelectResults([[{ key: '1:mut-00000001' }]]);
    const pushDup = await request(app)
      .post('/api/v1/sync/push')
      .send({
        mutations: [
          {
            id: 'mut-00000001',
            entityType: 'accounts',
            entityId: 'acc-1001',
            operation: 'upsert',
            payload: {},
            baseVersion: 0,
            createdAt: '2026-06-15T10:00:00.000Z',
          },
        ],
      });
    expect(pushDup.body.results[0]).toEqual({ id: 'mut-00000001', status: 'deduplicated' });

    // 4. IDOR protection: entity belongs to another userId -> rejected
    db.queueSelectResults([[], [{ id: 'acc-other', userId: 999, deletedAt: null, version: 1 }]]);
    const pushIdor = await request(app)
      .post('/api/v1/sync/push')
      .send({
        mutations: [
          {
            id: 'mut-00000002',
            entityType: 'accounts',
            entityId: 'acc-other',
            operation: 'upsert',
            payload: { name: 'Hacked' },
            baseVersion: 1,
            createdAt: '2026-06-15T10:00:00.000Z',
          },
        ],
      });
    expect(pushIdor.body.results[0].status).toBe('rejected');

    // 5. Conflict rule: delete wins over edit
    db.queueSelectResults([[], [{ id: 'rec-deleted', userId: 1, deletedAt: '2026-06-14T00:00:00.000Z', version: 2 }]]);
    const pushConflict = await request(app)
      .post('/api/v1/sync/push')
      .send({
        mutations: [
          {
            id: 'mut-00000003',
            entityType: 'records',
            entityId: 'rec-deleted',
            operation: 'upsert',
            payload: { amountMinor: 1000 },
            baseVersion: 1,
            createdAt: '2026-06-15T10:00:00.000Z',
          },
        ],
      });
    expect(pushConflict.body.results[0].status).toBe('conflict_delete_wins');

    // 6. Planned payment double-pay deduplication
    db.queueSelectResults([[], [], [{ plannedPaymentId: 'pp-1', plannedDueDate: '2026-06-01' }]]);
    const pushPlannedDup = await request(app)
      .post('/api/v1/sync/push')
      .send({
        mutations: [
          {
            id: 'mut-00000004',
            entityType: 'records',
            entityId: 'rec-new-pay',
            operation: 'upsert',
            payload: { amountMinor: 5000, plannedPaymentId: 'pp-1', plannedDueDate: '2026-06-01' },
            baseVersion: 0,
            createdAt: '2026-06-15T10:00:00.000Z',
          },
        ],
      });
    expect(pushPlannedDup.body.results[0].status).toBe('deduplicated');

    // 7. Update existing row (soft-delete operation)
    db.queueSelectResults([[], [{ id: 'acc-1001', userId: 1, deletedAt: null, version: 1 }]]);
    const pushDel = await request(app)
      .post('/api/v1/sync/push')
      .send({
        mutations: [
          {
            id: 'mut-00000005',
            entityType: 'accounts',
            entityId: 'acc-1001',
            operation: 'delete',
            payload: { name: 'HDFC' },
            baseVersion: 1,
            createdAt: '2026-06-15T10:00:00.000Z',
          },
        ],
      });
    expect(pushDel.body.results[0]).toEqual({ id: 'mut-00000005', status: 'applied', version: 2 });

    // 8. Push DB failure -> 500
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.setThrowOnNext(new Error('db failure'));
    const pushErr = await request(app)
      .post('/api/v1/sync/push')
      .send({
        mutations: [
          {
            id: 'mut-00000006',
            entityType: 'labels',
            entityId: 'lbl-1',
            operation: 'upsert',
            payload: { name: 'Err' },
            baseVersion: 0,
            createdAt: '2026-06-15T10:00:00.000Z',
          },
        ],
      });
    expect(pushErr.status).toBe(500);
    errSpy.mockRestore();
  });

  it('handles sync pull with valid/invalid cursors, strips internal userId, and parses JSON arrays safely', async () => {
    const db = createFakeDb();
    db.store.get(workspaces)!.push({ id: 'ws-1', userId: 1, name: 'Personal', baseCurrency: 'INR' });
    db.store.get(records)!.push({ id: 'rec-1', userId: 1, labelIdsJson: '["l1"]', amountMinor: 500 });
    db.store.get(templates)!.push({ id: 'tpl-1', userId: 1, labelIdsJson: 'bad-json', name: 'T' });
    db.store.get(autoRules)!.push({ id: 'ar-1', userId: 1, keywordsJson: '["swiggy"]', labelIdsJson: '[]' });

    const app = createApiApp({ db, authMiddleware: makeFakeAuth() });

    const badCursor = await request(app).get('/api/v1/sync/pull?cursor=not-a-timestamp');
    expect(badCursor.status).toBe(400);

    const pull = await request(app).get('/api/v1/sync/pull?cursor=2026-01-01T00:00:00.000Z');
    expect(pull.status).toBe(200);
    expect(pull.body.changes.workspaces[0].userId).toBeUndefined();
    expect(pull.body.changes.records[0].labelIds).toEqual(['l1']);
    expect(pull.body.changes.records[0].userId).toBeUndefined();
    expect(pull.body.changes.templates[0].labelIds).toEqual([]);
    expect(pull.body.changes.autoRules[0].keywords).toEqual(['swiggy']);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.setThrowOnNext(new Error('pull error'));
    const pullFail = await request(app).get('/api/v1/sync/pull');
    expect(pullFail.status).toBe(500);
    errSpy.mockRestore();
  });

  it('deletes account on DELETE /api/v1/account and enforces 429 rate limiting', async () => {
    const db = createFakeDb();
    const app = createApiApp({
      db,
      authMiddleware: makeFakeAuth(),
      generalRateLimit: 100,
      writeRateLimit: 2,
    });

    const d1 = await request(app).delete('/api/v1/account');
    expect(d1.status).toBe(200);
    expect(d1.body.deleted).toBe(true);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.setThrowOnNext(new Error('del err'));
    const d2 = await request(app).delete('/api/v1/account');
    expect(d2.status).toBe(500);
    errSpy.mockRestore();

    // 3rd mutating call exceeds writeRateLimit: 2 -> 429
    const d3 = await request(app).delete('/api/v1/account');
    expect(d3.status).toBe(429);
    expect(d3.headers['retry-after']).toBeDefined();
  });
});
