import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  botSession: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
}));
vi.mock('@dbu/database', () => ({ prisma: prismaMock }));

import { databaseStorage, memoryStorage } from '../apps/bot/src/storage';

type Session = { submit?: { content?: string }; reply?: { confessionId: string } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  prismaMock.botSession.deleteMany.mockResolvedValue({ count: 0 });
});

describe('memory storage', () => {
  it('remembers and forgets a session', async () => {
    const storage = memoryStorage<Session>();
    await storage.sessions.set('7:7', { reply: { confessionId: 'c1' } });
    expect(await storage.sessions.get('7:7')).toEqual({ reply: { confessionId: 'c1' } });

    await storage.sessions.delete('7:7');
    expect(await storage.sessions.get('7:7')).toBeUndefined();
  });

  it('lets a key be claimed once until it expires or is given back', async () => {
    vi.useFakeTimers();
    const storage = memoryStorage<Session>();

    expect(await storage.claim('7:5', 1000)).toBe(true);
    expect(await storage.claim('7:5', 1000)).toBe(false);

    await storage.release('7:5');
    expect(await storage.claim('7:5', 1000)).toBe(true);

    vi.advanceTimersByTime(1001);
    expect(await storage.claim('7:5', 1000)).toBe(true);
  });
});

describe('database storage', () => {
  it('reads a saved session', async () => {
    prismaMock.botSession.findUnique.mockResolvedValue({
      key: 'session:7:7',
      data: { reply: { confessionId: 'c1' } },
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(await databaseStorage<Session>().sessions.get('7:7')).toEqual({ reply: { confessionId: 'c1' } });
    expect(prismaMock.botSession.findUnique).toHaveBeenCalledWith({ where: { key: 'session:7:7' } });
  });

  it('treats an expired session as gone', async () => {
    prismaMock.botSession.findUnique.mockResolvedValue({
      key: 'session:7:7',
      data: { submit: { content: 'old draft' } },
      expiresAt: new Date(Date.now() - 1),
    });

    expect(await databaseStorage<Session>().sessions.get('7:7')).toBeUndefined();
  });

  it('saves a session in progress for a day', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));

    await databaseStorage<Session>().sessions.set('7:7', { submit: { content: 'A draft' }, reply: undefined });

    const expiresAt = new Date('2026-12-06T12:00:00Z');
    expect(prismaMock.botSession.upsert).toHaveBeenCalledWith({
      where: { key: 'session:7:7' },
      create: { key: 'session:7:7', data: { submit: { content: 'A draft' } }, expiresAt },
      update: { data: { submit: { content: 'A draft' } }, expiresAt },
    });
  });

  it('keeps no row for a chat with nothing in progress', async () => {
    await databaseStorage<Session>().sessions.set('7:7', { submit: undefined, reply: undefined });

    expect(prismaMock.botSession.upsert).not.toHaveBeenCalled();
    expect(prismaMock.botSession.deleteMany).toHaveBeenCalledWith({ where: { key: 'session:7:7' } });
  });

  it('claims a key by creating its row, after clearing expired rows', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
    prismaMock.botSession.create.mockResolvedValue({});

    expect(await databaseStorage<Session>().claim('7:5', 60_000)).toBe(true);
    expect(prismaMock.botSession.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: new Date('2026-12-05T12:00:00Z') } },
    });
    expect(prismaMock.botSession.create).toHaveBeenCalledWith({
      data: { key: 'claim:7:5', data: {}, expiresAt: new Date('2026-12-05T12:01:00Z') },
    });
  });

  it('refuses a key someone else already claimed', async () => {
    prismaMock.botSession.create.mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));

    expect(await databaseStorage<Session>().claim('7:5', 60_000)).toBe(false);
  });

  it('passes on other database errors', async () => {
    prismaMock.botSession.create.mockRejectedValue(new Error('connection lost'));

    await expect(databaseStorage<Session>().claim('7:5', 60_000)).rejects.toThrow('connection lost');
  });

  it('gives a claim back by deleting its row', async () => {
    await databaseStorage<Session>().release('7:5');

    expect(prismaMock.botSession.deleteMany).toHaveBeenCalledWith({ where: { key: 'claim:7:5' } });
  });
});
