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
import { randomUUID as randomUUID4 } from "node:crypto";
import { resolve as resolve4 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// packages/database/src/index.ts
var src_exports = {};
__export(src_exports, {
  POSTING_LIMITS: () => POSTING_LIMITS,
  PUBLISHING_SETTING_ID: () => PUBLISHING_SETTING_ID,
  PostingLimitError: () => PostingLimitError,
  createPendingConfession: () => createPendingConfession,
  createPublishedConfession: () => createPublishedConfession,
  nextConfessionNumber: () => nextConfessionNumber,
  prisma: () => prisma,
  readAutoPublish: () => readAutoPublish
});
__reExport(src_exports, client_star);
import { PrismaClient } from "@prisma/client";
import * as client_star from "@prisma/client";
var prisma = new PrismaClient();
var CONFESSION_NUMBER_LOCK = 0x4442555345435245n;
async function takePostingLock(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CONFESSION_NUMBER_LOCK})`;
}
async function nextConfessionNumber(tx) {
  await takePostingLock(tx);
  const latest = await tx.confession.aggregate({
    where: { confessionNumber: { not: null } },
    _max: { confessionNumber: true }
  });
  return (latest._max.confessionNumber ?? 0) + 1;
}
var PUBLISHING_SETTING_ID = "publishing";
async function readAutoPublish() {
  try {
    const rows = await prisma.$queryRaw`
      SELECT config FROM bot_menu_settings WHERE id = ${PUBLISHING_SETTING_ID} LIMIT 1
    `;
    const config = rows[0]?.config;
    return config?.autoPublish === true;
  } catch (error) {
    console.warn(`[database] Could not read the Auto-post setting; treating it as off: ${error.message}`);
    return false;
  }
}
var POSTING_LIMITS = {
  burst: { max: 3, minutes: 10 },
  daily: { max: 10, minutes: 24 * 60 }
};
var PostingLimitError = class extends Error {
  limit;
  max;
  minutes;
  constructor(limit) {
    const { max, minutes } = POSTING_LIMITS[limit];
    super(`At most ${max} confessions in ${minutes} minutes.`);
    this.name = "PostingLimitError";
    this.limit = limit;
    this.max = max;
    this.minutes = minutes;
  }
};
async function checkPostingLimits(tx, authorId) {
  const now = Date.now();
  const since = (minutes) => now - minutes * 6e4;
  const recent = await tx.confession.findMany({
    where: { authorId, createdAt: { gte: new Date(since(POSTING_LIMITS.daily.minutes)) } },
    select: { createdAt: true }
  });
  const inBurst = recent.filter((post) => post.createdAt.getTime() >= since(POSTING_LIMITS.burst.minutes)).length;
  if (inBurst >= POSTING_LIMITS.burst.max) throw new PostingLimitError("burst");
  if (recent.length >= POSTING_LIMITS.daily.max) throw new PostingLimitError("daily");
}
async function createPublishedConfession(input) {
  return prisma.$transaction(async (tx) => {
    const number = await nextConfessionNumber(tx);
    if (input.authorId) await checkPostingLimits(tx, input.authorId);
    const confession = await tx.confession.create({
      data: { ...input, status: "published", confessionNumber: number }
    });
    return { confession, number };
  });
}
async function createPendingConfession(input) {
  return prisma.$transaction(async (tx) => {
    await takePostingLock(tx);
    if (input.authorId) await checkPostingLimits(tx, input.authorId);
    const confession = await tx.confession.create({ data: { ...input, status: "pending" } });
    return { confession };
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
var COMMENT_MAX_LENGTH = 2e3;
var COMMENT_FLOOD_LIMIT = { count: 15, windowMs: 6e4 };

// packages/validation/src/index.ts
var confessionContentSchema = z.string().trim().min(10, { message: "A confession must be at least 10 characters." }).max(1e4, { message: "A confession must be 10,000 characters or fewer." });
var categorySlugSchema = z.enum(CATEGORY_SLUGS);
var USER_GENDERS = ["male", "female"];
var userGenderSchema = z.enum(USER_GENDERS).nullable();
var anonymousUsernameSchema = z.string().trim().min(1, { message: "Choose a username." }).transform((value) => value.normalize("NFKC").replace(/\s+/g, " ")).pipe(z.string().min(1, { message: "Choose a username." }).max(24, { message: "Usernames must be 24 characters or fewer." }));
var submitConfessionSchema = z.object({
  content: z.string().trim().max(1e4, { message: "A confession must be 10,000 characters or fewer." }).default(""),
  categorySlug: categorySlugSchema.nullable().optional(),
  language: z.enum(LANGUAGES),
  media: z.object({
    mime: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime"]),
    data: z.string().min(1).max(28 * 1024 * 1024)
  }).optional(),
  /** A file already sent straight to storage with a presigned upload. */
  upload: z.object({
    id: z.string().uuid(),
    token: z.string().min(16).max(200)
  }).optional()
}).superRefine(({ content, media, upload }, ctx) => {
  if (content.length < 10 && !media && !upload) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["content"],
      message: "A text-only confession must be at least 10 characters. Add an image or video to post without text."
    });
  }
});
var editConfessionSchema = z.object({
  content: z.string().trim().max(1e4, { message: "A confession must be 10,000 characters or fewer." }),
  categorySlug: categorySlugSchema.nullable()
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
var COMMENT_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];
var COMMENT_VOICE_MIMES = ["audio/webm", "audio/ogg", "audio/mp4"];
var COMMENT_MEDIA_MIMES = [...COMMENT_PHOTO_MIMES, ...COMMENT_VOICE_MIMES];
function stripMimeParams(mime) {
  return mime.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}
var commentMediaSchema = z.object({
  mime: z.string().transform(stripMimeParams).pipe(z.enum(COMMENT_MEDIA_MIMES, { message: "Attach a JPG, PNG, WebP photo or WebM, OGG, MP4 voice note." })),
  data: z.string().min(1).max(45e5, { message: "That attachment is too large." }),
  seconds: z.number().int().min(1).max(60).optional()
});
var commentSchema = z.object({
  content: z.string().trim().max(COMMENT_MAX_LENGTH, { message: "Comments must be 2,000 characters or fewer." }).default(""),
  /** The comment this one answers. A reply to a reply joins the same thread. */
  replyToId: z.string().uuid({ message: "That comment is not available." }).optional(),
  /** Post as "Author" (only the confessor may). */
  asConfessor: z.boolean().optional(),
  /** Optional photo or voice note attachment. */
  media: commentMediaSchema.optional()
}).superRefine(({ content, media }, ctx) => {
  if (content.length < 1 && !media) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["content"],
      message: "Write something first."
    });
  }
});
var commentEditSchema = z.object({
  content: z.string().trim().min(1, { message: "Write something first." }).max(COMMENT_MAX_LENGTH, { message: "Comments must be 2,000 characters or fewer." })
});
var commentListQuerySchema = z.object({
  /** Go on after this comment (the previous page's last). */
  cursor: z.string().uuid({ message: "That comment is not available." }).optional(),
  /** Only comments written at or after this time (a live check). */
  since: z.string().datetime({ message: "That time is not valid." }).optional()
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
var MAX_ATTEMPTS = 8;
var WINDOW_MS = 10 * 60 * 1e3;
var MAX_TRACKED_KEYS = 5e3;
var DUMMY_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
var attempts = /* @__PURE__ */ new Map();
function getBucket(key, now) {
  const bucket = attempts.get(key);
  if (!bucket) return null;
  if (bucket.resetAt <= now) {
    attempts.delete(key);
    return null;
  }
  return bucket;
}
function retryAfterSeconds(ipKey, userKey, now) {
  let maxRemaining = 0;
  for (const key of [ipKey, userKey]) {
    const bucket = getBucket(key, now);
    if (bucket && bucket.count >= MAX_ATTEMPTS) {
      maxRemaining = Math.max(maxRemaining, Math.ceil((bucket.resetAt - now) / 1e3));
    }
  }
  return maxRemaining > 0 ? maxRemaining : null;
}
function recordFailure(key, now) {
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
var authRoutes = async (app) => {
  app.get("/me", async (req, reply) => {
    const admin = await activeAdmin(req, reply);
    if (!admin) return reply;
    return admin;
  });
  app.post("/login", async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return void reply.status(400).send({ error: { code: "validation_error", message: parsed.error.message, requestId: "n/a" } });
    }
    const now = Date.now();
    const ipKey = `ip:${req.ip || "unknown"}`;
    const userKey = `user:${parsed.data.username.trim().toLowerCase()}`;
    const blockedFor = retryAfterSeconds(ipKey, userKey, now);
    if (blockedFor !== null) {
      reply.header("Retry-After", String(blockedFor));
      return void reply.status(429).send({
        error: {
          code: "rate_limited",
          message: "Too many sign-in attempts. Wait a few minutes and try again.",
          requestId: "n/a"
        }
      });
    }
    const admin = await prisma.admin.findUnique({ where: { username: parsed.data.username } });
    const passwordMatches = bcrypt.compareSync(parsed.data.password, admin?.passwordHash ?? DUMMY_HASH);
    if (!admin || !admin.isActive || !passwordMatches) {
      recordFailure(ipKey, now);
      recordFailure(userKey, now);
      return void reply.status(401).send({ error: { code: "unauthorized", message: "Invalid credentials", requestId: "n/a" } });
    }
    attempts.delete(ipKey);
    attempts.delete(userKey);
    const token = app.jwt.sign({ sub: admin.id, role: admin.role }, { expiresIn: "8h" });
    return { token, admin: { id: admin.id, username: admin.username, role: admin.role } };
  });
};

// apps/api/src/telegramAuth.ts
import { createHmac, timingSafeEqual } from "node:crypto";
function profileText(value) {
  if (typeof value !== "string") return null;
  const text = value.trim().slice(0, 64);
  return text || null;
}
function telegramProfileData(identity) {
  if (!identity.profile) return {};
  return {
    telegramUsername: identity.profile.username,
    telegramFirstName: identity.profile.firstName,
    telegramLastName: identity.profile.lastName
  };
}
function parseInitData(initData) {
  const params = /* @__PURE__ */ new Map();
  for (const [key, value] of new URLSearchParams(initData)) {
    if (params.has(key)) return null;
    params.set(key, value);
  }
  return params;
}
function verifyInitData(initData, botToken2, maxAgeSeconds = 86400) {
  if (!initData || initData.length > 16384 || !botToken2) return null;
  const params = parseInitData(initData);
  if (!params) return null;
  const hash = params.get("hash");
  if (!hash || !/^[a-f\d]{64}$/i.test(hash)) return null;
  const dataCheckString = [...params.entries()].filter(([key]) => key !== "hash").sort(([a2], [b2]) => a2 < b2 ? -1 : a2 > b2 ? 1 : 0).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken2).digest();
  const expected = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const authDate = Number(params.get("auth_date") ?? 0);
  const now = Date.now() / 1e3;
  if (!Number.isSafeInteger(authDate) || authDate <= 0 || authDate > now + 300 || now - authDate > maxAgeSeconds) return null;
  const rawUser = params.get("user");
  if (!rawUser) return null;
  let parsedUser;
  try {
    parsedUser = JSON.parse(rawUser);
  } catch {
    return null;
  }
  if (!parsedUser || typeof parsedUser !== "object" || Array.isArray(parsedUser)) return null;
  const user = parsedUser;
  if (!Number.isSafeInteger(user.id) || user.id <= 0) return null;
  return {
    telegramId: BigInt(user.id),
    language: user.language_code === "am" ? "am" : "en",
    isTelegram: true,
    profile: {
      // The console builds t.me links from it, so only Telegram's own username format is kept.
      username: typeof user.username === "string" && /^[A-Za-z0-9_]{4,32}$/.test(user.username) ? user.username : null,
      firstName: profileText(user.first_name),
      lastName: profileText(user.last_name)
    }
  };
}

// apps/api/src/requestIdentity.ts
import { createHash } from "node:crypto";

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

// apps/api/src/requestIdentity.ts
var ANON_MIN = 8;
var ANON_MAX = 128;
function identityFrom(req) {
  const raw = req.headers["x-telegram-init-data"];
  if (typeof raw === "string" && raw.trim().length > 0) {
    return verifyInitData(raw, env.TELEGRAM_BOT_TOKEN);
  }
  const anonymous = req.headers["x-anonymous-id"];
  if (typeof anonymous !== "string") return null;
  const trimmed = anonymous.trim();
  if (trimmed.length < ANON_MIN || trimmed.length > ANON_MAX) return null;
  const hash = createHash("sha256").update(trimmed).digest("hex").slice(0, 15);
  return { telegramId: -BigInt(`0x${hash}`), language: "en", isTelegram: false };
}

// apps/api/src/routes/confessions.ts
import { randomUUID as randomUUID3 } from "node:crypto";

// apps/api/src/media.ts
import { createHmac as createHmac2, randomUUID, timingSafeEqual as timingSafeEqual2 } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
var MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime"];
var MB = 1024 * 1024;
var MEDIA_LIMITS = { image: 10 * MB, video: 20 * MB };
var UNSUPPORTED = "Choose a JPG, PNG, WebP, MP4 or WebM file.";
var MISMATCH = "The file contents do not match its format. Choose another file.";
var MediaError = class extends Error {
};
function isMediaMime(value) {
  return typeof value === "string" && MEDIA_TYPES.includes(value);
}
function mediaKind(mime) {
  return mime.startsWith("image/") ? "image" : "video";
}
function sizeProblem(kind, size) {
  if (!Number.isSafeInteger(size) || size <= 0) return "This file is empty. Choose another file.";
  if (size > MEDIA_LIMITS[kind]) {
    return kind === "image" ? "Images must be 10 MB or smaller." : "Videos must be 20 MB or smaller.";
  }
  return null;
}
function signatureMatches(mime, bytes) {
  switch (mime) {
    case "image/jpeg":
      return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    case "image/png":
      return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case "image/webp":
      return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "image/gif":
      return bytes.toString("ascii", 0, 6) === "GIF87a" || bytes.toString("ascii", 0, 6) === "GIF89a";
    case "video/mp4":
    case "video/quicktime":
      return bytes.toString("ascii", 4, 8) === "ftyp";
    case "video/webm":
      return bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
    default:
      return false;
  }
}
function decodeMedia(media) {
  if (!isMediaMime(media.mime)) throw new MediaError(UNSUPPORTED);
  if (media.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(media.data)) {
    throw new MediaError("The attachment could not be read.");
  }
  const bytes = Buffer.from(media.data, "base64");
  const type = mediaKind(media.mime);
  const problem = sizeProblem(type, bytes.length);
  if (problem) throw new MediaError(problem);
  if (!signatureMatches(media.mime, bytes)) throw new MediaError(MISMATCH);
  return { bytes, info: { type, mime: media.mime, size: bytes.length } };
}
function s3Settings() {
  const env2 = process.env;
  if (env2.MEDIA_STORAGE === "disk") return null;
  const own = Boolean(env2.MEDIA_S3_ENDPOINT);
  const endpoint = own ? env2.MEDIA_S3_ENDPOINT : env2.AWS_ENDPOINT_URL_S3;
  const accessKeyId = own ? env2.MEDIA_S3_ACCESS_KEY_ID : env2.AWS_ACCESS_KEY_ID;
  const secretAccessKey = own ? env2.MEDIA_S3_SECRET_ACCESS_KEY : env2.AWS_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    region: (own ? env2.MEDIA_S3_REGION : env2.AWS_REGION) || "us-east-2",
    bucket: env2.MEDIA_BUCKET || "confession-media"
  };
}
var current = null;
function objectStore() {
  const settings = s3Settings();
  if (!settings) return null;
  const fingerprint = [settings.endpoint, settings.region, settings.accessKeyId, settings.secretAccessKey, settings.bucket].join("\n");
  if (current?.fingerprint !== fingerprint) {
    infoCache.clear();
    current = {
      fingerprint,
      settings,
      client: new S3Client({
        endpoint: settings.endpoint,
        region: settings.region,
        credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
        // Neon only supports path-style addressing.
        forcePathStyle: true,
        // Recent SDKs add CRC32 checksums by default. A browser using a presigned
        // URL cannot send them, and the bucket does not need them.
        requestChecksumCalculation: "WHEN_REQUIRED",
        responseChecksumValidation: "WHEN_REQUIRED"
      })
    };
  }
  return current;
}
function mediaStorage() {
  return objectStore() ? "object-storage" : "disk";
}
function checkId(id) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error("Invalid media identifier");
}
function objectKey(id) {
  checkId(id);
  return `confessions/${id}`;
}
function directory() {
  return resolve(process.env.MEDIA_DIR ?? (process.env.VERCEL ? "/tmp/confession-media" : "var/confession-media"));
}
function filePath(id) {
  checkId(id);
  return join(directory(), id);
}
function isMissing(error) {
  const e = error;
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
}
var infoCache = /* @__PURE__ */ new Map();
var FOUND_TTL_MS = 10 * 60 * 1e3;
var MISSING_TTL_MS = 30 * 60 * 1e3;
function remember(id, value) {
  if (infoCache.size >= 5e3) infoCache.clear();
  infoCache.set(id, { value, expires: Date.now() + (value ? FOUND_TTL_MS : MISSING_TTL_MS) });
  return value;
}
async function saveMedia(id, media) {
  const store = objectStore();
  if (store) {
    await store.client.send(
      new PutObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id), Body: media.bytes, ContentType: media.info.mime })
    );
    remember(id, media.info);
    return;
  }
  const folder = directory();
  await mkdir(folder, { recursive: true, mode: 448 });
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
  const store = objectStore();
  if (store) {
    infoCache.delete(id);
    await store.client.send(new DeleteObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }));
    return;
  }
  await rm(filePath(id), { force: true });
}
async function diskInfo(id) {
  let handle;
  try {
    handle = await open(filePath(id), "r");
    const header = Buffer.alloc(32);
    await handle.read(header, 0, header.length, 0);
    const mime = header.toString("ascii").split("\n")[0];
    if (!isMediaMime(mime)) return null;
    const { size } = await handle.stat();
    return { type: mediaKind(mime), mime, size: size - Buffer.byteLength(`${mime}
`) };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  } finally {
    await handle?.close();
  }
}
async function mediaInfo(id) {
  const store = objectStore();
  if (!store) return diskInfo(id);
  const cached = infoCache.get(id);
  if (cached && cached.expires > Date.now()) return cached.value;
  try {
    const head = await store.client.send(new HeadObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }));
    const mime = head.ContentType;
    return remember(id, isMediaMime(mime) ? { type: mediaKind(mime), mime, size: head.ContentLength } : null);
  } catch (error) {
    if (isMissing(error)) return remember(id, null);
    console.warn(`[media] could not read attachment details for ${id}: ${error.message}`);
    return null;
  }
}
var SIGNING_WINDOW_MS = 60 * 60 * 1e3;
function signedViewUrl(store, id) {
  const signingDate = new Date(Math.floor(Date.now() / SIGNING_WINDOW_MS) * SIGNING_WINDOW_MS);
  return getSignedUrl(
    store.client,
    new GetObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }),
    { expiresIn: 2 * SIGNING_WINDOW_MS / 1e3, signingDate }
  );
}
async function mediaForStaff(id) {
  const info = await mediaInfo(id);
  if (!info) return null;
  const store = objectStore();
  if (!store) return info;
  try {
    return { ...info, url: await signedViewUrl(store, id) };
  } catch (error) {
    console.warn(`[media] could not sign a link for ${id}: ${error.message}`);
    return info;
  }
}
async function readMedia(id) {
  const info = await mediaInfo(id);
  if (!info) return null;
  const store = objectStore();
  if (store) {
    try {
      const object = await store.client.send(new GetObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }));
      const body = object.Body;
      if (!body?.transformToByteArray) return null;
      return { bytes: Buffer.from(await body.transformToByteArray()), info };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }
  try {
    const raw = await readFile(filePath(id));
    return { bytes: raw.subarray(Buffer.byteLength(`${info.mime}
`)), info };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
async function sendMedia(id, req, reply) {
  const info = await mediaInfo(id);
  if (!info) return reply.code(404).send({ error: { message: "Attachment not found." } });
  const store = objectStore();
  if (store) {
    const location = await signedViewUrl(store, id);
    return reply.code(302).header("Cache-Control", "private, max-age=300").header("Location", location).send();
  }
  const offset = Buffer.byteLength(`${info.mime}
`);
  const size = info.size ?? 0;
  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  reply.header("Accept-Ranges", "bytes").header("X-Content-Type-Options", "nosniff").header("Cache-Control", "private, no-store").type(info.mime);
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || !match[1] && !match[2]) return reply.code(416).header("Content-Range", `bytes */${size}`).send();
    start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start > end || start >= size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return reply.code(416).header("Content-Range", `bytes */${size}`).send();
    }
    reply.code(206).header("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  return reply.header("Content-Length", end - start + 1).send(createReadStream(filePath(id), { start: offset + start, end: offset + end }));
}
var UPLOAD_URL_TTL_SECONDS = 15 * 60;
var UPLOAD_TOKEN_TTL_SECONDS = 60 * 60;
function uploadRequestProblem(mime, size) {
  if (!isMediaMime(mime)) return UNSUPPORTED;
  return sizeProblem(mediaKind(mime), typeof size === "number" ? size : Number.NaN);
}
function uploadSignature(secret, id, owner, expires) {
  return createHmac2("sha256", secret).update(`media-upload
${id}
${owner}
${expires}`).digest("base64url");
}
async function createUploadSlot(input) {
  const store = objectStore();
  if (!store) return null;
  const id = randomUUID();
  const url = await getSignedUrl(
    store.client,
    new PutObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id), ContentType: input.mime, ContentLength: input.size }),
    { expiresIn: UPLOAD_URL_TTL_SECONDS, signableHeaders: /* @__PURE__ */ new Set(["content-type", "content-length"]) }
  );
  const expires = Math.floor(Date.now() / 1e3) + UPLOAD_TOKEN_TTL_SECONDS;
  return {
    mode: "direct",
    id,
    url,
    method: "PUT",
    headers: { "Content-Type": input.mime },
    token: `${expires}.${uploadSignature(input.secret, id, input.owner, expires)}`,
    expiresAt: new Date(expires * 1e3).toISOString()
  };
}
function verifyUploadToken(token, id, owner, secret, now = Date.now()) {
  const [rawExpires, signature, extra] = token.split(".");
  if (!rawExpires || !signature || extra !== void 0 || !/^\d{1,12}$/.test(rawExpires)) return false;
  const expires = Number(rawExpires);
  if (expires * 1e3 < now) return false;
  const expected = Buffer.from(uploadSignature(secret, id, owner, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual2(expected, given);
}
async function claimUpload(id) {
  const store = objectStore();
  if (!store) throw new MediaError("Attachments are unavailable right now. Remove the file or try again later.");
  const Bucket = store.settings.bucket;
  const Key = objectKey(id);
  let head;
  try {
    head = await store.client.send(new HeadObjectCommand({ Bucket, Key }));
  } catch (error) {
    if (isMissing(error)) throw new MediaError("The attachment did not finish uploading. Attach it again and resend.");
    throw error;
  }
  const mime = head.ContentType;
  const size = head.ContentLength ?? 0;
  let problem = isMediaMime(mime) ? sizeProblem(mediaKind(mime), size) : UNSUPPORTED;
  if (!problem && isMediaMime(mime)) {
    const start = await store.client.send(new GetObjectCommand({ Bucket, Key, Range: "bytes=0-15" }));
    const bytes = Buffer.from(await start.Body?.transformToByteArray() ?? []);
    if (!signatureMatches(mime, bytes)) problem = MISMATCH;
  }
  if (problem || !isMediaMime(mime)) {
    infoCache.delete(id);
    await store.client.send(new DeleteObjectCommand({ Bucket, Key })).catch(() => void 0);
    throw new MediaError(problem ?? UNSUPPORTED);
  }
  return remember(id, { type: mediaKind(mime), mime, size });
}

// apps/api/src/commentMedia.ts
import { join as join3 } from "node:path";

// apps/api/src/objectStorage.ts
import { createReadStream as createReadStream2 } from "node:fs";
import { mkdir as mkdir2, open as open2, readFile as readFile2, rename as rename2, rm as rm2, writeFile as writeFile2 } from "node:fs/promises";
import { dirname, join as join2, resolve as resolve2 } from "node:path";
import { randomUUID as randomUUID2 } from "node:crypto";
import {
  DeleteObjectCommand as DeleteObjectCommand2,
  GetObjectCommand as GetObjectCommand2,
  HeadObjectCommand as HeadObjectCommand2,
  PutObjectCommand as PutObjectCommand2,
  S3Client as S3Client2
} from "@aws-sdk/client-s3";
import { getSignedUrl as getSignedUrl2 } from "@aws-sdk/s3-request-presigner";
function s3Settings2() {
  const env2 = process.env;
  const own = Boolean(env2.MEDIA_S3_ENDPOINT || env2.MEDIA_S3_ACCESS_KEY_ID || env2.MEDIA_S3_SECRET_ACCESS_KEY);
  if (env2.MEDIA_STORAGE === "disk" || !own && env2.VERCEL) return null;
  const endpoint = own ? env2.MEDIA_S3_ENDPOINT : env2.AWS_ENDPOINT_URL_S3;
  const accessKeyId = own ? env2.MEDIA_S3_ACCESS_KEY_ID : env2.AWS_ACCESS_KEY_ID;
  const secretAccessKey = own ? env2.MEDIA_S3_SECRET_ACCESS_KEY : env2.AWS_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    region: (own ? env2.MEDIA_S3_REGION : env2.AWS_REGION) || "us-east-2",
    bucket: env2.MEDIA_BUCKET || "confession-media"
  };
}
var current2 = null;
function objectStore2() {
  const settings = s3Settings2();
  if (!settings) return null;
  const fingerprint = [settings.endpoint, settings.region, settings.accessKeyId, settings.secretAccessKey, settings.bucket].join("\n");
  if (current2?.fingerprint !== fingerprint) {
    current2 = {
      fingerprint,
      settings,
      client: new S3Client2({
        endpoint: settings.endpoint,
        region: settings.region,
        credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
        forcePathStyle: true,
        requestChecksumCalculation: "WHEN_REQUIRED",
        responseChecksumValidation: "WHEN_REQUIRED"
      })
    };
  }
  return current2;
}
function mediaDirectory() {
  return resolve2(process.env.MEDIA_DIR ?? (process.env.VERCEL ? "/tmp/confession-media" : "var/confession-media"));
}
function isObjectMissing(error) {
  const e = error;
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
}
var SIGNING_WINDOW_MS2 = 60 * 60 * 1e3;
function signedUrlForKey(store, key) {
  const signingDate = new Date(Math.floor(Date.now() / SIGNING_WINDOW_MS2) * SIGNING_WINDOW_MS2);
  return getSignedUrl2(
    store.client,
    new GetObjectCommand2({ Bucket: store.settings.bucket, Key: key }),
    { expiresIn: 2 * SIGNING_WINDOW_MS2 / 1e3, signingDate }
  );
}
async function saveObjectBytes(key, diskPath, mime, bytes) {
  const store = objectStore2();
  if (store) {
    await store.client.send(
      new PutObjectCommand2({ Bucket: store.settings.bucket, Key: key, Body: bytes, ContentType: mime })
    );
    return;
  }
  await mkdir2(dirname(diskPath), { recursive: true, mode: 448 });
  const temporary = join2(dirname(diskPath), `.tmp-${randomUUID2()}`);
  try {
    await writeFile2(temporary, Buffer.concat([Buffer.from(`${mime}
