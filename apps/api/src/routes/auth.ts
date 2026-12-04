import { FastifyPluginAsync } from 'fastify';
import bcrypt from 'bcryptjs';
import { loginSchema } from '@dbu/validation';
import { prisma } from '@dbu/database';
import { activeAdmin } from '../staffAuth.js';

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get('/me', async (req, reply) => {
    const admin = await activeAdmin(req, reply);
    if (!admin) return reply;
    return admin;
  });

  app.post('/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return void reply.status(400).send({ error: { code: 'validation_error', message: parsed.error.message, requestId: 'n/a' } });

    const admin = await prisma.admin.findUnique({ where: { username: parsed.data.username } });
    if (!admin || !admin.isActive || !bcrypt.compareSync(parsed.data.password, admin.passwordHash)) {
      return void reply.status(401).send({ error: { code: 'unauthorized', message: 'Invalid credentials', requestId: 'n/a' } });
    }

    const token = app.jwt.sign({ sub: admin.id, role: admin.role }, { expiresIn: '8h' });
    return { token, admin: { id: admin.id, username: admin.username, role: admin.role } };
  });
};
