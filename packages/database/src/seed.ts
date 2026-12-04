import { PrismaClient, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const categories = [
  { slug: 'crush', nameEn: 'Crush', nameAm: 'የልብ ስሜት' },
  { slug: 'love-relationships', nameEn: 'Love & Relationships', nameAm: 'ፍቅር' },
  { slug: 'sex', nameEn: 'Love & Sex · 18+', nameAm: 'ፍቅርና ጾታ · 18+' },
  { slug: 'friendship', nameEn: 'Friendship', nameAm: 'ጓደኝነት' },
  { slug: 'school', nameEn: 'School', nameAm: 'ትምህርት' },
  { slug: 'career', nameEn: 'Career', nameAm: 'ሙያ' },
  { slug: 'personal', nameEn: 'Personal', nameAm: 'የግል' },
  { slug: 'family', nameEn: 'Family', nameAm: 'ቤተሰብ' },
  { slug: 'money', nameEn: 'Money', nameAm: 'ገንዘብ' },
  { slug: 'faith', nameEn: 'Faith', nameAm: 'እምነት' },
  { slug: 'funny', nameEn: 'Funny', nameAm: 'አስቂኝ' },
  { slug: 'other', nameEn: 'Other', nameAm: 'ሌላ' },
];

async function main() {
  for (const [i, c] of categories.entries()) {
    await prisma.category.upsert({
      where: { slug: c.slug },
      update: {},
      create: { ...c, sortOrder: i },
    });
  }

  const adminUsername = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword || adminPassword.length < 8) {
    throw new Error('SEED_ADMIN_PASSWORD must be set (min 8 chars) to seed the super admin.');
  }
  await prisma.admin.upsert({
    where: { username: adminUsername },
    update: {},
    create: {
      username: adminUsername,
      passwordHash: bcrypt.hashSync(adminPassword, 10),
      role: UserRole.super_admin,
    },
  });
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
