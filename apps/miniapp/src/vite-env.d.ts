/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Comma-separated Telegram user ids allowed into Moderation. */
  readonly VITE_ADMIN_IDS?: string;
}

/* Lottie's smaller SVG-only player (no expressions), which is all the reaction animations need. */
declare module 'lottie-web/build/player/lottie_light' {
  import lottie from 'lottie-web';
  export default lottie;
}
