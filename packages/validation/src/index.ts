import { z } from 'zod';
import { CATEGORY_SLUGS, COMMENT_MAX_LENGTH, LANGUAGES } from '@dbu/types';

export const confessionContentSchema = z
  .string()
  .trim()
  .min(10, { message: 'A confession must be at least 10 characters.' })
  .max(10000, { message: 'A confession must be 10,000 characters or fewer.' });

export const categorySlugSchema = z.enum(CATEGORY_SLUGS);
export const USER_GENDERS = ['male', 'female'] as const;
export const userGenderSchema = z.enum(USER_GENDERS).nullable();
export const anonymousUsernameSchema = z.string()
  .trim()
  .min(1, { message: 'Choose a username.' })
  .transform((value) => value.normalize('NFKC').replace(/\s+/g, ' '))
  .pipe(z.string().min(1, { message: 'Choose a username.' }).max(24, { message: 'Usernames must be 24 characters or fewer.' }));

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

export const submitConfessionSchema = z.object({
  content: z.string().trim().max(10000, { message: 'A confession must be 10,000 characters or fewer.' }).default(''),
  categorySlug: categorySlugSchema.nullable().optional(),
  language: z.enum(LANGUAGES),
  media: z.object({
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime']),
    data: z.string().min(1).max(28 * 1024 * 1024),
  }).optional(),
  /** A file already sent straight to storage with a presigned upload. */
  upload: z.object({
    id: z.string().uuid(),
    token: z.string().min(16).max(200),
  }).optional(),
}).superRefine(({ content, media, upload }, ctx) => {
  if (content.length < 10 && !media && !upload) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['content'],
      message: 'A text-only confession must be at least 10 characters. Add an image or video to post without text.',
    });
  }
});

export const editConfessionSchema = z.object({
  content: z.string().trim().max(10000, { message: 'A confession must be 10,000 characters or fewer.' }),
  categorySlug: categorySlugSchema.nullable(),
});

export const reviewDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'request_revision']),
  moderatorNote: z.string().trim().max(1000).optional(),
});

export const loginSchema = z.object({
  username: z.string().trim().min(3).max(64),
  password: z.string().min(8).max(128),
});

export const reportSchema = z.object({
  confessionId: z.string().uuid(),
  reason: z.enum([
    'harassment',
    'hate_speech',
    'privacy_violation',
    'impersonation',
    'self_harm',
    'other',
  ]),
  details: z.string().trim().max(1000).optional(),
});

export const REACTION_KINDS = ['like', 'love', 'dislike', 'haha', 'sad', 'cry', 'vomit', 'middle', 'angry', 'wow', 'clap', 'fire'] as const;

export const reactionSchema = z.object({
  kind: z.enum(REACTION_KINDS),
});

export const COMMENT_PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const COMMENT_VOICE_MIMES = ['audio/webm', 'audio/ogg', 'audio/mp4'] as const;
export const COMMENT_MEDIA_MIMES = [...COMMENT_PHOTO_MIMES, ...COMMENT_VOICE_MIMES] as const;

export function stripMimeParams(mime: string): string {
  return mime.split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

export const commentMediaSchema = z.object({
  mime: z
    .string()
    .transform(stripMimeParams)
    .pipe(z.enum(COMMENT_MEDIA_MIMES, { message: 'Attach a JPG, PNG, WebP photo or WebM, OGG, MP4 voice note.' })),
  data: z.string().min(1).max(4_500_000, { message: 'That attachment is too large.' }),
  seconds: z.number().int().min(1).max(60).optional(),
});

export const commentSchema = z.object({
  content: z
    .string()
    .trim()
    .max(COMMENT_MAX_LENGTH, { message: 'Comments must be 2,000 characters or fewer.' })
    .default(''),
  /** The comment this one answers. A reply to a reply joins the same thread. */
  replyToId: z.string().uuid({ message: 'That comment is not available.' }).optional(),
  /** Post as "Author" (only the confessor may). */
  asConfessor: z.boolean().optional(),
  /** Optional photo or voice note attachment. */
  media: commentMediaSchema.optional(),
}).superRefine(({ content, media }, ctx) => {
  if (content.length < 1 && !media) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['content'],
      message: 'Write something first.',
    });
  }
});

export const commentEditSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, { message: 'Write something first.' })
    .max(COMMENT_MAX_LENGTH, { message: 'Comments must be 2,000 characters or fewer.' }),
});

/** Paging and live checks for a confession's comments. */
export const commentListQuerySchema = z.object({
  /** Go on after this comment (the previous page's last). */
  cursor: z.string().uuid({ message: 'That comment is not available.' }).optional(),
  /** Only comments written at or after this time (a live check). */
  since: z.string().datetime({ message: 'That time is not valid.' }).optional(),
});

export type ReactionKind = (typeof REACTION_KINDS)[number];
export type CommentInput = z.infer<typeof commentSchema>;

export type SubmitConfessionInput = z.infer<typeof submitConfessionSchema>;
export type ReviewDecisionInput = z.infer<typeof reviewDecisionSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ReportInput = z.infer<typeof reportSchema>;
