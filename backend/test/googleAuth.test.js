import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';

// In-memory stand-in for Prisma's user/battle tables.
const db = vi.hoisted(() => ({ users: [], battles: [], nextId: 1 }));
const google = vi.hoisted(() => ({ verify: null }));

vi.mock('../src/config/db.js', () => {
  const pick = (u, select) => (u && select ? Object.fromEntries(Object.keys(select).map((k) => [k, u[k]])) : u);
  const find = (where) => db.users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v));
  const prisma = {
    user: {
      findUnique: vi.fn(async ({ where, select }) => pick(find(where) ?? null, select)),
      create: vi.fn(async ({ data, select }) => {
        const u = { id: db.nextId++, createdAt: new Date(), ...data };
        db.users.push(u);
        return pick(u, select);
      }),
      update: vi.fn(async ({ where, data, select }) => pick(Object.assign(find(where), data), select)),
      delete: vi.fn(async ({ where }) => { db.users = db.users.filter((u) => u.id !== where.id); }),
    },
    battle: {
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = db.battles.filter((b) => b.userId === where.userId);
        rows.forEach((b) => Object.assign(b, data));
        return { count: rows.length };
      }),
    },
    $transaction: vi.fn(async (ops) => Promise.all(ops)),
  };
  return { prisma, pool: {} };
});

vi.mock('../src/services/googleAuth.service.js', () => ({
  verifyGoogleIdToken: vi.fn((token) => google.verify(token)),
}));

const { googleLogin, login } = await import('../src/controllers/auth.controller.js');
const { env } = await import('../src/config/env.js');

function fakeRes() {
  return {
    statusCode: 200, body: null, cookies: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    cookie(k, v) { this.cookies[k] = v; return this; },
  };
}

/**
 * Runs an asyncHandler-wrapped controller. asyncHandler does not return its promise, so this
 * resolves when the controller either responds (res.json) or fails (next(err)).
 */
function run(handler, { body = {}, headers = {} } = {}) {
  const req = { body, header: (k) => headers[k.toLowerCase()] };
  const res = fakeRes();
  return new Promise((resolve) => {
    const json = res.json.bind(res);
    res.json = (b) => { json(b); resolve({ res, err: null }); return res; };
    handler(req, res, (err) => resolve({ res, err }));
  });
}

const profile = { googleId: 'g-123', email: 'ada@example.com', name: 'Ada Lovelace' };

beforeEach(() => {
  db.users = [];
  db.battles = [];
  db.nextId = 1;
  google.verify = async () => profile;
});

describe('POST /auth/google', () => {
  it('rejects a missing credential', async () => {
    const { err } = await run(googleLogin, { body: {} });
    expect(err.statusCode).toBe(400);
  });

  it('passes through a verification failure', async () => {
    google.verify = async () => { throw Object.assign(new Error('bad token'), { statusCode: 401 }); };
    const { err } = await run(googleLogin, { body: { credential: 'x' } });
    expect(err.statusCode).toBe(401);
    expect(db.users).toHaveLength(0);
  });

  it('creates a password-less account and issues a session', async () => {
    const { res, err } = await run(googleLogin, { body: { credential: 'tok' } });
    expect(err).toBeNull();
    expect(res.statusCode).toBe(201);
    expect(res.body.data.created).toBe(true);
    expect(res.body.data.user).toMatchObject({ name: 'Ada Lovelace', email: 'ada@example.com' });
    expect(res.body.data.user.googleId).toBeUndefined();
    expect(db.users[0]).toMatchObject({ googleId: 'g-123', password: null });

    const decoded = jwt.verify(res.body.data.token, env.JWT_SECRET);
    expect(decoded.id).toBe(db.users[0].id);
    expect(res.cookies.accessToken).toBe(res.body.data.token);
  });

  it('signs in the same account on a second Google login', async () => {
    await run(googleLogin, { body: { credential: 'tok' } });
    const { res } = await run(googleLogin, { body: { credential: 'tok' } });
    expect(res.statusCode).toBe(200);
    expect(res.body.data.created).toBe(false);
    expect(db.users).toHaveLength(1);
  });

  it('links an existing password account with the same email', async () => {
    db.users.push({ id: 7, name: 'Ada', email: 'ada@example.com', password: 'hash', googleId: null });
    const { res } = await run(googleLogin, { body: { credential: 'tok' } });
    expect(res.body.data.user.id).toBe(7);
    expect(db.users).toHaveLength(1);
    expect(db.users[0]).toMatchObject({ googleId: 'g-123', password: 'hash' });
  });

  it('refuses an email already linked to a different Google account', async () => {
    db.users.push({ id: 7, name: 'Ada', email: 'ada@example.com', password: null, googleId: 'g-other' });
    const { err } = await run(googleLogin, { body: { credential: 'tok' } });
    expect(err.statusCode).toBe(409);
  });

  it("moves the guest session's battles to the account and deletes the guest", async () => {
    db.users.push({ id: 50, name: 'Arena Guest', email: 'guest_abc@arena.local', password: 'hash', googleId: null });
    db.nextId = 51;
    db.battles.push({ id: 1, userId: 50 }, { id: 2, userId: 50 }, { id: 3, userId: 99 });
    const guestToken = jwt.sign({ id: 50, email: 'guest_abc@arena.local' }, env.JWT_SECRET);

    const { res } = await run(googleLogin, {
      body: { credential: 'tok' },
      headers: { authorization: `Bearer ${guestToken}` },
    });
    const newId = res.body.data.user.id;
    expect(res.body.data.adoptedBattles).toBe(2);
    expect(db.battles.map((b) => b.userId)).toEqual([newId, newId, 99]);
    expect(db.users.find((u) => u.id === 50)).toBeUndefined();
  });

  it('never adopts battles from a non-guest token', async () => {
    db.users.push({ id: 60, name: 'Bob', email: 'bob@example.com', password: 'hash', googleId: null });
    db.nextId = 61;
    db.battles.push({ id: 1, userId: 60 });
    const bobToken = jwt.sign({ id: 60, email: 'bob@example.com' }, env.JWT_SECRET);

    const { res } = await run(googleLogin, {
      body: { credential: 'tok' },
      headers: { authorization: `Bearer ${bobToken}` },
    });
    expect(res.body.data.adoptedBattles).toBe(0);
    expect(db.battles[0].userId).toBe(60);
    expect(db.users.find((u) => u.id === 60)).toBeDefined();
  });
});

describe('POST /auth/login for Google-only accounts', () => {
  it('tells the person to use Google instead of comparing against a null password', async () => {
    db.users.push({ id: 1, name: 'Ada', email: 'ada@example.com', password: null, googleId: 'g-123' });
    const { err } = await run(login, { body: { email: 'ada@example.com', password: 'Whatever1!' } });
    expect(err.statusCode).toBe(401);
    expect(err.message).toMatch(/Google/);
  });
});
