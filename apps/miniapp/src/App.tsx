import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import './styles.css';
import './refresh.css';
import './reactions/reactions.css';
import { Feed } from './components/Feed';
import { TabBar, type Tab } from './components/TabBar';
import { UserAvatar } from './components/UserAvatar';
import { IconGlobe, IconGrid, IconGridFilled, IconHome, IconHomeFilled, IconMoon, IconPlus, IconShield, IconSun, IconUser } from './components/Icons';
import { applyTelegramTheme, botMiniAppLink, haptic, initTelegram, inTelegram, setScheme, tgUser, useTelegramBack, webApp } from './telegram';
import { readJson, writeJson, writeAlias, ensureAlias } from './storage';
import { loadBotStaffAccess, loadFeed, loadMyUsername } from './api';
import { ensureAvatarLook, subscribeAvatarLook, type AvatarLook } from './avatar';
import { captureIncomingReferral } from './referral';
import { readCommentLink } from './deepLink';

// Screens that are not on the first view load on demand, so the feed appears sooner.
const loadExplore = () => import('./components/Explore').then((m) => ({ default: m.Explore }));
const loadProfile = () => import('./components/Profile').then((m) => ({ default: m.Profile }));
const loadComposer = () => import('./components/Composer').then((m) => ({ default: m.Composer }));
const loadAdmin = () => import('./components/Admin').then((m) => ({ default: m.Admin }));
const Explore = lazy(loadExplore);
const Profile = lazy(loadProfile);
const Composer = lazy(loadComposer);
const Admin = lazy(loadAdmin);

