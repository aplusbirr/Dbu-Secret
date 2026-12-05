import { prisma, type Prisma } from '@dbu/database';

/** A chat's unfinished draft or reply is forgotten after a day without activity. */
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface SessionStore<T> {
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Where the bot keeps what it has to remember from one update to the next. */
export interface BotStorage<T extends object> {
  /** Each chat's progress, such as a draft or a reply in the middle of being written. */
  sessions: SessionStore<T>;
  /** Takes `key` for `ttlMs`. False when it is already taken, e.g. by a second tap handled on another server. */
  claim(key: string, ttlMs: number): Promise<boolean>;
  /** Gives a key back early, when the work it guarded did not happen. */
  release(key: string): Promise<void>;
}

/** Keeps everything in this process: right for a single long-running bot, and for tests. */
export function memoryStorage<T extends object>(): BotStorage<T> {
  const sessions = new Map<string, T>();
  const claims = new Map<string, number>();
  return {
    sessions: {
      async get(key) {
        return sessions.get(key);
      },
      async set(key, value) {
        sessions.set(key, value);
      },
      async delete(key) {
        sessions.delete(key);
      },
    },
    async claim(key, ttlMs) {
      const now = Date.now();
      for (const [other, until] of claims) {
        if (until <= now) claims.delete(other);
      }
      if (claims.has(key)) return false;
      claims.set(key, now + ttlMs);
      return true;
    },
    async release(key) {
      claims.delete(key);
    },
  };
}

function hasNothingInProgress(value: object): boolean {
  return Object.values(value).every((field) => field === undefined);
}

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

/**
 * Keeps everything in the database, for the webhook: each update may run on a different server,
 * so nothing a chat needs later can live in one server's memory.
 */
export function databaseStorage<T extends object>(): BotStorage<T> {
  const sessionKey = (key: string) => `session:${key}`;
  const claimKey = (key: string) => `claim:${key}`;
  return {
    sessions: {
      async get(key) {
        const row = await prisma.botSession.findUnique({ where: { key: sessionKey(key) } });
        if (!row || row.expiresAt <= new Date()) return undefined;
        return row.data as unknown as T;
      },
      async set(key, value) {
        // A chat with nothing in progress needs no row.
        if (hasNothingInProgress(value)) {
          await prisma.botSession.deleteMany({ where: { key: sessionKey(key) } });
          return;
        }
        const data = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;
        const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
        await prisma.botSession.upsert({
          where: { key: sessionKey(key) },
          create: { key: sessionKey(key), data, expiresAt },
          update: { data, expiresAt },
        });
      },
      async delete(key) {
        await prisma.botSession.deleteMany({ where: { key: sessionKey(key) } });
      },
    },
    async claim(key, ttlMs) {
      const now = new Date();
      // Clear out expired rows of every kind first, so an old claim can be taken again.
      await prisma.botSession.deleteMany({ where: { expiresAt: { lte: now } } });
      try {
        await prisma.botSession.create({
          data: { key: claimKey(key), data: {}, expiresAt: new Date(now.getTime() + ttlMs) },
        });
        return true;
      } catch (error) {
        if (isDuplicateKey(error)) return false;
        throw error;
      }
    },
    async release(key) {
      await prisma.botSession.deleteMany({ where: { key: claimKey(key) } });
    },
  };
}
