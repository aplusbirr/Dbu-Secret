var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __reExport = (target, mod, secondTarget) => (__copyProps(target, mod, "default"), secondTarget && __copyProps(secondTarget, mod, "default"));

// apps/api/src/server.ts
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import cors from "@fastify/cors";
import { randomUUID as randomUUID3 } from "node:crypto";
import { resolve as resolve3 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// packages/database/src/index.ts
var src_exports = {};
__export(src_exports, {
  prisma: () => prisma
});
__reExport(src_exports, client_star);
import { PrismaClient } from "@prisma/client";
import * as client_star from "@prisma/client";
var prisma;
try {
  prisma = new PrismaClient();
} catch {
  console.warn("[AI Studio] Database not connected \u2014 using mock");
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d) => d?.data ?? {},
    update: async (d) => d?.data ?? {},
    delete: async () => ({}),
    count: async () => 0,
    aggregate: async () => ({ _max: { confessionNumber: 0 } }),
    groupBy: async () => []
  };
  prisma = new Proxy({}, {
    get: (_target, prop) => {
      if (prop === "$queryRaw") return async () => [];
      if (prop === "$transaction") return async (fn) => typeof fn === "function" ? fn(prisma) : [];
      return noOp;
    }
  });
}

// apps/api/src/routes/auth.ts
import bcrypt from "bcryptjs";

// packages/validation/src/index.ts
import { z } from "zod";

// packages/types/src/index.ts
var CATEGORY_SLUGS = [
  "crush",
  "love-relationships",
  "sex",
  "friendship",
  "school",
  "career",
  "personal",
  "family",
  "money",
  "faith",
  "funny",
  "other"
];
var LANGUAGES = ["en", "am"];

// packages/validation/src/index.ts
var confessionContentSchema = z.string().trim().min(10, { message: "A confession must be at least 10 characters." }).max(1e4, { message: "A confession must be 10,000 characters or fewer." });
var categorySlugSchema = z.enum(CATEGORY_SLUGS);
var submitConfessionSchema = z.object({
  content: confessionContentSchema,
  categorySlug: categorySlugSchema.nullable().optional(),
  language: z.enum(LANGUAGES),
  media: z.object({
    mime: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"]),
    data: z.string().min(1).max(28 * 1024 * 1024)
  }).optional()
});
var reviewDecisionSchema = z.object({
  decision: z.enum(["approve", "reject", "request_revision"]),
  moderatorNote: z.string().trim().max(1e3).optional()
});
var loginSchema = z.object({
  username: z.string().trim().min(3).max(64),
  password: z.string().min(8).max(128)
});
var reportSchema = z.object({
  confessionId: z.string().uuid(),
  reason: z.enum([
    "harassment",
    "hate_speech",
    "privacy_violation",
    "impersonation",
    "self_harm",
    "other"
  ]),
  details: z.string().trim().max(1e3).optional()
});
var REACTION_KINDS = ["like", "dislike", "haha", "sad", "cry"];
var reactionSchema = z.object({
  kind: z.enum(REACTION_KINDS)
});
var commentSchema = z.object({
  content: z.string().trim().min(1, { message: "Write something first." })
});

// apps/api/src/staffAuth.ts
async function activeAdmin(request, reply, superAdminOnly = false, adminOnly = false) {
  try {
    await request.jwtVerify();
  } catch {
    if (reply) {
      reply.status(401).send({ error: { code: "unauthorized", message: "Sign in required", requestId: "n/a" } });
    }
    return null;
  }
  const subject = request.user.sub;
  const admin = typeof subject === "string" ? await prisma.admin.findUnique({
    where: { id: subject },
    select: { id: true, username: true, role: true, isActive: true }
  }) : null;
  if (!admin || !admin.isActive) {
    if (reply) {
      reply.status(401).send({ error: { code: "unauthorized", message: "Admin account is inactive", requestId: "n/a" } });
    }
    return null;
  }
  if (superAdminOnly && admin.role !== "super_admin") {
    if (reply) {
      reply.status(403).send({ error: { code: "forbidden", message: "Super admin access required", requestId: "n/a" } });
    }
    return null;
  }
  if (adminOnly && admin.role !== "admin" && admin.role !== "super_admin") {
    if (reply) {
      reply.status(403).send({ error: { code: "forbidden", message: "Admin access required", requestId: "n/a" } });
    }
    return null;
  }
  return { id: admin.id, username: admin.username, role: admin.role };
}

// apps/api/src/routes/auth.ts
var authRoutes = async (app) => {
  app.get("/me", async (req, reply) => {
    const admin = await activeAdmin(req, reply);
    if (!admin) return reply;
    return admin;
  });
  app.post("/login", async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return void reply.status(400).send({ error: { code: "validation_error", message: parsed.error.message, requestId: "n/a" } });
    const admin = await prisma.admin.findUnique({ where: { username: parsed.data.username } });
    if (!admin || !admin.isActive || !bcrypt.compareSync(parsed.data.password, admin.passwordHash)) {
      return void reply.status(401).send({ error: { code: "unauthorized", message: "Invalid credentials", requestId: "n/a" } });
    }
    const token = app.jwt.sign({ sub: admin.id, role: admin.role }, { expiresIn: "8h" });
    return { token, admin: { id: admin.id, username: admin.username, role: admin.role } };
  });
};

// apps/api/src/telegramAuth.ts
import { createHmac, timingSafeEqual } from "node:crypto";
function parseInitData(initData) {
  const params = /* @__PURE__ */ new Map();
  for (const part of initData.split("&")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    params.set(part.slice(0, idx), decodeURIComponent(part.slice(idx + 1)));
  }
  return params;
}
function verifyInitData(initData, botToken, maxAgeSeconds = 86400) {
  if (!initData || !botToken) return null;
  const params = parseInitData(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  const dataCheckString = [...params.entries()].filter(([key]) => key !== "hash").sort(([a2], [b2]) => a2 < b2 ? -1 : a2 > b2 ? 1 : 0).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const authDate = Number(params.get("auth_date") ?? 0);
  const now = Date.now() / 1e3;
  if (!authDate || authDate > now + 300 || now - authDate > maxAgeSeconds) return null;
  const rawUser = params.get("user");
  if (!rawUser) return null;
  let user;
  try {
    user = JSON.parse(rawUser);
  } catch {
    return null;
  }
  if (!user.id) return null;
  return {
    telegramId: BigInt(user.id),
    language: user.language_code === "am" ? "am" : "en",
    isTelegram: true
  };
}

// apps/api/src/env.ts
function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
var env = {
  PORT: Number(process.env.PORT ?? 4e3),
  DATABASE_URL: required("DATABASE_URL"),
  JWT_SECRET: required("JWT_SECRET"),
  ADMIN_ORIGIN: process.env.ADMIN_ORIGIN ?? "http://localhost:5173",
  APP_ORIGINS: (process.env.APP_ORIGINS ?? "https://dbu-secret-bot.vercel.app,http://localhost:3000,http://localhost:5173").split(",").map((origin) => origin.trim()).filter(Boolean),
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN ?? "",
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET ?? "",
  CHANNEL_ID: process.env.CHANNEL_ID ?? "",
  DISCUSSION_GROUP_ID: process.env.DISCUSSION_GROUP_ID ?? "",
  ADMIN_URL: process.env.ADMIN_URL ?? "https://dbu-secret-bot.vercel.app/admin",
  ADMIN_TELEGRAM_IDS: (process.env.ADMIN_TELEGRAM_IDS ?? process.env.VITE_ADMIN_IDS ?? "").split(",").map((id) => id.trim()).filter((id) => /^\d+$/.test(id))
};

// apps/api/src/routes/confessions.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { createHash } from "node:crypto";

// apps/api/src/media.ts
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve, join } from "node:path";
var directory = resolve(process.env.MEDIA_DIR ?? (process.env.VERCEL ? "/tmp/confession-media" : "var/confession-media"));
var types = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"];
function filePath(id) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error("Invalid media identifier");
  return join(directory, id);
}
function decodeMedia(media) {
  if (!types.includes(media.mime)) throw new Error("Choose a JPG, PNG, WebP, MP4 or WebM file.");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(media.data)) throw new Error("The attachment could not be read.");
  const bytes = Buffer.from(media.data, "base64");
  const type = media.mime.startsWith("image/") ? "image" : "video";
  if (!bytes.length || bytes.length > (type === "image" ? 10 : 20) * 1024 * 1024) throw new Error(type === "image" ? "Images must be 10 MB or smaller." : "Videos must be 20 MB or smaller.");
  const signature = media.mime === "image/jpeg" ? bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) : media.mime === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : media.mime === "image/webp" ? bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" : media.mime === "video/mp4" ? bytes.toString("ascii", 4, 8) === "ftyp" : bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
  if (!signature) throw new Error("The file contents do not match its format. Choose another file.");
  return { bytes, info: { type, mime: media.mime } };
}
async function saveMedia(id, media) {
  await mkdir(directory, { recursive: true, mode: 448 });
  const temporary = filePath(`${id}-${randomUUID()}`);
  try {
    await writeFile(temporary, Buffer.concat([Buffer.from(`${media.info.mime}
`), media.bytes]), { mode: 384, flag: "wx" });
    await rename(temporary, filePath(id));
  } finally {
    await rm(temporary, { force: true });
  }
}
async function removeMedia(id) {
  await rm(filePath(id), { force: true });
}
async function mediaInfo(id) {
  const { open } = await import("node:fs/promises");
  let handle;
  try {
    handle = await open(filePath(id), "r");
    const header = Buffer.alloc(32);
    await handle.read(header, 0, header.length, 0);
    const mime = header.toString("ascii").split("\n")[0];
    return types.includes(mime) ? { mime, type: mime.startsWith("image/") ? "image" : "video" } : null;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  } finally {
    await handle?.close();
  }
}
async function sendMedia(id, req, reply) {
  const info = await mediaInfo(id);
  if (!info) return reply.code(404).send({ error: { message: "Attachment not found." } });
  const offset = Buffer.byteLength(`${info.mime}
`);
  const size = (await stat(filePath(id))).size - offset;
  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  reply.header("Accept-Ranges", "bytes").header("X-Content-Type-Options", "nosniff").header("Cache-Control", "private, no-store").type(info.mime);
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || !match[1] && !match[2]) return reply.code(416).header("Content-Range", `bytes */${size}`).send();
    start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start > end || start >= size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return reply.code(416).header("Content-Range", `bytes */${size}`).send();
    reply.code(206).header("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  return reply.header("Content-Length", end - start + 1).send(createReadStream(filePath(id), { start: offset + start, end: offset + end }));
}

