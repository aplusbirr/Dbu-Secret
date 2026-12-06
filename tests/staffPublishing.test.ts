import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    auditLog: { create: vi.fn() },
  };
  return {
    tx,
    $queryRaw: vi.fn(),
    $transaction: vi.fn(async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    readAutoPublish: vi.fn(),
  };
});
const auth = vi.hoisted(() => ({
  activeAdmin: vi.fn(async () => ({ id: 'admin-1', username: 'admin', role: 'admin' })),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  readAutoPublish: prismaMock.readAutoPublish,
  PUBLISHING_SETTING_ID: 'publishing',
}));
vi.mock('../apps/api/src/staffAuth.js', () => auth);

import { staffRoutes } from '../apps/api/src/routes/staff';

async function createServer() {
  const app = Fastify();
  await app.register(staffRoutes, { prefix: '/api/v1/staff' });
  return app;
}

/** The SQL text and the values Prisma would bind, from a tagged-template call. */
function sqlOf(call: unknown[] | undefined) {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  return { text: strings.join('?'), values };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.readAutoPublish.mockResolvedValue(false);
  prismaMock.tx.$executeRaw.mockResolvedValue(1);
  prismaMock.tx.auditLog.create.mockResolvedValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Auto-post switch in the staff API', () => {
  it('shows staff whether Auto-post is on', async () => {
    const app = await createServer();
    const response = await app.inject({ method: 'GET', url: '/api/v1/staff/publishing' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ autoPublish: false });
    await app.close();
  });

  it('lets an admin turn Auto-post on and records who did it', async () => {
    const app = await createServer();
    const response = await app.inject({ method: 'PUT', url: '/api/v1/staff/publishing', payload: { autoPublish: true } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, autoPublish: true });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    const write = sqlOf(prismaMock.tx.$executeRaw.mock.calls[0]);
    expect(write.text).toContain('bot_menu_settings');
    expect(write.values).toEqual(expect.arrayContaining(['publishing', '{"autoPublish":true}']));
    expect(prismaMock.tx.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'auto_publish_on', entity: 'publishing', entityId: 'publishing' },
    });
    await app.close();
  });

  it('records turning it off as its own action', async () => {
    const app = await createServer();
    await app.inject({ method: 'PUT', url: '/api/v1/staff/publishing', payload: { autoPublish: false } });

    expect(prismaMock.tx.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'auto_publish_off', entity: 'publishing', entityId: 'publishing' },
    });
    await app.close();
  });

  it('asks for admin rights before changing it', async () => {
    const app = await createServer();
    await app.inject({ method: 'PUT', url: '/api/v1/staff/publishing', payload: { autoPublish: true } });

    expect(auth.activeAdmin).toHaveBeenCalledWith(expect.anything(), expect.anything(), false, true);
    await app.close();
  });

  it('accepts only on or off', async () => {
    const app = await createServer();
    const response = await app.inject({ method: 'PUT', url: '/api/v1/staff/publishing', payload: { autoPublish: 'yes' } });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('validation_error');
    expect(prismaMock.tx.$executeRaw).not.toHaveBeenCalled();
    await app.close();
  });
});
