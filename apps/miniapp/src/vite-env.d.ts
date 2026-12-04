/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Comma-separated Telegram user ids allowed into Moderation. */
  readonly VITE_ADMIN_IDS?: string;
}
