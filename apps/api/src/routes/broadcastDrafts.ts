import { FastifyPluginAsync } from 'fastify';
import { prisma } from '@dbu/database';
import { activeAdmin } from '../staffAuth.js';

/* Broadcasts admins are still preparing. Saving a draft never sends anything. */

const AUDIENCES = ['all', 'en', 'am'] as const;
type Audience = (typeof AUDIENCES)[number];
const TITLE_MAX = 100;
const MESSAGE_MAX = 3900;
const MAX_DRAFTS = 50;

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
}

type DraftInput = { title: string; message: string; audience: Audience };

function readDraft(body: unknown): DraftInput | string {
  const value = (body ?? {}) as { title?: unknown; message?: unknown; audience?: unknown };
  if (typeof value.title !== 'string' || typeof value.message !== 'string') {
    return 'A draft needs a title and a message, even if one of them is empty.';
  }
  const title = value.title.trim();
  const message = value.message.trim();
  if (!title && !message) return 'Write a title or a message before saving the draft.';
  if (title.length > TITLE_MAX) return `Keep the title under ${TITLE_MAX} characters.`;
  if (message.length > MESSAGE_MAX) return `Keep the message under ${MESSAGE_MAX} characters.`;
  if (!AUDIENCES.includes(value.audience as Audience)) return 'Choose all users, English, or Amharic.';
  return { title, message, audience: value.audience as Audience };
}

export const broadcastDraftRoutes: FastifyPluginAsync = async (app) => {
  // Drafts belong with broadcasting, so they follow its rule: admins and super admins only.
  app.addHook('onRequest', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
  });

  app.get('/', async () => {
    const items = await prisma.broadcastDraft.findMany({ orderBy: { updatedAt: 'desc' }, take: MAX_DRAFTS });
    return { items };
  });

  app.post('/', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const input = readDraft(req.body);
    if (typeof input === 'string') return reply.status(400).send(errorShape('validation_error', input));
    if ((await prisma.broadcastDraft.count()) >= MAX_DRAFTS) {
      return reply
        .status(409)
        .send(errorShape('drafts_full', `There are already ${MAX_DRAFTS} saved drafts. Delete one you no longer need.`));
    }
    const draft = await prisma.$transaction(async (tx) => {
      const created = await tx.broadcastDraft.create({ data: { ...input, updatedBy: actor.username } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'create_broadcast_draft', entity: 'broadcast_draft', entityId: created.id },
      });
      return created;
    });
    return reply.status(201).send(draft);
  });

  app.put('/:id', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const input = readDraft(req.body);
    if (typeof input === 'string') return reply.status(400).send(errorShape('validation_error', input));
    const existing = await prisma.broadcastDraft.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return reply.status(404).send(errorShape('not_found', 'That draft was deleted.'));
    return prisma.$transaction(async (tx) => {
      const updated = await tx.broadcastDraft.update({ where: { id }, data: { ...input, updatedBy: actor.username } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'update_broadcast_draft', entity: 'broadcast_draft', entityId: id },
      });
      return updated;
    });
  });

  app.delete('/:id', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const existing = await prisma.broadcastDraft.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return reply.status(404).send(errorShape('not_found', 'That draft was already deleted.'));
    await prisma.$transaction(async (tx) => {
      await tx.broadcastDraft.delete({ where: { id } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'delete_broadcast_draft', entity: 'broadcast_draft', entityId: id },
      });
    });
    return { ok: true, id };
  });
};
