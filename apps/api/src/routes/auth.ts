import { FastifyPluginAsync } from 'fastify';
import bcrypt from 'bcryptjs';
import { loginSchema } from '@dbu/validation';
import { prisma } from '@dbu/database';
import { activeAdmin } from '../staffAuth.js';

const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_KEYS = 5000;
/* The counts above live in one server instance. Failures are also recorded in the database, per username. */
const MAX_FAILURES_EVERYWHERE = 20;
// Pre-computed bcrypt hash so missing-username checks run in the same time as wrong-password checks.
const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

interface AttemptBucket {
  count: number;
  resetAt: number;
}

const attempts = new Map<string, AttemptBucket>();

export function resetLoginLimiter() {
  attempts.clear();
}

function getBucket(key: string, now: number): AttemptBucket | null {
  const bucket = attempts.get(key);
  if (!bucket) return null;
  if (bucket.resetAt <= now) {
    attempts.delete(key);
    return null;
  }
  return bucket;
}

function retryAfterSeconds(ipKey: string, userKey: string, now: number): number | null {
  let maxRemaining = 0;
  for (const key of [ipKey, userKey]) {
    const bucket = getBucket(key, now);
    if (bucket && bucket.count >= MAX_ATTEMPTS) {
      maxRemaining = Math.max(maxRemaining, Math.ceil((bucket.resetAt - now) / 1000));
    }
  }
  return maxRemaining > 0 ? maxRemaining : null;
}

function recordFailure(key: string, now: number) {
  if (attempts.size >= MAX_TRACKED_KEYS) {
    for (const [k, v] of attempts) {
      if (v.resetAt <= now) attempts.delete(k);
    }
    if (attempts.size >= MAX_TRACKED_KEYS) attempts.clear();
  }
  const existing = getBucket(key, now);
  if (existing) {
    existing.count += 1;
    return;
  }
  attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get('/me', async (req, reply) => {
    const admin = await activeAdmin(req, reply);
    if (!admin) return reply;
    return admin;
  });

  app.post('/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return void reply.status(400).send({ error: { code: 'validation_error', message: parsed.error.message, requestId: 'n/a' } });
    }

    const now = Date.now();
    const ipKey = `ip:${req.ip || 'unknown'}`;
    const username = parsed.data.username.trim().toLowerCase();
    const userKey = `user:${username}`;
    const failure = { action: 'login_failed', entity: 'admin_login', entityId: username };
    let blockedFor = retryAfterSeconds(ipKey, userKey, now);
    if (blockedFor === null) {
      const failures = await prisma.auditLog.count({ where: { ...failure, createdAt: { gte: new Date(now - WINDOW_MS) } } });
      if (failures >= MAX_FAILURES_EVERYWHERE) blockedFor = Math.ceil(WINDOW_MS / 1000);
    }
    if (blockedFor !== null) {
      reply.header('Retry-After', String(blockedFor));
      return void reply.status(429).send({
        error: {
          code: 'rate_limited',
          message: 'Too many sign-in attempts. Wait a few minutes and try again.',
          requestId: 'n/a',
        },
      });
    }

    const admin = await prisma.admin.findUnique({ where: { username: parsed.data.username } });
    const passwordMatches = bcrypt.compareSync(parsed.data.password, admin?.passwordHash ?? DUMMY_HASH);
    if (!admin || !admin.isActive || !passwordMatches) {
      recordFailure(ipKey, now);
      recordFailure(userKey, now);
      await prisma.auditLog.create({ data: failure });
      return void reply.status(401).send({ error: { code: 'unauthorized', message: 'Invalid credentials', requestId: 'n/a' } });
    }

    attempts.delete(ipKey);
    attempts.delete(userKey);
    const token = app.jwt.sign({ sub: admin.id, role: admin.role }, { expiresIn: '8h' });
    return { token, admin: { id: admin.id, username: admin.username, role: admin.role } };
  });
};
