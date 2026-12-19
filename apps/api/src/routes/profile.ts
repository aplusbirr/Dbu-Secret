import { FastifyPluginAsync } from 'fastify';
import { prisma } from '@dbu/database';
import { anonymousUsernameSchema, userGenderSchema } from '@dbu/validation';
import { telegramProfileData } from '../telegramAuth.js';
import { identityFrom } from '../requestIdentity.js';
import { ensureUsername, updateUsername, UsernameCooldownError, UsernameTakenError } from '../userAliases.js';
import { noReactions, reactionsReceived } from '../reactionStats.js';
import { botStaffAccessFor } from '../botAdmins.js';

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
}

const GENDER_LOCK_MS = 30 * 24 * 60 * 60 * 1000;

/** When the gender may next change, or null when it may change now. */
function nextGenderChange(changedAt: Date | null | undefined): string | null {
  const next = changedAt ? changedAt.getTime() + GENDER_LOCK_MS : 0;
  return next > Date.now() ? new Date(next).toISOString() : null;
}

function genderLocked(nextChangeAt: string | null) {
  const shape = errorShape('gender_locked', 'You can change your gender once every 30 days.');
  return { error: { ...shape.error, nextChangeAt } };
}

export const profileRoutes: FastifyPluginAsync = async (app) => {
  app.get('/alias', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true },
    });
    const alias = await ensureUsername(user.id);
    const status = await prisma.user.findUnique({
      where: { id: user.id },
      select: { aliasChangedAt: true },
    });
    return { alias, nextChangeAt: status?.aliasChangedAt ? new Date(status.aliasChangedAt.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString() : null };
  });

  /* How many reactions the caller's own published confessions have received. Only ever their own. */
  app.get('/reactions', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { id: true } });
    if (!user) return noReactions();
    return (await reactionsReceived([user.id])).get(user.id) ?? noReactions();
  });

  app.put('/alias', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const parsed = anonymousUsernameSchema.safeParse((req.body as { alias?: unknown } | null)?.alias);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Choose a valid username.'));
    }

    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true },
    });
    try {
      await updateUsername(user.id, parsed.data);
    } catch (error) {
      if (error instanceof UsernameCooldownError) {
        return reply.status(409).send({
          ...errorShape('username_cooldown', 'You can change your anonymous username once every 10 days.'),
          nextChangeAt: error.nextChangeAt.toISOString(),
        });
      }
      if (error instanceof UsernameTakenError || (error && typeof error === 'object' && 'code' in error && error.code === 'P2002')) {
        return reply.status(409).send(errorShape('username_taken', 'That username is already in use. Choose another.'));
      }
      throw error;
    }
    return { alias: parsed.data };
  });

  app.get('/staff-access', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const access = await botStaffAccessFor(identity.telegramId);
    return { isBotAdmin: access.isStaff, role: access.role };
  });

  app.get('/gender', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { gender: true, genderChangedAt: true },
    });
    const gender = user?.gender === 'male' || user?.gender === 'female' ? user.gender : null;
    return { gender, nextChangeAt: nextGenderChange(user?.genderChangedAt) };
  });

  app.put('/gender', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const raw = (req.body as { gender?: unknown } | null)?.gender ?? null;
    const parsed = userGenderSchema.safeParse(raw);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', 'Choose Male or Female.'));
    }

    // A new account starts with the choice; an existing one is checked against the 30-day limit below.
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity), gender: parsed.data },
      select: { id: true, gender: true, genderChangedAt: true },
    });
    const waitUntil = nextGenderChange(user.genderChangedAt);
    // Saving what is already there changes nothing, so it is always fine.
    if (user.gender === parsed.data) return { gender: parsed.data, nextChangeAt: waitUntil };
    if (waitUntil) return reply.status(409).send(genderLocked(waitUntil));

    // The first choice does not count; replacing or removing one does.
    const changedAt = user.gender ? new Date() : null;
    const saved = await prisma.user.updateMany({
      // Only if nothing changed since it was read, so two requests at once cannot both get through.
      where: { id: user.id, gender: user.gender, genderChangedAt: user.genderChangedAt },
      data: { gender: parsed.data, ...(changedAt ? { genderChangedAt: changedAt } : {}) },
    });
    if (saved.count !== 1) return reply.status(409).send(genderLocked(null));
    return { gender: parsed.data, nextChangeAt: nextGenderChange(changedAt ?? user.genderChangedAt) };
  });
};