`), bytes]), { mode: 384, flag: "wx" });
    await rename2(temporary, diskPath);
  } finally {
    await rm2(temporary, { force: true });
  }
}
async function removeObjectBytes(key, diskPath) {
  const store = objectStore2();
  if (store) {
    await store.client.send(new DeleteObjectCommand2({ Bucket: store.settings.bucket, Key: key }));
    return;
  }
  await rm2(diskPath, { force: true });
}
async function headDiskObject(diskPath) {
  let handle;
  try {
    handle = await open2(diskPath, "r");
    const header = Buffer.alloc(64);
    await handle.read(header, 0, header.length, 0);
    const mime = header.toString("ascii").split("\n")[0] ?? "";
    if (!mime) return null;
    const { size } = await handle.stat();
    return { mime, size: size - Buffer.byteLength(`${mime}
`) };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  } finally {
    await handle?.close();
  }
}
async function headStoreObject(key) {
  const store = objectStore2();
  if (!store) return null;
  try {
    const head = await store.client.send(new HeadObjectCommand2({ Bucket: store.settings.bucket, Key: key }));
    return { mime: head.ContentType, size: head.ContentLength };
  } catch (error) {
    if (isObjectMissing(error)) return null;
    throw error;
  }
}
async function readObjectBytes(key, diskPath, mime) {
  const store = objectStore2();
  if (store) {
    try {
      const object = await store.client.send(new GetObjectCommand2({ Bucket: store.settings.bucket, Key: key }));
      const body = object.Body;
      if (!body?.transformToByteArray) return null;
      return Buffer.from(await body.transformToByteArray());
    } catch (error) {
      if (isObjectMissing(error)) return null;
      throw error;
    }
  }
  try {
    const raw = await readFile2(diskPath);
    return raw.subarray(Buffer.byteLength(`${mime}
`));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
async function streamDiskObject(diskPath, mime, size, req, reply) {
  const offset = Buffer.byteLength(`${mime}
`);
  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  reply.header("Accept-Ranges", "bytes").header("X-Content-Type-Options", "nosniff").header("Cache-Control", "private, no-store").type(mime);
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || !match[1] && !match[2]) return reply.code(416).header("Content-Range", `bytes */${size}`).send();
    start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start > end || start >= size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return reply.code(416).header("Content-Range", `bytes */${size}`).send();
    }
    reply.code(206).header("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  return reply.header("Content-Length", end - start + 1).send(createReadStream2(diskPath, { start: offset + start, end: offset + end }));
}

// apps/api/src/commentMedia.ts
var MB2 = 1024 * 1024;
var COMMENT_MEDIA_LIMITS = {
  photo: 3 * MB2,
  voice: 2 * MB2
};
var UNSUPPORTED2 = "Attach a JPG, PNG, WebP photo or WebM, OGG, MP4 voice note.";
var MISMATCH2 = "The attachment contents do not match its format. Choose another file.";
var CommentMediaError = class extends Error {
};
function isCommentMediaMime(value) {
  return typeof value === "string" && COMMENT_MEDIA_MIMES.includes(value);
}
function commentMediaKind(mime) {
  return COMMENT_PHOTO_MIMES.includes(mime) ? "photo" : "voice";
}
function checkCommentId(id) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error("Invalid comment media identifier");
}
function commentObjectKey(id) {
  checkCommentId(id);
  return `comments/${id}`;
}
function commentFilePath(id) {
  checkCommentId(id);
  return join3(mediaDirectory(), "comments", id);
}
function commentSignatureMatches(mime, bytes) {
  if (bytes.length < 12) return false;
  switch (mime) {
    case "image/jpeg":
      return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    case "image/png":
      return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case "image/webp":
      return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "audio/webm":
      return bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
    case "audio/ogg":
      return bytes.toString("ascii", 0, 4) === "OggS";
    case "audio/mp4":
      return bytes.toString("ascii", 4, 8) === "ftyp";
    default:
      return false;
  }
}
function decodeCommentMedia(input) {
  const mime = stripMimeParams(input.mime);
  if (!isCommentMediaMime(mime)) throw new CommentMediaError(UNSUPPORTED2);
  if (input.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) {
    throw new CommentMediaError("The attachment could not be read.");
  }
  const bytes = Buffer.from(input.data, "base64");
  const kind = commentMediaKind(mime);
  if (bytes.length <= 0) throw new CommentMediaError("This file is empty. Choose another file.");
  if (bytes.length > COMMENT_MEDIA_LIMITS[kind]) {
    throw new CommentMediaError(kind === "photo" ? "Photos must be 3 MB or smaller." : "Voice notes must be 2 MB or smaller.");
  }
  if (!commentSignatureMatches(mime, bytes)) throw new CommentMediaError(MISMATCH2);
  const seconds = kind === "voice" && typeof input.seconds === "number" ? Math.max(1, Math.min(60, Math.round(input.seconds))) : void 0;
  return { bytes, info: { kind, mime, size: bytes.length, seconds } };
}
async function saveCommentMedia(id, media) {
  await saveObjectBytes(commentObjectKey(id), commentFilePath(id), media.info.mime, media.bytes);
}
async function removeCommentMedia(id) {
  await removeObjectBytes(commentObjectKey(id), commentFilePath(id));
}
async function commentMediaInfo(id) {
  const store = objectStore2();
  if (!store) {
    const disk = await headDiskObject(commentFilePath(id));
    if (!disk || !isCommentMediaMime(disk.mime)) return null;
    return { kind: commentMediaKind(disk.mime), mime: disk.mime, size: disk.size };
  }
  try {
    const head = await headStoreObject(commentObjectKey(id));
    if (!head || !isCommentMediaMime(head.mime)) return null;
    return { kind: commentMediaKind(head.mime), mime: head.mime, size: head.size ?? 0 };
  } catch (error) {
    console.warn(`[commentMedia] could not read attachment details for ${id}: ${error.message}`);
    return null;
  }
}
async function commentMediaLink(id) {
  const store = objectStore2();
  if (!store) return void 0;
  try {
    return await signedUrlForKey(store, commentObjectKey(id));
  } catch (error) {
    console.warn(`[commentMedia] could not sign link for ${id}: ${error.message}`);
    return void 0;
  }
}
async function readCommentMedia(id) {
  const info = await commentMediaInfo(id);
  if (!info) return null;
  const bytes = await readObjectBytes(commentObjectKey(id), commentFilePath(id), info.mime);
  if (!bytes) return null;
  return { bytes, info };
}
async function sendCommentMedia(id, req, reply) {
  const info = await commentMediaInfo(id);
  if (!info) return reply.code(404).send({ error: { message: "Attachment not found." } });
  const store = objectStore2();
  if (store) {
    const location = await signedUrlForKey(store, commentObjectKey(id));
    return reply.code(302).header("Cache-Control", "private, max-age=300").header("Location", location).send();
  }
  return streamDiskObject(commentFilePath(id), info.mime, info.size, req, reply);
}

// apps/api/src/miniApp.ts
function miniAppUrl() {
  return process.env.MINIAPP_URL?.trim() || "https://dbu-secret-bot.vercel.app/";
}
function miniAppPostUrl(number) {
  const base = miniAppUrl();
  if (!number) return base;
  const url = new URL(base);
  url.searchParams.set("post", String(number));
  return url.toString();
}
function miniAppCommentUrl(number, commentId) {
  if (!number) return miniAppUrl();
  const url = new URL(miniAppPostUrl(number));
  url.searchParams.set("comment", commentId);
  return url.toString();
}

// apps/api/src/reactionStats.ts
var REACTION_KINDS2 = ["like", "dislike", "haha", "sad", "cry"];
function noReactions() {
  return { total: 0, byKind: { like: 0, dislike: 0, haha: 0, sad: 0, cry: 0 } };
}
async function reactionsReceived(authorIds) {
  const totals = /* @__PURE__ */ new Map();
  if (authorIds.length === 0) return totals;
  const rows = await prisma.$queryRaw`
    SELECT c.author_id AS "authorId", r.kind AS kind, COUNT(*)::int AS count
    FROM reactions r
    JOIN confessions c ON c.id = r.confession_id
    WHERE c.author_id IN (${src_exports.Prisma.join(authorIds)})
      AND c.status::text IN ('published', 'approved')
    GROUP BY c.author_id, r.kind
  `;
  for (const row of rows) {
    const entry = totals.get(row.authorId) ?? noReactions();
    totals.set(row.authorId, entry);
    if (REACTION_KINDS2.includes(row.kind)) {
      entry.byKind[row.kind] += row.count;
      entry.total += row.count;
    }
  }
  return totals;
}

// apps/api/src/queueDetails.ts
function emptyTally() {
  return { total: 0, published: 0, rejected: 0, removed: 0, waiting: 0 };
}
async function postTallies(authorIds) {
  const tallies = /* @__PURE__ */ new Map();
  if (authorIds.length === 0) return tallies;
  const groups = await prisma.confession.groupBy({
    by: ["authorId", "status"],
    where: { authorId: { in: authorIds } },
    _count: { _all: true }
  });
  for (const group of groups) {
    if (!group.authorId) continue;
    const posts = tallies.get(group.authorId) ?? emptyTally();
    tallies.set(group.authorId, posts);
    const count = group._count._all;
    posts.total += count;
    if (group.status === "published" || group.status === "approved") posts.published += count;
    else if (group.status === "rejected") posts.rejected += count;
    else if (group.status === "removed") posts.removed += count;
    else posts.waiting += count;
  }
  return tallies;
}
async function authorSummaries(authorIds, identify) {
  const summaries = /* @__PURE__ */ new Map();
  if (authorIds.length === 0) return summaries;
  const [users, tallies, reactions] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: authorIds } },
      select: {
        id: true,
        telegramId: true,
        isBanned: true,
        createdAt: true,
        telegramUsername: true,
        telegramFirstName: true,
        telegramLastName: true
      }
    }),
    postTallies(authorIds),
    identify ? reactionsReceived(authorIds) : Promise.resolve(/* @__PURE__ */ new Map())
  ]);
  for (const user of users) {
    const telegram = user.telegramId > 0n;
    summaries.set(user.id, {
      source: telegram ? "telegram" : "web",
      joinedAt: user.createdAt.toISOString(),
      banned: user.isBanned,
      posts: tallies.get(user.id) ?? emptyTally(),
      // Web visitors have nothing to identify them by.
      ...identify && telegram ? {
        identity: {
          userId: user.id,
          username: user.telegramUsername,
          name: [user.telegramFirstName, user.telegramLastName].filter(Boolean).join(" ") || null,
          telegramId: String(user.telegramId),
          reactions: reactions.get(user.id)?.total ?? 0
        }
      } : {}
    });
  }
  return summaries;
}
async function describeQueue(items, identify = false) {
  const authorIds = [...new Set(items.map((item) => item.authorId).filter((id) => Boolean(id)))];
  const authors = await authorSummaries(authorIds, identify);
  return Promise.all(
    items.map(async ({ authorId, ...item }) => ({
      ...item,
      openReports: item._count.reports,
      media: await mediaForStaff(item.id),
      author: authorId ? authors.get(authorId) ?? null : null
    }))
  );
}

// apps/api/src/telegramApi.ts
var BOT_API = "https://api.telegram.org";
var MAX_RETRY_AFTER_S = 10;
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function visibleLength(html) {
  return html.replace(/<[^>]*>/g, "").replace(/&(?:lt|gt|amp|quot);/g, "_").length;
}
async function callOnce(method, body, timeoutMs, logTag) {
  try {
    const response = await fetch(`${BOT_API}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      ...body instanceof FormData ? { body } : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
      signal: AbortSignal.timeout(timeoutMs)
    });
    const answer = await response.json().catch(() => null);
    if (answer?.ok) return answer;
    console.warn(`[${logTag}] Telegram refused ${method} (${response.status}): ${answer?.description ?? "no details"}`);
    return {
      ok: false,
      description: answer?.description,
      error_code: answer?.error_code ?? response.status,
      parameters: answer?.parameters
    };
  } catch (error) {
    console.warn(`[${logTag}] Could not call ${method}: ${error.message}`);
    return { ok: false };
  }
}
async function callTelegram(method, body, timeoutMs, logTag) {
  const answer = await callOnce(method, body, timeoutMs, logTag);
  const wait = answer.parameters?.retry_after;
  if (answer.error_code !== 429 || wait === void 0 || wait > MAX_RETRY_AFTER_S) return answer;
  await new Promise((resolve5) => setTimeout(resolve5, wait * 1e3));
  return callOnce(method, body, timeoutMs, logTag);
}
function refusedByChat(answer) {
  return answer.error_code === 403 || /chat not found|PEER_ID_INVALID/i.test(answer.description ?? "");
}
var EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a"
};
var AS_DOCUMENT = { method: "sendDocument", field: "document" };
function preferredMethod(mime) {
  if (mime === "image/gif") return { method: "sendAnimation", field: "animation" };
  if (mime.startsWith("image/")) return { method: "sendPhoto", field: "photo" };
  if (mime === "audio/ogg" || mime === "audio/mp4") return { method: "sendVoice", field: "voice" };
  if (mime === "audio/webm" || mime === "video/webm") return AS_DOCUMENT;
  return { method: "sendVideo", field: "video" };
}
function fileIdOf(result) {
  const sizes = result?.photo;
  const single = (key) => result?.[key]?.file_id;
  return sizes?.at(-1)?.file_id ?? single("video") ?? single("animation") ?? single("voice") ?? single("document") ?? null;
}
var ReusableAttachment = class {
  file;
  fileName;
  logTag;
  copy = null;
  /** `name` is the file name people see, without the extension. */
  constructor(file, name, logTag) {
    this.file = file;
    this.fileName = `${name}.${EXTENSIONS[file.info.mime] ?? "bin"}`;
    this.logTag = logTag;
  }
  /** True once Telegram holds a copy, so further sends don't upload the file again. */
  get uploaded() {
    return this.copy !== null;
  }
  async send(chatId, caption, keyboard3) {
    if (this.copy) {
      const { via, fileId } = this.copy;
      const answer = await callTelegram(
        via.method,
        { chat_id: chatId, [via.field]: fileId, caption, parse_mode: "HTML", ...keyboard3 ? { reply_markup: keyboard3 } : {} },
        15e3,
        this.logTag
      );
      if (answer.ok) return "sent";
      if (refusedByChat(answer)) return "chat-refused";
      if (answer.error_code !== 400) return "not-sent";
    }
    const preferred = preferredMethod(this.file.info.mime);
    for (const via of preferred === AS_DOCUMENT ? [AS_DOCUMENT] : [preferred, AS_DOCUMENT]) {
      const form = new FormData();
      form.append("chat_id", chatId);
      form.append(via.field, new Blob([new Uint8Array(this.file.bytes)], { type: this.file.info.mime }), this.fileName);
      form.append("caption", caption);
      form.append("parse_mode", "HTML");
      if (keyboard3) form.append("reply_markup", JSON.stringify(keyboard3));
      if (via.method === "sendVideo") form.append("supports_streaming", "true");
      if (via.method === "sendVoice" && this.file.info.seconds) form.append("duration", String(this.file.info.seconds));
      const answer = await callTelegram(via.method, form, 6e4, this.logTag);
      if (answer.ok) {
        const fileId = fileIdOf(answer.result);
        if (fileId) this.copy = { via, fileId };
        return "sent";
      }
      if (refusedByChat(answer)) return "chat-refused";
    }
    return "file-refused";
  }
};

// apps/api/src/userAliases.ts
import { randomInt } from "node:crypto";
var adjectives = ["Quiet", "Amber", "Gentle", "Brave", "Golden", "Curious", "Kind", "Bright", "Calm", "Lucky"];
var nouns = ["Cedar", "River", "Falcon", "Willow", "Comet", "Maple", "Lantern", "Wren", "Acacia", "Sparrow"];
function usernameKey(alias) {
  return alias.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}
function randomUsername() {
  const adjective = adjectives[randomInt(adjectives.length)] ?? "Quiet";
  const noun = nouns[randomInt(nouns.length)] ?? "Cedar";
  return `${adjective} ${noun} ${randomInt(1e5, 1e6)}`;
}
function isUniqueConflict(error) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002");
}
async function ensureUsername(userId) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { alias: true }
    });
    if (user?.alias) return user.alias;
    const alias = randomUsername();
    const key = usernameKey(alias);
    try {
      const owner = await prisma.$queryRaw`
        SELECT user_id AS "userId" FROM username_claims WHERE alias_key = ${key}
      `;
      if (owner[0] && owner[0].userId !== userId) continue;
      if (!owner[0]) {
        await prisma.$executeRaw`
          INSERT INTO username_claims (alias_key, alias, user_id) VALUES (${key}, ${alias}, ${userId})
        `;
      }
      const updated = await prisma.user.updateMany({
        where: { id: userId, alias: null },
        data: { alias, aliasKey: key }
      });
      if (updated.count === 1) return alias;
      const current3 = await prisma.user.findUnique({
        where: { id: userId },
        select: { alias: true }
      });
      if (current3?.alias) return current3.alias;
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
    }
  }
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { alias: true }
  });
  if (existing?.alias) return existing.alias;
  throw new Error("Could not allocate a unique username after multiple attempts.");
}
var UsernameTakenError = class extends Error {
};
async function updateUsername(userId, alias) {
  const key = usernameKey(alias);
  await prisma.$transaction(async (tx) => {
    const claims = await tx.$queryRaw`
      SELECT user_id AS "userId" FROM username_claims WHERE alias_key = ${key}
    `;
    const claim = claims[0];
    if (claim && claim.userId !== userId) throw new UsernameTakenError();
    if (!claim) {
      await tx.$executeRaw`
        INSERT INTO username_claims (alias_key, alias, user_id) VALUES (${key}, ${alias}, ${userId})
      `;
    }
    await tx.user.update({
      where: { id: userId },
      data: { alias, aliasKey: key }
    });
  });
}

// apps/api/src/adminAlerts.ts
var CAPTION_LIMIT = 1024;
var TEXT_LIMIT = 3500;
var CONTINUATION_HEADING = 100;
var WAITING = ["pending", "under_review", "revision_requested"];
var ZONE = "Africa/Addis_Ababa";
var SOURCES = {
  bot: "Bot chat",
  miniapp: "Mini App in Telegram",
  web: "Website, not signed in with Telegram"
};
var MEDIA_LABELS = {
  "image/jpeg": "Photo \xB7 JPG",
  "image/png": "Photo \xB7 PNG",
  "image/webp": "Photo \xB7 WebP",
  "image/gif": "GIF animation",
  "video/mp4": "Video \xB7 MP4",
  "video/webm": "Video \xB7 WebM",
  "video/quicktime": "Video \xB7 MOV"
};
var ATTACHMENT_FAILED = "\u26A0\uFE0F <i>The attachment could not be shown in Telegram. Open it from the console with the button below.</i>";
var dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});
var dateOnly = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" });
function reference(confessionId) {
  return confessionId.slice(0, 6).toUpperCase();
}
function sizeLabel(bytes) {
  if (!bytes || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
function mediaLabel(media) {
  const kind = MEDIA_LABELS[media.mime] ?? (media.type === "image" ? "Photo" : "Video");
  return [kind, sizeLabel(media.size)].filter(Boolean).join(" \xB7 ");
}
function reportsLabel(count) {
  if (count === 0) return "no open reports";
  return count === 1 ? "1 open report" : `${count} open reports`;
}
function authorLines(author) {
  if (!author) return ["\u{1F464} <b>Author:</b> unknown, the account no longer exists"];
  const lines = ["\u{1F464} <b>Author</b> <i>(admins only)</i>", `<b>Shown to students as:</b> ${escapeHtml(author.shownAs ?? "not set yet")}`];
  if (author.telegramId > 0n) {
    const handle = author.username ? `@${escapeHtml(author.username)}` : "no @username";
    lines.push(`<b>Telegram:</b> ${[handle, author.name ? escapeHtml(author.name) : null].filter(Boolean).join(" \xB7 ")}`);
    lines.push(`<b>Telegram ID:</b> <code>${author.telegramId}</code>`);
  } else {
    lines.push("<b>Telegram:</b> none, this is a web visitor");
  }
  const posts = author.posts;
  lines.push(
    `<b>Joined:</b> ${dateOnly.format(author.joinedAt)} \xB7 ${author.banned ? "\u26D4 Banned" : "Active"}`,
    `<b>History:</b> ${posts.total} sent \xB7 ${posts.published} published \xB7 ${posts.rejected} rejected \xB7 ${posts.removed} removed \xB7 ${posts.waiting} waiting`,
    `<b>Reactions received:</b> ${author.reactions}`
  );
  return lines;
}
function details(input) {
  const live = input.status === "published";
  const category = input.category ? `${escapeHtml(input.category.nameEn)} \xB7 ${escapeHtml(input.category.nameAm)}` : "None (shown as Other)";
  const heading = live ? ["\u{1F4E2} <b>New confession published</b>", input.number ? `#${String(input.number).padStart(4, "0")}` : null].filter(Boolean).join(" \xB7 ") : "\u{1F4E5} <b>New confession waiting for review</b>";
  return [
    heading,
    `<b>Ref</b> <code>${reference(input.confessionId)}</code> \xB7 ${dateTime.format(input.createdAt)} (Addis Ababa)`,
    "",
    `\u{1F3F7} <b>Category:</b> ${category}`,
    `\u{1F310} <b>Language:</b> ${input.language === "am" ? "Amharic" : "English"}`,
    `\u{1F4F1} <b>Sent from:</b> ${SOURCES[input.source]}`,
    `\u{1F4CE} <b>Attachment:</b> ${input.media ? mediaLabel(input.media) : input.mediaUnreadable ? "Could not be loaded" : "None"}`,
    live ? `\u{1F6A9} <b>Reports:</b> ${reportsLabel(input.openReports)}` : `\u23F3 <b>Queue:</b> ${input.waiting} waiting \xB7 ${reportsLabel(input.openReports)}`,
    "",
    ...authorLines(input.author)
  ].join("\n");
}
function splitText(text, firstLimit, restLimit) {
  const parts = [];
  let rest = text;
  let limit = Math.max(200, firstLimit);
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const lineBreak = window.lastIndexOf("\n");
    const space = window.lastIndexOf(" ");
    let cut = lineBreak >= limit * 0.6 ? lineBreak + 1 : space >= limit * 0.6 ? space + 1 : limit;
    const previous = rest.charCodeAt(cut - 1);
    if (previous >= 55296 && previous <= 56319) cut -= 1;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
    limit = restLimit;
  }
  parts.push(rest);
  return parts;
}
function consoleLink(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}
function writerLabel(author) {
  if (author.telegramId > 0n) return author.username ? `@${author.username}` : author.name ?? `Telegram user ${author.telegramId}`;
  return author.shownAs ?? "Web visitor";
}
function keyboard(input) {
  const link = (params) => consoleLink(input.consoleUrl, params);
  const author = input.author;
  const authorRow = author ? [
    // The Users page finds a Telegram account by its ID; web visitors can't be searched for.
    ...author.telegramId > 0n ? [{ text: "\u{1F464} Author\u2019s account", url: link({ section: "users", search: String(author.telegramId) }) }] : [],
    { text: "\u{1F4AC} Their replies", url: link({ section: "replies", user: author.userId, name: writerLabel(author) }) }
  ] : [];
  const reports = { text: input.openReports > 0 ? `\u{1F6A9} Reports \xB7 ${input.openReports}` : "\u{1F6A9} Reports", url: link({ section: "reports" }) };
  if (input.status === "published") {
    return [
      [{ text: "\u{1F440} View in the app", url: miniAppPostUrl(input.number) }],
      [{ text: "\u{1F5C2} Remove or manage in History", url: link({ section: "history" }) }],
      ...authorRow.length > 0 ? [authorRow] : [],
      [reports, { text: "\u{1F4CA} Overview", url: link({ section: "overview" }) }]
    ];
  }
  return [
    [{ text: "\u{1F6E1}\uFE0F Review this confession", url: link({ review: input.confessionId }) }],
    [
      { text: "\u2705 Approve", url: link({ review: input.confessionId, reviewAction: "publish" }) },
      { text: "\u274C Reject", url: link({ review: input.confessionId, reviewAction: "reject" }) }
    ],
    ...authorRow.length > 0 ? [authorRow] : [],
    [{ text: `\u{1F4CB} Queue \xB7 ${input.waiting}`, url: link({ section: "queue" }) }, reports],
    [
      { text: "\u{1F4CA} Overview", url: link({ section: "overview" }) },
      { text: "\u{1F5C2} History", url: link({ section: "history" }) }
    ]
  ];
}
function adminAlertMessages(input) {
  const ref = reference(input.confessionId);
  const head = details(input);
  const content = input.content;
  const heading = content ? `\u{1F4DD} <b>Full text</b> \xB7 ${Array.from(content).length.toLocaleString("en-US")} characters` : "\u{1F4DD} <b>Text:</b> No text, attachment only";
  const whole = content ? `${head}

${heading}
<blockquote>${escapeHtml(content)}</blockquote>` : `${head}

${heading}`;
  let texts;
  if (!content) {
    texts = [whole];
  } else {
    const opening = `${head}

${heading}
`;
    const parts = splitText(content, TEXT_LIMIT - visibleLength(opening), TEXT_LIMIT - CONTINUATION_HEADING);
    texts = parts.map(
      (part, index) => index === 0 ? `${opening}<blockquote>${escapeHtml(part)}</blockquote>` : `\u{1F4DD} <b>Full text, continued (${index + 1}/${parts.length})</b> \xB7 Ref <code>${ref}</code>
<blockquote>${escapeHtml(part)}</blockquote>`
    );
  }
  const caption = input.media && visibleLength(whole) <= CAPTION_LIMIT ? whole : null;
  const mediaCaption = input.media && !caption ? `\u{1F4CE} <b>${mediaLabel(input.media)}</b> \xB7 Ref <code>${ref}</code>
The details and buttons follow below.` : null;
  return { caption, mediaCaption, texts, keyboard: keyboard(input) };
}
async function alertOne(chatId, messages, file, unreadable) {
  let attachmentFailed = unreadable;
  if (file) {
    const inCaption = messages.caption !== null;
    const result = await file.send(
      chatId,
      messages.caption ?? messages.mediaCaption ?? "",
      inCaption ? { inline_keyboard: messages.keyboard } : null
    );
    const delivered = result === "sent";
    if (delivered && inCaption) return;
    attachmentFailed = !delivered;
  }
  const [first = "", ...rest] = messages.texts;
  const texts = attachmentFailed ? [`${ATTACHMENT_FAILED}

${first}`, ...rest] : messages.texts;
  for (const [index, text] of texts.entries()) {
    const last = index === texts.length - 1;
    await callTelegram(
      "sendMessage",
      {
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...last ? { reply_markup: { inline_keyboard: messages.keyboard } } : {}
      },
      1e4,
      "alerts"
    );
  }
}
function noPosts() {
  return { total: 0, published: 0, rejected: 0, removed: 0, waiting: 0 };
}
async function alertAdminsNewConfession(input) {
  if (!env.TELEGRAM_BOT_TOKEN || env.ADMIN_TELEGRAM_IDS.length === 0) return;
  try {
    const confession = await prisma.confession.findUnique({
      where: { id: input.confessionId },
      select: {
        id: true,
        content: true,
        language: true,
        createdAt: true,
        status: true,
        confessionNumber: true,
        category: { select: { nameEn: true, nameAm: true } },
        author: {
          select: {
            id: true,
            alias: true,
            telegramId: true,
            telegramUsername: true,
            telegramFirstName: true,
            telegramLastName: true,
            isBanned: true,
            createdAt: true
          }
        }
      }
    });
    if (!confession) return;
    const author = confession.author;
    let unreadable = false;
    const [waiting, openReports, tallies, reactions, file, shownAs] = await Promise.all([
      prisma.confession.count({ where: { status: { in: WAITING } } }),
      prisma.report.count({ where: { status: "open" } }),
      author ? postTallies([author.id]) : Promise.resolve(/* @__PURE__ */ new Map()),
      author ? reactionsReceived([author.id]) : Promise.resolve(/* @__PURE__ */ new Map()),
      readMedia(confession.id).catch((error) => {
        unreadable = true;
        console.warn(`[alerts] Could not read the attachment of ${confession.id}: ${error.message}`);
        return null;
      }),
      author ? author.alias ? Promise.resolve(author.alias) : ensureUsername(author.id).catch(() => null) : Promise.resolve(null)
    ]);
    const messages = adminAlertMessages({
      confessionId: confession.id,
      createdAt: confession.createdAt,
      content: confession.content,
      language: confession.language,
      category: confession.category,
      source: input.source,
      status: confession.status,
      number: confession.confessionNumber,
      media: file?.info ?? null,
      mediaUnreadable: unreadable,
      waiting,
      openReports,
      author: author ? {
        userId: author.id,
        shownAs,
        telegramId: author.telegramId,
        username: author.telegramUsername,
        name: [author.telegramFirstName, author.telegramLastName].filter(Boolean).join(" ") || null,
        joinedAt: author.createdAt,
        banned: author.isBanned,
        posts: tallies.get(author.id) ?? noPosts(),
        reactions: reactions.get(author.id)?.total ?? 0
      } : null,
      consoleUrl: env.ADMIN_URL
    });
    const attachment = file ? new ReusableAttachment(file, `confession-${reference(confession.id)}`, "alerts") : null;
    for (const chatId of env.ADMIN_TELEGRAM_IDS) {
      await alertOne(chatId, messages, attachment, unreadable);
    }
  } catch (error) {
    console.warn(`[alerts] Could not alert admins about confession ${input.confessionId}: ${error.message}`);
  }
}
async function alertAdminsCommentMedia(commentId) {
  if (!env.TELEGRAM_BOT_TOKEN || env.ADMIN_TELEGRAM_IDS.length === 0) return;
  try {
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: {
        id: true,
        content: true,
        mediaKind: true,
        mediaSeconds: true,
        asConfessor: true,
        confession: { select: { confessionNumber: true } },
        author: {
          select: {
            id: true,
            alias: true,
            telegramId: true,
            telegramUsername: true,
            telegramFirstName: true,
            telegramLastName: true
          }
        }
      }
    });
    if (!comment || !comment.mediaKind) return;
    const file = await readCommentMedia(comment.id).catch((error) => {
      console.warn(`[alerts] Could not read comment attachment ${comment.id}: ${error.message}`);
      return null;
    });
    const num = comment.confession.confessionNumber;
    const postTag = num ? `#${String(num).padStart(4, "0")}` : "post";
    const mediaTag = comment.mediaKind === "photo" ? "\u{1F4F7} Photo comment" : `\u{1F3A4} Voice comment${comment.mediaSeconds ? ` (${comment.mediaSeconds}s)` : ""}`;
    const author = comment.author;
    const who = !author ? "Unknown sender" : author.telegramId > 0n ? [author.telegramFirstName, author.telegramLastName].filter(Boolean).join(" ") + (author.telegramUsername ? ` (@${author.telegramUsername})` : ` (${String(author.telegramId)})`) : `Web visitor (${author.alias ?? author.id.slice(0, 8)})`;
    const body = comment.content.trim() ? `

${escapeHtml(comment.content.trim().slice(0, 500))}` : "";
    const caption = `<b>${mediaTag}</b> on <b>${postTag}</b>${comment.asConfessor ? " \xB7 as Author" : ""}
${escapeHtml(who)}${body}`;
    const repliesUrl = new URL(env.ADMIN_URL);
    repliesUrl.searchParams.set("section", "replies");
    const keyboard3 = {
      inline_keyboard: [
        [{ text: "\u{1F5D1} Remove", callback_data: `cmrm:${comment.id}` }],
        [
          { text: "\u{1F440} View in app", web_app: { url: miniAppCommentUrl(num, comment.id) } },
          { text: "\u{1F5C2} Replies", url: repliesUrl.toString() }
        ]
      ]
    };
    const attachment = file ? new ReusableAttachment(
      { bytes: file.bytes, info: { mime: file.info.mime, seconds: comment.mediaSeconds ?? void 0 } },
      `comment-${comment.id.slice(0, 8)}`,
      "alerts"
    ) : null;
    for (const chatId of env.ADMIN_TELEGRAM_IDS) {
      const sent = attachment ? await attachment.send(chatId, caption, keyboard3) : "file-refused";
      if (sent === "sent" || sent === "chat-refused") continue;
      await callTelegram(
        "sendMessage",
        {
          chat_id: chatId,
          text: `${caption}

<i>(Attachment preview unavailable)</i>`,
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: keyboard3
        },
        1e4,
        "alerts"
      );
    }
  } catch (error) {
    console.warn(`[alerts] Could not alert admins about comment ${commentId}: ${error.message}`);
  }
}

