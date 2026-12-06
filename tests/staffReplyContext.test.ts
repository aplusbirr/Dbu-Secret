import Fastify, { type FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  confession: { findUnique: vi.fn() },
  comment: { count: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
  $queryRaw: vi.fn(),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  Prisma: { join: (values: unknown[]) => values, TransactionIsolationLevel: { Serializable: 'Serializable' } },
}));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '' } }));
vi.mock('../apps/api/src/media.js', () => ({ mediaForStaff: vi.fn(async () => null) }));

import { staffRoutes } from '../apps/api/src/routes/staff';
import { AuthorBadge, ReplyContext, WhoReplied } from '../apps/admin/src/Replies';

const WRITER = {
  id: 'user-tg',
  alias: 'bold.river.88',
  telegramId: 700000001n,
  telegramUsername: 'writer_handle',
  telegramFirstName: 'Writer',
  telegramLastName: null,
  isBanned: false,
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'reply-1',
    content: 'Same thing happened to me.',
    status: 'published',
    createdAt: new Date('2026-12-06T10:00:00Z'),
    asConfessor: false,
    author: WRITER,
    replyTo: {
      id: 'c-1',
      content: 'x'.repeat(200),
      asConfessor: false,
      author: { alias: 'quiet.cedar' },
    },
    confession: {
      id: 'conf-1',
      confessionNumber: 12,
      status: 'published',
      content: 'A confession.',
      createdAt: new Date('2026-12-01T09:00:00Z'),
      category: null,
    },
    ...overrides,
  };
}

let app: FastifyInstance;

beforeEach(async () => {
  vi.clearAllMocks();
  prismaMock.admin.findUnique.mockResolvedValue({ id: 'admin-1', username: 'owner', role: 'admin', isActive: true });
  prismaMock.confession.findUnique.mockResolvedValue({ id: 'conf-1' });
  prismaMock.comment.count.mockResolvedValue(1);
  prismaMock.comment.findMany.mockResolvedValue([row()]);
  app = Fastify();
  await app.register(jwt, { secret: 'test-secret' });
  await app.register(staffRoutes, { prefix: '/api/v1/staff' });
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

function headers() {
  return { authorization: `Bearer ${app.jwt.sign({ sub: 'admin-1' })}` };
}

describe('reply context for admins', () => {
  it('shows which comment a reply answers', async () => {
    const all = await app.inject({ method: 'GET', url: '/api/v1/staff/comments', headers: headers() });
    const one = await app.inject({ method: 'GET', url: '/api/v1/staff/confessions/conf-1/comments', headers: headers() });

    for (const res of [all, one]) {
      expect(res.statusCode).toBe(200);
      expect(res.json().items[0]).toMatchObject({
        asConfessor: false,
        replyTo: { id: 'c-1', excerpt: 'x'.repeat(140), alias: 'quiet.cedar', asConfessor: false },
      });
    }
    for (const [args] of prismaMock.comment.findMany.mock.calls) {
      expect(args.select).toMatchObject({
        asConfessor: true,
        replyTo: { select: { id: true, content: true, asConfessor: true, author: { select: { alias: true } } } },
      });
    }
  });

  it('marks a top-level comment as answering nothing', async () => {
    prismaMock.comment.findMany.mockResolvedValue([row({ replyTo: null })]);

    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/comments', headers: headers() });

    expect(res.json().items[0].replyTo).toBeNull();
  });

  it('hides the alias of an Author comment answered', async () => {
    prismaMock.comment.findMany.mockResolvedValue([row({
      replyTo: { id: 'c-1', content: 'Thank you all.', asConfessor: true, author: { alias: 'confessor.alias' } },
    })]);

    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/comments', headers: headers() });

    expect(res.json().items[0].replyTo).toEqual({ id: 'c-1', excerpt: 'Thank you all.', alias: null, asConfessor: true });
    expect(res.body).not.toContain('confessor.alias');
  });

  it('says whom a reply answers', () => {
    const toWriter = { id: 'c-1', excerpt: 'I failed my first exam too.', alias: 'quiet.cedar', asConfessor: false };
    const toAuthor = { id: 'c-1', excerpt: 'Thank you all.', alias: null, asConfessor: true };

    const en = renderToStaticMarkup(createElement(ReplyContext, { replyTo: toWriter, lang: 'en' }));
    expect(en).toContain('↳ Reply to @quiet.cedar');
    expect(en).toContain('I failed my first exam too.');
    expect(renderToStaticMarkup(createElement(ReplyContext, { replyTo: toAuthor, lang: 'en' }))).toContain('↳ Reply to the Author');

    expect(renderToStaticMarkup(createElement(ReplyContext, { replyTo: toWriter, lang: 'am' }))).toContain('↳ ለ@quiet.cedar የተሰጠ ምላሽ');
    expect(renderToStaticMarkup(createElement(ReplyContext, { replyTo: toAuthor, lang: 'am' }))).toContain('↳ ለጸሐፊው የተሰጠ ምላሽ');
  });

  it('marks a comment posted as Author', () => {
    expect(renderToStaticMarkup(createElement(AuthorBadge, { lang: 'en' }))).toContain('Posted as Author');
    expect(renderToStaticMarkup(createElement(AuthorBadge, { lang: 'am' }))).toContain('በጸሐፊነት የተለጠፈ');
  });

  it('names the Author as the name students saw on a comment posted as Author', () => {
    const commenter = {
      id: 'user-tg',
      alias: 'bold.river.88',
      name: 'Writer',
      username: 'writer_handle',
      telegramId: '700000001',
      kind: 'telegram' as const,
      isBanned: false,
    };
    const shown = (asConfessor: boolean, lang: 'en' | 'am') =>
      renderToStaticMarkup(createElement(WhoReplied, { commenter, lang, check: undefined, onCheck: () => {}, asConfessor }));

    expect(shown(true, 'en')).toContain('<dd>Author</dd>');
    expect(shown(true, 'en')).not.toContain('bold.river.88');
    expect(shown(true, 'am')).toContain('<dd>ጸሐፊ</dd>');
    expect(shown(false, 'en')).toContain('<dd>bold.river.88</dd>');
  });
});

describe('the Replies filter', () => {
  it('lists as visible only the replies students can see, leaving out those under a removed comment', async () => {
    await app.inject({ method: 'GET', url: '/api/v1/staff/comments?status=published', headers: headers() });

    const visible = { status: 'published', OR: [{ parentId: null }, { parent: { status: 'published' } }] };
    expect(prismaMock.comment.count).toHaveBeenCalledWith({ where: visible });
    expect(prismaMock.comment.findMany.mock.calls[0]?.[0].where).toEqual(visible);
  });

  it('lists removed replies by their own status, and every reply under all', async () => {
    await app.inject({ method: 'GET', url: '/api/v1/staff/comments?status=removed', headers: headers() });
    expect(prismaMock.comment.count).toHaveBeenLastCalledWith({ where: { status: 'removed' } });

    await app.inject({ method: 'GET', url: '/api/v1/staff/comments?status=all', headers: headers() });
    expect(prismaMock.comment.count).toHaveBeenLastCalledWith({ where: {} });
  });
});