// apps/api/src/notify.ts
var BOT_API = "https://api.telegram.org";
function lang(value) {
  return value === "am" ? "am" : "en";
}
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function preview(text, max = 160) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}\u2026` : flat;
}
function tag(number) {
  return number ? `#${String(number).padStart(4, "0")}` : "your confession";
}
function channelUrl() {
  return process.env.TELEGRAM_CHANNEL_URL ?? "https://t.me/dbuconfessions";
}
function miniAppUrl() {
  return process.env.MINIAPP_URL?.trim() || "https://dbu-secret-bot.vercel.app/";
}
async function deliver(telegramId, html, button) {
  if (!env.TELEGRAM_BOT_TOKEN || telegramId === null || telegramId === void 0) return false;
  const payload = {
    chat_id: String(telegramId),
    text: html,
    parse_mode: "HTML",
    disable_web_page_preview: true
  };
  if (button) payload.reply_markup = { inline_keyboard: [[{ text: button.label, url: button.url }]] };
  try {
    const response = await fetch(`${BOT_API}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5e3)
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.warn(`[notify] Telegram refused a DM to ${String(telegramId)} (${response.status}): ${detail.slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[notify] Could not deliver a DM to ${String(telegramId)}: ${error.message}`);
    return false;
  }
}
async function notifyReceived(input) {
  const text = lang(input.language) === "am" ? "\u2705 <b>\u1270\u1240\u1265\u1208\u1293\u120D</b>\n\n\u121B\u1233\u12C8\u1242\u12EB\u1205 \u1260\u130D\u121D\u1308\u121B \u1230\u120D\u134D \u120B\u12ED \u1290\u12CD\u1362 \u130D\u121D\u1308\u121B\u12CD \u12A0\u1265\u12DB\u129B\u12CD\u1295 \u130A\u12DC \u1260\u12A0\u1295\u12F5 \u1230\u12D3\u1275 \u12CD\u1235\u1325 \u12EB\u120D\u1243\u120D\u1363 \u1232\u1273\u1270\u121D\u121D \u12A5\u12DA\u1205 \u12A5\u1290\u130D\u122D\u1203\u1208\u1201\u1362\n\n\u121B\u1295\u1290\u1275\u1205 \u1201\u120D\u130A\u12DC \u12E8\u1270\u1320\u1260\u1240 \u1290\u12CD\u1362" : "\u2705 <b>Received</b>\n\nYour confession is in the review queue. Reviews usually finish within an hour, and I will message you here the moment it is published.\n\nYou stay anonymous the whole time.";
  return deliver(input.telegramId, text);
}
async function notifyComment(input) {
  const isAm = lang(input.language) === "am";
  const quote = `<i>\u201C${escapeHtml(preview(input.body))}\u201D</i>`;
  const text = isAm ? `\u{1F4AC} <b>\u12A0\u12F2\u1235 \u1218\u120D\u1235</b>

\u12A0\u1295\u12F5 \u1230\u12CD \u1208\u121B\u1233\u12C8\u1242\u12EB\u1205 ${tag(input.number)} \u1218\u120D\u1235 \u1230\u1325\u1277\u120D\u1366

${quote}

\u1219\u1209 \u12CD\u12ED\u12ED\u1271\u1295 \u1208\u121B\u1295\u1260\u1265 \u121A\u1292 \u12A0\u1355\u1295 \u12AD\u1348\u1275\u1362 \u1235\u121D\u1205 \u1260\u132D\u122B\u123D \u12A0\u12ED\u1273\u12ED\u121D\u1362` : `\u{1F4AC} <b>New reply</b>

Someone replied to your confession ${tag(input.number)}:

${quote}

Open the Mini App to read the whole thread. Your name is never shown.`;
  return deliver(input.telegramId, text);
}
async function notifyPublished(input) {
  const isAm = lang(input.language) === "am";
  const text = isAm ? `\u2705 <b>\u121B\u1233\u12C8\u1242\u12EB\u1205 \u1273\u1275\u121F\u120D</b>

${tag(input.number)} \u1270\u1348\u1245\u12F6 \u12A0\u1201\u1295 \u1260\u134A\u12F0\u1209 \u120B\u12ED \u12ED\u1308\u129B\u120D\u1362

\u1260\u12A5\u121D\u1290\u1275\u1205 \u12A5\u1293\u1218\u1230\u130D\u1293\u1208\u1295\u1362 \u12A0\u1201\u1295\u121D \u121B\u1295\u1290\u1275\u1205 \u12E8\u1270\u1320\u1260\u1240 \u1290\u12CD\u1362` : `\u2705 <b>Your confession is live</b>

${tag(input.number)} was approved and is now in the feed.

Thank you for trusting us with it. You are still anonymous.`;
  return deliver(input.telegramId, text, { label: isAm ? "\u134A\u12F0\u1209\u1295 \u12AD\u1348\u1275" : "Open the feed", url: channelUrl() });
}
async function notifyNewConfessionToUsers(input) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  try {
    const users = await prisma.user.findMany({
      where: { telegramId: { gt: 0n } },
      select: { telegramId: true, language: true }
    });
    const audience = users.filter((user) => user.telegramId !== input.authorTelegramId);
    const url = miniAppUrl();
    for (let offset = 0; offset < audience.length; offset += 20) {
      const batch = audience.slice(offset, offset + 20);
      await Promise.allSettled(
        batch.map((user) => {
          const isAm = lang(user.language) === "am";
          const category = isAm ? input.categoryAm : input.categoryEn;
          const teaser = escapeHtml(preview(input.content));
          const text = isAm ? `\u{1F6A8} <b>\u12A0\u1235\u1278\u12B3\u12ED \u12DC\u1293</b>

<b>\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u1273\u1275\u121F\u120D \u2014 #${String(input.number).padStart(4, "0")}</b>
${category ? `
<b>\u121D\u12F5\u1265:</b> ${escapeHtml(category)}` : ""}

<i>\u201C${teaser}\u201D</i>` : `\u{1F6A8} <b>BREAKING NEWS</b>

<b>A new confession is live \u2014 #${String(input.number).padStart(4, "0")}</b>
${category ? `
<b>Topic:</b> ${escapeHtml(category)}` : ""}

<i>\u201C${teaser}\u201D</i>`;
          return deliver(user.telegramId, text, {
            label: isAm ? "\u{1F4D6} \u12A0\u1201\u1295 \u12A0\u1295\u1265\u1265" : "\u{1F4D6} Read now",
            url
          });
        })
      );
      if (offset + batch.length < audience.length) {
        await new Promise((resolve4) => setTimeout(resolve4, 1e3));
      }
    }
  } catch (error) {
    console.warn(`[notify] Could not broadcast a published confession: ${error.message}`);
  }
}
async function broadcastToUsers(input) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("Telegram bot is not configured.");
  const where = {
    telegramId: { gt: 0n },
    ...input.audience === "all" ? {} : { language: input.audience },
    ...input.cursor ? { id: { gt: input.cursor } } : {}
  };
  const targeted = await prisma.user.count({
    where: {
      telegramId: { gt: 0n },
      ...input.audience === "all" ? {} : { language: input.audience }
    }
  });
  const users = await prisma.user.findMany({
    where,
    select: { id: true, telegramId: true },
    orderBy: { id: "asc" },
    take: 20
  });
  const text = `<b>${escapeHtml(input.title.trim())}</b>

${escapeHtml(input.message.trim())}`;
  const results = await Promise.all(
    users.map(
      (user) => deliver(user.telegramId, text, {
        label: "\u2728 Open DBU Secret",
        url: miniAppUrl()
      })
    )
  );
  const sent = results.filter(Boolean).length;
  const done = users.length < 20;
  if (!done) await new Promise((resolve4) => setTimeout(resolve4, 1e3));
  return {
    targeted,
    processed: users.length,
    sent,
    failed: users.length - sent,
    nextCursor: users.at(-1)?.id ?? input.cursor,
    done
  };
}
async function notifyRejected(input) {
  const isAm = lang(input.language) === "am";
  const reason = input.reason ? `: ${escapeHtml(preview(input.reason, 220))}` : ".";
  const text = isAm ? `\u{1F4DD} <b>\u121B\u1233\u12C8\u1242\u12EB\u1205 \u12A0\u120D\u1273\u1270\u1218\u121D</b>

${tag(input.number)} \u1270\u1308\u121D\u130D\u121F\u120D \u1290\u1308\u122D \u130D\u1295 \u12E8\u121B\u1205\u1260\u1228\u1230\u1265 \u12F0\u1295\u1261\u1295 \u12A0\u120B\u121F\u120B\u121D${reason}

\u1235\u1208\u12A0\u1295\u1270 \u121D\u1295\u121D \u12A0\u120D\u1270\u130B\u122B\u121D\u1362 \u1260\u1348\u1208\u130D\u1205 \u130A\u12DC \u12A0\u12F2\u1235 \u121B\u1233\u12C8\u1242\u12EB \u1218\u120B\u12AD \u1275\u127D\u120B\u1208\u1205\u1362` : `\u{1F4DD} <b>Your confession was not published</b>

${tag(input.number)} was reviewed but does not meet the community rules${reason}

Nothing about you was shared. You can send a new one whenever you like.`;
  return deliver(input.telegramId, text);
}
async function notifyRevision(input) {
  const isAm = lang(input.language) === "am";
  const note = input.note ? `: ${escapeHtml(preview(input.note, 220))}` : ".";
  const text = isAm ? `\u270F\uFE0F <b>\u12A0\u1295\u12F5 \u1275\u1295\u123D \u121B\u1235\u1270\u12AB\u12A8\u12EB \u12EB\u1235\u1348\u120D\u130B\u120D</b>

\u1308\u121D\u130B\u121A\u12CD ${tag(input.number)} \u120B\u12ED \u121B\u1235\u1270\u12AB\u12A8\u12EB \u1320\u12ED\u124B\u120D${note}

\u12A5\u1295\u12F0\u1308\u1293 \u120D\u12AD \u12A5\u1293 \u12F0\u130D\u1218\u1295 \u12A5\u1295\u1308\u121D\u130D\u1218\u12CB\u1208\u1295\u1362` : `\u270F\uFE0F <b>A small change is needed</b>

A reviewer asked for an edit to ${tag(input.number)}${note}

Send it again and we will take another look.`;
  return deliver(input.telegramId, text);
}
async function notifyAdminsNewSubmission(input) {
  if (!env.TELEGRAM_BOT_TOKEN || env.ADMIN_TELEGRAM_IDS.length === 0) return;
  const cat = input.category ? escapeHtml(input.category) : "Other";
  const mediaNote = input.hasMedia ? " \xB7 \u{1F4CE} Attachment" : "";
  const excerpt = escapeHtml(preview(input.content, 200));
  const text = `\u{1F6CE}\uFE0F <b>New confession waiting for review</b>

<b>Topic:</b> ${cat}${mediaNote}

<i>\u201C${excerpt}\u201D</i>`;
  const reviewUrl = new URL(env.ADMIN_URL);
  reviewUrl.searchParams.set("review", input.confessionId);
  await Promise.allSettled(
    env.ADMIN_TELEGRAM_IDS.map(
      (id) => deliver(id, text, { label: "Review & decide", url: reviewUrl.toString() })
    )
  );
}
async function notifyAdminsNewReport(input) {
  if (!env.TELEGRAM_BOT_TOKEN || env.ADMIN_TELEGRAM_IDS.length === 0) return;
  const note = input.details ? `
<b>Details:</b> ${escapeHtml(preview(input.details, 180))}` : "";
  const text = `\u{1F6A9} <b>New report on ${tag(input.number)}</b>

<b>Reason:</b> ${escapeHtml(input.reason)}${note}`;
  await Promise.allSettled(
    env.ADMIN_TELEGRAM_IDS.map(
      (id) => deliver(id, text, { label: "Review in Staff Console", url: env.ADMIN_URL })
    )
  );
}

// apps/api/src/routes/confessions.ts
function isAdmin(req) {
  return activeAdmin(req).then(Boolean);
}
function identityFrom(req) {
  const raw = req.headers["x-telegram-init-data"];
  if (typeof raw === "string") {
    const telegram = verifyInitData(raw, env.TELEGRAM_BOT_TOKEN);
    if (telegram) return telegram;
  }
  const anonymous = req.headers["x-anonymous-id"];
  if (typeof anonymous === "string" && anonymous.trim()) {
    const hash = createHash("sha256").update(anonymous.trim()).digest("hex").slice(0, 15);
    return { telegramId: -BigInt(`0x${hash}`), language: "en", isTelegram: false };
  }
  return null;
}
function emptyTotals() {
  return { like: 0, dislike: 0, haha: 0, sad: 0, cry: 0 };
}
async function reactionTotals(confessionIds) {
  const totals = /* @__PURE__ */ new Map();
  if (confessionIds.length === 0) return totals;
  const groups = await prisma.$queryRaw`
    SELECT confession_id AS "confessionId", kind, COUNT(*)::int AS count
    FROM reactions
    WHERE confession_id IN (${src_exports.Prisma.join(confessionIds)})
    GROUP BY confession_id, kind
  `;
  for (const group of groups) {
    const entry = totals.get(group.confessionId) ?? emptyTotals();
    if (group.kind in entry) entry[group.kind] = group.count;
    totals.set(group.confessionId, entry);
  }
  return totals;
}
async function commentCounts(confessionIds) {
  const counts = /* @__PURE__ */ new Map();
  if (confessionIds.length === 0) return counts;
  const groups = await prisma.$queryRaw`
    SELECT confession_id AS "confessionId", COUNT(*)::int AS count
    FROM comments
    WHERE confession_id IN (${src_exports.Prisma.join(confessionIds)}) AND status = 'published'
    GROUP BY confession_id
  `;
  for (const group of groups) counts.set(group.confessionId, group.count);
  return counts;
}
function errorShape(code, message) {
  return { error: { code, message, requestId: "n/a" } };
}
var confessionRoutes = async (app) => {
  app.get("/", async (req) => {
    const q = req.query;
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));
    const admin = await isAdmin(req);
    const where = {
      status: admin && q.status ? q.status : "published",
      ...q.category ? { category: { slug: q.category } } : {}
    };
    const [items, total] = await Promise.all([
      prisma.confession.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { category: true }
      }),
      prisma.confession.count({ where })
    ]);
    const rows = items;
    const ids = rows.map((item) => item.id);
    const [reactions, comments] = await Promise.all([reactionTotals(ids), commentCounts(ids)]);
    return {
      items: await Promise.all(rows.map(async (item) => ({
        ...item,
        media: await mediaInfo(item.id),
        reactions: reactions.get(item.id) ?? emptyTotals(),
        comments: comments.get(item.id) ?? 0
      }))),
      total,
      page,
      pageSize
    };
  });
  app.get("/:id/media", async (req, reply) => {
    const { id } = req.params;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== "published" && !await isAdmin(req)) {
      return reply.status(404).send(errorShape("not_found", "That attachment is not available."));
    }
    return sendMedia(id, req, reply);
  });
  app.post("/", { bodyLimit: 29 * 1024 * 1024 }, async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try posting again."));
    }
    const parsed = submitConfessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", parsed.error.issues[0]?.message ?? "Invalid input"));
    }
    let media;
    try {
      media = parsed.data.media ? decodeMedia(parsed.data.media) : null;
    } catch (error) {
      return reply.status(400).send(errorShape("validation_error", error.message));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: {},
      create: { telegramId: identity.telegramId, language: identity.language }
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot post right now."));
    }
    const category = parsed.data.categorySlug ? await prisma.category.findUnique({ where: { slug: parsed.data.categorySlug } }) : null;
    const id = randomUUID2();
    if (media) await saveMedia(id, media);
    try {
      const confession = await prisma.confession.create({
        data: {
          id,
          content: parsed.data.content,
          language: parsed.data.language ?? identity.language,
          status: "pending",
          authorId: user.id,
          categoryId: category?.id ?? null
        },
        select: { id: true, status: true, createdAt: true }
      });
      if (identity.isTelegram) {
        void notifyReceived({ telegramId: user.telegramId, language: user.language });
      }
      void notifyAdminsNewSubmission({
        confessionId: confession.id,
        category: category?.nameEn ?? null,
        content: parsed.data.content,
        hasMedia: Boolean(media)
      });
      return reply.status(201).send(confession);
    } catch (error) {
      if (media) await removeMedia(id);
      throw error;
    }
  });
  app.post("/:id/reactions", async (req, reply) => {
    const { id } = req.params;
    const parsed = reactionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", "Pick like, dislike, haha, sad or cry."));
    }
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try reacting again."));
    }
    const confession = await prisma.confession.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: {},
      create: { telegramId: identity.telegramId, language: identity.language },
      select: { id: true, isBanned: true }
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot react right now."));
    }
    const open = await prisma.reaction.findMany({
      where: { confessionId: id, telegramId: identity.telegramId },
      select: { kind: true }
    });
    const hadThisKind = open.some((row) => row.kind === parsed.data.kind);
    const active = !hadThisKind;
    await prisma.$transaction(async (tx) => {
      await tx.reaction.deleteMany({ where: { confessionId: id, telegramId: identity.telegramId } });
      if (active) {
        await tx.reaction.create({
          data: { confessionId: id, telegramId: identity.telegramId, kind: parsed.data.kind }
        });
      }
    });
    const totals = (await reactionTotals([id])).get(id) ?? emptyTotals();
    return { active, kind: parsed.data.kind, reactions: totals };
  });
  app.get("/:id/comments", async (req, reply) => {
    const { id } = req.params;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession) return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    const items = await prisma.comment.findMany({
      where: { confessionId: id, status: "published" },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, content: true, createdAt: true }
    });
    return { items };
  });
  app.post("/:id/comments", async (req, reply) => {
    const { id } = req.params;
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", parsed.error.issues[0]?.message ?? "Invalid input"));
    }
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try commenting again."));
    }
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: {
        status: true,
        confessionNumber: true,
        author: { select: { id: true, telegramId: true, language: true } }
      }
    });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: {},
      create: { telegramId: identity.telegramId, language: identity.language },
      select: { id: true, isBanned: true }
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot comment right now."));
    }
    const comment = await prisma.comment.create({
      data: { confessionId: id, authorId: user.id, content: parsed.data.content },
      select: { id: true, content: true, createdAt: true }
    });
    if (identity.isTelegram && confession.author && confession.author.id !== user.id && confession.author.telegramId > 0n) {
      void notifyComment({
        telegramId: confession.author.telegramId,
        language: confession.author.language,
        number: confession.confessionNumber,
        body: parsed.data.content
      });
    }
    return reply.status(201).send(comment);
  });
  app.post("/:id/report", async (req, reply) => {
    const { id } = req.params;
    const body = req.body;
    const reasonMap = {
      identifies: "privacy_violation",
      harmful: "self_harm",
      spam: "other",
      explicit: "other",
      offtopic: "other"
    };
    const rawReason = typeof body?.reason === "string" ? body.reason.trim() : "";
    const mappedReason = reasonMap[rawReason] ?? rawReason;
    const parsed = reportSchema.safeParse({
      confessionId: id,
      reason: mappedReason,
      details: body?.note
    });
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", parsed.error.issues[0]?.message ?? "Invalid report."));
    }
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Open this app to report."));
    }
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { status: true, confessionNumber: true }
    });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: {},
      create: { telegramId: identity.telegramId, language: identity.language },
      select: { id: true }
    });
    const report = await prisma.report.create({
      data: {
        confessionId: id,
        reporterId: user.id,
        reason: parsed.data.reason,
        details: parsed.data.details
      },
      select: { id: true, status: true, createdAt: true }
    });
    void notifyAdminsNewReport({
      number: confession.confessionNumber,
      reason: parsed.data.reason,
      details: parsed.data.details ?? null
    });
    return reply.status(201).send(report);
  });
};

// apps/api/src/routes/moderation.ts
var DECISIONS = ["publish", "reject", "revise"];
function errorShape2(code, message) {
  return { error: { code, message, requestId: "n/a" } };
}
function cleanNote(value) {
  if (typeof value !== "string") return null;
  const note = value.trim();
  return note.length > 0 ? note.slice(0, 500) : null;
}
async function nextConfessionNumber() {
  const latest = await prisma.confession.aggregate({
    where: { confessionNumber: { not: null } },
    _max: { confessionNumber: true }
  });
  return (latest._max.confessionNumber ?? 0) + 1;
}
var moderationRoutes = async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await activeAdmin(req, reply)) return reply;
  });
  app.get("/queue", async () => {
    const items = await prisma.confession.findMany({
      where: { status: { in: ["pending", "under_review", "revision_requested"] } },
      orderBy: { createdAt: "asc" },
      include: {
        category: true,
        _count: { select: { reports: { where: { status: "open" } } } }
      }
    });
    return Promise.all(
      items.map(async (item) => ({
        ...item,
        openReports: item._count.reports,
        media: await mediaInfo(item.id)
      }))
    );
  });
  app.get("/history", async () => {
    return prisma.confession.findMany({
      where: { status: { in: ["published", "rejected", "removed"] } },
      orderBy: { updatedAt: "desc" },
      take: 40,
      include: { category: true }
    });
  });
  app.get("/broadcast/audience", async (req, reply) => {
    if (!await activeAdmin(req, reply, false, true)) return reply;
    const [all, en, am] = await Promise.all([
      prisma.user.count({ where: { telegramId: { gt: 0n } } }),
      prisma.user.count({ where: { telegramId: { gt: 0n }, language: { not: "am" } } }),
      prisma.user.count({ where: { telegramId: { gt: 0n }, language: "am" } })
    ]);
    return { all, en, am };
  });
  app.post("/broadcast", async (req, reply) => {
    if (!await activeAdmin(req, reply, false, true)) return reply;
    const body = req.body ?? {};
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const audience = body.audience;
    if (!title || title.length > 100) {
      return reply.status(400).send(errorShape2("validation_error", "Title must be between 1 and 100 characters."));
    }
    if (!message || message.length > 3900) {
      return reply.status(400).send(errorShape2("validation_error", "Message must be between 1 and 3900 characters."));
    }
    if (audience !== "all" && audience !== "en" && audience !== "am") {
      return reply.status(400).send(errorShape2("validation_error", "Choose all users, English, or Amharic."));
    }
    const cursor = body.cursor === null || body.cursor === void 0 ? null : body.cursor;
    if (cursor !== null && (typeof cursor !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor))) {
      return reply.status(400).send(errorShape2("validation_error", "Invalid broadcast cursor."));
    }
    try {
      const result = await broadcastToUsers({ title, message, audience, cursor });
      return { ok: true, ...result };
    } catch (error) {
      req.log.error(error);
      return reply.status(503).send(errorShape2("broadcast_unavailable", "The Telegram broadcast could not be completed."));
    }
  });
  app.post("/reports/:reportId/resolve", async (req, reply) => {
    const { reportId } = req.params;
    const actor = await activeAdmin(req, reply);
    if (!actor) return reply;
    const body = req.body ?? {};
    const action = body.action === "remove" ? "remove" : body.action === "dismiss" ? "dismiss" : null;
    if (!action) {
      return reply.status(400).send(errorShape2("validation_error", "Choose dismiss or remove."));
    }
    const existing = await prisma.report.findUnique({
      where: { id: reportId },
      select: { id: true, confessionId: true }
    });
    if (!existing) {
      return reply.status(404).send(errorShape2("not_found", "Report not found."));
    }
    await prisma.$transaction(async (tx) => {
      await tx.report.update({
        where: { id: reportId },
        data: { status: action === "remove" ? "resolved" : "dismissed", resolvedAt: /* @__PURE__ */ new Date() }
      });
      if (action === "remove") {
        await tx.confession.update({
          where: { id: existing.confessionId },
          data: { status: "removed" }
        });
        await tx.report.updateMany({
          where: { confessionId: existing.confessionId, status: "open" },
          data: { status: "resolved", resolvedAt: /* @__PURE__ */ new Date() }
        });
      }
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: action === "remove" ? "remove_reported_confession" : "dismiss_report",
          entity: "report",
          entityId: reportId
        }
      });
    });
    return { ok: true, id: reportId, action };
  });
  app.post("/:id/decision", async (req, reply) => {
    const { id } = req.params;
    const actor = await activeAdmin(req, reply);
    if (!actor) return reply;
    const body = req.body ?? {};
    const action = body.action;
    if (!DECISIONS.includes(action)) {
      return reply.status(400).send(errorShape2("validation_error", "Choose publish, reject or revise."));
    }
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        confessionNumber: true,
        content: true,
        category: { select: { nameEn: true, nameAm: true } },
        author: { select: { telegramId: true, language: true } }
      }
    });
    if (!confession) return reply.status(404).send(errorShape2("not_found", "That confession no longer exists."));
    if (confession.status === "published" || confession.status === "removed") {
      return reply.status(409).send(errorShape2("already_handled", "That confession was already handled."));
    }
    const reason = cleanNote(body.reason);
    const note = cleanNote(body.note) ?? reason;
    let number = confession.confessionNumber;
    if (action === "publish") {
      const publishedNumber = number ?? await nextConfessionNumber();
      number = publishedNumber;
      await prisma.$transaction(async (tx) => {
        await tx.confession.update({
          where: { id },
          data: { status: "published", confessionNumber: publishedNumber, moderatorNote: note, rejectionReason: null }
        });
        await tx.moderationAction.create({
          data: { confessionId: id, adminId: actor.id, action: "publish", note }
        });
        await tx.auditLog.create({
          data: { adminId: actor.id, action: "publish_confession", entity: "confession", entityId: id }
        });
      });
      if (confession.author && confession.author.telegramId > 0n) {
        void notifyPublished({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number: publishedNumber
        });
      }
      void notifyNewConfessionToUsers({
        number: publishedNumber,
        content: confession.content,
        categoryEn: confession.category?.nameEn ?? null,
        categoryAm: confession.category?.nameAm ?? null,
        authorTelegramId: confession.author?.telegramId ?? null
      });
    } else if (action === "reject") {
      await prisma.$transaction(async (tx) => {
        await tx.confession.update({
          where: { id },
          data: { status: "rejected", rejectionReason: reason, moderatorNote: note }
        });
        await tx.moderationAction.create({
          data: { confessionId: id, adminId: actor.id, action: "reject", note: reason ?? note }
        });
        await tx.auditLog.create({
          data: { adminId: actor.id, action: "reject_confession", entity: "confession", entityId: id }
        });
      });
      if (confession.author && confession.author.telegramId > 0n) {
        void notifyRejected({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number,
          reason
        });
      }
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.confession.update({
          where: { id },
          data: { status: "revision_requested", moderatorNote: note }
        });
        await tx.moderationAction.create({
          data: { confessionId: id, adminId: actor.id, action: "request_revision", note }
        });
        await tx.auditLog.create({
          data: { adminId: actor.id, action: "request_confession_revision", entity: "confession", entityId: id }
        });
      });
      if (confession.author && confession.author.telegramId > 0n) {
        void notifyRevision({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number,
          note
        });
      }
    }
    return { ok: true, id, action, status: action === "publish" ? "published" : action === "reject" ? "rejected" : "revision_requested", number };
  });
};

// apps/api/src/routes/reports.ts
var reportRoutes = async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await activeAdmin(req, reply)) return reply;
  });
  app.get("/", async (req) => {
    const q = req.query ?? {};
    const where = q.status === "all" ? {} : q.status === "resolved" ? { status: { in: ["resolved", "dismissed"] } } : { status: "open" };
    return prisma.report.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 80,
      include: {
        confession: {
          select: {
            id: true,
            confessionNumber: true,
            content: true,
            status: true,
            category: { select: { slug: true, nameEn: true, nameAm: true } }
          }
        }
      }
    });
  });
};

// apps/api/src/routes/analytics.ts
var analyticsRoutes = async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await activeAdmin(req, reply)) return reply;
  });
  app.get("/summary", async () => {
    const now = /* @__PURE__ */ new Date();
    const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1e3);
    const since7d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    const [users, confessions, published, pending, rejected, openReports, submissions24h, recentWeek, topicGroups, categories] = await Promise.all([
      prisma.user.count(),
      prisma.confession.count(),
      prisma.confession.count({ where: { status: "published" } }),
      prisma.confession.count({ where: { status: { in: ["pending", "under_review", "revision_requested"] } } }),
      prisma.confession.count({ where: { status: "rejected" } }),
      prisma.report.count({ where: { status: "open" } }),
      prisma.confession.count({ where: { createdAt: { gte: since24h } } }),
      prisma.confession.findMany({
        where: { createdAt: { gte: since7d } },
        select: { createdAt: true, status: true }
      }),
      prisma.confession.groupBy({
        by: ["categoryId"],
        _count: { _all: true }
      }),
      prisma.category.findMany({
        select: { id: true, slug: true, nameEn: true, nameAm: true },
        orderBy: { sortOrder: "asc" }
      })
    ]);
    const daysEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const daysAm = ["\u12A5\u1211", "\u1230\u129E", "\u121B\u12AD", "\u1228\u1261", "\u1210\u1219", "\u12D3\u122D", "\u1245\u12F3"];
    const buckets = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(since7d.getFullYear(), since7d.getMonth(), since7d.getDate() + i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      return {
        key,
        day: daysEn[d.getDay()] ?? "Day",
        dayAm: daysAm[d.getDay()] ?? "\u1240\u1295",
        value: 0,
        approved: 0,
        rejected: 0
      };
    });
    const bucketMap = new Map(buckets.map((b) => [b.key, b]));
    for (const row of recentWeek) {
      const d = new Date(row.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const b = bucketMap.get(key);
      if (!b) continue;
      b.value += 1;
      if (row.status === "published" || row.status === "approved") b.approved += 1;
      if (row.status === "rejected" || row.status === "removed") b.rejected += 1;
    }
    const catById = new Map(categories.map((c) => [c.id, c]));
    const topicMix = topicGroups.map((g) => {
      const cat = g.categoryId ? catById.get(g.categoryId) : null;
      return {
        slug: cat?.slug ?? "other",
        nameEn: cat?.nameEn ?? "Other",
        nameAm: cat?.nameAm ?? "\u120C\u120B",
        count: g._count._all
      };
    }).sort((a, b) => b.count - a.count);
    return {
      users,
      confessions,
      published,
      pending,
      rejected,
      openReports,
      submissions24h,
      activity7d: buckets.map(({ day, dayAm, value, approved, rejected: rej }) => ({
        day,
        dayAm,
        value,
        approved,
        rejected: rej
      })),
      topicMix
    };
  });
};

// apps/bot/src/index.ts
import { Telegraf, Markup, session } from "telegraf";
import { resolve as resolve2 } from "node:path";
import { fileURLToPath } from "node:url";

// packages/shared/src/index.ts
var ANON_ADJECTIVES = [
  "Quiet",
  "Amber",
  "Gentle",
  "Brave",
  "Silent",
  "Golden",
  "Curious",
  "Restless",
  "Kind",
  "Steady",
  "Hidden",
  "Honest",
  "Patient",
  "Bright",
  "Mellow",
  "Wandering",
  "Thoughtful",
  "Cheerful",
  "Serene",
  "Bold",
  "Warm",
  "Distant",
  "Dusty",
  "Lucky",
  "Clever",
  "Shy",
  "Calm",
  "Northern",
  "Sunny",
  "Humble"
];
var ANON_NOUNS = [
  "Cedar",
  "Lark",
  "River",
  "Wolf",
  "Falcon",
  "Pine",
  "Owl",
  "Hill",
  "Comet",
  "Dove",
  "Maple",
  "Fox",
  "Rain",
  "Star",
  "Breeze",
  "Stone",
  "Willow",
  "Sparrow",
  "Dawn",
  "Cloud",
  "Tiger",
  "Meadow",
  "Harbor",
  "Lantern",
  "Moss",
  "Raven",
  "Ocean",
  "Ember",
  "Wren",
  "Acacia"
];
function anonymousNameFor(seed) {
  let hash = 2166136261;
  const text = String(seed);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const adjective = ANON_ADJECTIVES[Math.abs(hash) % ANON_ADJECTIVES.length] ?? "Quiet";
  const noun = ANON_NOUNS[Math.abs(hash >> 8) % ANON_NOUNS.length] ?? "Cedar";
  const digits = String(100 + Math.abs(hash >> 16) % 900);
  return `${adjective} ${noun} ${digits}`;
}

// apps/bot/src/index.ts
var MIN_LEN = 10;
var DEFAULT_MINIAPP_URL = "https://dbu-secret-bot.vercel.app/";
function tr(lang2) {
  const en = {
    welcome: (name) => [
      `*DBU Secret* (@dbusecretbot)`,
      `_Say it. Nobody knows it was you._`,
      ``,
      `You are posting as *${name}* \u2014 a random name that is never linked to your Telegram account.`,
      ``,
      `Use the buttons below to write a confession or open the Mini App to read today's feed.`
    ].join("\n"),
    submitPrompt: `\u270D\uFE0F Send your confession in one message. You can write as much as you need (at least ${MIN_LEN} characters).

/cancel to stop.`,
    tooShort: `A confession needs at least ${MIN_LEN} characters. Try again, or /cancel.`,
    categoryPrompt: `Choose a category, or skip it.`,
    received: (ref) => `\u2705 Received \u2014 reference *${ref}*

Our reviewers will look at it before it appears in the channel. You stay anonymous.`,
    notAllowed: `You can't submit right now. If you think this is a mistake, contact the moderation team.`,
    cancelled: `Cancelled. Send /start whenever you want to begin again.`,
    name: (name) => `Your anonymous name is *${name}*.

It is generated on this device and cannot be traced back to your Telegram account.`,
    privacy: [
      `*Privacy*`,
      `\xB7 Moderation staff see a confession only after it is queued; they never see your Telegram name.`,
      `\xB7 We never publish your username, photo or phone number.`,
      `\xB7 Confessions are stored until deleted by the moderation policy.`
    ].join("\n"),
    help: [
      `*DBU Secret \u2014 commands*`,
      `/start \u2014 welcome and menu`,
      `/submit \u2014 write a confession`,
      `/name \u2014 your anonymous name`,
      `/notifications \u2014 what this bot messages you about`,
      `/privacy \u2014 how anonymity works`,
      `/cancel \u2014 stop the current confession`,
      `/lang_en \xB7 /lang_am \u2014 language`
    ].join("\n"),
    language: (l) => l === "am" ? `\u124B\u1295\u124B \u12C8\u12F0 \u12A0\u121B\u122D\u129B \u1270\u1240\u12ED\u122F\u120D\u1362` : `Language set to English.`,
    notifications: [
      `*Notifications from this bot*`,
      `I message you here \u2014 never in the channel \u2014 when:`,
      `\xB7 your confession reaches the review queue,`,
      `\xB7 a moderator publishes it or sends it back,`,
      `\xB7 someone replies to a confession you wrote.`,
      `\xB7 a new confession is published (breaking-news alert).`,
      ``,
      `Replies never show who answered, and nothing here reveals your Telegram name. Block this bot whenever you want the messages to stop.`
    ].join("\n")
  };
  const am = {
    welcome: (name) => [
      `*\u12F0\u1265\u1228 \u1265\u122D\u1203\u1295 \u121D\u1235\u1322\u122E\u127D*`,
      `_\u1260\u122B\u1235\u1205 \u1235\u121D \u1233\u12ED\u1206\u1295 \u1270\u1293\u1308\u122D\u1362_`,
      ``,
      `\u1260*${name}* \u1235\u121D \u1275\u133D\u134B\u1208\u1205 \u2014 \u12A8\u1274\u120C\u130D\u122B\u121D \u1218\u1208\u12EB\u1205 \u130B\u122D \u12E8\u121B\u12ED\u1308\u1293\u129D \u1260\u12D8\u1348\u1240\u12F0 \u12E8\u1270\u1218\u1228\u1320 \u1235\u121D\u1362`,
      ``,
      `\u12A8\u1273\u127D \u12EB\u1209\u1275\u1295 \u1241\u120D\u134E\u127D \u1260\u1218\u1320\u1240\u121D \u121D\u1235\u1322\u122D\u1205\u1295 \u133B\u134D \u12C8\u12ED\u121D \u121A\u1292 \u12A0\u1355\u1295 \u12A8\u134D\u1270\u1205 \u12E8\u12DB\u122C\u12CD\u1295 \u12A0\u1295\u1265\u1265\u1362`
    ].join("\n"),
    submitPrompt: `\u270D\uFE0F \u121B\u1233\u12C8\u1242\u12EB\u1205\u1295 \u1260\u12A0\u1295\u12F5 \u1218\u120D\u12A5\u12AD\u1275 \u120B\u12AD\u1362 \u12E8\u121A\u1348\u120D\u1308\u12CD\u1295 \u12EB\u1205\u120D \u1218\u133B\u134D \u1275\u127D\u120B\u1208\u1205 (\u1262\u12EB\u1295\u1235 ${MIN_LEN} \u134A\u12F0\u120B\u1275)\u1362

\u1208\u121B\u124B\u1228\u1325 /cancel\u1362`,
    tooShort: `\u121B\u1233\u12C8\u1242\u12EB \u1262\u12EB\u1295\u1235 ${MIN_LEN} \u134A\u12F0\u120B\u1275 \u12ED\u1348\u120D\u130B\u120D\u1362 \u12A5\u1295\u12F0\u1308\u1293 \u121E\u12AD\u122D \u12C8\u12ED\u121D /cancel\u1362`,
    categoryPrompt: `\u121D\u12F5\u1265 \u121D\u1228\u1325 \u12C8\u12ED\u121D \u12DD\u1208\u120D\u1362`,
    received: (ref) => `\u2705 \u12F0\u122D\u1237\u120D \u2014 \u121B\u1323\u1240\u123B *${ref}*

\u12A8\u1218\u1273\u1270\u1219 \u1260\u134A\u1275 \u1308\u121D\u130B\u121A\u12CE\u127D \u12ED\u1218\u1208\u12A8\u1271\u1273\u120D\u1362 \u121B\u1295\u1290\u1275\u1205 \u1270\u1320\u1265\u1246 \u12ED\u1246\u12EB\u120D\u1362`,
    notAllowed: `\u12A0\u1201\u1295 \u121B\u1233\u12C8\u1242\u12EB \u1218\u120B\u12AD \u12A0\u1275\u127D\u120D\u121D\u1362 \u1235\u1205\u1270\u1275 \u12A8\u1206\u1290 \u12E8\u130D\u121D\u1308\u121B \u1261\u12F5\u1291\u1295 \u12EB\u130D\u1299\u1362`,
    cancelled: `\u1270\u1230\u122D\u12DF\u120D\u1362 \u12A5\u1295\u12F0\u1308\u1293 \u1208\u1218\u1300\u1218\u122D /start \u120B\u12AD\u1362`,
    name: (name) => `\u12E8\u12A0\u1295\u1270 \u1235\u121D-\u12A0\u120D\u1263 \u1235\u121D *${name}* \u1290\u12CD\u1362

\u12A8\u1274\u120C\u130D\u122B\u121D \u1218\u1208\u12EB\u1205 \u130B\u122D \u120A\u1308\u1293\u129D \u12A0\u12ED\u127D\u120D\u121D\u1362`,
    privacy: [
      `*\u130D\u120B\u12CA\u1290\u1275*`,
      `\xB7 \u1308\u121D\u130B\u121A\u12CE\u127D \u12E8\u1274\u120C\u130D\u122B\u121D \u1235\u121D\u1205\u1295 \u12A0\u12EB\u12E9\u121D\u1362`,
      `\xB7 \u12E8\u1270\u1320\u1243\u121A \u1235\u121D\u1363 \u134E\u1276 \u12C8\u12ED\u121D \u1235\u120D\u12AD \u1241\u1325\u122D \u12A0\u1295\u1308\u120D\u133D\u121D\u1362`,
      `\xB7 \u121B\u1233\u12C8\u1242\u12EB\u12CE\u127D \u1260\u130D\u121D\u1308\u121B \u1218\u1218\u122A\u12EB\u12CD \u1218\u1220\u1228\u1275 \u12ED\u1240\u1218\u1323\u1209\u1362`
    ].join("\n"),
    help: [
      `*\u12F0\u1265\u1228 \u1265\u122D\u1203\u1295 \u121D\u1235\u1322\u122E\u127D \u2014 \u1275\u12D5\u12DB\u12DE\u127D*`,
      `/start \u2014 \u1218\u130D\u1262\u12EB\u1293 \u121D\u1293\u120C`,
      `/submit \u2014 \u121B\u1233\u12C8\u1242\u12EB \u133B\u134D`,
      `/name \u2014 \u1235\u121D-\u12A0\u120D\u1263 \u1235\u121D\u1205`,
      `/notifications \u2014 \u1266\u1271 \u1235\u1208\u121A\u120D\u12AB\u1278\u12CD \u1218\u120D\u12A5\u12AD\u1276\u127D`,
      `/privacy \u2014 \u121B\u1295\u1290\u1275 \u12A5\u1295\u12F4\u1275 \u12A5\u1295\u12F0\u121A\u1320\u1260\u1245`,
      `/cancel \u2014 \u1218\u133B\u134D \u12A0\u1241\u121D`,
      `/lang_en \xB7 /lang_am \u2014 \u124B\u1295\u124B`
    ].join("\n"),
    language: (l) => l === "am" ? `\u124B\u1295\u124B \u12C8\u12F0 \u12A0\u121B\u122D\u129B \u1270\u1240\u12ED\u122F\u120D\u1362` : `Language set to English.`,
    notifications: [
      `*\u12E8\u12DA\u1205 \u1266\u1275 \u121B\u1233\u12C8\u1242\u12EB\u12CE\u127D*`,
      `\u12A5\u12DA\u1205 \u1265\u127B \u12A5\u1290\u130D\u122D\u1203\u1208\u1201 \u2014 \u1260\u127B\u1293\u1209 \u12CD\u1235\u1325 \u12A0\u12ED\u12F0\u1208\u121D\u1366`,
      `\xB7 \u121B\u1233\u12C8\u1242\u12EB\u1205 \u12C8\u12F0 \u130D\u121D\u1308\u121B \u1230\u120D\u134D \u1232\u1308\u1263\u1363`,
      `\xB7 \u1308\u121D\u130B\u121A \u1232\u12EB\u1275\u121D \u12C8\u12ED\u121D \u1218\u120D\u1236 \u1232\u120D\u12AD\u1363`,
      `\xB7 \u12A0\u1295\u12F5 \u1230\u12CD \u1208\u133B\u134D\u12A8\u12CD \u121B\u1233\u12C8\u1242\u12EB \u1232\u1218\u120D\u1235\u1362`,
      `\xB7 \u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u1232\u1273\u1270\u121D (\u12A0\u1235\u1278\u12B3\u12ED \u12DC\u1293)\u1362`,
      ``,
      `\u1218\u120D\u1236\u127D \u121B\u1295 \u12A5\u1295\u12F0\u1218\u1208\u1230 \u12A0\u12EB\u1233\u12E9\u121D\u1363 \u12A5\u12DA\u1205\u121D \u12E8\u1274\u120C\u130D\u122B\u121D \u1235\u121D\u1205 \u12A0\u12ED\u1273\u12ED\u121D\u1362 \u1218\u120D\u12A5\u12AD\u1276\u1279\u1295 \u121B\u1246\u121D \u1235\u1275\u1348\u120D\u130D \u1266\u1271\u1295 \u12A0\u130D\u12F5\u1362`
    ].join("\n")
  };
  return lang2 === "am" ? am : en;
}
function mainMenu(lang2) {
  const miniAppUrl2 = process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL;
  const rows = [
    [Markup.button.webApp(lang2 === "am" ? "\u2728 DBU Secret \u12AD\u1348\u1275" : "\u2728 Open DBU Secret", miniAppUrl2)],
    [Markup.button.callback(lang2 === "am" ? "\u270D\uFE0F \u121B\u1233\u12C8\u1242\u12EB \u133B\u134D" : "\u270D\uFE0F Write a confession", "write")],
    [
      Markup.button.url(lang2 === "am" ? "\u{1F4D6} \u127B\u1293\u120D" : "\u{1F4D6} Channel", process.env.TELEGRAM_CHANNEL_URL ?? "https://t.me/dbuconfessions"),
      Markup.button.callback(lang2 === "am" ? "\u{1F512} \u130D\u120B\u12CA\u1290\u1275" : "\u{1F512} Privacy", "privacy")
    ],
    [Markup.button.callback(lang2 === "am" ? "\u{1F310} English" : "\u{1F310} \u12A0\u121B\u122D\u129B", "lang")]
  ];
  return Markup.inlineKeyboard(rows);
}
async function categoriesKeyboard(lang2) {
  const categories = await prisma.category.findMany({ orderBy: { sortOrder: "asc" } });
  const rows = categories.map((category) => [
    Markup.button.callback(lang2 === "am" ? category.nameAm : category.nameEn, `cat:${category.slug}`)
  ]);
  rows.push([Markup.button.callback(lang2 === "am" ? "\u12DD\u1208\u120D" : "Skip", "cat:skip")]);
  return Markup.inlineKeyboard(rows);
}
function createBot(token) {
  const bot = new Telegraf(token);
  bot.use(session({ defaultSession: () => ({}) }));
  async function userLanguage(ctx) {
    const existing = await prisma.user.findUnique({ where: { telegramId: ctx.from?.id ?? 0 } });
    return existing?.language === "am" ? "am" : "en";
  }
  async function showWelcome(ctx, lang2) {
    const name = anonymousNameFor(ctx.from?.id ?? 0);
    const copy = tr(lang2);
    await ctx.reply(copy.welcome(name), { parse_mode: "Markdown", ...mainMenu(lang2) });
  }
  async function startWriting(ctx, lang2) {
    ctx.session.submit = { language: lang2 };
    await ctx.reply(tr(lang2).submitPrompt, Markup.forceReply());
  }
  bot.start(async (ctx) => {
    if (!ctx.from) return;
    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from.id },
      update: {},
      create: { telegramId: ctx.from.id, language: "en" }
    });
    const lang2 = user.language === "am" ? "am" : "en";
    await showWelcome(ctx, lang2);
  });
  bot.command("menu", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await showWelcome(ctx, lang2);
  });
  bot.command("help", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await ctx.reply(tr(lang2).help, { parse_mode: "Markdown" });
  });
  bot.command("submit", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await startWriting(ctx, lang2);
  });
  bot.command("name", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await ctx.reply(tr(lang2).name(anonymousNameFor(ctx.from?.id ?? 0)), { parse_mode: "Markdown" });
  });
  bot.command("privacy", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await ctx.reply(tr(lang2).privacy, { parse_mode: "Markdown" });
  });
  bot.command("notifications", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await ctx.reply(tr(lang2).notifications, { parse_mode: "Markdown" });
  });
  bot.command("cancel", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    ctx.session.submit = void 0;
    await ctx.reply(tr(lang2).cancelled);
  });
  bot.command("lang_en", async (ctx) => {
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: "en" },
      create: { telegramId: ctx.from?.id ?? 0, language: "en" }
    });
    await ctx.reply(tr("en").language("en"));
  });
  bot.command("lang_am", async (ctx) => {
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: "am" },
      create: { telegramId: ctx.from?.id ?? 0, language: "am" }
    });
    await ctx.reply(tr("am").language("am"));
  });
  bot.action("write", async (ctx) => {
    await ctx.answerCbQuery();
    const lang2 = await userLanguage(ctx);
    await startWriting(ctx, lang2);
  });
  bot.action("privacy", async (ctx) => {
    await ctx.answerCbQuery();
    const lang2 = await userLanguage(ctx);
    await ctx.reply(tr(lang2).privacy, { parse_mode: "Markdown" });
  });
  bot.action("lang", async (ctx) => {
    const lang2 = await userLanguage(ctx) === "am" ? "en" : "am";
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: lang2 },
      create: { telegramId: ctx.from?.id ?? 0, language: lang2 }
    });
    await ctx.answerCbQuery();
    await ctx.reply(tr(lang2).language(lang2));
    await showWelcome(ctx, lang2);
  });
  bot.action(/^cat:(.+)$/, async (ctx) => {
    const slug = ctx.match[1] ?? "skip";
    const lang2 = await userLanguage(ctx);
    const state = ctx.session.submit;
    await ctx.answerCbQuery();
    const replyMessage = ctx.callbackQuery && "message" in ctx.callbackQuery && ctx.callbackQuery.message && "reply_to_message" in ctx.callbackQuery.message ? ctx.callbackQuery.message.reply_to_message : void 0;
    const content = state?.content ?? replyMessage?.text?.trim();
    if (!content || content.length < MIN_LEN) {
      await ctx.reply(lang2 === "am" ? "\u121B\u1233\u12C8\u1242\u12EB\u1205\u1295 \u133D\u1348\u1205 \u120B\u12AD\u1362" : "Write your confession first, then send it as a message.");
      return;
    }
    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: {},
      create: { telegramId: ctx.from?.id ?? 0, language: state?.language ?? lang2 }
    });
    if (user.isBanned) {
      ctx.session.submit = void 0;
      await ctx.reply(tr(lang2).notAllowed);
      return;
    }
    const category = slug === "skip" ? null : await prisma.category.findUnique({ where: { slug } });
    const confession = await prisma.confession.create({
      data: {
        content,
        language: state?.language ?? lang2,
        status: "pending",
        authorId: user.id,
        categoryId: category?.id
      }
    });
    ctx.session.submit = void 0;
    await ctx.reply(tr(lang2).received(confession.id.slice(0, 6).toUpperCase()), { parse_mode: "Markdown" });
    const adminIds = (process.env.ADMIN_TELEGRAM_IDS ?? process.env.VITE_ADMIN_IDS ?? "").split(",").map((v) => v.trim()).filter((v) => /^\d+$/.test(v));
    if (adminIds.length > 0) {
      const adminUrl = process.env.ADMIN_URL?.trim() || "https://dbu-secret-bot.vercel.app/admin";
      const reviewUrl = new URL(adminUrl);
      reviewUrl.searchParams.set("review", confession.id);
      const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const snippet = esc(content.replace(/\s+/g, " ").trim().slice(0, 200));
      const cat = esc(category?.nameEn ?? "Other");
      const msg = `\u{1F6CE}\uFE0F <b>New confession waiting for review</b>

<b>Topic:</b> ${cat}

<i>\u201C${snippet}\u201D</i>`;
      await Promise.allSettled(
        adminIds.map(
          (adminId) => bot.telegram.sendMessage(adminId, msg, {
            parse_mode: "HTML",
            ...Markup.inlineKeyboard([[Markup.button.url("Review & decide", reviewUrl.toString())]])
          })
        )
      );
    }
  });
  bot.on("text", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    const state = ctx.session.submit;
    const replyTo = "reply_to_message" in ctx.message ? ctx.message.reply_to_message : void 0;
    const isReplyToBot = Boolean(replyTo?.from?.is_bot);
    if (!state && !isReplyToBot) {
      await ctx.reply(tr(lang2).help, { parse_mode: "Markdown" });
      return;
    }
    const text = ctx.message.text.trim();
    const activeLang = state?.language ?? lang2;
    if (text.length < MIN_LEN) {
      await ctx.reply(tr(activeLang).tooShort, Markup.forceReply());
      return;
    }
    if (state) state.content = text;
    await ctx.reply(tr(activeLang).categoryPrompt, {
      reply_parameters: { message_id: ctx.message.message_id },
      ...await categoriesKeyboard(activeLang)
    });
  });
  return bot;
}
var isDirectRun = process.argv[1] !== void 0 && resolve2(process.argv[1]) === fileURLToPath(import.meta.url);
if (process.env.TELEGRAM_BOT_TOKEN && !process.env.VERCEL && isDirectRun) {
  const bot = createBot(process.env.TELEGRAM_BOT_TOKEN);
  if (process.env.BOT_MODE === "webhook" && process.env.WEBHOOK_URL) {
    bot.telegram.setWebhook(`${process.env.WEBHOOK_URL}/webhook`).then(() => {
      console.log("webhook set");
    });
  } else {
    bot.launch().then(() => console.log("bot polling started"));
  }
  process.once("SIGINT", () => bot.stop("SIGINT"));
  process.once("SIGTERM", () => bot.stop("SIGTERM"));
} else if (!process.env.VERCEL && isDirectRun) {
  console.warn("TELEGRAM_BOT_TOKEN not set; bot not started.");
}