// apps/api/src/publishedBroadcast.ts
var CAPTION_LIMIT2 = 1024;
var TEXT_LIMIT2 = 4096;
var FOLD_AFTER_CHARS = 400;
var FOLD_AFTER_LINES = 6;
var BATCH_SIZE = 20;
var BATCH_PAUSE_MS = 1e3;
var COPY = {
  en: {
    heading: (tag2) => `\u{1F4F0} <b>New confession</b> \xB7 <b>${tag2}</b>`,
    read: "\u{1F4D6} Read & react",
    reply: "\u{1F4AC} Reply",
    stop: "\u{1F515} Stop these messages",
    rest: "<i>Tap \u{1F4D6} Read &amp; react to read the whole confession.</i>",
    attachment: "\u{1F4CE} <i>This confession has a photo or video. Tap \u{1F4D6} Read &amp; react to see it.</i>"
  },
  am: {
    heading: (tag2) => `\u{1F4F0} <b>\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D</b> \xB7 <b>${tag2}</b>`,
    read: "\u{1F4D6} \u1208\u121B\u1295\u1260\u1265 \u12ED\u12AD\u1348\u1271",
    reply: "\u{1F4AC} \u121D\u120B\u123D \u12ED\u1235\u1321",
    stop: "\u{1F515} \u12A5\u1290\u12DA\u1205\u1295 \u1218\u120D\u12A5\u12AD\u1276\u127D \u12EB\u1241\u1219",
    rest: "<i>\u1219\u1209\u12CD\u1295 \u1208\u121B\u1295\u1260\u1265 \xAB\u{1F4D6} \u1208\u121B\u1295\u1260\u1265 \u12ED\u12AD\u1348\u1271\xBB\u1295 \u12ED\u1295\u12A9\u1362</i>",
    attachment: "\u{1F4CE} <i>\u12ED\u1205 \u121D\u1235\u1322\u122D \u134E\u1276 \u12C8\u12ED\u121D \u126A\u12F2\u12EE \u12A0\u1208\u12CD\u1362 \u1208\u121B\u12E8\u1275 \xAB\u{1F4D6} \u1208\u121B\u1295\u1260\u1265 \u12ED\u12AD\u1348\u1271\xBB\u1295 \u12ED\u1295\u12A9\u1362</i>"
  }
};
function tagOf(number) {
  return `#${String(number).padStart(4, "0")}`;
}
function shorten(text, room) {
  const hard = Math.max(1, room - 1);
  const wordBreak = Math.max(text.lastIndexOf(" ", hard), text.lastIndexOf("\n", hard));
  let end = wordBreak >= hard * 0.6 ? wordBreak : hard;
  const code = text.charCodeAt(end - 1);
  if (code >= 55296 && code <= 56319) end -= 1;
  return `${text.slice(0, end).trimEnd()}\u2026`;
}
function quote(text) {
  const fold = text.length > FOLD_AFTER_CHARS || text.split("\n").length > FOLD_AFTER_LINES;
  return `${fold ? "<blockquote expandable>" : "<blockquote>"}${escapeHtml(text)}</blockquote>`;
}
function publishedCard(input) {
  const copy = COPY[input.lang];
  const head = [copy.heading(tagOf(input.number)), ...input.category ? [`\u{1F3F7} ${escapeHtml(input.category)}`] : []].join("\n");
  const note = input.attachmentNote ? copy.attachment : null;
  const assemble = (body) => [head, body, note].filter((part) => part !== null).join("\n\n");
  const content = input.content.trim();
  if (!content) return assemble(null);
  const room = input.limit - visibleLength(assemble(""));
  if (content.length <= room) return assemble(quote(content));
  const rest = `
${copy.rest}`;
  return assemble(`${quote(shorten(content, room - visibleLength(rest)))}${rest}`);
}
function keyboard2(lang2, input) {
  const copy = COPY[lang2];
  return {
    inline_keyboard: [
      [
        { text: copy.read, web_app: { url: miniAppPostUrl(input.number) } },
        { text: copy.reply, callback_data: `reply:${input.confessionId}` }
      ],
      // The bot's "alerts:off" action turns these messages off for this student.
      [{ text: copy.stop, callback_data: "alerts:off" }]
    ]
  };
}
async function broadcastPublishedConfession(input) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  try {
    const users = await prisma.user.findMany({
      // Students who tapped 🔕 are left out; they still get messages about their own confessions.
      where: { telegramId: { gt: 0n }, notifyNewConfessions: true },
      select: { telegramId: true, language: true }
    });
    const audience = users.filter((user) => user.telegramId !== input.authorTelegramId);
    if (audience.length === 0) return;
    const file = await readMedia(input.confessionId).catch((error) => {
      console.warn(`[notify] Could not read the attachment of confession ${tagOf(input.number)}: ${error.message}`);
      return null;
    });
    const attachment = file ? new ReusableAttachment(file, `confession-${input.number}`, "notify") : null;
    const uploadStatus = file?.info.type === "image" && file.info.mime !== "image/gif" ? "upload_photo" : "upload_video";
    const hasText = input.content.trim().length > 0;
    let fileRefused = false;
    const prepare = (lang2) => {
      const card = { lang: lang2, number: input.number, content: input.content, category: lang2 === "am" ? input.categoryAm : input.categoryEn };
      return {
        caption: publishedCard({ ...card, limit: CAPTION_LIMIT2, attachmentNote: false }),
        text: publishedCard({ ...card, limit: TEXT_LIMIT2, attachmentNote: false }),
        textWithNote: publishedCard({ ...card, limit: TEXT_LIMIT2, attachmentNote: true }),
        keyboard: keyboard2(lang2, input)
      };
    };
    const cards = { en: prepare("en"), am: prepare("am") };
    const sendTo = async (user) => {
      const card = cards[user.language === "am" ? "am" : "en"];
      const chatId = String(user.telegramId);
      if (attachment && !fileRefused) {
        const result = await attachment.send(chatId, card.caption, card.keyboard);
        if (result !== "file-refused") return;
        fileRefused = true;
      }
      const note = fileRefused || !file && !hasText;
      await callTelegram(
        "sendMessage",
        {
          chat_id: chatId,
          text: note ? card.textWithNote : card.text,
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: card.keyboard
        },
        1e4,
        "notify"
      );
    };
    let next = 0;
    while (attachment && !attachment.uploaded && !fileRefused && next < audience.length) {
      const user = audience[next];
      next += 1;
      const status = await callTelegram("sendChatAction", { chat_id: String(user.telegramId), action: uploadStatus }, 5e3, "notify");
      if (!status.ok && refusedByChat(status)) continue;
      await sendTo(user);
    }
    for (let offset = next; offset < audience.length; offset += BATCH_SIZE) {
      const batch = audience.slice(offset, offset + BATCH_SIZE);
      await Promise.allSettled(batch.map(sendTo));
      if (offset + batch.length < audience.length) await new Promise((resolve5) => setTimeout(resolve5, BATCH_PAUSE_MS));
    }
  } catch (error) {
    console.warn(`[notify] Could not tell students about confession ${tagOf(input.number)}: ${error.message}`);
  }
}

