import Fastify, { type FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  broadcastDraft: {
    count: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret' } }));

import { broadcastDraftRoutes } from '../apps/api/src/routes/broadcastDrafts';

const BASE = '/api/v1/moderation/broadcast/drafts';
const DRAFT_ID = '5b1d2c3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e';
const SAVED = {
  id: DRAFT_ID,
  title: 'Exam week',
  message: 'Good luck on [date].',
  audience: 'all',
  updatedBy: 'owner',
  createdAt: new Date('2026-12-05T10:00:00Z'),
  updatedAt: new Date('2026-12-05T11:00:00Z'),
};

let app: FastifyInstance;

function signedInAs(role: 'moderator' | 'admin' | 'super_admin') {
  prismaMock.admin.findUnique.mockResolvedValue({ id: 'admin-1', username: 'owner', role, isActive: true });
  return { authorization: `Bearer ${app.jwt.sign({ sub: 'admin-1' })}` };
}

beforeEach(async () => {
  for (const group of Object.values(prismaMock)) {
    if (typeof group === 'function') group.mockReset();
    else for (const fn of Object.values(group)) fn.mockReset();
  }
  prismaMock.$transaction.mockImplementation(async (work: (tx: typeof prismaMock) => Promise<unknown>) => work(prismaMock));
  app = Fastify();
  await app.register(jwt, { secret: 'test-secret' });
  await app.register(broadcastDraftRoutes, { prefix: BASE });
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

describe('broadcast drafts', () => {
  it('lists drafts newest first, for admins', async () => {
    const headers = signedInAs('admin');
    prismaMock.broadcastDraft.findMany.mockResolvedValue([SAVED]);

    const res = await app.inject({ method: 'GET', url: BASE, headers });

    expect(res.statusCode).toBe(200);
    expect(prismaMock.broadcastDraft.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { updatedAt: 'desc' }, take: 50 }),
    );
    expect(res.json().items[0]).toMatchObject({ id: DRAFT_ID, title: 'Exam week', audience: 'all', updatedBy: 'owner' });
  });

  it('creates a draft, trimmed, and audit-logs it', async () => {
    const headers = signedInAs('super_admin');
    prismaMock.broadcastDraft.count.mockResolvedValue(3);
    prismaMock.broadcastDraft.create.mockResolvedValue(SAVED);

    const res = await app.inject({
      method: 'POST',
      url: BASE,
      headers,
      payload: { title: '  Exam week ', message: 'Good luck on [date].\n', audience: 'all' },
    });

    expect(res.statusCode).toBe(201);
    expect(prismaMock.broadcastDraft.create).toHaveBeenCalledWith({
      data: { title: 'Exam week', message: 'Good luck on [date].', audience: 'all', updatedBy: 'owner' },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'create_broadcast_draft', entity: 'broadcast_draft', entityId: DRAFT_ID },
    });
    expect(res.json()).toMatchObject({ id: DRAFT_ID });
  });

  it('keeps a draft that has only a title', async () => {
    const headers = signedInAs('admin');
    prismaMock.broadcastDraft.count.mockResolvedValue(0);
    prismaMock.broadcastDraft.create.mockResolvedValue({ ...SAVED, message: '' });

    const res = await app.inject({ method: 'POST', url: BASE, headers, payload: { title: 'Idea', message: '', audience: 'en' } });

    expect(res.statusCode).toBe(201);
  });

  it('refuses a 51st draft', async () => {
    const headers = signedInAs('admin');
    prismaMock.broadcastDraft.count.mockResolvedValue(50);

    const res = await app.inject({ method: 'POST', url: BASE, headers, payload: { title: 'One more', message: 'x', audience: 'all' } });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('drafts_full');
    expect(prismaMock.broadcastDraft.create).not.toHaveBeenCalled();
  });

  it.each([
    ['empty title and message', { title: ' ', message: '', audience: 'all' }],
    ['a title over 100 characters', { title: 'x'.repeat(101), message: 'm', audience: 'all' }],
    ['a message over 3900 characters', { title: 't', message: 'x'.repeat(3901), audience: 'all' }],
    ['an unknown audience', { title: 't', message: 'm', audience: 'fr' }],
    ['a non-string title', { title: 5, message: 'm', audience: 'all' }],
  ])('rejects %s with 400', async (_label, payload) => {
    const headers = signedInAs('admin');

    const res = await app.inject({ method: 'POST', url: BASE, headers, payload });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('validation_error');
    expect(prismaMock.broadcastDraft.create).not.toHaveBeenCalled();
  });

  it('updates a draft and records who edited it', async () => {
    const headers = signedInAs('admin');
    prismaMock.broadcastDraft.findUnique.mockResolvedValue({ id: DRAFT_ID });
    prismaMock.broadcastDraft.update.mockResolvedValue({ ...SAVED, title: 'Exam week (final)' });

    const res = await app.inject({
      method: 'PUT',
      url: `${BASE}/${DRAFT_ID}`,
      headers,
      payload: { title: 'Exam week (final)', message: 'Good luck.', audience: 'am' },
    });

    expect(res.statusCode).toBe(200);
    expect(prismaMock.broadcastDraft.update).toHaveBeenCalledWith({
      where: { id: DRAFT_ID },
      data: { title: 'Exam week (final)', message: 'Good luck.', audience: 'am', updatedBy: 'owner' },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'update_broadcast_draft', entity: 'broadcast_draft', entityId: DRAFT_ID },
    });
  });

  it('deletes a draft and audit-logs it', async () => {
    const headers = signedInAs('admin');
    prismaMock.broadcastDraft.findUnique.mockResolvedValue({ id: DRAFT_ID });
    prismaMock.broadcastDraft.delete.mockResolvedValue(SAVED);

    const res = await app.inject({ method: 'DELETE', url: `${BASE}/${DRAFT_ID}`, headers });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, id: DRAFT_ID });
    expect(prismaMock.broadcastDraft.delete).toHaveBeenCalledWith({ where: { id: DRAFT_ID } });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'delete_broadcast_draft', entity: 'broadcast_draft', entityId: DRAFT_ID },
    });
  });

  it.each(['PUT', 'DELETE'] as const)('answers 404 for an unknown draft (%s)', async (method) => {
    const headers = signedInAs('admin');
    prismaMock.broadcastDraft.findUnique.mockResolvedValue(null);

    const res = await app.inject({
      method,
      url: `${BASE}/${DRAFT_ID}`,
      headers,
      ...(method === 'PUT' ? { payload: { title: 't', message: 'm', audience: 'all' } } : {}),
    });

    expect(res.statusCode).toBe(404);
    expect(prismaMock.broadcastDraft.update).not.toHaveBeenCalled();
    expect(prismaMock.broadcastDraft.delete).not.toHaveBeenCalled();
  });

  it('keeps drafts away from moderators', async () => {
    const headers = signedInAs('moderator');

    const list = await app.inject({ method: 'GET', url: BASE, headers });
    const create = await app.inject({ method: 'POST', url: BASE, headers, payload: { title: 't', message: 'm', audience: 'all' } });

    expect(list.statusCode).toBe(403);
    expect(create.statusCode).toBe(403);
    expect(prismaMock.broadcastDraft.findMany).not.toHaveBeenCalled();
    expect(prismaMock.broadcastDraft.create).not.toHaveBeenCalled();
  });
});
