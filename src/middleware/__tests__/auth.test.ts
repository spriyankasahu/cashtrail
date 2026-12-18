import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Response } from 'express';

const verifyIdTokenMock = vi.fn();

vi.mock('../../lib/firebase-admin.ts', () => ({
  adminAuth: {
    verifyIdToken: (...args: unknown[]) => verifyIdTokenMock(...args),
  },
}));

import { requireAuth, type AuthRequest } from '../auth.ts';

function makeRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

describe('requireAuth middleware', () => {
  beforeEach(() => {
    verifyIdTokenMock.mockReset();
  });

  it('returns 401 when Authorization header is missing or not Bearer', async () => {
    const req = { headers: {} } as AuthRequest;
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();

    const reqBasic = { headers: { authorization: 'Basic abc123' } } as AuthRequest;
    const resBasic = makeRes();
    await requireAuth(reqBasic, resBasic, next);
    expect(resBasic.statusCode).toBe(401);
  });

  it('returns 401 when Bearer token is empty', async () => {
    const req = { headers: { authorization: 'Bearer    ' } } as AuthRequest;
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized: Empty token' });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when Firebase token verification rejects', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    verifyIdTokenMock.mockRejectedValueOnce(new Error('Token expired'));
    const req = { headers: { authorization: 'Bearer expired-token' } } as AuthRequest;
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized: Invalid token' });
    expect(next).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('attaches decoded Firebase user and calls next() on valid token', async () => {
    const decoded = { uid: 'u-123', email: 'john.doe@example.com', name: 'John Doe' };
    verifyIdTokenMock.mockResolvedValueOnce(decoded);
    const req = { headers: { authorization: 'Bearer valid-jwt-token' } } as AuthRequest;
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth(req, res, next);
    expect(verifyIdTokenMock).toHaveBeenCalledWith('valid-jwt-token');
    expect(req.user).toEqual(decoded);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