// apps/api/src/routes/telegram.ts
var botInstance = null;
function getBot() {
  if (!botInstance && env.TELEGRAM_BOT_TOKEN) {
    botInstance = createBot(env.TELEGRAM_BOT_TOKEN);
  }
  return botInstance;
}
var telegramRoutes = async (app) => {
  app.post("/webhook", async (req, reply) => {
    const secret = req.headers["x-telegram-bot-api-secret-token"];
    if (env.TELEGRAM_WEBHOOK_SECRET && secret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return void reply.status(401).send({ error: { code: "unauthorized", message: "Bad secret", requestId: "n/a" } });
    }
    const bot = getBot();
    if (bot && req.body && typeof req.body === "object") {
      await bot.handleUpdate(req.body);
    }
    return { ok: true };
  });
};

// apps/api/src/routes/staff.ts
import { UserRole } from "@prisma/client";
import bcrypt2 from "bcryptjs";
var PAGE_SIZE = 25;
function errorShape3(code, message) {
  return { error: { code, message, requestId: "n/a" } };
}
var staffRoutes = async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await activeAdmin(req, reply)) return reply;
  });
  app.get("/users", async (req, reply) => {
    if (!await activeAdmin(req, reply, false, true)) return reply;
    const query = req.query ?? {};
    const search = query.search?.trim() ?? "";
    const status = query.status ?? "all";
    const pageValue = Number(query.page ?? 1);
    if (!["all", "active", "banned"].includes(status)) {
      return reply.status(400).send(errorShape3("validation_error", "Choose all, active, or banned users."));
    }
    if (!Number.isInteger(pageValue) || pageValue < 1 || pageValue > 1e6) {
      return reply.status(400).send(errorShape3("validation_error", "Page must be between 1 and 1,000,000."));
    }
    if (search && (!/^\d{1,19}$/.test(search) || BigInt(search) < 1n || BigInt(search) > 9223372036854775807n)) {
      return reply.status(400).send(errorShape3("validation_error", "Search with a Telegram numeric ID."));
    }
    const where = {
      telegramId: search ? BigInt(search) : { gt: 0n },
      ...status === "all" ? {} : { isBanned: status === "banned" }
    };
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (pageValue - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          telegramId: true,
          language: true,
          isBanned: true,
          createdAt: true,
          confessions: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { createdAt: true }
          },
          _count: { select: { confessions: true } }
        }
      })
    ]);
    return {
      items: users.map((user) => ({
        id: user.id,
        telegramId: String(user.telegramId),
        language: user.language,
        isBanned: user.isBanned,
        createdAt: user.createdAt,
        lastSubmitAt: user.confessions[0]?.createdAt ?? null,
        submissions: user._count.confessions
      })),
      total,
      page: pageValue,
      pageSize: PAGE_SIZE
    };
  });
  app.post("/users/:id/ban", async (req, reply) => {
    const { id } = req.params;
    const body = req.body ?? {};
    if (typeof body.banned !== "boolean") {
      return reply.status(400).send(errorShape3("validation_error", "Choose whether the user should be banned."));
    }
    const banned = body.banned;
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply.status(401).send(errorShape3("unauthorized", "Sign in required."));
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!user) return reply.status(404).send(errorShape3("not_found", "User not found."));
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { isBanned: banned } });
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: banned ? "ban_user" : "unban_user",
          entity: "user",
          entityId: id
        }
      });
    });
    return { ok: true, id, isBanned: banned };
  });
  app.get("/admins", async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    return prisma.admin.findMany({
      orderBy: [{ role: "desc" }, { createdAt: "asc" }],
      select: { id: true, username: true, role: true, isActive: true, createdAt: true }
    });
  });
  app.get("/activity", async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    return prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        action: true,
        entity: true,
        entityId: true,
        createdAt: true,
        admin: { select: { username: true } }
      }
    });
  });
  app.post("/admins", async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    const body = req.body ?? {};
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role = body.role;
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      return reply.status(400).send(errorShape3("validation_error", "Username must be 3\u201332 letters, numbers, dots, underscores or hyphens."));
    }
    if (password.length < 12 || password.length > 128) {
      return reply.status(400).send(errorShape3("validation_error", "Password must be 12\u2013128 characters."));
    }
    if (role !== "moderator" && role !== "admin") {
      return reply.status(400).send(errorShape3("validation_error", "Choose moderator or admin; super admins cannot be created here."));
    }
    if (await prisma.admin.findUnique({ where: { username }, select: { id: true } })) {
      return reply.status(409).send(errorShape3("already_exists", "That username is already in use."));
    }
    const passwordHash = await bcrypt2.hash(password, 12);
    const admin = await prisma.$transaction(async (tx) => {
      const created = await tx.admin.create({
        data: {
          username,
          passwordHash,
          role: role === "admin" ? UserRole.admin : UserRole.moderator
        },
        select: { id: true, username: true, role: true, isActive: true, createdAt: true }
      });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: "create_admin", entity: "admin", entityId: created.id }
      });
      return created;
    });
    return reply.status(201).send(admin);
  });
  app.patch("/admins/:id", async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    const { id } = req.params;
    const body = req.body ?? {};
    const hasActive = typeof body.isActive === "boolean";
    const hasRole = body.role === "moderator" || body.role === "admin";
    if (!hasActive && body.isActive !== void 0 || !hasRole && body.role !== void 0 || !hasActive && !hasRole) {
      return reply.status(400).send(errorShape3("validation_error", "Provide a valid active status or role."));
    }
    const existing = await prisma.admin.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true }
    });
    if (!existing) return reply.status(404).send(errorShape3("not_found", "Admin account not found."));
    if (existing.role === "super_admin" || existing.id === actor.id) {
      return reply.status(403).send(errorShape3("protected_account", "The super admin account cannot be changed here."));
    }
    const updateData = {
      ...hasActive ? { isActive: body.isActive === true } : {},
      ...hasRole ? { role: body.role === "admin" ? UserRole.admin : UserRole.moderator } : {}
    };
    const admin = await prisma.$transaction(async (tx) => {
      const updated = await tx.admin.update({
        where: { id },
        data: updateData,
        select: { id: true, username: true, role: true, isActive: true, createdAt: true }
      });
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: hasActive ? body.isActive ? "activate_admin" : "deactivate_admin" : "change_admin_role",
          entity: "admin",
          entityId: id
        }
      });
      return updated;
    });
    return admin;
  });
};

