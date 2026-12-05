import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOT_MENU_CONFIG } from '@dbu/shared';

const prismaMock = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    auditLog: { create: vi.fn() },
  };
  return {
    tx,
    $queryRaw: vi.fn(),
    $transaction: vi.fn(async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
  };
});

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/staffAuth.js', () => ({
  activeAdmin: vi.fn(async () => ({ id: 'admin-1', username: 'admin', role: 'admin' })),
}));

import { staffRoutes } from '../apps/api/src/routes/staff';

async function createServer() {
  const app = Fastify();
  await app.register(staffRoutes, { prefix: '/api/v1/staff' });
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$queryRaw.mockResolvedValue([]);
  prismaMock.tx.$executeRaw.mockResolvedValue(1);
  prismaMock.tx.auditLog.create.mockResolvedValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('admin bot menu settings', () => {
  it('returns the built-in menu until an admin has saved custom settings', async () => {
    const app = await createServer();
    const response = await app.inject({ method: 'GET', url: '/api/v1/staff/bot-menu' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(DEFAULT_BOT_MENU_CONFIG);
    await app.close();
  });

  it('persists validated settings and records the admin action', async () => {
    const app = await createServer();
    const config = {
      buttons: DEFAULT_BOT_MENU_CONFIG.buttons.map((button) =>
        button.id === 'write' ? { ...button, labelEn: 'Share a confession' } : button,
      ),
    };

    const response = await app.inject({
      method: 'PUT',
      url: '/api/v1/staff/bot-menu',
      payload: config,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, config });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prismaMock.tx.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'update_bot_menu', entity: 'bot_menu', entityId: 'main' },
    });
    await app.close();
  });

  it('rejects a menu that hides both primary actions without writing it', async () => {
    const app = await createServer();
    const config = {
      buttons: DEFAULT_BOT_MENU_CONFIG.buttons.map((button) =>
        button.id === 'open' || button.id === 'write' ? { ...button, enabled: false } : button,
      ),
    };

    const response = await app.inject({
      method: 'PUT',
      url: '/api/v1/staff/bot-menu',
      payload: config,
    });

    expect(response.statusCode).toBe(400);
    expect(prismaMock.tx.$executeRaw).not.toHaveBeenCalled();
    await app.close();
  });
});