// apps/api/src/notify.ts
var BOT_API2 = "https://api.telegram.org";
function lang(value) {
  return value === "am" ? "am" : "en";
}
function escapeHtml2(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function preview(text, max = 160) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}\u2026` : flat;
}
function tag(number) {
  return number ? `#${String(number).padStart(4, "0")}` : "your confession";
}
async function deliver(telegramId, html, button, callbackButton) {
  if (!env.TELEGRAM_BOT_TOKEN || telegramId === null || telegramId === void 0) return false;
  const payload = {
    chat_id: String(telegramId),
    text: html,
    parse_mode: "HTML",
    disable_web_page_preview: true
  };
  const buttons = [
    ...button ? [{
      text: button.label,
      ...button.webApp ? { web_app: { url: button.url } } : { url: button.url }
    }] : [],
    ...callbackButton ? [{ text: callbackButton.label, callback_data: callbackButton.data }] : []
  ];
  if (buttons.length > 0) payload.reply_markup = { inline_keyboard: [buttons] };
  try {
    const response = await fetch(`${BOT_API2}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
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
  const text = lang(input.language) === "am" ? "\u2705 <b>\u121B\u1245\u1228\u1262\u12EB\u12CE \u12F0\u122D\u1236\u1293\u120D</b>\n\n\u121D\u1235\u1322\u122D\u12CE \u1208\u130D\u121D\u1308\u121B \u12C8\u12F0 \u1230\u120D\u1349 \u1270\u1328\u121D\u122F\u120D\u1362 \u12A8\u1218\u1273\u1270\u1219 \u1260\u134A\u1275 \u1261\u12F5\u1293\u127D\u1295 \u12ED\u1308\u1218\u130D\u1218\u12CB\u120D\u1362 \u12CD\u1233\u1294 \u1232\u12F0\u1228\u130D \u1260\u12DA\u1205 \u1266\u1275 \u12A5\u1293\u1233\u12CD\u1245\u12CE\u1273\u1208\u1295\u1362\n\n\u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u1260\u12ED\u134B \u12A0\u12ED\u1273\u12ED\u121D\u1362" : "\u2705 <b>Submission received</b>\n\nYour confession has been added to the moderation queue and will be reviewed before publication. We\u2019ll message you here when a decision is made.\n\nYour Telegram profile details are not shown publicly.";
  return deliver(input.telegramId, text);
}
async function notifyComment(input) {
  const isAm = lang(input.language) === "am";
  const quote2 = `<i>\u201C${escapeHtml2(preview(input.body))}\u201D</i>`;
  const text = isAm ? `\u{1F4AC} <b>\u12A0\u12F2\u1235 \u12A0\u1235\u1270\u12EB\u12E8\u1275</b>

\u1260\u121D\u1235\u1322\u122D\u12CE ${tag(input.number)} \u120B\u12ED \u12A0\u12F2\u1235 \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1270\u133D\u134F\u120D\u1366

${quote2}

\u1219\u1209\u12CD\u1295 \u12CD\u12ED\u12ED\u1275 \u1208\u121B\u1295\u1260\u1265 \u121A\u1292 \u12A0\u1351\u1295 \u12ED\u12AD\u1348\u1271\u1362` : `\u{1F4AC} <b>New comment</b>

A comment has been added to your confession ${tag(input.number)}:

${quote2}

Open the Mini App to view the full discussion.`;
  return deliver(input.telegramId, text, {
    label: isAm ? "\u{1F4AC} \u12CD\u12ED\u12ED\u1271\u1295 \u12ED\u12AD\u1348\u1271" : "\u{1F4AC} Open discussion",
    url: miniAppPostUrl(input.number),
    webApp: true
  });
}
async function notifyCommentReply(input) {
  const isAm = lang(input.language) === "am";
  const quote2 = `<i>\u201C${escapeHtml2(preview(input.body))}\u201D</i>`;
  const text = isAm ? `\u{1F4AC} <b>\u1208\u12A0\u1235\u1270\u12EB\u12E8\u1275\u12CE \u12A0\u12F2\u1235 \u121D\u120B\u123D</b>

\u1260\u121D\u1235\u1322\u122D ${tag(input.number)} \u120B\u12ED \u1208\u133B\u1349\u1275 \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u121D\u120B\u123D \u1270\u1230\u1325\u1277\u120D\u1366

${quote2}` : `\u{1F4AC} <b>New reply to your comment</b>

Someone replied to your comment on confession ${tag(input.number)}:

${quote2}`;
  return deliver(
    input.telegramId,
    text,
    { label: isAm ? "\u{1F440} \u121D\u120B\u1239\u1295 \u12ED\u1218\u120D\u12A8\u1271" : "\u{1F440} View reply", url: miniAppCommentUrl(input.number, input.replyId), webApp: true },
    // Telegram allows 64 bytes of button data, so the button carries only the reply's id.
    { label: isAm ? "\u{1F4AC} \u1218\u120D\u1235 \u12ED\u1235\u1321" : "\u{1F4AC} Reply", data: `rc:${input.replyId}` }
  );
}
async function notifyCommentPosted(input) {
  const isAm = lang(input.language) === "am";
  const text = isAm ? `\u2705 \u1260 ${tag(input.number)} \u121D\u1235\u1322\u122D \u120B\u12ED \u12E8\u133B\u1349\u1275 \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1273\u1275\u121F\u120D\u1362` : `\u2705 Your comment on confession ${tag(input.number)} has been posted.`;
  return deliver(input.telegramId, text, {
    label: isAm ? "\u{1F4AC} \u12CD\u12ED\u12ED\u1271\u1295 \u12ED\u12AD\u1348\u1271" : "\u{1F4AC} Open discussion",
    url: miniAppPostUrl(input.number),
    webApp: true
  });
}
async function notifyPublished(input) {
  const isAm = lang(input.language) === "am";
  const text = isAm ? `\u2705 <b>\u121D\u1235\u1322\u122D\u12CE \u1273\u1275\u121F\u120D</b>

${tag(input.number)} \u12A0\u1201\u1295 \u1260\u12DC\u1293\u12CD \u12CD\u1235\u1325 \u12ED\u1308\u129B\u120D\u1362

\u1208\u121B\u1205\u1260\u1228\u1230\u1261 \u12A0\u1235\u1270\u12CB\u133D\u12A6 \u1235\u120B\u12F0\u1228\u1309 \u12A5\u1293\u1218\u1230\u130D\u1293\u1208\u1295\u1362 \u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u1260\u12ED\u134B \u12A0\u12ED\u1273\u12ED\u121D\u1362` : `\u2705 <b>Your confession has been published</b>

${tag(input.number)} is now available in the feed.

Thank you for contributing to the community. Your Telegram profile details are not shown publicly.`;
  return deliver(input.telegramId, text, {
    label: isAm ? "\u121D\u1235\u1322\u1229\u1295 \u12ED\u1218\u120D\u12A8\u1271" : "View the confession",
    url: miniAppPostUrl(input.number),
    webApp: true
  });
}
async function notifyNewConfessionToUsers(input) {
  await broadcastPublishedConfession(input);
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
  const text = `<b>${escapeHtml2(input.title.trim())}</b>

${escapeHtml2(input.message.trim())}`;
  const results = await Promise.all(
    users.map(
      (user) => deliver(user.telegramId, text, {
        label: "\u2728 Open DBU Secret",
        url: miniAppUrl(),
        webApp: true
      })
    )
  );
  const sent = results.filter(Boolean).length;
  const done = users.length < 20;
  if (!done) await new Promise((resolve5) => setTimeout(resolve5, 1e3));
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
  const reason = input.reason ? escapeHtml2(preview(input.reason, 220)) : null;
  const reasonEn = reason ? `

<b>Reason:</b> ${reason}` : "";
  const reasonAm = reason ? `

<b>\u121D\u12AD\u1295\u12EB\u1275:</b> ${reason}` : "";
  const text = isAm ? `\u{1F4DD} <b>\u121D\u1235\u1322\u122D\u12CE \u12A0\u120D\u1273\u1270\u1218\u121D</b>

${tag(input.number)} \u12A8\u1270\u1308\u1218\u1308\u1218 \u1260\u128B\u120B \u1208\u1205\u1275\u1218\u1275 \u12A0\u120D\u1270\u1348\u1240\u12F0\u121D\u1362${reasonAm}

\u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u12A0\u120D\u1270\u130B\u122B\u121D\u1362 \u12A8\u121B\u1205\u1260\u1228\u1230\u1261 \u1218\u1218\u122A\u12EB \u130B\u122D \u12E8\u121A\u1235\u121B\u121B \u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u121B\u1245\u1228\u1265 \u12ED\u127D\u120B\u1209\u1362` : `\u{1F4DD} <b>Your confession was not published</b>

${tag(input.number)} was reviewed and was not approved for publication.${reasonEn}

Your Telegram profile details were not shared. You may submit a new confession that follows the community guidelines.`;
  return deliver(input.telegramId, text, {
    label: isAm ? "\u{1F4AC} \u12CD\u12ED\u12ED\u1271\u1295 \u12ED\u12AD\u1348\u1271" : "\u{1F4AC} Open discussion",
    url: miniAppPostUrl(input.number),
    webApp: true
  });
}
async function notifyRevision(input) {
  const isAm = lang(input.language) === "am";
  const note = input.note ? `

<b>Reviewer note:</b> ${escapeHtml2(preview(input.note, 220))}` : "";
  const text = isAm ? `\u270F\uFE0F <b>\u121B\u1235\u1270\u12AB\u12A8\u12EB \u12EB\u1235\u1348\u120D\u130B\u120D</b>

\u1308\u121D\u130B\u121A\u12CD ${tag(input.number)} \u120B\u12ED \u121B\u1235\u1270\u12AB\u12A8\u12EB \u1320\u12ED\u124B\u120D\u1362${input.note ? `

<b>\u12E8\u1308\u121D\u130B\u121A \u121B\u1235\u1273\u12C8\u123B:</b> ${escapeHtml2(preview(input.note, 220))}` : ""}

\u12A5\u1263\u12AD\u12CE \u1260\u121B\u1205\u1260\u1228\u1230\u1261 \u1218\u1218\u122A\u12EB \u1218\u1220\u1228\u1275 \u12EB\u1235\u1270\u12AB\u12AD\u1209\u1293 \u1260 /submit \u12A5\u1295\u12F0\u1308\u1293 \u12EB\u1245\u122D\u1261\u1362` : `\u270F\uFE0F <b>Revision requested</b>

A reviewer has requested a change to ${tag(input.number)}.${note}

Please update your text to follow the community guidelines, then submit it again using /submit.`;
  return deliver(input.telegramId, text);
}
async function notifyAdminsNewSubmission(input) {
  await alertAdminsNewConfession(input);
}
async function notifyAdminsNewReport(input) {
  if (!env.TELEGRAM_BOT_TOKEN || env.ADMIN_TELEGRAM_IDS.length === 0) return;
  const note = input.details ? `
<b>Details:</b> ${escapeHtml2(preview(input.details, 180))}` : "";
  const text = `\u{1F6A9} <b>New report received</b>

<b>Confession:</b> ${tag(input.number)}
<b>Reason:</b> ${escapeHtml2(input.reason)}${note}`;
  await Promise.allSettled(
    env.ADMIN_TELEGRAM_IDS.map(
      (id) => deliver(id, text, { label: "Review in Staff Console", url: env.ADMIN_URL })
    )
  );
}

// apps/api/src/background.ts
var REQUEST_CONTEXT = Symbol.for("@vercel/request-context");
var warnedMissingContext = false;
function currentContext() {
  return globalThis[REQUEST_CONTEXT]?.get?.();
}
function backgroundMode() {
  return typeof currentContext()?.waitUntil === "function" ? "wait-until" : "in-process";
}
function inBackground(work) {
  const settled = work.then(
    () => void 0,
    (error) => {
      console.warn(`[background] ${error instanceof Error ? error.message : String(error)}`);
    }
  );
  const context = currentContext();
  if (context?.waitUntil) {
    context.waitUntil(settled);
  } else if (process.env.VERCEL && !warnedMissingContext) {
    warnedMissingContext = true;
    console.warn("[background] No Vercel request context: work that runs after the response may be cut off.");
  }
}

// apps/api/src/commentNotices.ts
var REPLY_NOTICE_WINDOW_MS = 10 * 6e4;
function mediaLabel2(kind, language) {
  const am = language === "am";
  if (kind === "photo") return am ? "\u{1F4F7} \u134E\u1276" : "\u{1F4F7} Photo";
  if (kind === "voice") return am ? "\u{1F3A4} \u12E8\u12F5\u121D\u133D \u1218\u120D\u12A5\u12AD\u1275" : "\u{1F3A4} Voice note";
  return "";
}
async function notifyCommentActivity(commentId) {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      content: true,
      mediaKind: true,
      createdAt: true,
      replyToId: true,
      author: { select: { id: true, telegramId: true } },
      replyTo: { select: { id: true, author: { select: { id: true, telegramId: true, language: true } } } },
      confession: {
        select: { confessionNumber: true, author: { select: { id: true, telegramId: true, language: true } } }
      }
    }
  });
  const writer = comment?.author;
  if (!comment || !writer || writer.telegramId <= 0n) return;
  if (comment.replyToId) {
    const answered = comment.replyTo?.author;
    if (!answered || answered.id === writer.id || answered.telegramId <= 0n) return;
    const recent = await prisma.comment.count({
      where: {
        replyToId: comment.replyToId,
        authorId: { not: answered.id },
        author: { telegramId: { gt: 0n } },
        createdAt: { gte: new Date(comment.createdAt.getTime() - REPLY_NOTICE_WINDOW_MS), lt: comment.createdAt }
      }
    });
    if (recent > 0) return;
    const body2 = comment.content.trim() || mediaLabel2(comment.mediaKind, answered.language);
    await notifyCommentReply({
      telegramId: answered.telegramId,
      language: answered.language,
      number: comment.confession.confessionNumber,
      body: body2,
      replyId: comment.id
    });
    return;
  }
  const confessor = comment.confession.author;
  if (!confessor || confessor.id === writer.id || confessor.telegramId <= 0n) return;
  const body = comment.content.trim() || mediaLabel2(comment.mediaKind, confessor.language);
  await notifyComment({
    telegramId: confessor.telegramId,
    language: confessor.language,
    number: comment.confession.confessionNumber,
    body
  });
}

// apps/api/src/commentVisibility.ts
var VISIBLE_COMMENT = {
  status: "published",
  OR: [{ parentId: null }, { parent: { status: "published" } }]
};

// apps/api/src/routes/confessions.ts
function isAdmin(req) {
  return activeAdmin(req).then(Boolean);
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
    SELECT c.confession_id AS "confessionId", COUNT(*)::int AS count
    FROM comments c
    LEFT JOIN comments p ON p.id = c.parent_id
    WHERE c.confession_id IN (${src_exports.Prisma.join(confessionIds)})
      AND c.status = 'published'
      AND (c.parent_id IS NULL OR p.status = 'published')
    GROUP BY c.confession_id
  `;
  for (const group of groups) counts.set(group.confessionId, group.count);
  return counts;
}
var COMMENT_PAGE = 200;
var POLL_OVERLAP_MS = 3e4;
function errorShape(code, message) {
  return { error: { code, message, requestId: "n/a" } };
}
function postingLimitOf(error) {
  if (!(error instanceof Error) || error.name !== "PostingLimitError") return null;
  const { limit, max, minutes } = error;
  if (limit !== "burst" && limit !== "daily" || typeof max !== "number" || typeof minutes !== "number") return null;
  return { limit, max, minutes };
}
function postingLimitShape({ limit, max, minutes }) {
  const hours = minutes / 60;
  const span = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? "" : "s"}` : `${minutes} minutes`;
  const message = limit === "burst" ? `You've posted ${max} confessions in the last ${span}. Wait a few minutes, then try again. Your draft is still here.` : `You've posted ${max} confessions in the last ${span}, the most allowed. Try again later. Your draft is still here.`;
  const shape = errorShape(limit === "burst" ? "too_many_posts" : "daily_post_limit", message);
  return { error: { ...shape.error, max, minutes } };
}
var UPLOAD_WINDOW_MS = 10 * 60 * 1e3;
var UPLOADS_PER_WINDOW = 8;
var recentUploads = /* @__PURE__ */ new Map();
function allowUpload(owner, now = Date.now()) {
  const recent = (recentUploads.get(owner) ?? []).filter((at) => now - at < UPLOAD_WINDOW_MS);
  if (recent.length >= UPLOADS_PER_WINDOW) {
    recentUploads.set(owner, recent);
    return false;
  }
  if (recentUploads.size >= 1e4) recentUploads.clear();
  recentUploads.set(owner, [...recent, now]);
  return true;
}
var publicFeedCache = /* @__PURE__ */ new Map();
var PUBLIC_FEED_TTL_MS = 5e3;
var topicCountsCache = null;
var TOPIC_COUNTS_TTL_MS = 3e4;
var confessionRoutes = async (app) => {
  app.get("/", async (req, reply) => {
    const q = req.query;
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));
    const search = typeof q.search === "string" ? q.search.trim().slice(0, 100) : "";
    const numberMatch = search.match(/^#?(\d+)$/);
    const searchNumber = numberMatch ? Number.isSafeInteger(Number(numberMatch[1])) ? Number(numberMatch[1]) : -1 : null;
    const searchTerms = searchNumber === null ? search.split(/\s+/).filter(Boolean).slice(0, 8) : [];
    const sort = q.sort === "top" ? "top" : "latest";
    const admin = await isAdmin(req);
    const cacheKey = `${page}:${pageSize}:${q.category ?? "all"}:${search.toLowerCase()}:${sort}`;
    if (!admin) {
      const cached = publicFeedCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) return cached.value;
    }
    if (!admin) reply.header("cache-control", "public, s-maxage=10, stale-while-revalidate=50");
    const where = {
      status: admin && q.status ? q.status : "published",
      // A confession sent without a topic shows as "Other" in the app, so the Other topic lists it too.
      ...q.category ? q.category === "other" ? { OR: [{ category: { slug: "other" } }, { categoryId: null }] } : { category: { slug: q.category } } : {},
      ...searchNumber !== null ? { confessionNumber: searchNumber } : searchTerms.length > 0 ? {
        AND: searchTerms.map((term) => ({
          OR: [
            { content: { contains: term, mode: "insensitive" } },
            { category: { is: { nameEn: { contains: term, mode: "insensitive" } } } },
            { category: { is: { nameAm: { contains: term, mode: "insensitive" } } } }
          ]
        }))
      } : {}
    };
    const [items, total] = await Promise.all([
      prisma.confession.findMany({
        where,
        orderBy: sort === "top" ? [{ reactions: { _count: "desc" } }, { createdAt: "desc" }] : { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          category: true,
          author: { select: { id: true, alias: true } }
        }
      }),
      prisma.confession.count({ where })
    ]);
    const rows = items;
    const ids = rows.map((item) => item.id);
    const [reactions, comments] = await Promise.all([reactionTotals(ids), commentCounts(ids)]);
    const result = {
      items: await Promise.all(rows.map(async (item) => {
        const { author, authorId, moderatorNote, rejectionReason, ...publicItem } = item;
        return {
          ...publicItem,
          // Only staff get the author's account id and the moderators' notes; the console shows the notes.
          ...admin ? { authorId, moderatorNote, rejectionReason } : {},
          authorAlias: author ? author.alias ?? await ensureUsername(author.id) : null,
          media: await mediaInfo(item.id),
          reactions: reactions.get(item.id) ?? emptyTotals(),
          comments: comments.get(item.id) ?? 0
        };
      })),
      total,
      page,
      pageSize
    };
    if (!admin) {
      if (publicFeedCache.size >= 100) publicFeedCache.clear();
      publicFeedCache.set(cacheKey, { value: result, expires: Date.now() + PUBLIC_FEED_TTL_MS });
    }
    return result;
  });
  app.get("/topics", async (_req, reply) => {
    reply.header("cache-control", "public, s-maxage=30, stale-while-revalidate=300");
    if (topicCountsCache && topicCountsCache.expires > Date.now()) return topicCountsCache.value;
    const [total, withoutTopic, rows] = await Promise.all([
      prisma.confession.count({ where: { status: "published" } }),
      prisma.confession.count({ where: { status: "published", categoryId: null } }),
      prisma.category.findMany({
        orderBy: { sortOrder: "asc" },
        select: { slug: true, _count: { select: { confessions: { where: { status: "published" } } } } }
      })
    ]);
    const value = {
      total,
      // Confessions sent without a topic show as "Other" in the app, so they count there.
      topics: rows.map((row) => ({
        slug: row.slug,
        count: row._count.confessions + (row.slug === "other" ? withoutTopic : 0)
      }))
    };
    topicCountsCache = { value, expires: Date.now() + TOPIC_COUNTS_TTL_MS };
    return value;
  });
  app.get("/settings", async (_req, reply) => {
    reply.header("cache-control", "no-store");
    return { autoPublish: await readAutoPublish() };
  });
  app.get("/mine", async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try again."));
    }
    reply.header("cache-control", "no-store");
    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { id: true } });
    if (!user) return { items: [] };
    const items = await prisma.confession.findMany({
      where: { authorId: user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, status: true, confessionNumber: true }
    });
    const comments = await commentCounts(items.map((item) => item.id));
    return { items: items.map((item) => ({ ...item, comments: comments.get(item.id) ?? 0 })) };
  });
  app.get("/:id/media", async (req, reply) => {
    const { id } = req.params;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== "published" && !await isAdmin(req)) {
      return reply.status(404).send(errorShape("not_found", "That attachment is not available."));
    }
    return sendMedia(id, req, reply);
  });
  app.post("/uploads", async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try attaching the file again."));
    }
    const body = req.body ?? {};
    const problem = uploadRequestProblem(body.mime, body.size);
    if (problem) return reply.status(400).send(errorShape("validation_error", problem));
    if (!identity.isTelegram) return { mode: "inline" };
    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { isBanned: true } });
    if (user?.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot post right now."));
    }
    const owner = identity.telegramId.toString();
    if (!allowUpload(owner)) {
      return reply.status(429).send(errorShape("rate_limited", "Too many attachments in a short time. Wait a few minutes and try again."));
    }
    const slot = await createUploadSlot({ owner, mime: body.mime, size: body.size, secret: env.JWT_SECRET });
    return slot ?? { mode: "inline" };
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
    const upload = parsed.data.upload ?? null;
    if (upload && parsed.data.media) {
      return reply.status(400).send(errorShape("validation_error", "Attach one file only."));
    }
    if (upload && !verifyUploadToken(upload.token, upload.id, identity.telegramId.toString(), env.JWT_SECRET)) {
      return reply.status(400).send(errorShape("upload_expired", "The attachment upload expired. Attach the file again and resend."));
    }
    let media;
    try {
      media = parsed.data.media ? decodeMedia(parsed.data.media) : null;
    } catch (error) {
      return reply.status(400).send(errorShape("validation_error", error.message));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) }
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot post right now."));
    }
    await ensureUsername(user.id);
    if (upload) {
      const existing = await prisma.confession.findUnique({
        where: { id: upload.id },
        select: { id: true, status: true, confessionNumber: true, createdAt: true, authorId: true }
      });
      if (existing) {
        if (existing.authorId !== user.id) {
          return reply.status(409).send(errorShape("upload_used", "That attachment was already used. Attach the file again."));
        }
        return reply.status(201).send({
          id: existing.id,
          status: existing.status,
          confessionNumber: existing.confessionNumber,
          createdAt: existing.createdAt
        });
      }
      try {
        await claimUpload(upload.id);
      } catch (error) {
        if (error instanceof MediaError) return reply.status(400).send(errorShape("validation_error", error.message));
        throw error;
      }
    }
    const category = parsed.data.categorySlug ? await prisma.category.findUnique({ where: { slug: parsed.data.categorySlug } }) : null;
    const id = upload?.id ?? randomUUID3();
    if (media) await saveMedia(id, media);
    const fields = {
      id,
      content: parsed.data.content,
      language: parsed.data.language ?? identity.language,
      authorId: user.id,
      categoryId: category?.id ?? null
    };
    try {
      if (!identity.isTelegram) {
        const confession2 = await prisma.confession.create({
          data: { ...fields, status: "pending" },
          select: { id: true, status: true, createdAt: true }
        });
        inBackground(notifyAdminsNewSubmission({ confessionId: confession2.id, source: "web" }));
        return reply.status(201).send({
          id: confession2.id,
          status: confession2.status,
          confessionNumber: null,
          createdAt: confession2.createdAt
        });
      }
      if (!await readAutoPublish()) {
        const { confession: confession2 } = await createPendingConfession(fields);
        inBackground(notifyReceived({ telegramId: user.telegramId, language: user.language }));
        inBackground(notifyAdminsNewSubmission({ confessionId: confession2.id, source: "miniapp" }));
        return reply.status(201).send({
          id: confession2.id,
          status: confession2.status,
          confessionNumber: null,
          createdAt: confession2.createdAt
        });
      }
      const { confession, number } = await createPublishedConfession(fields);
      inBackground(notifyPublished({ telegramId: user.telegramId, language: user.language, number }));
      inBackground(notifyNewConfessionToUsers({
        confessionId: confession.id,
        number,
        content: confession.content,
        categoryEn: category?.nameEn ?? null,
        categoryAm: category?.nameAm ?? null,
        authorTelegramId: user.telegramId
      }));
      inBackground(notifyAdminsNewSubmission({ confessionId: confession.id, source: "miniapp" }));
      return reply.status(201).send({
        id: confession.id,
        status: confession.status,
        confessionNumber: number,
        createdAt: confession.createdAt
      });
    } catch (error) {
      if (media) await removeMedia(id);
      const limit = postingLimitOf(error);
      if (limit) return reply.status(429).send(postingLimitShape(limit));
      throw error;
    }
  });
  app.patch("/:id", async (req, reply) => {
    const { id } = req.params;
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try editing your confession."));
    }
    const parsed = editConfessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", parsed.error.issues[0]?.message ?? "Invalid input"));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true }
    });
    if (!user) return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { authorId: true, status: true }
    });
    if (!confession || confession.authorId !== user.id) {
      return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    }
    if (confession.status !== "pending") {
      return reply.status(409).send(errorShape(
        "not_editable",
        confession.status === "published" ? "A published confession can\u2019t be edited. You can delete it and post it again." : "Only confessions still awaiting review can be edited."
      ));
    }
    if (parsed.data.content.length < 10 && !await mediaInfo(id)) {
      return reply.status(400).send(errorShape("validation_error", "A text-only confession must be at least 10 characters."));
    }
    const category = parsed.data.categorySlug ? await prisma.category.findUnique({ where: { slug: parsed.data.categorySlug }, select: { id: true } }) : null;
    if (parsed.data.categorySlug && !category) {
      return reply.status(400).send(errorShape("validation_error", "Choose a valid category."));
    }
    const changed = await prisma.confession.updateMany({
      where: { id, authorId: user.id, status: "pending" },
      data: { content: parsed.data.content, categoryId: category?.id ?? null }
    });
    if (changed.count !== 1) {
      return reply.status(409).send(errorShape("not_editable", "This confession is no longer awaiting review."));
    }
    return { id, content: parsed.data.content, categorySlug: parsed.data.categorySlug };
  });
  app.delete("/:id", async (req, reply) => {
    const { id } = req.params;
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try deleting your confession."));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true }
    });
    if (!user) return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { authorId: true, status: true }
    });
    if (!confession || confession.authorId !== user.id) {
      return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    }
    if (confession.status !== "pending" && confession.status !== "published" && confession.status !== "removed") {
      return reply.status(409).send(errorShape("not_deletable", "This confession can no longer be deleted."));
    }
    if (confession.status !== "removed") {
      const changed = await prisma.confession.updateMany({
        where: { id, authorId: user.id, status: { in: ["pending", "published"] } },
        data: { status: "removed" }
      });
      if (changed.count !== 1) {
        return reply.status(409).send(errorShape("not_deletable", "This confession can no longer be deleted."));
      }
    }
    await removeMedia(id);
    return reply.status(204).send();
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
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true, isBanned: true }
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot react right now."));
    }
    let active = false;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${id}), hashtext(${identity.telegramId.toString()}))`;
      const open3 = await tx.reaction.findMany({
        where: { confessionId: id, telegramId: identity.telegramId },
        select: { kind: true }
      });
      active = !open3.some((row) => row.kind === parsed.data.kind);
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
    const query = commentListQuerySchema.safeParse(req.query ?? {});
    if (!query.success) {
      return reply.status(400).send(errorShape("validation_error", query.error.issues[0]?.message ?? "Invalid input"));
    }
    const { cursor, since } = query.data;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true, authorId: true } });
    if (!confession || confession.status !== "published" && !await isAdmin(req)) {
      return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    }
    const identity = identityFrom(req);
    const viewer = identity ? await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true }
    }) : null;
    const asOf = Date.now();
    const rows = await prisma.comment.findMany({
      where: { confessionId: id, ...VISIBLE_COMMENT, ...since ? { createdAt: { gte: new Date(since) } } : {} },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      // One more than a page tells whether another page follows.
      take: COMMENT_PAGE + 1,
      ...cursor ? { cursor: { id: cursor }, skip: 1 } : {},
      select: {
        id: true,
        content: true,
        createdAt: true,
        asConfessor: true,
        parentId: true,
        replyToId: true,
        mediaKind: true,
        mediaMime: true,
        mediaSeconds: true,
        author: { select: { id: true, alias: true } },
        _count: { select: { likes: true } },
        // Whether the viewer liked each comment, in the same query.
        ...viewer ? { likes: { where: { userId: viewer.id }, select: { userId: true } } } : {}
      }
    });
    const items = rows.slice(0, COMMENT_PAGE);
    return {
      items: await Promise.all(items.map(async (item) => {
        const { author, _count, likes, asConfessor, parentId, replyToId, mediaKind: mediaKind2, mediaMime, mediaSeconds, ...publicItem } = item;
        return {
          ...publicItem,
          // An Author comment never carries the confessor's username.
          authorAlias: asConfessor || !author ? null : author.alias ?? await ensureUsername(author.id),
          mine: Boolean(viewer && author?.id === viewer.id),
          asConfessor: asConfessor ?? false,
          parentId: parentId ?? null,
          replyToId: replyToId ?? null,
          media: mediaKind2 ? { kind: mediaKind2, mime: mediaMime ?? null, seconds: mediaSeconds ?? null } : null,
          likes: _count?.likes ?? 0,
          liked: Boolean(likes?.length)
        };
      })),
      viewerIsAuthor: Boolean(viewer && confession.authorId === viewer.id),
      // Where the next page starts, or null on the last page.
      nextCursor: rows.length > COMMENT_PAGE ? items[COMMENT_PAGE - 1]?.id ?? null : null,
      // Where the next live check starts: the server's clock, never the phone's.
      pollFrom: new Date(asOf - POLL_OVERLAP_MS).toISOString()
    };
  });
  app.get("/:id/comments/:commentId/media", async (req, reply) => {
    const { id, commentId } = req.params;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That attachment is not available."));
    }
    const comment = await prisma.comment.findFirst({
      where: { id: commentId, confessionId: id, ...VISIBLE_COMMENT, mediaKind: { not: null } },
      select: { id: true }
    });
    if (!comment) {
      return reply.status(404).send(errorShape("not_found", "That attachment is not available."));
    }
    return sendCommentMedia(commentId, req, reply);
  });
  app.patch("/:id/comments/:commentId", async (req, reply) => {
    const { id, commentId } = req.params;
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try editing your comment."));
    }
    const parsed = commentEditSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", parsed.error.issues[0]?.message ?? "Invalid input"));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true }
    });
    if (!user) return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    }
    const changed = await prisma.comment.updateMany({
      where: { id: commentId, confessionId: id, authorId: user.id, status: "published" },
      data: { content: parsed.data.content }
    });
    if (changed.count !== 1) return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    return { id: commentId, content: parsed.data.content };
  });
  app.delete("/:id/comments/:commentId", async (req, reply) => {
    const { id, commentId } = req.params;
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try deleting your comment."));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true }
    });
    if (!user) return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    }
    const removed = await prisma.comment.updateMany({
      where: { id: commentId, confessionId: id, authorId: user.id, status: "published" },
      data: { status: "removed" }
    });
    if (removed.count !== 1) return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    inBackground(removeCommentMedia(commentId).catch(() => void 0));
    return reply.status(204).send();
  });
  app.put("/:id/comments/:commentId/like", async (req, reply) => {
    const { id, commentId } = req.params;
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try again."));
    }
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true, isBanned: true }
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot like comments right now."));
    }
    const comment = await prisma.comment.findFirst({
      where: { id: commentId, confessionId: id, ...VISIBLE_COMMENT },
      select: { id: true }
    });
    if (!comment) return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    if (typeof prisma.commentLike.createMany === "function") {
      await prisma.commentLike.createMany({
        data: [{ commentId, userId: user.id }],
        skipDuplicates: true
      });
    } else {
      await prisma.commentLike.upsert({
        where: { commentId_userId: { commentId, userId: user.id } },
        create: { commentId, userId: user.id },
        update: {}
      });
    }
    return { likes: await prisma.commentLike.count({ where: { commentId } }), liked: true };
  });
  app.delete("/:id/comments/:commentId/like", async (req, reply) => {
    const { commentId } = req.params;
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try again."));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true }
    });
    if (user) await prisma.commentLike.deleteMany({ where: { commentId, userId: user.id } });
    return { likes: await prisma.commentLike.count({ where: { commentId } }), liked: false };
  });
  app.post("/:id/comments", { bodyLimit: 5 * 1024 * 1024 }, async (req, reply) => {
    const { id } = req.params;
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", parsed.error.issues[0]?.message ?? "Invalid input"));
    }
    let decodedMedia = null;
    if (parsed.data.media) {
      try {
        decodedMedia = decodeCommentMedia(parsed.data.media);
      } catch (error) {
        if (error instanceof CommentMediaError) {
          return reply.status(400).send(errorShape("validation_error", error.message));
        }
        throw error;
      }
    }
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Reload the app and try commenting again."));
    }
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { status: true, confessionNumber: true, authorId: true }
    });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That confession is not available."));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true, isBanned: true }
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape("banned", "You cannot comment right now."));
    }
    const recentBefore = await prisma.comment.count({
      where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } }
    });
    if (recentBefore >= COMMENT_FLOOD_LIMIT.count) {
      return reply.status(429).send(errorShape("comment_rate_limited", "You're commenting very fast. Wait a moment, then send it again."));
    }
    const asConfessor = parsed.data.asConfessor === true;
    if (asConfessor && confession.authorId !== user.id) {
      return reply.status(403).send(errorShape("forbidden", "Only the confessor can reply as Author."));
    }
    const commentId = randomUUID3();
    if (decodedMedia) {
      await saveCommentMedia(commentId, decodedMedia);
    }
    const runInsert = async (tx) => {
      if (typeof tx.$executeRaw === "function") {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('comment-flood'), hashtext(${user.id}))`;
      }
      const recent = await tx.comment.count({
        where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } }
      });
      if (recent >= COMMENT_FLOOD_LIMIT.count) {
        return { error: { status: 429, code: "comment_rate_limited", message: "You're commenting very fast. Wait a moment, then send it again." } };
      }
      let parentId2 = null;
      let replyToId2 = null;
      if (parsed.data.replyToId) {
        const target = await tx.comment.findFirst({
          where: { id: parsed.data.replyToId, confessionId: id, ...VISIBLE_COMMENT },
          select: { id: true, parentId: true }
        });
        if (!target) {
          return { error: { status: 404, code: "not_found", message: "That comment is not available any more." } };
        }
        parentId2 = target.parentId ?? target.id;
        replyToId2 = target.id;
      }
      const comment2 = await tx.comment.create({
        data: {
          ...decodedMedia ? { id: commentId } : {},
          confessionId: id,
          authorId: user.id,
          content: parsed.data.content,
          parentId: parentId2,
          replyToId: replyToId2,
          asConfessor,
          ...decodedMedia ? {
            mediaKind: decodedMedia.info.kind,
            mediaMime: decodedMedia.info.mime,
            mediaSeconds: decodedMedia.info.seconds ?? null
          } : {}
        },
        select: { id: true, content: true, createdAt: true }
      });
      return { comment: comment2, parentId: parentId2, replyToId: replyToId2 };
    };
    let created;
    try {
      created = typeof prisma.$transaction === "function" ? await prisma.$transaction((tx) => runInsert(tx)) : await runInsert(prisma);
    } catch (error) {
      if (decodedMedia) await removeCommentMedia(commentId).catch(() => void 0);
      throw error;
    }
    if ("error" in created && created.error) {
      if (decodedMedia) await removeCommentMedia(commentId).catch(() => void 0);
      return reply.status(created.error.status).send(errorShape(created.error.code, created.error.message));
    }
    const { comment, parentId, replyToId } = created;
    const authorAlias = asConfessor ? null : await ensureUsername(user.id);
    if (decodedMedia) {
      inBackground(alertAdminsCommentMedia(comment.id));
    }
    if (identity.isTelegram) {
      inBackground(notifyCommentPosted({
        telegramId: identity.telegramId,
        language: identity.language,
        number: confession.confessionNumber
      }));
      inBackground(notifyCommentActivity(comment.id));
    }
    return reply.status(201).send({
      id: comment.id,
      content: comment.content,
      createdAt: comment.createdAt,
      authorAlias,
      mine: true,
      asConfessor,
      parentId,
      replyToId,
      media: decodedMedia ? { kind: decodedMedia.info.kind, mime: decodedMedia.info.mime, seconds: decodedMedia.info.seconds ?? null } : null,
      likes: 0,
      liked: false
    });
  });
  app.post("/:id/comments/:commentId/report", async (req, reply) => {
    const { id, commentId } = req.params;
    const body = req.body;
    const parsed = reportSchema.safeParse({
      confessionId: id,
      reason: body?.reason,
      details: body?.note
    });
    if (!parsed.success) {
      return reply.status(400).send(errorShape("validation_error", parsed.error.issues[0]?.message ?? "Invalid report."));
    }
    const identity = identityFrom(req);
    if (!identity) {
      return reply.status(401).send(errorShape("unauthorized", "Open this app to report a comment."));
    }
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { status: true, confessionNumber: true }
    });
    if (!confession || confession.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    }
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { id: true, confessionId: true, content: true, status: true, mediaKind: true, mediaSeconds: true }
    });
    if (!comment || comment.confessionId !== id || comment.status !== "published") {
      return reply.status(404).send(errorShape("not_found", "That comment is not available."));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true }
    });
    const mediaNote = comment.mediaKind === "photo" ? "[Photo attachment]" : comment.mediaKind === "voice" ? `[Voice note${comment.mediaSeconds ? ` (${comment.mediaSeconds}s)` : ""}]` : "";
    const details2 = [
      `Comment ID: ${comment.id}`,
      comment.content ? `Comment: ${comment.content}` : "",
      mediaNote,
      parsed.data.details ? `Reporter note: ${parsed.data.details}` : ""
    ].filter(Boolean).join("\n").slice(0, 1e3);
    const report = await prisma.report.create({
      data: {
        confessionId: id,
        reporterId: user.id,
        reason: parsed.data.reason,
        details: details2
      },
      select: { id: true, status: true, createdAt: true }
    });
    inBackground(notifyAdminsNewReport({
      number: confession.confessionNumber,
      reason: parsed.data.reason,
      details: details2
    }));
    return reply.status(201).send(report);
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
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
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
    inBackground(notifyAdminsNewReport({
      number: confession.confessionNumber,
      reason: parsed.data.reason,
      details: parsed.data.details ?? null
    }));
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
var moderationRoutes = async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await activeAdmin(req, reply)) return reply;
  });
  app.get("/queue", async (req) => {
    const staff = await activeAdmin(req);
    const identify = staff?.role === "admin" || staff?.role === "super_admin";
    const items = await prisma.confession.findMany({
      where: { status: { in: ["pending", "under_review", "revision_requested"] } },
      orderBy: { createdAt: "asc" },
      include: {
        category: true,
        _count: { select: { reports: { where: { status: "open" } } } }
      }
    });
    return describeQueue(items, identify);
  });
  app.get("/history", async (req) => {
    const query = req.query ?? {};
    const search = typeof query.search === "string" ? query.search.trim().slice(0, 100) : "";
    const statusFilter = query.status;
    const allowedStatuses = ["published", "rejected", "removed"];
    const statuses = allowedStatuses.includes(statusFilter) ? [statusFilter] : [...allowedStatuses];
    const numMatch = /^#?(\d{1,9})$/.exec(search);
    const num = numMatch ? Number(numMatch[1]) : null;
    const where = {
      status: { in: statuses },
      ...search ? {
        OR: [
          { content: { contains: search, mode: "insensitive" } },
          { rejectionReason: { contains: search, mode: "insensitive" } },
          { moderatorNote: { contains: search, mode: "insensitive" } },
          { category: { nameEn: { contains: search, mode: "insensitive" } } },
          { category: { nameAm: { contains: search, mode: "insensitive" } } },
          ...num && Number.isSafeInteger(num) && num > 0 ? [{ confessionNumber: num }] : []
        ]
      } : {}
    };
    const items = await prisma.confession.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: search ? 80 : 40,
      // Admins open a confession's replies from History; the count says how many students can see.
      include: { category: true, _count: { select: { comments: { where: VISIBLE_COMMENT } } } }
    });
    return Promise.all(items.map(async (item) => ({
      ...item,
      media: await mediaForStaff(item.id)
    })));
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
      let publishedNumber = number;
      await prisma.$transaction(async (tx) => {
        const assignedNumber = publishedNumber ?? await nextConfessionNumber(tx);
        publishedNumber = assignedNumber;
        await tx.confession.update({
          where: { id },
          data: { status: "published", confessionNumber: assignedNumber, moderatorNote: note, rejectionReason: null }
        });
        await tx.moderationAction.create({
          data: { confessionId: id, adminId: actor.id, action: "publish", note }
        });
        await tx.auditLog.create({
          data: { adminId: actor.id, action: "publish_confession", entity: "confession", entityId: id }
        });
      });
      if (publishedNumber === null) throw new Error("Published confession has no number.");
      number = publishedNumber;
      if (confession.author && confession.author.telegramId > 0n) {
        inBackground(notifyPublished({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number: publishedNumber
        }));
      }
      inBackground(notifyNewConfessionToUsers({
        confessionId: id,
        number: publishedNumber,
        content: confession.content,
        categoryEn: confession.category?.nameEn ?? null,
        categoryAm: confession.category?.nameAm ?? null,
        authorTelegramId: confession.author?.telegramId ?? null
      }));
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
        inBackground(notifyRejected({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number,
          reason
        }));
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
        inBackground(notifyRevision({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number,
          note
        }));
      }
    }
    return { ok: true, id, action, status: action === "publish" ? "published" : action === "reject" ? "rejected" : "revision_requested", number };
  });
};

// apps/api/src/routes/broadcastDrafts.ts
var AUDIENCES = ["all", "en", "am"];
var TITLE_MAX = 100;
var MESSAGE_MAX = 3900;
var MAX_DRAFTS = 50;
function errorShape3(code, message) {
  return { error: { code, message, requestId: "n/a" } };
}
function readDraft(body) {
  const value = body ?? {};
  if (typeof value.title !== "string" || typeof value.message !== "string") {
    return "A draft needs a title and a message, even if one of them is empty.";
  }
  const title = value.title.trim();
  const message = value.message.trim();
  if (!title && !message) return "Write a title or a message before saving the draft.";
  if (title.length > TITLE_MAX) return `Keep the title under ${TITLE_MAX} characters.`;
  if (message.length > MESSAGE_MAX) return `Keep the message under ${MESSAGE_MAX} characters.`;
  if (!AUDIENCES.includes(value.audience)) return "Choose all users, English, or Amharic.";
  return { title, message, audience: value.audience };
}
var broadcastDraftRoutes = async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await activeAdmin(req, reply, false, true)) return reply;
  });
  app.get("/", async () => {
    const items = await prisma.broadcastDraft.findMany({ orderBy: { updatedAt: "desc" }, take: MAX_DRAFTS });
    return { items };
  });
  app.post("/", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const input = readDraft(req.body);
    if (typeof input === "string") return reply.status(400).send(errorShape3("validation_error", input));
    if (await prisma.broadcastDraft.count() >= MAX_DRAFTS) {
      return reply.status(409).send(errorShape3("drafts_full", `There are already ${MAX_DRAFTS} saved drafts. Delete one you no longer need.`));
    }
    const draft = await prisma.$transaction(async (tx) => {
      const created = await tx.broadcastDraft.create({ data: { ...input, updatedBy: actor.username } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: "create_broadcast_draft", entity: "broadcast_draft", entityId: created.id }
      });
      return created;
    });
    return reply.status(201).send(draft);
  });
  app.put("/:id", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const input = readDraft(req.body);
    if (typeof input === "string") return reply.status(400).send(errorShape3("validation_error", input));
    const existing = await prisma.broadcastDraft.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return reply.status(404).send(errorShape3("not_found", "That draft was deleted."));
    return prisma.$transaction(async (tx) => {
      const updated = await tx.broadcastDraft.update({ where: { id }, data: { ...input, updatedBy: actor.username } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: "update_broadcast_draft", entity: "broadcast_draft", entityId: id }
      });
      return updated;
    });
  });
  app.delete("/:id", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const existing = await prisma.broadcastDraft.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return reply.status(404).send(errorShape3("not_found", "That draft was already deleted."));
    await prisma.$transaction(async (tx) => {
      await tx.broadcastDraft.delete({ where: { id } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: "delete_broadcast_draft", entity: "broadcast_draft", entityId: id }
      });
    });
    return { ok: true, id };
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
import { resolve as resolve3 } from "node:path";
import { fileURLToPath } from "node:url";

// packages/shared/src/botMenu.ts
var BOT_MENU_BUTTON_IDS = ["open", "write", "privacy", "help", "channel", "language"];
var DEFAULT_BOT_MENU_CONFIG = {
  buttons: [
    { id: "open", enabled: true, labelEn: "\u2728 Open DBU Secret", labelAm: "\u2728 DBU Secret \u12AD\u1348\u1275" },
    { id: "write", enabled: true, labelEn: "\u270D\uFE0F Write a confession", labelAm: "\u270D\uFE0F \u121D\u1235\u1322\u122D \u133B\u134D" },
    { id: "privacy", enabled: true, labelEn: "\u{1F512} Privacy", labelAm: "\u{1F512} \u130D\u120B\u12CA\u1290\u1275" },
    { id: "help", enabled: true, labelEn: "\u2753 Help", labelAm: "\u2753 \u12A5\u1308\u12DB" },
    { id: "channel", enabled: true, labelEn: "\u{1F4E3} Channel", labelAm: "\u{1F4E3} \u127B\u1293\u120D" },
    { id: "language", enabled: true, labelEn: "\u{1F310} \u12A0\u121B\u122D\u129B", labelAm: "\u{1F310} English" }
  ]
};
function validateBotMenuConfig(value) {
  if (!value || typeof value !== "object" || !("buttons" in value) || !Array.isArray(value.buttons)) {
    return { ok: false, message: "Provide a list of bot menu buttons." };
  }
  const submitted = value.buttons;
  if (submitted.length !== BOT_MENU_BUTTON_IDS.length) {
    return { ok: false, message: "All six built-in buttons must be provided." };
  }
  const byId = /* @__PURE__ */ new Map();
  for (const item of submitted) {
    if (!item || typeof item !== "object") {
      return { ok: false, message: "Each button must have an ID, enabled state, and English and Amharic labels." };
    }
    const button = item;
    if (typeof button.id !== "string" || !BOT_MENU_BUTTON_IDS.includes(button.id) || typeof button.enabled !== "boolean" || typeof button.labelEn !== "string" || typeof button.labelAm !== "string") {
      return { ok: false, message: "Each button must have a valid ID, enabled state, and English and Amharic labels." };
    }
    if (byId.has(button.id)) {
      return { ok: false, message: "Button IDs must be unique." };
    }
    for (const [label, language] of [[button.labelEn, "English"], [button.labelAm, "Amharic"]]) {
      if (!label.trim() || label.length > 64) {
        return { ok: false, message: `${language} button labels must be between 1 and 64 characters.` };
      }
    }
    byId.set(button.id, {
      id: button.id,
      enabled: button.enabled,
      labelEn: button.labelEn.trim(),
      labelAm: button.labelAm.trim()
    });
  }
  if (!byId.get("open")?.enabled && !byId.get("write")?.enabled) {
    return { ok: false, message: "Keep at least one primary button enabled: Open app or Write a confession." };
  }
  return {
    ok: true,
    config: { buttons: BOT_MENU_BUTTON_IDS.map((id) => byId.get(id)) }
  };
}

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

// apps/bot/src/storage.ts
var SESSION_TTL_MS = 24 * 60 * 60 * 1e3;
function memoryStorage() {
  const sessions = /* @__PURE__ */ new Map();
  const claims = /* @__PURE__ */ new Map();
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
      }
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
    }
  };
}
function hasNothingInProgress(value) {
  return Object.values(value).every((field) => field === void 0);
}
function isDuplicateKey(error) {
  return error?.code === "P2002";
}
function databaseStorage() {
  const sessionKey = (key) => `session:${key}`;
  const claimKey = (key) => `claim:${key}`;
  return {
    sessions: {
      async get(key) {
        const row = await prisma.botSession.findUnique({ where: { key: sessionKey(key) } });
        if (!row || row.expiresAt <= /* @__PURE__ */ new Date()) return void 0;
        return row.data;
      },
      async set(key, value) {
        if (hasNothingInProgress(value)) {
          await prisma.botSession.deleteMany({ where: { key: sessionKey(key) } });
          return;
        }
        const data = JSON.parse(JSON.stringify(value));
        const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
        await prisma.botSession.upsert({
          where: { key: sessionKey(key) },
          create: { key: sessionKey(key), data, expiresAt },
          update: { data, expiresAt }
        });
      },
      async delete(key) {
        await prisma.botSession.deleteMany({ where: { key: sessionKey(key) } });
      }
    },
    async claim(key, ttlMs) {
      const now = /* @__PURE__ */ new Date();
      await prisma.botSession.deleteMany({ where: { expiresAt: { lte: now } } });
      try {
        await prisma.botSession.create({
          data: { key: claimKey(key), data: {}, expiresAt: new Date(now.getTime() + ttlMs) }
        });
        return true;
      } catch (error) {
        if (isDuplicateKey(error)) return false;
        throw error;
      }
    },
    async release(key) {
      await prisma.botSession.deleteMany({ where: { key: claimKey(key) } });
    }
  };
}

// apps/bot/src/index.ts
var MIN_LEN = 10;
var DEFAULT_MINIAPP_URL = "https://dbu-secret-bot.vercel.app/";
var SUBMITTED_LOCK_MS = 10 * 60 * 1e3;
var LONG_CATEGORY_NAME = 14;
var CATEGORY_EMOJI = {
  crush: "\u{1F498}",
  "love-relationships": "\u{1F48C}",
  sex: "\u{1F525}",
  friendship: "\u{1F91D}",
  school: "\u{1F4DA}",
  career: "\u{1F4BC}",
  personal: "\u{1F331}",
  family: "\u{1F3E0}",
  money: "\u{1F4B8}",
  faith: "\u{1F54A}\uFE0F",
  funny: "\u{1F602}",
  other: "\u{1F5C2}\uFE0F"
};
var VISIBLE_COMMENT2 = {
  status: "published",
  OR: [{ parentId: null }, { parent: { status: "published" } }]
};
function tr(lang2) {
  const en = {
    welcome: (name) => [
      `*Welcome to DBU Secret*`,
      `_A space to share stories and perspectives anonymously._`,
      ``,
      `Your public display name is *${name}*. Your Telegram profile details are not shown with a published confession.`,
      ``,
      `Admins check confessions and remove anything that breaks the rules. Use the menu below to submit, explore the feed, or learn about privacy.`
    ].join("\n"),
    submitPrompt: `\u270D\uFE0F Please send your confession as a single message (at least ${MIN_LEN} characters).

Send /cancel at any time to stop.`,
    tooShort: `Please provide at least ${MIN_LEN} characters. You can try again or send /cancel to stop.`,
    categoryPrompt: `Select the category that best fits your confession, or choose Skip.`,
    reviewPrompt: `Please review your confession and category before submitting.`,
    reviewCategory: `Category`,
    shortenedPreview: `Preview shortened. The full text will be submitted.`,
    sessionExpired: `This draft has expired. Tap \u201CStart again\u201D to write a new one.`,
    editing: `Starting a new draft. Please send the updated confession below.`,
    replyPrompt: (tag2) => `\u{1F4AC} Replying to confession ${tag2}

Write your comment in one message. It will be visible in the discussion, but your Telegram profile details will not be shown. Avoid including identifying information.

Send /cancel to stop.`,
    replyEmpty: `Please write a comment before sending it.`,
    replyUnavailable: `This confession is no longer available for replies.`,
    replyNotAllowed: `You cannot comment right now. If you believe this is an error, please contact the moderation team.`,
    replyTooLong: (max) => `Comments can be at most ${max} characters. Shorten it and send it again, or send /cancel to stop.`,
    replyTooFast: `You're commenting very fast. Wait a moment, then send it again.`,
    replyPosted: (tag2) => `\u2705 Your comment on confession ${tag2} has been posted.`,
    replyToCommentPrompt: (tag2) => `\u{1F4AC} Replying to a comment on confession ${tag2}

Write your reply in one message. It will appear under that comment; your Telegram profile details will not be shown.

Send /cancel to stop.`,
    replyToCommentPosted: (tag2) => `\u2705 Your reply on confession ${tag2} has been posted.`,
    replyCancelled: `Reply cancelled.`,
    commentNotice: (tag2, comment) => `\u{1F4AC} <b>New comment on your confession ${tag2}</b>

<i>\u201C${comment}\u201D</i>`,
    published: (tag2) => `\u2705 *Published* \u2014 ${tag2} is now live in the feed.

Your Telegram profile details are not shown publicly. Admins may remove posts that break the community rules.`,
    received: (ref) => `\u2705 *Submission received* \u2014 reference *${ref}*

Your confession has been added to the moderation queue and will be reviewed before publication. We\u2019ll send you an update when a decision is made. Your Telegram profile details will not appear with a published confession.`,
    /** `button` is the review's send button as it shows now: Publish, or Submit for review. */
    postingLimit: (limit, button) => {
      const hours = limit.minutes / 60;
      const span = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? "" : "s"}` : `${limit.minutes} minutes`;
      return limit.limit === "burst" ? `\u23F3 You've posted ${limit.max} confessions in the last ${span}. Please wait a few minutes, then tap ${button} again. Your draft is kept.` : `\u23F3 You've posted ${limit.max} confessions in the last ${span}, the most allowed. Your draft is kept, so you can tap ${button} again later.`;
    },
    notAllowed: `We\u2019re unable to accept a submission from this account at the moment. If you believe this is an error, please contact the moderation team.`,
    cancelled: `Submission cancelled. Nothing was sent.`,
    name: (name) => `Your public display name is *${name}*.

It is used to identify your posts in the app; your Telegram profile details are not shown publicly.`,
    privacy: [
      `*Privacy and anonymity*`,
      `\xB7 Your Telegram profile details are not displayed with published confessions.`,
      `\xB7 Admins check confessions and remove anything that breaks the rules.`,
      `\xB7 Please avoid including names or other details that could identify you or someone else.`
    ].join("\n"),
    help: [
      `*DBU Secret \u2014 Help*`,
      `/start \u2014 open the welcome menu`,
      `/submit \u2014 submit a confession`,
      `/name \u2014 view your public display name`,
      `/notifications \u2014 turn new-confession messages on or off`,
      `/privacy \u2014 read our privacy guidance`,
      `/cancel \u2014 cancel the current submission or reply`,
      // Escaped: in Telegram Markdown a bare "_" pair turns "en · /lang" into italics.
      `/lang\\_en \xB7 /lang\\_am \u2014 change language`
    ].join("\n"),
    language: (l) => l === "am" ? `\u124B\u1295\u124B\u12CD \u12C8\u12F0 \u12A0\u121B\u122D\u129B \u1270\u1240\u12ED\u122F\u120D\u1362` : `Language changed to English.`,
    notifications: (on) => [
      `*Bot notifications*`,
      ``,
      `About your own confessions \u2014 always on:`,
      `\xB7 the bot confirms publication in this chat`,
      `\xB7 when someone comments on it`,
      ``,
      on ? `New confessions \u2014 \u{1F514} *On*` : `New confessions \u2014 \u{1F515} *Off*`,
      on ? `You get a message each time a confession is published.` : `You won\u2019t get a message when a confession is published.`
    ].join("\n"),
    buttons: {
      open: "\u2728 Open DBU Secret",
      write: "\u270D\uFE0F Write a confession",
      writeAnother: "\u270D\uFE0F Write another",
      startAgain: "\u270D\uFE0F Start again",
      privacy: "\u{1F512} Privacy",
      help: "\u2753 Help",
      channel: "\u{1F4E3} Channel",
      switchLanguage: "\u{1F310} \u12A0\u121B\u122D\u129B",
      back: "\u25C0\uFE0F Back",
      menu: "\u{1F3E0} Menu",
      submit: "\u2705 Publish confession",
      submitForReview: "\u2705 Submit for review",
      changeCategory: "\u{1F3F7}\uFE0F Change category",
      editText: "\u270F\uFE0F Edit text",
      cancel: "\u2716\uFE0F Cancel",
      skip: "\u23ED\uFE0F Skip",
      reply: "\u{1F4AC} Reply",
      viewComments: "\u{1F440} View comments",
      viewInApp: "\u{1F440} View in the app",
      staff: "\u{1F6E1}\uFE0F Staff console",
      alertsOff: "\u{1F515} Turn off new confessions",
      alertsOn: "\u{1F514} Turn on new confessions"
    },
    placeholders: {
      confession: "Type your confession\u2026",
      comment: "Write your comment\u2026"
    },
    toasts: {
      sending: "\u23F3 Sending\u2026",
      alreadySent: "\u2705 Already sent",
      alertsOff: "\u{1F515} New-confession messages turned off",
      alertsOn: "\u{1F514} New-confession messages turned on"
    },
    commands: [
      { command: "start", description: "Welcome and main menu" },
      { command: "submit", description: "Write a confession" },
      { command: "privacy", description: "How your anonymity is protected" },
      { command: "notifications", description: "Turn new-confession messages on or off" },
      { command: "name", description: "Your anonymous display name" },
      { command: "cancel", description: "Cancel what you are doing" },
      { command: "help", description: "All commands" }
    ]
  };
  const am = {
    welcome: (name) => [
      `*\u12C8\u12F0 \u12F0\u1265\u1228 \u1265\u122D\u1203\u1295 \u121D\u1235\u1322\u122E\u127D \u12A5\u1295\u12B3\u1295 \u1260\u12F0\u1205\u1293 \u1218\u1321*`,
      `_\u120D\u121D\u12F6\u127D\u12CE\u1295\u1293 \u1200\u1233\u1266\u127D\u12CE\u1295 \u1260\u1235\u121D-\u12A0\u120D\u1263\u1290\u1275 \u12EB\u12AB\u134D\u1209\u1362_`,
      ``,
      `\u1260\u12ED\u134B \u12E8\u121A\u1273\u12ED \u1235\u121D\u12CE *${name}* \u1290\u12CD\u1362 \u121D\u1235\u1322\u122D \u1232\u1273\u1270\u121D \u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u12A0\u12ED\u1273\u12ED\u121D\u1362`,
      ``,
      `\u12A0\u1235\u1270\u12F3\u12F3\u122A\u12CE\u127D \u121D\u1235\u1322\u122E\u127D\u1295 \u12ED\u1218\u1208\u12A8\u1273\u1209\u1364 \u1205\u130D \u12E8\u121A\u1325\u1231\u1275\u1295 \u12EB\u1235\u12C8\u130D\u12F3\u1209\u1362 \u1208\u121B\u1245\u1228\u1265\u1363 \u12DC\u1293\u12CD\u1295 \u1208\u121B\u1295\u1260\u1265 \u12C8\u12ED\u121D \u1235\u1208 \u130D\u120B\u12CA\u1290\u1275 \u1208\u121B\u12C8\u1245 \u12A8\u1273\u127D \u12EB\u1208\u12CD\u1295 \u121D\u1293\u120C \u12ED\u1320\u1240\u1219\u1362`
    ].join("\n"),
    submitPrompt: `\u270D\uFE0F \u12A5\u1263\u12AD\u12CE \u121D\u1235\u1322\u122D\u12CE\u1295 \u1260\u12A0\u1295\u12F5 \u1218\u120D\u12A5\u12AD\u1275 \u12ED\u120B\u12A9 (\u1262\u12EB\u1295\u1235 ${MIN_LEN} \u1241\u121D\u134A\u12CE\u127D)\u1362

\u1208\u121B\u124B\u1228\u1325 \u1260\u121B\u1295\u129B\u12CD\u121D \u130A\u12DC /cancel \u12ED\u120B\u12A9\u1362`,
    tooShort: `\u12A5\u1263\u12AD\u12CE \u1262\u12EB\u1295\u1235 ${MIN_LEN} \u1241\u121D\u134A\u12CE\u127D \u12EB\u1209\u1275\u1295 \u133D\u1211\u134D \u12EB\u1235\u1308\u1261\u1362 \u12A5\u1295\u12F0\u1308\u1293 \u12ED\u121E\u12AD\u1229 \u12C8\u12ED\u121D \u1208\u121B\u124B\u1228\u1325 /cancel \u12ED\u120B\u12A9\u1362`,
    categoryPrompt: `\u1208\u121D\u1235\u1322\u122D\u12CE \u1270\u1235\u121B\u121A \u12E8\u1206\u1290\u12CD\u1295 \u121D\u12F5\u1265 \u12ED\u121D\u1228\u1321 \u12C8\u12ED\u121D \u201C\u12DD\u1208\u120D\u201D \u12ED\u121D\u1228\u1321\u1362`,
    reviewPrompt: `\u12A8\u121B\u1245\u1228\u1265\u12CE \u1260\u134A\u1275 \u121D\u1235\u1322\u122D\u12CE\u1295\u1293 \u121D\u12F5\u1261\u1295 \u12ED\u1308\u121D\u130D\u1219\u1362`,
    reviewCategory: `\u121D\u12F5\u1265`,
    shortenedPreview: `\u1245\u12F5\u1218 \u12A5\u12ED\u1273\u12CD \u1270\u1246\u122D\u1327\u120D\u1364 \u1219\u1209\u12CD \u133D\u1211\u134D \u12ED\u1240\u122D\u1263\u120D\u1362`,
    sessionExpired: `\u12ED\u1205 \u1228\u1242\u1245 \u130A\u12DC\u12CD \u12A0\u120D\u134F\u120D\u1362 \u12A0\u12F2\u1235 \u1208\u1218\u133B\u134D \u201C\u12A5\u1295\u12F0\u1308\u1293 \u1300\u121D\u122D\u201D\u1295 \u12ED\u132B\u1291\u1362`,
    editing: `\u12A0\u12F2\u1235 \u1228\u1242\u1245 \u12A5\u12E8\u1300\u1218\u122D\u1295 \u1290\u12CD\u1362 \u12A5\u1263\u12AD\u12CE \u12E8\u1270\u123B\u123B\u1208\u12CD\u1295 \u121D\u1235\u1322\u122D \u12A8\u1273\u127D \u12ED\u120B\u12A9\u1362`,
    replyPrompt: (tag2) => `\u{1F4AC} \u1208 ${tag2} \u121D\u1235\u1322\u122D \u121D\u120B\u123D \u12A5\u12E8\u1230\u1321 \u1290\u12CD\u1362

\u12A0\u1235\u1270\u12EB\u12E8\u1275\u12CE\u1295 \u1260\u12A0\u1295\u12F5 \u1218\u120D\u12A5\u12AD\u1275 \u12ED\u133B\u1349\u1362 \u1260\u12CD\u12ED\u12ED\u1271 \u12CD\u1235\u1325 \u1208\u120C\u120E\u127D \u12ED\u1273\u12EB\u120D\u1364 \u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u130D\u1295 \u12A0\u12ED\u1273\u12ED\u121D\u1362 \u12A5\u122D\u1235\u12CE\u1295 \u120A\u1208\u12E9 \u12E8\u121A\u127D\u1209 \u1218\u1228\u1303\u12CE\u127D\u1295 \u12A0\u12EB\u12AB\u1275\u1271\u1362

\u1208\u121B\u124B\u1228\u1325 /cancel \u12ED\u120B\u12A9\u1362`,
    replyEmpty: `\u12A5\u1263\u12AD\u12CE \u12A8\u1218\u120B\u12AD\u12CE \u1260\u134A\u1275 \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u12ED\u133B\u1349\u1362`,
    replyUnavailable: `\u1208\u12DA\u1205 \u121D\u1235\u1322\u122D \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1218\u1235\u1320\u1275 \u12A0\u12ED\u127B\u120D\u121D\u1362`,
    replyNotAllowed: `\u1260\u12A0\u1201\u1291 \u130A\u12DC \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1218\u1235\u1320\u1275 \u12A0\u12ED\u127D\u1209\u121D\u1362 \u12ED\u1205 \u1235\u1205\u1270\u1275 \u12A5\u1295\u12F0\u1206\u1290 \u12AB\u1218\u1291 \u12A5\u1263\u12AD\u12CE \u12E8\u130D\u121D\u1308\u121B \u1261\u12F5\u1291\u1295 \u12EB\u1290\u130B\u130D\u1229\u1362`,
    replyTooLong: (max) => `\u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1262\u1260\u12DB ${max} \u1241\u121D\u134A\u12CE\u127D \u120A\u1296\u1229\u1275 \u12ED\u127D\u120B\u120D\u1362 \u12A0\u1233\u1325\u1228\u12CD \u12A5\u1295\u12F0\u1308\u1293 \u12ED\u120B\u12A9\u1363 \u12C8\u12ED\u121D \u1208\u121B\u124B\u1228\u1325 /cancel \u12ED\u120B\u12A9\u1362`,
    replyTooFast: `\u1260\u1323\u121D \u1260\u134D\u1325\u1290\u1275 \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u12A5\u12E8\u1230\u1321 \u1290\u12CD\u1362 \u1275\u1295\u123D \u1246\u12ED\u1270\u12CD \u12A5\u1295\u12F0\u1308\u1293 \u12ED\u120B\u12A9\u1362`,
    replyPosted: (tag2) => `\u2705 \u1260 ${tag2} \u121D\u1235\u1322\u122D \u120B\u12ED \u12E8\u133B\u1349\u1275 \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1273\u1275\u121F\u120D\u1362`,
    replyToCommentPrompt: (tag2) => `\u{1F4AC} \u1260\u121D\u1235\u1322\u122D ${tag2} \u120B\u12ED \u120B\u1208 \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u121D\u120B\u123D \u12A5\u12E8\u1230\u1321 \u1290\u12CD\u1362

\u121D\u120B\u123D\u12CE\u1295 \u1260\u12A0\u1295\u12F5 \u1218\u120D\u12A5\u12AD\u1275 \u12ED\u133B\u1349\u1362 \u12A8\u12DA\u12EB \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1235\u122D \u12ED\u1273\u12EB\u120D\u1364 \u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u12A0\u12ED\u1273\u12ED\u121D\u1362

\u1208\u121B\u124B\u1228\u1325 /cancel \u12ED\u120B\u12A9\u1362`,
    replyToCommentPosted: (tag2) => `\u2705 \u1260\u121D\u1235\u1322\u122D ${tag2} \u120B\u12ED \u12E8\u133B\u1349\u1275 \u121D\u120B\u123D \u1273\u1275\u121F\u120D\u1362`,
    replyCancelled: `\u121D\u120B\u1239 \u1270\u1230\u122D\u12DF\u120D\u1362`,
    commentNotice: (tag2, comment) => `\u{1F4AC} <b>\u1260\u121D\u1235\u1322\u122D\u12CE ${tag2} \u120B\u12ED \u12A0\u12F2\u1235 \u12A0\u1235\u1270\u12EB\u12E8\u1275</b>

<i>\u201C${comment}\u201D</i>`,
    published: (tag2) => `\u2705 *\u1273\u1275\u121F\u120D* \u2014 ${tag2} \u12A0\u1201\u1295 \u1260\u12DC\u1293\u12CD \u12CD\u1235\u1325 \u12ED\u1273\u12EB\u120D\u1362

\u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u1260\u12ED\u134B \u12A0\u12ED\u1273\u12ED\u121D\u1362 \u1205\u130E\u1279\u1295 \u12E8\u121A\u1325\u1231 \u120D\u1325\u134E\u127D\u1295 \u12A0\u1235\u1270\u12F3\u12F3\u122A\u12CE\u127D \u12A8\u122A\u1356\u122D\u1275 \u1260\u128B\u120B \u120A\u12EB\u1235\u12C8\u130D\u12F1 \u12ED\u127D\u120B\u1209\u1362`,
    received: (ref) => `\u2705 *\u121B\u1245\u1228\u1262\u12EB\u12CE \u12F0\u122D\u1236\u1293\u120D* \u2014 \u121B\u1323\u1240\u123B *${ref}*

\u121D\u1235\u1322\u122D\u12CE \u1208\u130D\u121D\u1308\u121B \u12C8\u12F0 \u1230\u120D\u1349 \u1270\u1328\u121D\u122F\u120D\u1364 \u12A8\u1218\u1273\u1270\u1219 \u1260\u134A\u1275 \u1261\u12F5\u1293\u127D\u1295 \u12ED\u1308\u1218\u130D\u1218\u12CB\u120D\u1362 \u12CD\u1233\u1294 \u1232\u12F0\u122D\u1235 \u1260\u12DA\u1205 \u1266\u1275 \u12A5\u1293\u1233\u12CD\u1245\u12CE\u1273\u1208\u1295\u1362 \u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u1260\u1273\u1270\u1218\u12CD \u121D\u1235\u1322\u122D \u120B\u12ED \u12A0\u12ED\u1273\u12ED\u121D\u1362`,
    postingLimit: (limit, button) => {
      const hours = limit.minutes / 60;
      const span = Number.isInteger(hours) ? `${hours} \u1230\u12D3\u1275` : `${limit.minutes} \u12F0\u1242\u1243`;
      return limit.limit === "burst" ? `\u23F3 \u1260${span} \u12CD\u1235\u1325 ${limit.max} \u121D\u1235\u1322\u122E\u127D\u1295 \u120D\u12A8\u12CB\u120D\u1362 \u1325\u1242\u1275 \u12F0\u1242\u1243\u12CE\u127D \u1320\u1265\u1240\u12CD \xAB${button}\xBB\u1295 \u12A5\u1295\u12F0\u1308\u1293 \u12ED\u1295\u12A9\u1362 \u1228\u1242\u1245\u12CE \u1270\u1240\u121D\u1327\u120D\u1362` : `\u23F3 \u1260${span} \u12CD\u1235\u1325 \u12E8\u121A\u1348\u1240\u12F0\u12CD\u1295 ${limit.max} \u121D\u1235\u1322\u122E\u127D \u120D\u12A8\u12CB\u120D\u1362 \u1228\u1242\u1245\u12CE \u1270\u1240\u121D\u1327\u120D\u1364 \u1246\u12E8\u1275 \u1265\u1208\u12CD \xAB${button}\xBB\u1295 \u12A5\u1295\u12F0\u1308\u1293 \u12ED\u1295\u12A9\u1362`;
    },
    notAllowed: `\u1260\u12A0\u1201\u1291 \u130A\u12DC \u12A8\u12DA\u1205 \u1218\u1208\u12EB \u121B\u1245\u1228\u1262\u12EB \u1218\u1240\u1260\u120D \u12A0\u1295\u127D\u120D\u121D\u1362 \u12ED\u1205 \u1235\u1205\u1270\u1275 \u12A5\u1295\u12F0\u1206\u1290 \u12AB\u1218\u1291 \u12A5\u1263\u12AD\u12CE \u12E8\u130D\u121D\u1308\u121B \u1261\u12F5\u1291\u1295 \u12EB\u1290\u130B\u130D\u1229\u1362`,
    cancelled: `\u121B\u1245\u1228\u1262\u12EB\u12CD \u1270\u1230\u122D\u12DF\u120D\u1362 \u121D\u1295\u121D \u12A0\u120D\u1270\u120B\u12A8\u121D\u1362`,
    name: (name) => `\u1260\u12ED\u134B \u12E8\u121A\u1273\u12ED \u1235\u121D\u12CE *${name}* \u1290\u12CD\u1362

\u1260\u1218\u1270\u130D\u1260\u122A\u12EB\u12CD \u12CD\u1235\u1325 \u120D\u1325\u134E\u127D\u12CE\u1295 \u1208\u1218\u1208\u12E8\u1275 \u12ED\u1320\u1245\u121B\u120D\u1364 \u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u1260\u12ED\u134B \u12A0\u12ED\u1273\u12ED\u121D\u1362`,
    privacy: [
      `*\u130D\u120B\u12CA\u1290\u1275\u1293 \u1235\u121D-\u12A0\u120D\u1263\u1290\u1275*`,
      `\xB7 \u121D\u1235\u1322\u122D\u12CE \u1232\u1273\u1270\u121D \u12E8\u1274\u120C\u130D\u122B\u121D \u12E8\u1218\u1308\u1208\u132B \u1218\u1228\u1303\u12CE \u12A0\u12ED\u1273\u12ED\u121D\u1362`,
      `\xB7 \u12A0\u1235\u1270\u12F3\u12F3\u122A\u12CE\u127D \u121D\u1235\u1322\u122E\u127D\u1295 \u12ED\u1218\u1208\u12A8\u1273\u1209\u1364 \u1205\u130D \u12E8\u121A\u1325\u1231\u1275\u1295 \u12EB\u1235\u12C8\u130D\u12F3\u1209\u1362`,
      `\xB7 \u12A5\u122D\u1235\u12CE\u1295 \u12C8\u12ED\u121D \u120C\u120B \u1230\u12CD\u1295 \u120A\u1208\u12E9 \u12E8\u121A\u127D\u1209 \u1235\u121E\u127D\u1295\u1293 \u12DD\u122D\u12DD\u122E\u127D\u1295 \u12A8\u121B\u1235\u1308\u1263\u1275 \u12ED\u1246\u1320\u1261\u1362`
    ].join("\n"),
    help: [
      `*\u12F0\u1265\u1228 \u1265\u122D\u1203\u1295 \u121D\u1235\u1322\u122E\u127D \u2014 \u12A5\u1308\u12DB*`,
      `/start \u2014 \u12E8\u1218\u130D\u1262\u12EB \u121D\u1293\u120C\u1295 \u12AD\u1348\u1275`,
      `/submit \u2014 \u121D\u1235\u1322\u122D \u12A0\u1245\u122D\u1265`,
      `/name \u2014 \u1260\u12ED\u134B \u12E8\u121A\u1273\u12ED \u1235\u121D\u1205\u1295 \u1270\u1218\u120D\u12A8\u1275`,
      `/notifications \u2014 \u12E8\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u121B\u1233\u12C8\u1242\u12EB\u12CE\u127D\u1295 \u12A0\u1265\u122B \u12C8\u12ED\u121D \u12A0\u1325\u134B`,
      `/privacy \u2014 \u12E8\u130D\u120B\u12CA\u1290\u1275 \u1218\u1218\u122A\u12EB\u1295 \u12A0\u1295\u1265\u1265`,
      `/cancel \u2014 \u121B\u1245\u1228\u1262\u12EB\u1295 \u12C8\u12ED\u121D \u121D\u120B\u123D\u1295 \u1230\u122D\u12DD`,
      `/lang\\_en \xB7 /lang\\_am \u2014 \u124B\u1295\u124B \u1240\u12ED\u122D`
    ].join("\n"),
    language: (l) => l === "am" ? `\u124B\u1295\u124B\u12CD \u12C8\u12F0 \u12A0\u121B\u122D\u129B \u1270\u1240\u12ED\u122F\u120D\u1362` : `Language changed to English.`,
    notifications: (on) => [
      `*\u12E8\u1266\u1275 \u121B\u1233\u12C8\u1242\u12EB\u12CE\u127D*`,
      ``,
      `\u1235\u1208\u122B\u1235\u12CE \u121D\u1235\u1322\u122E\u127D \u2014 \u1201\u120D\u130A\u12DC \u12ED\u12F0\u122D\u1235\u12CE\u1273\u120D\u1366`,
      `\xB7 \u1273\u1275\u121E \u1260\u12DA\u1205 \u12CD\u12ED\u12ED\u1275 \u12ED\u1228\u130B\u1308\u1325\u120D\u12CE\u1273\u120D`,
      `\xB7 \u1260\u121D\u1235\u1322\u122D\u12CE \u120B\u12ED \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1232\u133B\u134D`,
      ``,
      on ? `\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122E\u127D \u2014 \u{1F514} *\u1260\u122D\u1277\u120D*` : `\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122E\u127D \u2014 \u{1F515} *\u1320\u134D\u1277\u120D*`,
      on ? `\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u1260\u1273\u1270\u1218 \u1241\u1325\u122D \u1218\u120D\u12A5\u12AD\u1275 \u12ED\u12F0\u122D\u1235\u12CE\u1273\u120D\u1362` : `\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u1232\u1273\u1270\u121D \u1218\u120D\u12A5\u12AD\u1275 \u12A0\u12ED\u12F0\u122D\u1235\u12CE\u1275\u121D\u1362`
    ].join("\n"),
    buttons: {
      open: "\u2728 DBU Secret \u12AD\u1348\u1275",
      write: "\u270D\uFE0F \u121D\u1235\u1322\u122D \u133B\u134D",
      writeAnother: "\u270D\uFE0F \u120C\u120B \u133B\u134D",
      startAgain: "\u270D\uFE0F \u12A5\u1295\u12F0\u1308\u1293 \u1300\u121D\u122D",
      privacy: "\u{1F512} \u130D\u120B\u12CA\u1290\u1275",
      help: "\u2753 \u12A5\u1308\u12DB",
      channel: "\u{1F4E3} \u127B\u1293\u120D",
      switchLanguage: "\u{1F310} English",
      back: "\u25C0\uFE0F \u1270\u1218\u1208\u1235",
      menu: "\u{1F3E0} \u121D\u1293\u120C",
      submit: "\u2705 \u121D\u1235\u1322\u122D\u1295 \u12A0\u1275\u121D",
      submitForReview: "\u2705 \u1208\u130D\u121D\u1308\u121B \u12A0\u1245\u122D\u1265",
      changeCategory: "\u{1F3F7}\uFE0F \u121D\u12F5\u1265 \u1240\u12ED\u122D",
      editText: "\u270F\uFE0F \u133D\u1211\u1349\u1295 \u12A0\u1235\u1270\u12AB\u12AD\u120D",
      cancel: "\u2716\uFE0F \u1230\u122D\u12DD",
      skip: "\u23ED\uFE0F \u12DD\u1208\u120D",
      reply: "\u{1F4AC} \u12A0\u1235\u1270\u12EB\u12E8\u1275 \u1235\u1325",
      viewComments: "\u{1F440} \u12A0\u1235\u1270\u12EB\u12E8\u1276\u127D\u1295 \u1270\u1218\u120D\u12A8\u1275",
      viewInApp: "\u{1F440} \u1260\u1218\u1270\u130D\u1260\u122A\u12EB\u12CD \u1270\u1218\u120D\u12A8\u1275",
      staff: "\u{1F6E1}\uFE0F \u12E8\u12A0\u1235\u1270\u12F3\u12F3\u122A \u121B\u12D5\u12A8\u120D",
      alertsOff: "\u{1F515} \u12E8\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u121B\u1233\u12C8\u1242\u12EB \u12A0\u1325\u134B",
      alertsOn: "\u{1F514} \u12E8\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u121B\u1233\u12C8\u1242\u12EB \u12A0\u1265\u122B"
    },
    placeholders: {
      confession: "\u121D\u1235\u1322\u122D\u12CE\u1295 \u12ED\u133B\u1349\u2026",
      comment: "\u12A0\u1235\u1270\u12EB\u12E8\u1275\u12CE\u1295 \u12ED\u133B\u1349\u2026"
    },
    toasts: {
      sending: "\u23F3 \u1260\u1218\u120B\u12AD \u120B\u12ED\u2026",
      alreadySent: "\u2705 \u12A0\u1235\u1240\u12F5\u121E \u1270\u120D\u12B3\u120D",
      alertsOff: "\u{1F515} \u12E8\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u121B\u1233\u12C8\u1242\u12EB\u12CE\u127D \u1320\u134D\u1270\u12CB\u120D",
      alertsOn: "\u{1F514} \u12E8\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u121B\u1233\u12C8\u1242\u12EB\u12CE\u127D \u1260\u122D\u1270\u12CB\u120D"
    },
    commands: [
      { command: "start", description: "\u1218\u130D\u1262\u12EB\u1293 \u12CB\u1293 \u121D\u1293\u120C" },
      { command: "submit", description: "\u121D\u1235\u1322\u122D \u133B\u134D" },
      { command: "privacy", description: "\u1235\u121D-\u12A0\u120D\u1263\u1290\u1275\u12CE \u12A5\u1295\u12F4\u1275 \u12A5\u1295\u12F0\u121A\u1320\u1260\u1245" },
      { command: "notifications", description: "\u12E8\u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D \u121B\u1233\u12C8\u1242\u12EB\u12CE\u127D\u1295 \u12A0\u1265\u122B \u12C8\u12ED\u121D \u12A0\u1325\u134B" },
      { command: "name", description: "\u1260\u12ED\u134B \u12E8\u121A\u1273\u12ED \u1235\u121D\u12CE" },
      { command: "cancel", description: "\u12E8\u1300\u1218\u1229\u1275\u1295 \u1202\u12F0\u1275 \u1230\u122D\u12DD" },
      { command: "help", description: "\u1201\u1209\u121D \u1275\u12D5\u12DB\u12DE\u127D" }
    ]
  };
  return lang2 === "am" ? am : en;
}
function miniAppUrl2() {
  return process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL;
}
function adminTelegramIds() {
  return (process.env.ADMIN_TELEGRAM_IDS ?? process.env.VITE_ADMIN_IDS ?? "").split(",").map((value) => value.trim()).filter((value) => /^\d+$/.test(value));
}
function isStaff(ctx) {
  return ctx.from !== void 0 && adminTelegramIds().includes(String(ctx.from.id));
}
function adminConsoleUrl(params = {}) {
  const url = new URL(process.env.ADMIN_URL?.trim() || "https://dbu-secret-bot.vercel.app/admin");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}
async function staffConsole(openedFromMenu) {
  const [waiting, openReports, autoPublish] = await Promise.all([
    prisma.confession.count({ where: { status: { in: ["pending", "under_review", "revision_requested"] } } }),
    prisma.report.count({ where: { status: "open" } }),
    readAutoPublish()
  ]);
  const open3 = (label, section) => Markup.button.url(label, adminConsoleUrl({ section }));
  const text = [
    "\u{1F6E1}\uFE0F *DBU Secret \xB7 Staff console*",
    "",
    `\u23F3 *${waiting}* waiting for review`,
    `\u{1F6A9} *${openReports}* open ${openReports === 1 ? "report" : "reports"}`,
    autoPublish ? "\u26A1 Auto-post: *On* (Telegram posts go live at once)" : "\u23F8 Auto-post: *Off* (every confession waits for approval)",
    "",
    "Choose a section to open it. Sign in first if the console asks."
  ].join("\n");
  const keyboard3 = Markup.inlineKeyboard([
    [open3("\u{1F4CA} Overview", "overview"), open3(`\u{1F4CB} Review queue \xB7 ${waiting}`, "queue")],
    [open3(openReports > 0 ? `\u{1F6A9} Reports \xB7 ${openReports}` : "\u{1F6A9} Reports", "reports"), open3("\u{1F5C2} History", "history")],
    [open3("\u{1F4AC} Replies", "replies"), open3("\u{1F465} Users", "users")],
    [open3("\u{1F4E3} Broadcast", "broadcast"), open3("\u{1F518} Bot buttons", "buttons")],
    [open3("\u{1F9D1}\u200D\u{1F4BC} Staff accounts", "staff"), open3(autoPublish ? "\u26A1 Auto-post \xB7 On" : "\u23F8 Auto-post \xB7 Off", "autopost")],
    ...openedFromMenu ? [[Markup.button.callback(tr("en").buttons.back, "menu")]] : []
  ]);
  return { text, keyboard: keyboard3 };
}
function miniAppActionUrl(params) {
  const url = new URL(miniAppUrl2());
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}
function miniAppPostUrl2(number) {
  const base = miniAppUrl2();
  if (!number) return base;
  try {
    const url = new URL(base);
    url.searchParams.set("post", String(number));
    return url.toString();
  } catch {
    return base;
  }
}
function miniAppCommentUrl2(number, commentId) {
  const base = miniAppPostUrl2(number);
  if (!number) return base;
  try {
    const url = new URL(base);
    url.searchParams.set("comment", commentId);
    return url.toString();
  } catch {
    return base;
  }
}
async function mainMenu(lang2, staff = false) {
  const rows = await prisma.$queryRaw`
    SELECT config FROM bot_menu_settings WHERE id = 'main' LIMIT 1
  `;
  const saved = rows[0] ? validateBotMenuConfig(rows[0].config) : null;
  if (saved && !saved.ok) {
    console.warn(`[bot] Ignoring invalid saved menu buttons: ${saved.message}`);
  }
  const config = saved?.ok ? saved.config : DEFAULT_BOT_MENU_CONFIG;
  const buttons = new Map(config.buttons.map((button) => [button.id, button]));
  const label = (id) => {
    const button = buttons.get(id);
    return lang2 === "am" ? button?.labelAm : button?.labelEn;
  };
  const enabled = (id) => buttons.get(id)?.enabled === true;
  const rowsToShow = [
    enabled("open") ? [Markup.button.webApp(label("open"), miniAppUrl2())] : [],
    enabled("write") ? [Markup.button.webApp(label("write"), miniAppActionUrl({ compose: "write" }))] : [],
    [
      ...enabled("privacy") ? [Markup.button.webApp(label("privacy"), miniAppActionUrl({ tab: "profile", view: "privacy" }))] : [],
      ...enabled("help") ? [Markup.button.webApp(label("help"), miniAppActionUrl({ tab: "profile", view: "rules" }))] : []
    ],
    [
      ...enabled("channel") ? [Markup.button.webApp(label("channel"), miniAppActionUrl({ tab: "feed" }))] : [],
      // Switches the bot itself, in place; opening the app in the other language left the bot unchanged.
      ...enabled("language") ? [Markup.button.callback(label("language"), "lang")] : []
    ],
    staff ? [Markup.button.callback(tr(lang2).buttons.staff, "admin")] : []
  ].filter((row) => row.length > 0);
  return Markup.inlineKeyboard(rowsToShow);
}
function infoKeyboard(lang2, openedFrom) {
  const b = tr(lang2).buttons;
  return Markup.inlineKeyboard([[
    Markup.button.callback(openedFrom === "menu" ? b.back : b.menu, "menu"),
    Markup.button.callback(b.write, "write")
  ]]);
}
function alertsKeyboard(lang2, on) {
  const b = tr(lang2).buttons;
  return Markup.inlineKeyboard([
    [on ? Markup.button.callback(b.alertsOff, "alerts:off:screen") : Markup.button.callback(b.alertsOn, "alerts:on:screen")],
    [Markup.button.callback(b.menu, "menu"), Markup.button.callback(b.write, "write")]
  ]);
}
function restartKeyboard(lang2) {
  const b = tr(lang2).buttons;
  return Markup.inlineKeyboard([[
    Markup.button.callback(b.startAgain, "write"),
    Markup.button.callback(b.menu, "menu")
  ]]);
}
function submittedKeyboard(lang2, number) {
  const b = tr(lang2).buttons;
  return Markup.inlineKeyboard([
    [Markup.button.webApp(b.open, miniAppPostUrl2(number))],
    [Markup.button.callback(b.writeAnother, "write")]
  ]);
}
function commentNoticeKeyboard(lang2, confession) {
  const b = tr(lang2).buttons;
  return Markup.inlineKeyboard([[
    Markup.button.callback(b.reply, `reply:${confession.id}`),
    Markup.button.webApp(b.viewComments, miniAppPostUrl2(confession.confessionNumber))
  ]]);
}
function confessionTag(number, lang2) {
  if (number) return `#${String(number).padStart(4, "0")}`;
  return lang2 === "am" ? "\u12ED\u1205 \u121D\u1235\u1322\u122D" : "this confession";
}
function postingLimitOf2(error) {
  if (!(error instanceof Error) || error.name !== "PostingLimitError") return null;
  const { limit, max, minutes } = error;
  if (limit !== "burst" && limit !== "daily" || typeof max !== "number" || typeof minutes !== "number") return null;
  return { limit, max, minutes };
}
function escapeHtml3(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function commentPreview(value, max = 180) {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}\u2026` : flat;
}
function categoryName(category, lang2) {
  return lang2 === "am" ? category.nameAm : category.nameEn;
}
function categoryLabel(category, lang2) {
  const emoji = CATEGORY_EMOJI[category.slug];
  return emoji ? `${emoji} ${categoryName(category, lang2)}` : categoryName(category, lang2);
}
function pairUp(items) {
  const rows = [];
  let waiting;
  for (const { button, wide } of items) {
    if (wide) {
      rows.push([button]);
    } else if (waiting === void 0) {
      waiting = button;
    } else {
      rows.push([waiting, button]);
      waiting = void 0;
    }
  }
  if (waiting !== void 0) rows.push([waiting]);
  return rows;
}
async function categoriesKeyboard(lang2) {
  const categories = await prisma.category.findMany({ orderBy: { sortOrder: "asc" } });
  const b = tr(lang2).buttons;
  const rows = pairUp(
    categories.map((category) => ({
      button: Markup.button.callback(categoryLabel(category, lang2), `cat:${category.slug}`),
      wide: Array.from(categoryName(category, lang2)).length > LONG_CATEGORY_NAME
    }))
  );
  rows.push([Markup.button.callback(b.skip, "cat:skip"), Markup.button.callback(b.cancel, "confession:cancel")]);
  return Markup.inlineKeyboard(rows);
}
function reviewKeyboard(lang2, slug, autoPublish) {
  const b = tr(lang2).buttons;
  const confirm = `confession:confirm:${slug}`;
  return Markup.inlineKeyboard([
    // Named for what happens now; the send itself checks Auto-post again, in case an admin changed it.
    [Markup.button.callback(autoPublish ? b.submit : b.submitForReview, Buffer.byteLength(confirm) <= 64 ? confirm : "confession:confirm")],
    [
      Markup.button.callback(b.changeCategory, "confession:category"),
      Markup.button.callback(b.editText, "confession:edit")
    ],
    [Markup.button.callback(b.cancel, "confession:cancel")]
  ]);
}
function callbackMessage(ctx) {
  return ctx.callbackQuery && "message" in ctx.callbackQuery ? ctx.callbackQuery.message : void 0;
}
function repliedDraft(ctx) {
  const message = callbackMessage(ctx);
  if (!message || !("reply_to_message" in message)) return void 0;
  const replied = message.reply_to_message;
  return replied?.text?.trim() || void 0;
}
function callbackMessageKey(ctx) {
  const message = callbackMessage(ctx);
  return message ? `${message.chat.id}:${message.message_id}` : void 0;
}
async function ack(ctx, text, alert = false) {
  try {
    await ctx.answerCbQuery(text, alert ? { show_alert: true } : void 0);
  } catch {
  }
}
async function show(ctx, text, keyboard3, markdown = false) {
  const extra = { ...markdown ? { parse_mode: "Markdown" } : {}, ...keyboard3 };
  try {
    await ctx.editMessageText(text, extra);
  } catch (error) {
    if (/message is not modified/i.test(String(error?.message))) return;
    await ctx.reply(text, extra);
  }
}
async function syncBotMenu(telegram) {
  try {
    await telegram.setMyCommands(tr("en").commands);
    await telegram.setMyCommands(tr("am").commands, { language_code: "am" });
    const current3 = await telegram.getChatMenuButton();
    if (current3.type !== "web_app") {
      await telegram.setChatMenuButton({
        menuButton: { type: "web_app", text: "Open", web_app: { url: miniAppUrl2() } }
      });
    }
  } catch (error) {
    console.warn(`[bot] Could not update the command list or menu button: ${error.message}`);
  }
}
async function notifyPollingSubscribers(token, confession) {
  try {
    const users = await prisma.user.findMany({
      where: { telegramId: { gt: 0n }, notifyNewConfessions: true },
      select: { telegramId: true, language: true }
    });
    const audience = users.filter((user) => user.telegramId !== confession.authorTelegramId);
    if (audience.length === 0) return;
    const postUrl = new URL(process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL);
    postUrl.searchParams.set("post", String(confession.number));
    const number = `#${String(confession.number).padStart(4, "0")}`;
    const excerpt = confession.content.trim().slice(0, 700);
    for (let index = 0; index < audience.length; index += 1) {
      const user = audience[index];
      const text = user.language === "am" ? `\u{1F4F0} \u12A0\u12F2\u1235 \u121D\u1235\u1322\u122D ${number}

${excerpt}${confession.content.length > 700 ? "\u2026" : ""}

\u1260\u1218\u1270\u130D\u1260\u122A\u12EB\u12CD \u12CD\u1235\u1325 \u12ED\u12AD\u1348\u1271\u1366 ${postUrl}` : `\u{1F4F0} New confession ${number}

${excerpt}${confession.content.length > 700 ? "\u2026" : ""}

Open in the app: ${postUrl}`;
      try {
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chat_id: String(user.telegramId),
            text,
            disable_web_page_preview: true
          }),
          signal: AbortSignal.timeout(5e3)
        });
        if (!response.ok) {
          console.warn(`[bot] Telegram refused a publication alert for user ${String(user.telegramId)} (${response.status})`);
        }
      } catch (error) {
        console.warn(`[bot] Could not send a publication alert to user ${String(user.telegramId)}: ${error.message}`);
      }
      if (index + 1 < audience.length) await new Promise((resolve5) => setTimeout(resolve5, 50));
    }
  } catch (error) {
    console.warn(`[bot] Could not notify subscribers about ${confessionTag(confession.number, "en")}: ${error.message}`);
  }
}
function createBot(token, options = {}) {
  const storage = options.storage ?? memoryStorage();
  const bot = new Telegraf(token);
  bot.use(session({ store: storage.sessions, defaultSession: () => ({}) }));
  bot.catch((error, ctx) => {
    console.error(`[bot] Failed to handle update ${ctx.update.update_id}: ${error.message}`);
  });
  const submitting = /* @__PURE__ */ new Set();
  async function userLanguage(ctx) {
    const existing = await prisma.user.findUnique({ where: { telegramId: ctx.from?.id ?? 0 } });
    return existing?.language === "am" ? "am" : "en";
  }
  async function userAlerts(ctx) {
    const existing = await prisma.user.findUnique({ where: { telegramId: ctx.from?.id ?? 0 } });
    return { lang: existing?.language === "am" ? "am" : "en", on: existing?.notifyNewConfessions !== false };
  }
  async function setAlerts(ctx, on) {
    const lang2 = await userLanguage(ctx);
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { notifyNewConfessions: on },
      create: { telegramId: ctx.from?.id ?? 0, language: lang2, notifyNewConfessions: on }
    });
    return lang2;
  }
  function welcomeText(ctx, lang2) {
    return tr(lang2).welcome(anonymousNameFor(ctx.from?.id ?? 0));
  }
  async function showWelcome(ctx, lang2) {
    await ctx.reply(welcomeText(ctx, lang2), { parse_mode: "Markdown", ...await mainMenu(lang2, isStaff(ctx)) });
  }
  async function startWriting(ctx, lang2) {
    ctx.session.reply = void 0;
    ctx.session.submit = { language: lang2 };
    await ctx.reply(tr(lang2).submitPrompt, Markup.forceReply().placeholder(tr(lang2).placeholders.confession));
  }
  async function submitDraft(ctx, slugFromButton) {
    const state = ctx.session.submit;
    const lang2 = state?.language ?? await userLanguage(ctx);
    const content = repliedDraft(ctx) ?? state?.content;
    const slug = slugFromButton ?? state?.categorySlug;
    await ack(ctx);
    if (!content || content.length < MIN_LEN || !slug) {
      await show(ctx, tr(lang2).sessionExpired, restartKeyboard(lang2));
      return false;
    }
    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: {},
      create: { telegramId: ctx.from?.id ?? 0, language: lang2 }
    });
    if (user.isBanned) {
      ctx.session.submit = void 0;
      await show(ctx, tr(lang2).notAllowed, Markup.inlineKeyboard([]));
      return false;
    }
    const category = slug === "skip" ? null : await prisma.category.findUnique({ where: { slug } });
    if (slug !== "skip" && !category) {
      ctx.session.submit = void 0;
      await show(ctx, tr(lang2).sessionExpired, restartKeyboard(lang2));
      return false;
    }
    const fields = { content, language: lang2, authorId: user.id, categoryId: category?.id ?? null };
    const autoPublish = await readAutoPublish();
    let created;
    try {
      created = autoPublish ? await createPublishedConfession(fields) : { ...await createPendingConfession(fields), number: null };
    } catch (error) {
      const limit = postingLimitOf2(error);
      if (!limit) throw error;
      const b = tr(lang2).buttons;
      await ctx.reply(tr(lang2).postingLimit(limit, autoPublish ? b.submit : b.submitForReview));
      return false;
    }
    const { confession, number } = created;
    ctx.session.submit = void 0;
    if (number === null) {
      if (options.onConfessionSubmitted) {
        try {
          await options.onConfessionSubmitted(confession.id);
        } catch (error) {
          console.warn(`[bot] Could not alert admins about a confession waiting for review: ${error.message}`);
        }
      }
      await show(ctx, tr(lang2).received(confession.id.slice(0, 8).toUpperCase()), submittedKeyboard(lang2, null), true);
      return true;
    }
    if (options.onConfessionPublished) {
      try {
        await options.onConfessionPublished({
          confessionId: confession.id,
          number,
          content,
          categoryEn: category?.nameEn ?? null,
          categoryAm: category?.nameAm ?? null,
          authorTelegramId: BigInt(ctx.from?.id ?? 0)
        });
      } catch (error) {
        console.warn(`[bot] Could not announce a newly published confession: ${error.message}`);
      }
    }
    await show(ctx, tr(lang2).published(confessionTag(number, lang2)), submittedKeyboard(lang2, number), true);
    return true;
  }
  bot.start(async (ctx) => {
    if (!ctx.from) return;
    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from.id },
      update: {},
      // A new student starts in Amharic when their Telegram app is in Amharic.
      create: { telegramId: ctx.from.id, language: ctx.from.language_code?.startsWith("am") ? "am" : "en" }
    });
    const lang2 = user.language === "am" ? "am" : "en";
    await showWelcome(ctx, lang2);
  });
  bot.command("menu", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await showWelcome(ctx, lang2);
  });
  bot.command("admin", async (ctx) => {
    if (!isStaff(ctx)) {
      const lang2 = await userLanguage(ctx);
      await ctx.reply(tr(lang2).help, { parse_mode: "Markdown", ...infoKeyboard(lang2, "command") });
      return;
    }
    const staff = await staffConsole(false);
    await ctx.reply(staff.text, { parse_mode: "Markdown", ...staff.keyboard });
  });
  bot.action("admin", async (ctx) => {
    await ack(ctx);
    if (!isStaff(ctx)) return;
    const staff = await staffConsole(true);
    await show(ctx, staff.text, staff.keyboard, true);
  });
  bot.command("help", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    await ctx.reply(tr(lang2).help, { parse_mode: "Markdown", ...infoKeyboard(lang2, "command") });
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
    await ctx.reply(tr(lang2).privacy, { parse_mode: "Markdown", ...infoKeyboard(lang2, "command") });
  });
  bot.command("notifications", async (ctx) => {
    const { lang: lang2, on } = await userAlerts(ctx);
    await ctx.reply(tr(lang2).notifications(on), { parse_mode: "Markdown", ...alertsKeyboard(lang2, on) });
  });
  bot.command("cancel", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    const cancellingReply = Boolean(ctx.session.reply);
    ctx.session.submit = void 0;
    ctx.session.reply = void 0;
    if (cancellingReply) {
      await ctx.reply(tr(lang2).replyCancelled, Markup.inlineKeyboard([[Markup.button.callback(tr(lang2).buttons.menu, "menu")]]));
    } else {
      await ctx.reply(tr(lang2).cancelled, restartKeyboard(lang2));
    }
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
    await ack(ctx);
    const lang2 = await userLanguage(ctx);
    await startWriting(ctx, lang2);
  });
  bot.action("menu", async (ctx) => {
    await ack(ctx);
    const lang2 = await userLanguage(ctx);
    await show(ctx, welcomeText(ctx, lang2), await mainMenu(lang2, isStaff(ctx)), true);
  });
  bot.action("privacy", async (ctx) => {
    await ack(ctx);
    const lang2 = await userLanguage(ctx);
    await show(ctx, tr(lang2).privacy, infoKeyboard(lang2, "menu"), true);
  });
  bot.action("help", async (ctx) => {
    await ack(ctx);
    const lang2 = await userLanguage(ctx);
    await show(ctx, tr(lang2).help, infoKeyboard(lang2, "menu"), true);
  });
  bot.action("lang", async (ctx) => {
    const lang2 = await userLanguage(ctx) === "am" ? "en" : "am";
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: lang2 },
      create: { telegramId: ctx.from?.id ?? 0, language: lang2 }
    });
    await ack(ctx, tr(lang2).language(lang2));
    await show(ctx, welcomeText(ctx, lang2), await mainMenu(lang2, isStaff(ctx)), true);
  });
  bot.action("alerts:off", async (ctx) => {
    const lang2 = await setAlerts(ctx, false);
    await ack(ctx, tr(lang2).toasts.alertsOff);
    await ctx.reply(tr(lang2).notifications(false), { parse_mode: "Markdown", ...alertsKeyboard(lang2, false) });
  });
  bot.action(/^alerts:(on|off):screen$/, async (ctx) => {
    const on = ctx.match[1] === "on";
    const lang2 = await setAlerts(ctx, on);
    await ack(ctx, on ? tr(lang2).toasts.alertsOn : tr(lang2).toasts.alertsOff);
    await show(ctx, tr(lang2).notifications(on), alertsKeyboard(lang2, on), true);
  });
  bot.action(/^cat:(.+)$/, async (ctx) => {
    const slug = ctx.match[1] ?? "skip";
    const state = ctx.session.submit;
    const lang2 = state?.language ?? await userLanguage(ctx);
    await ack(ctx);
    const content = repliedDraft(ctx) ?? state?.content;
    if (!content || content.length < MIN_LEN) {
      await show(ctx, tr(lang2).sessionExpired, restartKeyboard(lang2));
      return;
    }
    const category = slug === "skip" ? null : await prisma.category.findUnique({ where: { slug } });
    if (slug !== "skip" && !category) {
      await show(ctx, tr(lang2).sessionExpired, restartKeyboard(lang2));
      return;
    }
    ctx.session.submit = {
      content,
      language: lang2,
      categorySlug: category?.slug ?? "skip"
    };
    const contentChars = Array.from(content);
    const preview2 = contentChars.slice(0, 2500).join("");
    const wasShortened = contentChars.length > 2500;
    const categoryText = category ? categoryLabel(category, lang2) : `\u{1F5C2}\uFE0F ${lang2 === "am" ? "\u120C\u120B" : "Other"}`;
    const copy = tr(lang2);
    const reviewMessage = [
      copy.reviewPrompt,
      "",
      `${copy.reviewCategory}: ${categoryText}`,
      "",
      preview2,
      ...wasShortened ? ["", copy.shortenedPreview] : []
    ].join("\n");
    await show(ctx, reviewMessage, reviewKeyboard(lang2, category?.slug ?? "skip", await readAutoPublish()));
  });
  bot.action(/^reply:(.+)$/, async (ctx) => {
    const confessionId = ctx.match[1];
    const confession = await prisma.confession.findUnique({
      where: { id: confessionId },
      select: { id: true, status: true, confessionNumber: true }
    });
    const lang2 = await userLanguage(ctx);
    if (!confession || confession.status !== "published") {
      await ack(ctx, tr(lang2).replyUnavailable, true);
      return;
    }
    ctx.session.submit = void 0;
    ctx.session.reply = {
      confessionId: confession.id,
      language: lang2
    };
    await ack(ctx);
    await ctx.reply(
      tr(lang2).replyPrompt(confessionTag(confession.confessionNumber, lang2)),
      Markup.forceReply().placeholder(tr(lang2).placeholders.comment)
    );
  });
  bot.action(/^rc:([0-9a-f-]{36})$/i, async (ctx) => {
    const commentId = ctx.match[1];
    const lang2 = await userLanguage(ctx);
    const target = await prisma.comment.findFirst({
      where: { id: commentId, ...VISIBLE_COMMENT2, confession: { status: "published" } },
      select: { id: true, confessionId: true, confession: { select: { confessionNumber: true } } }
    });
    if (!target) {
      await ack(ctx, tr(lang2).replyUnavailable, true);
      return;
    }
    ctx.session.submit = void 0;
    ctx.session.reply = { confessionId: target.confessionId, language: lang2, replyToId: target.id };
    await ack(ctx);
    await ctx.reply(
      tr(lang2).replyToCommentPrompt(confessionTag(target.confession.confessionNumber, lang2)),
      Markup.forceReply().placeholder(tr(lang2).placeholders.comment)
    );
  });
  bot.action(/^cmrm:([0-9a-f-]{36})$/i, async (ctx) => {
    if (!isStaff(ctx)) {
      await ack(ctx, "Staff only.", true);
      return;
    }
    const commentId = ctx.match[1];
    let outcome;
    if (options.onRemoveCommentMedia) {
      outcome = await options.onRemoveCommentMedia(commentId, ctx.from?.id ?? 0);
    } else {
      const existing = await prisma.comment.findUnique({ where: { id: commentId }, select: { id: true, status: true } });
      if (!existing) outcome = "not_found";
      else if (existing.status === "removed") outcome = "already_removed";
      else {
        await prisma.comment.update({ where: { id: commentId }, data: { status: "removed" } });
        outcome = "removed";
      }
    }
    if (outcome === "not_found") {
      await ack(ctx, "Comment not found.", true);
      return;
    }
    await ack(ctx, outcome === "already_removed" ? "Already removed." : "Removed.");
    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [[Markup.button.callback("\u{1F5D1} Removed", "cmrm:done")]] });
    } catch {
    }
  });
  bot.action("cmrm:done", async (ctx) => {
    await ack(ctx, "Already removed.");
  });
  bot.action(/^confession:confirm(?::(.+))?$/, async (ctx) => {
    const key = callbackMessageKey(ctx);
    if (key) {
      if (submitting.has(key)) {
        await ack(ctx, tr(ctx.session.submit?.language ?? await userLanguage(ctx)).toasts.sending);
        return;
      }
      if (!await storage.claim(`confirm:${key}`, SUBMITTED_LOCK_MS)) {
        await ack(ctx, tr(ctx.session.submit?.language ?? await userLanguage(ctx)).toasts.alreadySent);
        return;
      }
      submitting.add(key);
    }
    let sent = false;
    try {
      sent = await submitDraft(ctx, ctx.match[1]);
    } finally {
      if (key) {
        submitting.delete(key);
        if (!sent) {
          await storage.release(`confirm:${key}`).catch((error) => {
            console.warn(`[bot] Could not release a Submit tap: ${error.message}`);
          });
        }
      }
    }
  });
  bot.action("confession:category", async (ctx) => {
    const state = ctx.session.submit;
    const lang2 = state?.language ?? await userLanguage(ctx);
    await ack(ctx);
    const content = repliedDraft(ctx) ?? state?.content;
    if (!content || content.length < MIN_LEN) {
      await show(ctx, tr(lang2).sessionExpired, restartKeyboard(lang2));
      return;
    }
    await show(ctx, tr(lang2).categoryPrompt, await categoriesKeyboard(lang2));
  });
  bot.action("confession:edit", async (ctx) => {
    const lang2 = ctx.session.submit?.language ?? await userLanguage(ctx);
    await ack(ctx);
    await show(ctx, tr(lang2).editing, Markup.inlineKeyboard([]));
    await startWriting(ctx, lang2);
  });
  bot.action("confession:cancel", async (ctx) => {
    const lang2 = ctx.session.submit?.language ?? await userLanguage(ctx);
    await ack(ctx);
    ctx.session.submit = void 0;
    await show(ctx, tr(lang2).cancelled, restartKeyboard(lang2));
  });
  bot.on("text", async (ctx) => {
    const lang2 = await userLanguage(ctx);
    const replyState = ctx.session.reply;
    if (replyState) {
      const content = ctx.message.text.trim();
      if (!content) {
        await ctx.reply(
          tr(replyState.language).replyEmpty,
          Markup.forceReply().placeholder(tr(replyState.language).placeholders.comment)
        );
        return;
      }
      if (content.length > COMMENT_MAX_LENGTH) {
        await ctx.reply(
          tr(replyState.language).replyTooLong(COMMENT_MAX_LENGTH.toLocaleString("en-US")),
          Markup.forceReply().placeholder(tr(replyState.language).placeholders.comment)
        );
        return;
      }
      const confession = await prisma.confession.findUnique({
        where: { id: replyState.confessionId },
        select: {
          id: true,
          status: true,
          confessionNumber: true,
          author: { select: { id: true, telegramId: true, language: true } }
        }
      });
      if (!confession || confession.status !== "published") {
        ctx.session.reply = void 0;
        await ctx.reply(tr(replyState.language).replyUnavailable);
        return;
      }
      const user = await prisma.user.upsert({
        where: { telegramId: ctx.from?.id ?? 0 },
        update: {},
        create: { telegramId: ctx.from?.id ?? 0, language: replyState.language },
        select: { id: true, isBanned: true }
      });
      if (user.isBanned) {
        ctx.session.reply = void 0;
        await ctx.reply(tr(replyState.language).replyNotAllowed);
        return;
      }
      const recent = await prisma.comment.count({
        where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } }
      });
      if (recent >= COMMENT_FLOOD_LIMIT.count) {
        await ctx.reply(
          tr(replyState.language).replyTooFast,
          Markup.forceReply().placeholder(tr(replyState.language).placeholders.comment)
        );
        return;
      }
      let parentId = null;
      let replyToId = null;
      if (replyState.replyToId) {
        const target = await prisma.comment.findFirst({
          where: { id: replyState.replyToId, confessionId: confession.id, ...VISIBLE_COMMENT2 },
          select: { id: true, parentId: true }
        });
        if (!target) {
          ctx.session.reply = void 0;
          await ctx.reply(tr(replyState.language).replyUnavailable);
          return;
        }
        parentId = target.parentId ?? target.id;
        replyToId = target.id;
      }
      const asConfessor = confession.author?.id === user.id;
      const comment = await prisma.comment.create({
        data: { confessionId: confession.id, authorId: user.id, content, parentId, replyToId, asConfessor },
        select: { id: true }
      });
      ctx.session.reply = void 0;
      if (options.onCommentPosted) {
        try {
          await options.onCommentPosted(comment.id);
        } catch (error) {
          console.warn(`[bot] Could not hand a comment to the comment notices: ${error.message}`);
        }
      }
      const tag2 = confessionTag(confession.confessionNumber, replyState.language);
      await ctx.reply(
        replyToId ? tr(replyState.language).replyToCommentPosted(tag2) : tr(replyState.language).replyPosted(tag2),
        Markup.inlineKeyboard([[
          Markup.button.webApp(
            tr(replyState.language).buttons.viewInApp,
            replyToId ? miniAppCommentUrl2(confession.confessionNumber, comment.id) : miniAppPostUrl2(confession.confessionNumber)
          )
        ]])
      );
      if (!options.onCommentPosted && !replyToId && confession.author && confession.author.id !== user.id && confession.author.telegramId > 0n) {
        const ownerLang = confession.author.language === "am" ? "am" : "en";
        const quotedComment = escapeHtml3(commentPreview(content));
        const notice = tr(ownerLang).commentNotice(
          confessionTag(confession.confessionNumber, ownerLang),
          quotedComment
        );
        try {
          await bot.telegram.sendMessage(String(confession.author.telegramId), notice, {
            parse_mode: "HTML",
            ...commentNoticeKeyboard(ownerLang, confession)
          });
        } catch (error) {
          console.warn(`[bot] Could not notify confession author about a comment: ${error.message}`);
        }
      }
      return;
    }
    const state = ctx.session.submit;
    const replyTo = "reply_to_message" in ctx.message ? ctx.message.reply_to_message : void 0;
    const isReplyToBot = Boolean(replyTo?.from?.is_bot);
    if (!state && !isReplyToBot) {
      await ctx.reply(tr(lang2).help, { parse_mode: "Markdown", ...infoKeyboard(lang2, "command") });
      return;
    }
    const text = ctx.message.text.trim();
    const activeLang = state?.language ?? lang2;
    if (text.length < MIN_LEN) {
      await ctx.reply(tr(activeLang).tooShort, Markup.forceReply().placeholder(tr(activeLang).placeholders.confession));
      return;
    }
    ctx.session.submit = {
      ...state,
      content: text,
      language: activeLang
    };
    await ctx.reply(tr(activeLang).categoryPrompt, {
      reply_parameters: { message_id: ctx.message.message_id },
      ...await categoriesKeyboard(activeLang)
    });
  });
  return bot;
}
var isDirectRun = process.argv[1] !== void 0 && resolve3(process.argv[1]) === fileURLToPath(import.meta.url);
var botToken = process.env.TELEGRAM_BOT_TOKEN;
if (botToken && !process.env.VERCEL && isDirectRun) {
  void (async () => {
    try {
      await prisma.$connect();
    } catch (error) {
      console.error(`[bot] Database connection failed; bot not started: ${error.message}`);
      process.exitCode = 1;
      return;
    }
    console.log("[bot] Database connected");
    const bot = createBot(botToken, {
      onConfessionPublished: (confession) => {
        void notifyPollingSubscribers(botToken, confession);
      }
    });
    if (process.env.BOT_MODE !== "webhook") {
      const webhook = await bot.telegram.getWebhookInfo().catch(() => null);
      if (webhook?.url) {
        console.log(`[bot] Telegram sends this bot's messages to ${webhook.url}, so the bot is already running there.`);
        console.log("[bot] This copy will not start. To run the bot here instead, delete the webhook first, then restart this.");
        await prisma.$disconnect();
        return;
      }
    }
    void syncBotMenu(bot.telegram);
    if (process.env.BOT_MODE === "webhook" && process.env.WEBHOOK_URL) {
      bot.telegram.setWebhook(`${process.env.WEBHOOK_URL}/webhook`).then(() => {
        console.log("webhook set");
      }).catch((error) => {
        console.error(`[bot] Could not configure webhook: ${error.message}`);
        process.exitCode = 1;
      });
    } else {
      bot.launch(() => console.log("bot polling started")).catch((error) => {
        console.error(`[bot] Polling stopped: ${error.message}`);
        process.exitCode = 1;
      });
    }
    process.once("SIGINT", () => bot.stop("SIGINT"));
    process.once("SIGTERM", () => bot.stop("SIGTERM"));
  })();
} else if (!process.env.VERCEL && isDirectRun) {
  console.warn("TELEGRAM_BOT_TOKEN not set; bot not started.");
}