// apps/api/src/server.ts
async function buildApp() {
  const app = Fastify({ logger: true });
  await app.register(cors, { origin: env.APP_ORIGINS });
  await app.register(jwt, { secret: env.JWT_SECRET });
  app.addHook("onRequest", (req, _reply, done) => {
    req.requestId = randomUUID3();
    done();
  });
  app.setErrorHandler((err, req, reply) => {
    req.log.error(err);
    const status = err.statusCode ?? 500;
    void reply.status(status).send({
      error: {
        code: status === 500 ? "internal_error" : err.code ?? "request_error",
        message: status === 500 ? "Something went wrong." : err.message,
        requestId: req.requestId ?? "n/a"
      }
    });
  });
  app.get("/health", async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true };
  });
  await app.register(authRoutes, { prefix: "/api/v1/auth" });
  await app.register(confessionRoutes, { prefix: "/api/v1/confessions" });
  await app.register(moderationRoutes, { prefix: "/api/v1/moderation" });
  await app.register(reportRoutes, { prefix: "/api/v1/reports" });
  await app.register(analyticsRoutes, { prefix: "/api/v1/analytics" });
  await app.register(telegramRoutes, { prefix: "/api/v1/telegram" });
  await app.register(staffRoutes, { prefix: "/api/v1/staff" });
  return app;
}
var isDirectRun2 = process.argv[1] !== void 0 && resolve3(process.argv[1]) === fileURLToPath2(import.meta.url);
if (process.env.NODE_ENV !== "test" && !process.env.VERCEL && isDirectRun2) {
  buildApp().then((app) => app.listen({ port: env.PORT, host: "0.0.0.0" })).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

// apps/api/src/vercel.ts
var appPromise = null;
async function getApp() {
  if (!appPromise) {
    appPromise = buildApp().then(async (app) => {
      await app.ready();
      return app;
    });
  }
  return appPromise;
}
async function handler(req, res) {
  const app = await getApp();
  app.server.emit("request", req, res);
}
export {
  handler as default
};
