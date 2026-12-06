import { useEffect, useRef } from 'react';

export interface TgUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

interface TgThemeParams {
  bg_color?: string;
  secondary_bg_color?: string;
  text_color?: string;
  hint_color?: string;
  link_color?: string;
  button_color?: string;
  button_text_color?: string;
  header_bg_color?: string;
  accent_text_color?: string;
  section_bg_color?: string;
  section_header_text_color?: string;
  subtitle_text_color?: string;
  destructive_text_color?: string;
  bottom_bar_bg_color?: string;
}

interface TgSafeAreaInset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface TgWebApp {
  version?: string;
  isVersionAtLeast?(version: string): boolean;
  initData: string;
  initDataUnsafe?: { user?: TgUser; start_param?: string };
  colorScheme: 'light' | 'dark';
  themeParams: TgThemeParams;
  viewportStableHeight?: number;
  viewportHeight?: number;
  safeAreaInset?: TgSafeAreaInset;
  contentSafeAreaInset?: TgSafeAreaInset;
  ready(): void;
  expand(): void;
  isExpanded: boolean;
  /** False while Telegram has the Mini App minimized (Bot API 8.0+); missing on older clients. */
  isActive?: boolean;
  disableVerticalSwipes?(): void;
  enableClosingConfirmation?(): void;
  disableClosingConfirmation?(): void;
  openTelegramLink?(url: string): void;
  openLink?(url: string): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  showAlert?(message: string): void;
  close?(): void;
  onEvent?(eventType: string, cb: () => void): void;
  offEvent?(eventType: string, cb: () => void): void;
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
    selectionChanged(): void;
  };
  MainButton?: {
    text: string;
    isVisible: boolean;
    show(): void;
    hide(): void;
    setText(text: string): void;
    enable(): void;
    disable(): void;
    showProgress?(leaveActive?: boolean): void;
    hideProgress?(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
  BackButton?: {
    isVisible: boolean;
    show(): void;
    hide(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

export const webApp: TgWebApp | undefined = window.Telegram?.WebApp;

/**
 * True when the Telegram client supports a feature added in Bot API `version`.
 * Telegram logs a console warning for each call to a newer feature, and a
 * regular browser reports version 6.0.
 */
function supports(version: string): boolean {
  return Boolean(webApp?.isVersionAtLeast?.(version));
}

export const inTelegram = Boolean(webApp?.initData);

export const tgUser: TgUser | undefined = webApp?.initDataUnsafe?.user;

export const BOT_NAME = 'DBU Secret';
export const BOT_USERNAME =
  (import.meta.env.VITE_BOT_USERNAME as string | undefined)?.replace(/^@/, '').trim() || 'dbusecretbot';

export function botMiniAppLink(startParam?: string): string {
  const base = `https://t.me/${BOT_USERNAME}`;
  return startParam ? `${base}?startapp=${encodeURIComponent(startParam)}` : base;
}

let schemeOverride: 'light' | 'dark' | null = null;

export function applyScheme(scheme: 'light' | 'dark'): void {
  document.documentElement.dataset.scheme = scheme;
  document.documentElement.classList.toggle('dark', scheme === 'dark');
  // Header matches the top bar, background matches --page-bg (refresh.css),
  // so Telegram's chrome and overscroll areas blend into the app.
  const header = scheme === 'dark' ? '#161512' : '#ffffff';
  const page = scheme === 'dark' ? '#0f0e0c' : '#f3f2ee';
  const surface = scheme === 'dark' ? '#1e1c18' : '#ffffff';
  if (supports('6.1')) {
    webApp?.setHeaderColor?.(header);
    webApp?.setBackgroundColor?.(page);
  }
  if (supports('7.10')) webApp?.setBottomBarColor?.(surface);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', header);
}

export function setScheme(scheme: 'light' | 'dark'): void {
  schemeOverride = scheme;
  applyScheme(scheme);
}

export function applyTelegramTheme(): void {
  if (schemeOverride) {
    applyScheme(schemeOverride);
    return;
  }
  applyScheme((webApp?.colorScheme ?? 'light') === 'dark' ? 'dark' : 'light');
}

function syncViewportAndSafeArea(): void {
  const root = document.documentElement;
  const h = webApp?.viewportStableHeight ?? webApp?.viewportHeight ?? window.innerHeight;
  if (h > 0) root.style.setProperty('--tg-viewport', `${h}px`);

  const top = (webApp?.safeAreaInset?.top ?? 0) + (webApp?.contentSafeAreaInset?.top ?? 0);
  const bottom = Math.max(webApp?.safeAreaInset?.bottom ?? 0, webApp?.contentSafeAreaInset?.bottom ?? 0);
  if (top > 0) root.style.setProperty('--tg-safe-top', `${top}px`);
  if (bottom > 0) root.style.setProperty('--tg-safe-bottom', `${bottom}px`);
}

export function initTelegram(): () => void {
  if (!webApp) {
    applyTelegramTheme();
    syncViewportAndSafeArea();
    const onResize = () => syncViewportAndSafeArea();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }

  webApp.ready();
  webApp.expand();
  if (supports('7.7')) webApp.disableVerticalSwipes?.();
  applyTelegramTheme();
  syncViewportAndSafeArea();

  const onViewport = () => syncViewportAndSafeArea();
  const onTheme = () => {
    if (!schemeOverride) applyTelegramTheme();
  };

  webApp.onEvent?.('viewportChanged', onViewport);
  webApp.onEvent?.('safeAreaChanged', onViewport);
  webApp.onEvent?.('contentSafeAreaChanged', onViewport);
  webApp.onEvent?.('themeChanged', onTheme);
  window.addEventListener('resize', onViewport);

  return () => {
    webApp.offEvent?.('viewportChanged', onViewport);
    webApp.offEvent?.('safeAreaChanged', onViewport);
    webApp.offEvent?.('contentSafeAreaChanged', onViewport);
    webApp.offEvent?.('themeChanged', onTheme);
    window.removeEventListener('resize', onViewport);
  };
}

export function haptic(kind: 'tap' | 'success' | 'error' = 'tap'): void {
  const h = webApp?.HapticFeedback;
  if (!h || !supports('6.1')) return;
  if (kind === 'tap') h.selectionChanged();
  else h.notificationOccurred(kind);
}

export function setClosingConfirmation(enabled: boolean): void {
  if (!webApp || !supports('6.2')) return;
  if (enabled) webApp.enableClosingConfirmation?.();
  else webApp.disableClosingConfirmation?.();
}

export function shareInTelegram(text: string, url = ''): boolean {
  if (webApp?.openTelegramLink) {
    webApp.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
    return true;
  }
  return false;
}

/* Stack-based Telegram BackButton listener so nested sheets restore parent BackButton on close. */
const backStack: Array<{ id: symbol; invoke: () => void }> = [];

function syncBackButton(): void {
  const bb = webApp?.BackButton;
  if (!bb || !supports('6.1')) return;
  if (backStack.length > 0) bb.show();
  else bb.hide();
}

let backBound = false;
function ensureBackBound(): void {
  const bb = webApp?.BackButton;
  if (!bb || backBound || !supports('6.1')) return;
  backBound = true;
  bb.onClick(() => {
    const top = backStack[backStack.length - 1];
    top?.invoke();
  });
}

export function useTelegramBack(active: boolean, onBack: () => void): void {
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    ensureBackBound();
    const id = Symbol('tg-back');
    backStack.push({ id, invoke: () => handlerRef.current() });
    syncBackButton();
    return () => {
      const idx = backStack.findIndex((item) => item.id === id);
      if (idx !== -1) backStack.splice(idx, 1);
      syncBackButton();
    };
  }, [active]);
}
