import Fastify, { FastifyError, FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import cors from '@fastify/cors';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '@dbu/database';
import { authRoutes } from './routes/auth.js';
import { confessionRoutes } from './routes/confessions.js';
import { moderationRoutes } from './routes/moderation.js';
import { broadcastDraftRoutes } from './routes/broadcastDrafts.js';
import { reportRoutes } from './routes/reports.js';
import { analyticsRoutes } from './routes/analytics.js';
import { telegramRoutes } from './routes/telegram.js';
import { staffRoutes } from './routes/staff.js';
import { profileRoutes } from './routes/profile.js';
import { env } from './env.js';
import { mediaStorage } from './media.js';
import { backgroundMode } from './background.js';
import { logSerializers } from './logging.js';

const SENSITIVE_PREFIXES = ['/api/v1/auth', '/api/v1/staff', '/api/v1/moderation', '/api/v1/reports'];

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: { serializers: logSerializers }, trustProxy: true });

  await app.register(cors, {
    origin: env.APP_ORIGINS,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Telegram-Init-Data', 'X-Anonymous-Id', 'X-Telegram-Bot-Api-Secret-Token'],
  });
  await app.register(jwt, { secret: env.JWT_SECRET });

  app.addHook('onRequest', (req, _reply, done) => {
    (req as any).requestId = randomUUID();
    done();
  });

  app.addHook('onSend', (req, reply, payload, done) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    const url = req.url ?? '';
    if (SENSITIVE_PREFIXES.some((prefix) => url.startsWith(prefix))) {
      reply.header('Cache-Control', 'no-store');
    }
    done(null, payload);
  });

  app.setErrorHandler<FastifyError>((err, req, reply) => {
    req.log.error(err);
    const status = err.statusCode ?? 500;
    void reply.status(status).send({
      error: {
        code: status === 500 ? 'internal_error' : err.code ?? 'request_error',
        message: status === 500 ? 'Something went wrong.' : err.message,
        requestId: (req as any).requestId ?? 'n/a',
      },
    });
  });

  app.get('/health', async () => {
    await prisma.$queryRaw`SELECT 1`;
    await prisma.$queryRaw`SELECT alias FROM users LIMIT 0`;
    // Says where attachments go ("object-storage" or "disk"), never the credentials,
    // and whether Telegram messages can finish after a response ("wait-until" on Vercel).
    return { ok: true, media: mediaStorage(), background: backgroundMode() };
  });

  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
  await app.register(moderationRoutes, { prefix: '/api/v1/moderation' });
  await app.register(broadcastDraftRoutes, { prefix: '/api/v1/moderation/broadcast/drafts' });
  await app.register(reportRoutes, { prefix: '/api/v1/reports' });
  await app.register(analyticsRoutes, { prefix: '/api/v1/analytics' });
  await app.register(telegramRoutes, { prefix: '/api/v1/telegram' });
  await app.register(staffRoutes, { prefix: '/api/v1/staff' });
  await app.register(profileRoutes, { prefix: '/api/v1/profile' });

  return app;
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL && isDirectRun) {
  buildApp()
    .then((app) => app.listen({ port: env.PORT, host: '0.0.0.0' }))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