// apps/api/src/routes/telegram.ts
var botInstance = null;
function getBot() {
  if (!botInstance && env.TELEGRAM_BOT_TOKEN) {
    botInstance = createBot(env.TELEGRAM_BOT_TOKEN, {
      // Each update may reach a different server, so drafts, replies and Submit taps are kept in the database.
      storage: databaseStorage(),
      // The confession is already published. Subscribers hear about it, and admins get the full alert
      // (attachment, every detail, console buttons), without delaying Telegram's response.
      onConfessionPublished: (confession) => {
        inBackground(notifyNewConfessionToUsers(confession));
        inBackground(notifyAdminsNewSubmission({ confessionId: confession.confessionId, source: "bot" }));
      },
      // Auto-post is off: the confession waits in the queue, so only the admins hear about it, with Approve and Reject.
      onConfessionSubmitted: (confessionId) => {
        inBackground(notifyAdminsNewSubmission({ confessionId, source: "bot" }));
      },
      // A comment made in the bot chat tells the confessor, or the writer of the comment it answers.
      onCommentPosted: (commentId) => {
        inBackground(notifyCommentActivity(commentId));
      },
      onRemoveCommentMedia: async (commentId) => {
        const existing = await prisma.comment.findUnique({ where: { id: commentId }, select: { id: true, status: true } });
        if (!existing) return "not_found";
        if (existing.status === "removed") return "already_removed";
        await prisma.$transaction(async (tx) => {
          await tx.comment.update({ where: { id: commentId }, data: { status: "removed" } });
          await tx.auditLog.create({
            data: {
              action: "remove_comment_from_telegram",
              entity: "comment",
              entityId: commentId
            }
          });
        });
        await removeCommentMedia(commentId).catch(() => void 0);
        return "removed";
      }
    });
    inBackground(syncBotMenu(botInstance.telegram));
  }
  return botInstance;
}
var telegramRoutes = async (app) => {
  app.post("/webhook", async (req, reply) => {
    if (!env.TELEGRAM_WEBHOOK_SECRET || !env.TELEGRAM_BOT_TOKEN) {
      return void reply.status(503).send({ error: { code: "webhook_not_configured", message: "Telegram webhook is not configured.", requestId: "n/a" } });
    }
    const secret = req.headers["x-telegram-bot-api-secret-token"];
    if (secret !== env.TELEGRAM_WEBHOOK_SECRET) {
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
import { Prisma as Prisma4, UserRole } from "@prisma/client";
import bcrypt2 from "bcryptjs";

// apps/api/src/telegramAccount.ts
var CHAT_TIMEOUT_MS = 4e3;
var PHOTO_TIMEOUT_MS = 4e3;
var MAX_PHOTO_BYTES = 200 * 1024;
async function botApi(method, params, signal) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
      signal
    });
    const body = await res.json().catch(() => null);
    if (body?.ok && body.result !== void 0) return { ok: true, result: body.result };
    return { ok: false, code: body?.error_code ?? res.status, description: body?.description ?? "" };
  } catch {
    return { ok: false, code: 0, description: "" };
  }
}
function imageType(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return "image/png";
  const riff = String.fromCharCode(...bytes.subarray(0, 4));
  const webp = String.fromCharCode(...bytes.subarray(8, 12));
  if (riff === "RIFF" && webp === "WEBP") return "image/webp";
  return null;
}
async function profilePhoto(fileId) {
  const signal = AbortSignal.timeout(PHOTO_TIMEOUT_MS);
  const file = await botApi("getFile", { file_id: fileId }, signal);
  if (!file.ok || !file.result.file_path) return null;
  if (file.result.file_size && file.result.file_size > MAX_PHOTO_BYTES) return null;
  try {
    const res = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${file.result.file_path}`, { signal });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) return null;
    const type = imageType(bytes);
    return type ? `data:${type};base64,${Buffer.from(bytes).toString("base64")}` : null;
  } catch {
    return null;
  }
}
function unreachableReason(code, description) {
  const text = description.toLowerCase();
  if (text.includes("deactivated")) return "deleted";
  if (text.includes("blocked")) return "blocked";
  if (code === 400 && text.includes("chat not found")) return "not_started";
  if (text.includes("can't initiate")) return "not_started";
  return "unavailable";
}
async function lookupTelegramAccount(telegramId) {
  const id = String(telegramId);
  if (!env.TELEGRAM_BOT_TOKEN) return { telegramId: id, reachable: false, reason: "unavailable" };
  const chat = await botApi("getChat", { chat_id: id }, AbortSignal.timeout(CHAT_TIMEOUT_MS));
  if (!chat.ok) return { telegramId: id, reachable: false, reason: unreachableReason(chat.code, chat.description) };
  if (chat.result.type !== "private") return { telegramId: id, reachable: false, reason: "unavailable" };
  const photoId = chat.result.photo?.small_file_id;
  return {
    telegramId: id,
    reachable: true,
    firstName: chat.result.first_name ?? "",
    lastName: chat.result.last_name || null,
    username: chat.result.username || null,
    bio: chat.result.bio || null,
    photo: photoId ? await profilePhoto(photoId) : null
  };
}
var SEND_TIMEOUT_MS = 6e3;
var STAFF_MESSAGE_MAX = 1e3;
var MESSAGE_HEADER = {
  en: "\u{1F4E9} Message from the DBU Secret team",
  am: "\u{1F4E9} \u12A8DBU Secret \u1261\u12F5\u1295 \u12E8\u1270\u120B\u12A8 \u1218\u120D\u12A5\u12AD\u1275"
};
async function sendStaffMessage(telegramId, text, lang2) {
  if (!env.TELEGRAM_BOT_TOKEN) return { delivered: false, reason: "unavailable" };
  const header = lang2 === "am" ? MESSAGE_HEADER.am : MESSAGE_HEADER.en;
  const sent = await botApi(
    "sendMessage",
    { chat_id: String(telegramId), text: `${header}

${text}`, link_preview_options: { is_disabled: true } },
    AbortSignal.timeout(SEND_TIMEOUT_MS)
  );
  if (sent.ok) return { delivered: true };
  return { delivered: false, reason: unreachableReason(sent.code, sent.description) };
}

// apps/api/src/routes/staff.ts
var PAGE_SIZE = 25;
var KINDS = ["all", "telegram", "web"];
function kindFilter(kind) {
  if (kind === "telegram") return { telegramId: { gt: 0n } };
  if (kind === "web") return { telegramId: { lt: 0n } };
  return {};
}
function errorShape4(code, message) {
  return { error: { code, message, requestId: "n/a" } };
}
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var REPLY_STATUSES = ["published", "removed", "all"];
var CLEANUP_STATUSES = ["all", "pending", "under_review", "revision_requested", "approved", "rejected", "published"];
var CLEANUP_SOURCES = ["all", "telegram", "web"];
function parseDay(value) {
  if (value === void 0 || value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return void 0;
  const date = /* @__PURE__ */ new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? void 0 : date;
}
function parseCleanupFilters(input) {
  const value = input && typeof input === "object" ? input : {};
  const status = value.status === void 0 ? "published" : value.status;
  const source = value.source === void 0 ? "all" : value.source;
  if (typeof status !== "string" || !CLEANUP_STATUSES.includes(status)) {
    return "Choose all active confessions or one valid status.";
  }
  if (typeof source !== "string" || !CLEANUP_SOURCES.includes(source)) {
    return "Choose all sources, Telegram, or browser.";
  }
  const searchValue = value.search === void 0 || value.search === null ? "" : value.search;
  if (typeof searchValue !== "string") return "Search must be text.";
  const search = searchValue.trim();
  if (search.length > 100) return "Search must be 100 characters or fewer.";
  const numberMatch = /^#?(\d+)$/.exec(search);
  const searchNumber = numberMatch ? Number(numberMatch[1]) : null;
  if (numberMatch && (searchNumber === null || !Number.isSafeInteger(searchNumber) || searchNumber < 1)) {
    return "Enter a valid confession number.";
  }
  const searchTerms = searchNumber === null && search ? search.split(/\s+/) : [];
  if (searchTerms.length > 8) return "Search can contain at most 8 words.";
  const month = value.month === void 0 || value.month === "" ? null : value.month;
  const fromValue = value.from === void 0 || value.from === "" ? null : value.from;
  const toValue = value.to === void 0 || value.to === "" ? null : value.to;
  if (month !== null && (fromValue !== null || toValue !== null)) {
    return "Choose a month or a date range, not both.";
  }
  let from = null;
  let to = null;
  if (month !== null) {
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return "Choose a valid month.";
    }
    from = /* @__PURE__ */ new Date(`${month}-01T00:00:00.000Z`);
    to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  } else {
    const parsedFrom = parseDay(fromValue);
    const parsedTo = parseDay(toValue);
    if (parsedFrom === void 0 || parsedTo === void 0) return "Dates must be valid calendar dates.";
    from = parsedFrom;
    to = parsedTo ? new Date(parsedTo.getTime() + 24 * 60 * 60 * 1e3) : null;
    if (from && parsedTo && from > parsedTo) return "The start date must be on or before the end date.";
  }
  const categoryValue = value.category === void 0 || value.category === "all" || value.category === "" ? null : value.category;
  if (categoryValue !== null && categoryValue !== "none" && (typeof categoryValue !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(categoryValue))) {
    return "Choose a valid category.";
  }
  return {
    status,
    source,
    category: categoryValue,
    searchNumber,
    searchTerms,
    from,
    to
  };
}
function cleanupWhere(filters) {
  return {
    status: filters.status === "all" ? { not: "removed" } : filters.status,
    ...filters.from || filters.to ? {
      createdAt: {
        ...filters.from ? { gte: filters.from } : {},
        ...filters.to ? { lt: filters.to } : {}
      }
    } : {},
    ...filters.category === "none" ? { categoryId: null } : filters.category ? { category: { is: { slug: filters.category } } } : {},
    ...filters.searchNumber !== null ? { confessionNumber: filters.searchNumber } : filters.searchTerms.length ? {
      AND: filters.searchTerms.map((term) => ({
        content: { contains: term, mode: "insensitive" }
      }))
    } : {},
    ...filters.source === "telegram" ? { author: { is: { telegramId: { gt: 0n } } } } : filters.source === "web" ? { author: { is: { telegramId: { lt: 0n } } } } : {}
  };
}
var commenterSelect = {
  id: true,
  alias: true,
  telegramId: true,
  telegramUsername: true,
  telegramFirstName: true,
  telegramLastName: true,
  isBanned: true
};
function commenterView(author) {
  if (!author) return null;
  const telegram = author.telegramId > 0n;
  return {
    id: author.id,
    alias: author.alias,
    name: telegram ? [author.telegramFirstName, author.telegramLastName].filter(Boolean).join(" ") || null : null,
    username: telegram ? author.telegramUsername : null,
    telegramId: telegram ? String(author.telegramId) : null,
    kind: telegram ? "telegram" : "web",
    isBanned: author.isBanned
  };
}
var replyToSelect = {
  id: true,
  content: true,
  asConfessor: true,
  author: { select: { alias: true } }
};
function replyContext(replyTo) {
  if (!replyTo) return null;
  return {
    id: replyTo.id,
    // Counted in characters, so an emoji or Amharic letter is never cut in half.
    excerpt: Array.from(replyTo.content).slice(0, 140).join(""),
    alias: replyTo.asConfessor ? null : replyTo.author?.alias ?? null,
    asConfessor: replyTo.asConfessor
  };
}
async function staffCommentMedia(comment) {
  if (!comment.mediaKind) return null;
  const url = await commentMediaLink(comment.id) ?? `/api/v1/confessions/${encodeURIComponent(comment.confessionId)}/comments/${encodeURIComponent(comment.id)}/media`;
  return {
    kind: comment.mediaKind,
    mime: comment.mediaMime ?? null,
    seconds: comment.mediaSeconds ?? null,
    url
  };
}
var staffRoutes = async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await activeAdmin(req, reply)) return reply;
  });
  app.get("/confessions/cleanup/preview", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const parsed = parseCleanupFilters(req.query);
    if (typeof parsed === "string") return reply.status(400).send(errorShape4("validation_error", parsed));
    const where = cleanupWhere(parsed);
    const [count, items, categories] = await Promise.all([
      prisma.confession.count({ where }),
      prisma.confession.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          confessionNumber: true,
          status: true,
          content: true,
          createdAt: true,
          category: { select: { nameEn: true, nameAm: true } }
        }
      }),
      prisma.category.findMany({
        orderBy: { sortOrder: "asc" },
        select: { slug: true, nameEn: true, nameAm: true }
      })
    ]);
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: "preview_confession_cleanup", entity: "confession", entityId: null }
    });
    return { count, items, categories };
  });
  app.post("/confessions/cleanup/remove", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const parsed = parseCleanupFilters(body.filters);
    if (typeof parsed === "string") return reply.status(400).send(errorShape4("validation_error", parsed));
    const expectedCount = body.expectedCount;
    if (!Number.isSafeInteger(expectedCount) || expectedCount < 1) {
      return reply.status(400).send(errorShape4("validation_error", "Preview the matching confessions before removing them."));
    }
    if (body.confirmation !== `REMOVE ${expectedCount}`) {
      return reply.status(400).send(errorShape4("confirmation_required", `Type REMOVE ${expectedCount} to confirm this action.`));
    }
    try {
      const removed = await prisma.$transaction(async (tx) => {
        const matching = await tx.confession.findMany({
          where: cleanupWhere(parsed),
          select: { id: true }
        });
        if (matching.length !== expectedCount) throw new Error("cleanup_preview_changed");
        const ids = matching.map((item) => item.id);
        const result = await tx.confession.updateMany({
          where: { id: { in: ids }, status: { not: "removed" } },
          data: { status: "removed" }
        });
        if (result.count !== expectedCount) throw new Error("cleanup_preview_changed");
        const resolvedAt = /* @__PURE__ */ new Date();
        await tx.report.updateMany({
          where: { confessionId: { in: ids }, status: { in: ["open", "reviewing"] } },
          data: { status: "resolved", resolvedAt }
        });
        await tx.moderationAction.createMany({
          data: ids.map((confessionId) => ({
            confessionId,
            adminId: actor.id,
            action: "remove",
            note: "Bulk removed from admin cleanup."
          }))
        });
        await tx.auditLog.createMany({
          data: ids.map((entityId) => ({
            adminId: actor.id,
            action: "bulk_remove_confession",
            entity: "confession",
            entityId
          }))
        });
        return result.count;
      }, { isolationLevel: Prisma4.TransactionIsolationLevel.Serializable });
      return { ok: true, removed };
    } catch (error) {
      if (error instanceof Error && error.message === "cleanup_preview_changed") {
        return reply.status(409).send(errorShape4("preview_stale", "The matching confessions changed. Preview the filters again before removing."));
      }
      throw error;
    }
  });
  app.get("/confessions/:id/comments", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { id: true } });
    if (!confession) return reply.status(404).send(errorShape4("not_found", "Confession not found."));
    const comments = await prisma.comment.findMany({
      where: { confessionId: id },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: {
        id: true,
        content: true,
        status: true,
        createdAt: true,
        asConfessor: true,
        mediaKind: true,
        mediaMime: true,
        mediaSeconds: true,
        author: { select: commenterSelect },
        replyTo: { select: replyToSelect }
      }
    });
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: "view_confession_comments", entity: "confession", entityId: id }
    });
    return {
      items: await Promise.all(comments.map(async ({ author, replyTo, asConfessor, mediaKind: mediaKind2, mediaMime, mediaSeconds, ...comment }) => ({
        ...comment,
        asConfessor: asConfessor ?? false,
        media: await staffCommentMedia({ id: comment.id, confessionId: id, mediaKind: mediaKind2, mediaMime, mediaSeconds }),
        commenter: commenterView(author),
        replyTo: replyContext(replyTo)
      })))
    };
  });
  app.get("/comments", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const query = req.query ?? {};
    const status = query.status ?? "published";
    const userId = query.userId?.trim() || null;
    const search = query.search?.trim() ?? "";
    const page = Number(query.page ?? 1);
    if (!REPLY_STATUSES.includes(status)) {
      return reply.status(400).send(errorShape4("validation_error", "Choose visible, removed, or all replies."));
    }
    if (!Number.isInteger(page) || page < 1 || page > 1e6) {
      return reply.status(400).send(errorShape4("validation_error", "Page must be between 1 and 1,000,000."));
    }
    if (userId !== null && !UUID.test(userId)) {
      return reply.status(400).send(errorShape4("validation_error", "That user id is not valid."));
    }
    if (search.length > 64) {
      return reply.status(400).send(errorShape4("validation_error", "Search text must be 64 characters or fewer."));
    }
    const searchWhere = !search ? {} : (() => {
      const text = search.replace(/^@/, "");
      const or = [
        { content: { contains: search, mode: "insensitive" } },
        { confession: { content: { contains: search, mode: "insensitive" } } },
        { author: { alias: { contains: text, mode: "insensitive" } } },
        { author: { telegramUsername: { contains: text, mode: "insensitive" } } },
        { author: { telegramFirstName: { contains: text, mode: "insensitive" } } },
        { author: { telegramLastName: { contains: text, mode: "insensitive" } } }
      ];
      const numMatch = /^#?(\d{1,9})$/.exec(search);
      if (numMatch) {
        const num = Number(numMatch[1]);
        if (Number.isSafeInteger(num) && num > 0) {
          or.push({ confession: { confessionNumber: num } });
        }
      }
      if (/^\d{1,19}$/.test(search) && BigInt(search) >= 1n && BigInt(search) <= 9223372036854775807n) {
        or.push({ author: { telegramId: BigInt(search) } });
      }
      return { OR: or };
    })();
    const where = {
      // "Visible" means what students can see: a reply under a removed comment is hidden with it.
      ...status === "all" ? {} : status === "published" ? VISIBLE_COMMENT : { status },
      ...userId ? { authorId: userId } : {},
      ...searchWhere
    };
    const [total, comments] = await Promise.all([
      prisma.comment.count({ where }),
      prisma.comment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          confessionId: true,
          content: true,
          status: true,
          createdAt: true,
          asConfessor: true,
          mediaKind: true,
          mediaMime: true,
          mediaSeconds: true,
          author: { select: commenterSelect },
          replyTo: { select: replyToSelect },
          confession: {
            select: {
              id: true,
              confessionNumber: true,
              status: true,
              content: true,
              createdAt: true,
              category: { select: { nameEn: true, nameAm: true } }
            }
          }
        }
      })
    ]);
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: "view_comments", entity: "comment", entityId: userId }
    });
    return {
      items: await Promise.all(comments.map(async ({ author, confession, replyTo, asConfessor, confessionId, mediaKind: mediaKind2, mediaMime, mediaSeconds, ...comment }) => ({
        ...comment,
        asConfessor: asConfessor ?? false,
        media: await staffCommentMedia({ id: comment.id, confessionId, mediaKind: mediaKind2, mediaMime, mediaSeconds }),
        commenter: commenterView(author),
        replyTo: replyContext(replyTo),
        // The whole post, so an admin can judge the reply in context.
        confession: {
          id: confession.id,
          number: confession.confessionNumber,
          status: confession.status,
          content: confession.content,
          createdAt: confession.createdAt,
          category: confession.category
        }
      }))),
      total,
      page,
      pageSize: PAGE_SIZE
    };
  });
  app.post("/confessions/:id/remove", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!confession) return reply.status(404).send(errorShape4("not_found", "Confession not found."));
    if (confession.status === "removed") {
      return reply.status(409).send(errorShape4("already_removed", "This confession has already been removed."));
    }
    await prisma.$transaction(async (tx) => {
      await tx.confession.update({ where: { id }, data: { status: "removed" } });
      await tx.report.updateMany({
        where: { confessionId: id, status: "open" },
        data: { status: "resolved", resolvedAt: /* @__PURE__ */ new Date() }
      });
      await tx.moderationAction.create({
        data: { confessionId: id, adminId: actor.id, action: "remove" }
      });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: "remove_confession", entity: "confession", entityId: id }
      });
    });
    return { ok: true, id, status: "removed" };
  });
  app.post("/comments/:id/remove", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const comment = await prisma.comment.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!comment) return reply.status(404).send(errorShape4("not_found", "Reply not found."));
    if (comment.status === "removed") {
      return reply.status(409).send(errorShape4("already_removed", "This reply has already been removed."));
    }
    await prisma.$transaction(async (tx) => {
      await tx.comment.update({ where: { id }, data: { status: "removed" } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: "remove_comment", entity: "comment", entityId: id }
      });
    });
    await removeCommentMedia(id).catch(() => void 0);
    return { ok: true, id, status: "removed" };
  });
  app.get("/comments/:id/media", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    return sendCommentMedia(id, req, reply);
  });
  app.get("/users", async (req, reply) => {
    if (!await activeAdmin(req, reply, false, true)) return reply;
    const query = req.query ?? {};
    const search = query.search?.trim() ?? "";
    const status = query.status ?? "all";
    const kind = query.kind ?? "all";
    const pageValue = Number(query.page ?? 1);
    if (!["all", "active", "banned"].includes(status)) {
      return reply.status(400).send(errorShape4("validation_error", "Choose all, active, or banned users."));
    }
    if (!KINDS.includes(kind)) {
      return reply.status(400).send(errorShape4("validation_error", "Choose all accounts, Telegram accounts, or web visitors."));
    }
    if (!Number.isInteger(pageValue) || pageValue < 1 || pageValue > 1e6) {
      return reply.status(400).send(errorShape4("validation_error", "Page must be between 1 and 1,000,000."));
    }
    if (search.length > 64) {
      return reply.status(400).send(errorShape4("validation_error", "Search with a Telegram ID, @username or name."));
    }
    const numeric = /^\d{1,19}$/.test(search) && BigInt(search) >= 1n && BigInt(search) <= 9223372036854775807n;
    const text = search.replace(/^@/, "");
    const statusWhere = status === "all" ? {} : { isBanned: status === "banned" };
    const where = !search ? { ...kindFilter(kind), ...statusWhere } : numeric ? { telegramId: BigInt(search), ...statusWhere } : {
      ...kindFilter("telegram"),
      ...statusWhere,
      OR: [
        { telegramUsername: { contains: text, mode: "insensitive" } },
        { telegramFirstName: { contains: text, mode: "insensitive" } },
        { telegramLastName: { contains: text, mode: "insensitive" } }
      ]
    };
    const [total, users, telegram, web] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (pageValue - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          telegramId: true,
          telegramUsername: true,
          telegramFirstName: true,
          telegramLastName: true,
          language: true,
          isBanned: true,
          createdAt: true,
          confessions: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { createdAt: true }
          }
        }
      }),
      prisma.user.count({ where: { ...kindFilter("telegram"), ...statusWhere } }),
      prisma.user.count({ where: { ...kindFilter("web"), ...statusWhere } })
    ]);
    const userIds = users.map((user) => user.id);
    const [tallies, reactions] = await Promise.all([postTallies(userIds), reactionsReceived(userIds)]);
    return {
      items: users.map((user) => {
        const verified = user.telegramId > 0n;
        return {
          id: user.id,
          kind: verified ? "telegram" : "web",
          // A web visitor's number is only a hash of their browser's device ID.
          telegramId: verified ? String(user.telegramId) : null,
          // What Telegram last signed about the account; null until they use the Mini App or an admin looks them up.
          username: verified ? user.telegramUsername : null,
          name: verified ? [user.telegramFirstName, user.telegramLastName].filter(Boolean).join(" ") || null : null,
          language: user.language,
          isBanned: user.isBanned,
          createdAt: user.createdAt,
          lastSubmitAt: user.confessions[0]?.createdAt ?? null,
          posts: tallies.get(user.id) ?? emptyTally(),
          reactions: reactions.get(user.id)?.total ?? 0
        };
      }),
      total,
      page: pageValue,
      pageSize: PAGE_SIZE,
      counts: { telegram, web }
    };
  });
  app.post("/users/:id/telegram", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, telegramId: true } });
    if (!user) return reply.status(404).send(errorShape4("not_found", "User not found."));
    if (user.telegramId <= 0n) {
      return reply.status(409).send(errorShape4("web_visitor", "This is a web visitor, not a Telegram account, so there is no Telegram profile to show."));
    }
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: "view_telegram_account", entity: "user", entityId: user.id }
    });
    const account = await lookupTelegramAccount(user.telegramId);
    if (account.reachable) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          telegramUsername: account.username,
          telegramFirstName: account.firstName || null,
          telegramLastName: account.lastName
        }
      });
    }
    return account;
  });
  app.post("/users/:id/message", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const body = req.body ?? {};
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || text.length > STAFF_MESSAGE_MAX) {
      return reply.status(400).send(errorShape4("validation_error", `Write a message of 1 to ${STAFF_MESSAGE_MAX} characters.`));
    }
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, telegramId: true, language: true } });
    if (!user) return reply.status(404).send(errorShape4("not_found", "User not found."));
    if (user.telegramId <= 0n) {
      return reply.status(409).send(errorShape4("web_visitor", "This is a web visitor, so the bot has no Telegram chat to send to."));
    }
    const result = await sendStaffMessage(user.telegramId, text, user.language);
    if (result.delivered) {
      await prisma.auditLog.create({
        data: { adminId: actor.id, action: "message_user", entity: "user", entityId: user.id }
      });
    }
    return result;
  });
  app.post("/confessions/:id/sender-ban", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params;
    const body = req.body ?? {};
    if (typeof body.banned !== "boolean") {
      return reply.status(400).send(errorShape4("validation_error", "Choose whether the sender should be banned."));
    }
    const banned = body.banned;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { authorId: true } });
    if (!confession) return reply.status(404).send(errorShape4("not_found", "That confession no longer exists."));
    const authorId = confession.authorId;
    if (!authorId) {
      return reply.status(409).send(errorShape4("no_sender", "This confession has no sender account on record."));
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: authorId }, data: { isBanned: banned } });
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: banned ? "ban_sender" : "unban_sender",
          entity: "confession",
          entityId: id
        }
      });
    });
    return { ok: true, id, banned };
  });
  app.post("/users/:id/ban", async (req, reply) => {
    const { id } = req.params;
    const body = req.body ?? {};
    if (typeof body.banned !== "boolean") {
      return reply.status(400).send(errorShape4("validation_error", "Choose whether the user should be banned."));
    }
    const banned = body.banned;
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!user) return reply.status(404).send(errorShape4("not_found", "User not found."));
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
  app.get("/bot-menu", async (req, reply) => {
    if (!await activeAdmin(req, reply, false, true)) return reply;
    const rows = await prisma.$queryRaw`
      SELECT config FROM bot_menu_settings WHERE id = 'main' LIMIT 1
    `;
    return rows[0]?.config ?? DEFAULT_BOT_MENU_CONFIG;
  });
  app.put("/bot-menu", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const result = validateBotMenuConfig(req.body);
    if (!result.ok) {
      return reply.status(400).send(errorShape4("validation_error", result.message));
    }
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO bot_menu_settings (id, config, updated_at)
        VALUES ('main', ${JSON.stringify(result.config)}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET config = EXCLUDED.config, updated_at = NOW()
      `;
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: "update_bot_menu",
          entity: "bot_menu",
          entityId: "main"
        }
      });
    });
    return { ok: true, config: result.config };
  });
  app.get("/publishing", async (req, reply) => {
    if (!await activeAdmin(req, reply)) return reply;
    return { autoPublish: await readAutoPublish() };
  });
  app.put("/publishing", async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const autoPublish = req.body?.autoPublish;
    if (typeof autoPublish !== "boolean") {
      return reply.status(400).send(errorShape4("validation_error", "Choose on or off."));
    }
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO bot_menu_settings (id, config, updated_at)
        VALUES (${PUBLISHING_SETTING_ID}, ${JSON.stringify({ autoPublish })}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET config = EXCLUDED.config, updated_at = NOW()
      `;
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: autoPublish ? "auto_publish_on" : "auto_publish_off",
          entity: "publishing",
          entityId: PUBLISHING_SETTING_ID
        }
      });
    });
    return { ok: true, autoPublish };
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
      return reply.status(400).send(errorShape4("validation_error", "Username must be 3\u201332 letters, numbers, dots, underscores or hyphens."));
    }
    if (password.length < 12 || password.length > 128) {
      return reply.status(400).send(errorShape4("validation_error", "Password must be 12\u2013128 characters."));
    }
    if (role !== "moderator" && role !== "admin") {
      return reply.status(400).send(errorShape4("validation_error", "Choose moderator or admin; super admins cannot be created here."));
    }
    if (await prisma.admin.findUnique({ where: { username }, select: { id: true } })) {
      return reply.status(409).send(errorShape4("already_exists", "That username is already in use."));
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
      return reply.status(400).send(errorShape4("validation_error", "Provide a valid active status or role."));
    }
    const existing = await prisma.admin.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true }
    });
    if (!existing) return reply.status(404).send(errorShape4("not_found", "Admin account not found."));
    if (existing.role === "super_admin" || existing.id === actor.id) {
      return reply.status(403).send(errorShape4("protected_account", "The super admin account cannot be changed here."));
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

// apps/api/src/routes/profile.ts
function errorShape5(code, message) {
  return { error: { code, message, requestId: "n/a" } };
}
var profileRoutes = async (app) => {
  app.get("/alias", async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape5("unauthorized", "Reload the app and try again."));
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true }
    });
    return { alias: await ensureUsername(user.id) };
  });
  app.get("/reactions", async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape5("unauthorized", "Reload the app and try again."));
    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { id: true } });
    if (!user) return noReactions();
    return (await reactionsReceived([user.id])).get(user.id) ?? noReactions();
  });
  app.put("/alias", async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape5("unauthorized", "Reload the app and try again."));
    const parsed = anonymousUsernameSchema.safeParse(req.body?.alias);
    if (!parsed.success) {
      return reply.status(400).send(errorShape5("validation_error", parsed.error.issues[0]?.message ?? "Choose a valid username."));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true }
    });
    try {
      await updateUsername(user.id, parsed.data);
    } catch (error) {
      if (error instanceof UsernameTakenError || error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return reply.status(409).send(errorShape5("username_taken", "That username is already in use. Choose another."));
      }
      throw error;
    }
    return { alias: parsed.data };
  });
  app.get("/gender", async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape5("unauthorized", "Reload the app and try again."));
    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { gender: true } });
    const gender = user?.gender === "male" || user?.gender === "female" ? user.gender : null;
    return { gender };
  });
  app.put("/gender", async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape5("unauthorized", "Reload the app and try again."));
    const raw = req.body?.gender ?? null;
    const parsed = userGenderSchema.safeParse(raw);
    if (!parsed.success) {
      return reply.status(400).send(errorShape5("validation_error", "Choose Male or Female."));
    }
    await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: { ...telegramProfileData(identity), gender: parsed.data },
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity), gender: parsed.data },
      select: { id: true }
    });
    return { gender: parsed.data };
  });
};

// apps/api/src/server.ts
var SENSITIVE_PREFIXES = ["/api/v1/auth", "/api/v1/staff", "/api/v1/moderation", "/api/v1/reports"];
async function buildApp() {
  const app = Fastify({ logger: true, trustProxy: true });
  await app.register(cors, {
    origin: env.APP_ORIGINS,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Telegram-Init-Data", "X-Anonymous-Id", "X-Telegram-Bot-Api-Secret-Token"]
  });
  await app.register(jwt, { secret: env.JWT_SECRET });
  app.addHook("onRequest", (req, _reply, done) => {
    req.requestId = randomUUID4();
    done();
  });
  app.addHook("onSend", (req, reply, payload, done) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    const url = req.url ?? "";
    if (SENSITIVE_PREFIXES.some((prefix) => url.startsWith(prefix))) {
      reply.header("Cache-Control", "no-store");
    }
    done(null, payload);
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
    await prisma.$queryRaw`SELECT alias FROM users LIMIT 0`;
    return { ok: true, media: mediaStorage(), background: backgroundMode() };
  });
  await app.register(authRoutes, { prefix: "/api/v1/auth" });
  await app.register(confessionRoutes, { prefix: "/api/v1/confessions" });
  await app.register(moderationRoutes, { prefix: "/api/v1/moderation" });
  await app.register(broadcastDraftRoutes, { prefix: "/api/v1/moderation/broadcast/drafts" });
  await app.register(reportRoutes, { prefix: "/api/v1/reports" });
  await app.register(analyticsRoutes, { prefix: "/api/v1/analytics" });
  await app.register(telegramRoutes, { prefix: "/api/v1/telegram" });
  await app.register(staffRoutes, { prefix: "/api/v1/staff" });
  await app.register(profileRoutes, { prefix: "/api/v1/profile" });
  return app;
}
var isDirectRun2 = process.argv[1] !== void 0 && resolve4(process.argv[1]) === fileURLToPath2(import.meta.url);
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