function parseDeepLinkedPost(): number | null {
  const candidates = [
    webApp?.initDataUnsafe?.start_param,
    new URLSearchParams(window.location.search).get('startapp'),
    new URLSearchParams(window.location.search).get('post'),
    window.location.hash.replace(/^#/, ''),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const match = /^(?:p_)?(\d+)$/.exec(raw.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

export default function App() {
  const [focusNumber, setFocusNumber] = useState<number | null>(() => parseDeepLinkedPost());
  // A reply notice's "View reply" link also names the comment to open.
  const [focusCommentId, setFocusCommentId] = useState<string | null>(() => readCommentLink(window.location.search));
  const [tab, setTab] = useState<Tab>(() => {
    if (parseDeepLinkedPost() !== null) return 'feed';
    const param = webApp?.initDataUnsafe?.start_param ?? new URLSearchParams(window.location.search).get('tab');
    if (param === 'browse') return 'explore';
    if (param === 'profile') return 'profile';
    return 'feed';
  });
  const [composing, setComposing] = useState(() => {
    const param = webApp?.initDataUnsafe?.start_param ?? new URLSearchParams(window.location.search).get('compose');
    return param === 'write' || param === '1';
  });
  const [composeCategory, setComposeCategory] = useState<string | null>(null);
  const [lang, setLang] = useState<'en' | 'am'>(() => {
    const param = webApp?.initDataUnsafe?.start_param ?? new URLSearchParams(window.location.search).get('lang');
    if (param === 'en' || param === 'am') return param;
    return readJson<'en' | 'am'>('lang', 'en');
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = readJson<'light' | 'dark' | null>('theme', null);
    if (saved === 'light' || saved === 'dark') return saved;
    return 'light';
  });
  const [initialAlias] = useState(() => ensureAlias());
  const [myLook, setMyLook] = useState<AvatarLook>(() =>
    ensureAvatarLook(tgUser?.id ? String(tgUser.id) : initialAlias),
  );
  useEffect(() => subscribeAvatarLook(setMyLook), []);
  useEffect(() => {
    const warm = () => {
      void loadComposer();
      void loadExplore();
      void loadProfile();
      void loadFeed();
    };
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(warm, { timeout: 4000 });
    else window.setTimeout(warm, 2000);
  }, []);

  useEffect(() => {
    captureIncomingReferral();
  }, []);
  useEffect(() => {
    if (!inTelegram) return;
    let active = true;
    loadMyUsername()
      .then((alias) => {
        if (active) writeAlias(alias);
      })
      .catch((error: unknown) => {
        if (active) console.warn('Could not sync the account username at app launch.', error);
      });
    return () => {
      active = false;
    };
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [feedNonce, setFeedNonce] = useState(0);
  const toastTimer = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const desktopNavRef = useRef<HTMLElement>(null);
  const desktopTabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    feed: null,
    explore: null,
    profile: null,
  });
  const [navPill, setNavPill] = useState<{ x: number; w: number; ready: boolean }>({
    x: 0,
    w: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const syncNavPill = () => {
      const nav = desktopNavRef.current;
      const active = desktopTabRefs.current[tab];
      if (!nav || !active || active.offsetWidth === 0) return;
      setNavPill({ x: active.offsetLeft, w: active.offsetWidth, ready: true });
    };
    syncNavPill();
    window.addEventListener('resize', syncNavPill);
    const nav = desktopNavRef.current;
    const observer = typeof ResizeObserver !== 'undefined' && nav ? new ResizeObserver(syncNavPill) : null;
    if (observer && nav) observer.observe(nav);
    return () => {
      window.removeEventListener('resize', syncNavPill);
      observer?.disconnect();
    };
  }, [tab, lang]);

  useEffect(() => {
    const cleanup = initTelegram();
    const t = window.setTimeout(() => applyTelegramTheme(), 250);
    const onTheme = () => applyTelegramTheme();
    window.addEventListener('focus', onTheme);
    return () => {
      cleanup();
      window.clearTimeout(t);
      window.removeEventListener('focus', onTheme);
    };
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setScrolled(el.scrollTop > 8);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    writeJson('lang', lang);
    document.documentElement.lang = lang === 'am' ? 'am' : 'en';
  }, [lang]);

  useEffect(() => {
    writeJson('theme', theme);
    setScheme(theme);
  }, [theme]);

  const toggleTheme = () => {
    haptic('tap');
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
  };

  const showToast = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  };

  const changeTab = (next: Tab) => {
    haptic('tap');
    setTab(next);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useTelegramBack(tab !== 'feed' && !composing && !adminOpen, () => changeTab('feed'));

  const openCompose = (initialCategory?: string | null) => {
    haptic('tap');
    setComposeCategory(initialCategory ?? null);
    setComposing(true);
  };

  // Staff only: check VITE_ADMIN_IDS immediately, plus live server bot-admin membership in Telegram.
  // Browser visitors use the dedicated /admin console directly.
  const adminIds = (import.meta.env.VITE_ADMIN_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  const envIsAdmin = inTelegram && adminIds.includes(String(webApp?.initDataUnsafe?.user?.id ?? ''));
  const [serverIsAdmin, setServerIsAdmin] = useState(false);
  useEffect(() => {
    if (!inTelegram || envIsAdmin) return;
    let active = true;
    void loadBotStaffAccess().then((allowed) => {
      if (active && allowed) setServerIsAdmin(true);
    });
    return () => {
      active = false;
    };
  }, [envIsAdmin]);
  const isAdmin = envIsAdmin || (inTelegram && serverIsAdmin);
  const initialPrivacyView = new URLSearchParams(window.location.search).get('view');
  const initialPrivacyTab = initialPrivacyView === 'privacy'
    ? 'identity'
    : initialPrivacyView === 'rules'
      ? 'rules'
      : null;

  return (
    <div className="app" data-browser={!inTelegram ? 'true' : undefined}>
      <header className="topbar" data-scrolled={scrolled || undefined}>
        <div className="topbar-inner">
          <a
            href="#feed"
            className="brand-lockup"
            onClick={(e) => {
              e.preventDefault();
              changeTab('feed');
            }}
          >
            <span className="brand-mark" aria-hidden="true">
              <img src="/dbu-secret-logo-128.png" alt="" width={36} height={36} referrerPolicy="no-referrer" />
            </span>
            <span className="brand-title" translate="no">
              DBU <em>Secret</em>
            </span>
          </a>

          <nav ref={desktopNavRef} className="desktop-nav" aria-label={lang === 'am' ? 'ዋና መዳሰሻ' : 'Primary navigation'}>
            <span
              className="desktop-nav-indicator"
              aria-hidden="true"
              data-ready={navPill.ready || undefined}
              style={{
                width: `${navPill.w}px`,
                transform: `translate3d(${navPill.x}px, 0, 0)`,
              }}
            />
            <button
              ref={(el) => {
                desktopTabRefs.current.feed = el;
              }}
              type="button"
              className="desktop-nav-btn"
              data-active={tab === 'feed'}
              aria-current={tab === 'feed' ? 'page' : undefined}
              onClick={() => changeTab('feed')}
            >
              {tab === 'feed' ? <IconHomeFilled width={16} height={16} /> : <IconHome width={16} height={16} />}
              <span>{lang === 'am' ? 'ዜና' : 'Feed'}</span>
            </button>
            <button
              ref={(el) => {
                desktopTabRefs.current.explore = el;
              }}
              type="button"
              className="desktop-nav-btn"
              data-active={tab === 'explore'}
              aria-current={tab === 'explore' ? 'page' : undefined}
              onClick={() => changeTab('explore')}
            >
              {tab === 'explore' ? <IconGridFilled width={16} height={16} /> : <IconGrid width={16} height={16} />}
              <span>{lang === 'am' ? 'ምድብ' : 'Browse'}</span>
            </button>
            <button
              ref={(el) => {
                desktopTabRefs.current.profile = el;
              }}
              type="button"
              className="desktop-nav-btn"
              data-active={tab === 'profile'}
              aria-current={tab === 'profile' ? 'page' : undefined}
              onClick={() => changeTab('profile')}
            >
              {myLook ? (
                <span className="desktop-nav-avatar" aria-hidden="true">
                  <UserAvatar look={myLook} size="xs" />
                </span>
              ) : (
                <IconUser width={16} height={16} />
              )}
              <span>{lang === 'am' ? 'እኔ' : 'You'}</span>
            </button>
            <button
              type="button"
              className="desktop-nav-cta"
              onClick={() => openCompose()}
            >
              <IconPlus width={15} height={15} />
              <span>{lang === 'am' ? 'ጻፍ' : 'Write'}</span>
            </button>
          </nav>

          <div className="topbar-actions">
            {isAdmin && (
              <button
                type="button"
                className="ctrl-btn"
                onClick={() => {
                  haptic('tap');
                  setAdminOpen(true);
                }}
                aria-label={lang === 'am' ? 'ግምገማ' : 'Moderation queue'}
                title={lang === 'am' ? 'ግምገማ' : 'Moderation'}
              >
                <IconShield width={16} height={16} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="ctrl-btn theme-btn"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-pressed={theme === 'dark'}
              title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            >
              {theme === 'dark' ? <IconSun width={17} height={17} aria-hidden="true" /> : <IconMoon width={17} height={17} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="ctrl-btn lang-btn"
              onClick={() => {
                haptic('tap');
                setLang(lang === 'en' ? 'am' : 'en');
              }}
              aria-label={lang === 'en' ? 'Switch language, currently English' : 'Switch language, currently Amharic'}
            >
              <IconGlobe width={15} height={15} aria-hidden="true" />
              <span>{lang === 'en' ? 'EN' : 'አማ'}</span>
            </button>
          </div>
        </div>
      </header>

      {!inTelegram && (
        <aside className="telegram-launch-banner">
          <span>
            {lang === 'am'
              ? 'ሙሉ ሚኒ አፑን ለመጠቀም በቴሌግራም ይቀጥሉ።'
              : 'For the full Mini App and reliable media uploads, continue in Telegram.'}
          </span>
          <a href={botMiniAppLink('home')}>
            {lang === 'am' ? 'ቴሌግራምን ክፈት' : 'Continue in Telegram'}
          </a>
        </aside>
      )}

      <div className="screen" ref={scrollRef}>
        <main className="main-container">
          <Suspense fallback={null}>
          {tab === 'feed' && (
            <Feed
              lang={lang}
              refreshKey={feedNonce}
              focusNumber={focusNumber}
              focusCommentId={focusCommentId}
              onFocusHandled={() => {
                setFocusNumber(null);
                setFocusCommentId(null);
              }}
              onCompose={openCompose}
              onOpenExplore={() => changeTab('explore')}
              onToast={showToast}
            />
          )}
          {tab === 'explore' && (
            <Explore
              lang={lang}
              refreshKey={feedNonce}
              onCompose={openCompose}
              onToast={showToast}
            />
          )}
          {tab === 'profile' && (
            <Profile
              lang={lang}
              refreshKey={feedNonce}
              onLang={setLang}
              onToast={showToast}
              onCompose={() => openCompose()}
              isAdmin={isAdmin}
              onOpenAdmin={() => setAdminOpen(true)}
              initialPrivacyTab={initialPrivacyTab}
            />
          )}
          </Suspense>
        </main>
      </div>

      <TabBar tab={tab} onChange={changeTab} onCompose={() => openCompose()} lang={lang} avatarLook={myLook} />

      <Suspense fallback={null}>
      {composing && (
        <Composer
          lang={lang}
          initialCategory={composeCategory}
          onClose={() => {
            setComposing(false);
            setComposeCategory(null);
          }}
          onBackToFeed={() => {
            setComposing(false);
            setComposeCategory(null);
            changeTab('feed');
          }}
          onSent={() => {
            setFeedNonce((n) => n + 1);
          }}
        />
      )}

      {adminOpen && (
        <Admin
          lang={lang}
          theme={theme}
          onClose={() => setAdminOpen(false)}
          onToast={showToast}
          onFeedChange={() => setFeedNonce((n) => n + 1)}
        />
      )}
      </Suspense>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
