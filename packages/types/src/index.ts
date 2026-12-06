export const CONFESSION_STATUSES = [
  'pending',
  'under_review',
  'revision_requested',
  'approved',
  'rejected',
  'published',
  'removed',
] as const;

export type ConfessionStatus = (typeof CONFESSION_STATUSES)[number];

export const CATEGORIES = [
  'School',
  'Love & Relationships',
  'Friendship',
  'Personal',
  'Career',
  'Funny',
  'Other',
] as const;

export type CategoryName = (typeof CATEGORIES)[number];

/** Canonical category slugs, shared by the seed, the API contract and the Mini App. */
export const CATEGORY_SLUGS = [
  'crush',
  'love-relationships',
  'sex',
  'friendship',
  'school',
  'career',
  'personal',
  'family',
  'money',
  'faith',
  'funny',
  'other',
] as const;

export type CategorySlug = (typeof CATEGORY_SLUGS)[number];

export const USER_ROLES = ['student', 'moderator', 'admin', 'super_admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const LANGUAGES = ['en', 'am'] as const;
export type Language = (typeof LANGUAGES)[number];

export interface ConfessionDto {
  id: string;
  confessionNumber: number | null;
  content: string;
  language: Language;
  status: ConfessionStatus;
  categorySlug: string | null;
  createdAt: string;
  publishedAt: string | null;
  telegramMessageId: number | null;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    requestId: string;
  };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** The longest comment, in JavaScript string length, everywhere comments are written. */
export const COMMENT_MAX_LENGTH = 2000;

/** At most `count` comments per account in any `windowMs`, all statuses and confessions together. */
export const COMMENT_FLOOD_LIMIT = { count: 15, windowMs: 60_000 } as const;
