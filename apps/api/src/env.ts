function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

export const env = {
  PORT: Number(process.env.PORT ?? 4000),
  DATABASE_URL: required('DATABASE_URL'),
  JWT_SECRET: required('JWT_SECRET'),
  ADMIN_ORIGIN: process.env.ADMIN_ORIGIN ?? 'http://localhost:5173',
  APP_ORIGINS: (process.env.APP_ORIGINS ?? 'https://dbu-secret-bot.vercel.app,http://localhost:3000,http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN ?? '',
  TELEGRAM_BOT_USERNAME: (process.env.TELEGRAM_BOT_USERNAME ?? 'dbusecretbot').trim().replace(/^@+/, ''),
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET ?? '',
  CHANNEL_ID: process.env.CHANNEL_ID ?? '',
  DISCUSSION_GROUP_ID: process.env.DISCUSSION_GROUP_ID ?? '',
  ADMIN_URL: process.env.ADMIN_URL ?? 'https://dbu-secret-bot.vercel.app/admin',
  ADMIN_TELEGRAM_IDS: (process.env.ADMIN_TELEGRAM_IDS ?? process.env.VITE_ADMIN_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => /^\d+$/.test(id)),
};
