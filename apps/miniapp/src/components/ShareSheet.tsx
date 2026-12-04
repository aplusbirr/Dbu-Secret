import { useEffect, useState } from 'react';
import type { Confession } from '../data';
import {
  renderConfessionShareCard,
  SHARE_CARD_THEMES,
  type RenderedShareCard,
  type ShareCardThemeId,
} from '../shareCard';
import { BOT_USERNAME, botMiniAppLink, haptic, shareInTelegram, useTelegramBack } from '../telegram';
import { IconCheck, IconClose, IconCopy, IconDownload, IconEye, IconSend, IconShare } from './Icons';

interface Props {
  confession: Confession;
  authorName: string;
  lang: 'en' | 'am';
  locked?: boolean;
  onReveal?: () => void;
  onClose: () => void;
  onToast: (message: string) => void;
}

const copy = {
  en: {
    title: 'Share confession card',
    subtitle: (num: string, cat: string) => `${num} · ${cat}`,
    themeLabel: 'Card style',
    previewAlt: (num: string) => `Shareable image card for confession ${num}`,
    rendering: 'Rendering card…',
    renderError: 'Could not generate image preview',
    shareImage: 'Share card',
    savePng: 'Save PNG',
    telegram: 'Telegram',
    copyText: 'Copy text',
    copiedText: 'Confession text copied',
    savedPng: 'Card saved as PNG',
    sharedFallback: 'Card downloaded — attach it to share',
    sharedOk: 'Card shared',
    close: 'Close',
    matureLocked: '18+ confession hidden',
    revealCard: 'Reveal preview',
  },
  am: {
    title: 'የልጥፍ ካርድ አጋራ',
    subtitle: (num: string, cat: string) => `${num} · ${cat}`,
    themeLabel: 'የካርድ ገጽታ',
    previewAlt: (num: string) => `ለልጥፍ ${num} የተዘጋጀ የምስል ካርድ`,
    rendering: 'ምስሉ በመዘጋጀት ላይ…',
    renderError: 'ምስሉን ማዘጋጀት አልተቻለም',
    shareImage: 'ካርዱን አጋራ',
    savePng: 'PNG አስቀምጥ',
    telegram: 'ቴሌግራም',
    copyText: 'ጽሑፍ ቅዳ',
    copiedText: 'ጽሑፉ ተቀድቷል',
    savedPng: 'ካርዱ በPNG ተቀምጧል',
    sharedFallback: 'ካርዱ ወርዷል — መለጠፍ ይችላሉ',
    sharedOk: 'ካርዱ ተጋርቷል',
    close: 'ዘጋ',
    matureLocked: 'የ18+ ልጥፍ ተደብቋል',
    revealCard: 'ቅድመ እይታ አሳይ',
  },
};

function defaultTheme(): ShareCardThemeId {
  return document.documentElement.dataset.scheme === 'dark' ? 'night' : 'paper';
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function ShareSheet({ confession, authorName, lang, locked = false, onReveal, onClose, onToast }: Props) {
  const c = copy[lang];
  const [theme, setTheme] = useState<ShareCardThemeId>(defaultTheme);
  const [card, setCard] = useState<RenderedShareCard | null>(null);
  const [rendering, setRendering] = useState(true);
  const [error, setError] = useState(false);
  const [busyAction, setBusyAction] = useState<'share' | 'download' | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [previewUnlocked, setPreviewUnlocked] = useState(!locked);

  useTelegramBack(true, onClose);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    setError(false);

    renderConfessionShareCard({
      confession,
      authorName,
      lang,
      theme,
    })
      .then((rendered) => {
        if (cancelled) return;
        setCard(rendered);
        setRendering(false);
      })
      .catch(() => {
        if (cancelled) return;
        setCard(null);
        setError(true);
        setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [confession, authorName, lang, theme]);

  const num = `#${String(confession.number).padStart(4, '0')}`;
  const cat = lang === 'am' ? confession.categoryAm : confession.category;
  const shareText = `DBU Secret ${num}\n\n${confession.content}\n\n— @${BOT_USERNAME}`;

  const handleShareImage = async () => {
    if (!card || busyAction) return;
    setBusyAction('share');
    haptic('tap');

    try {
      const file = new File([card.blob], card.filename, { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };

      if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
        await nav.share({
          files: [file],
          title: `DBU Secret ${num}`,
          text: `DBU Secret ${num} · @${BOT_USERNAME}`,
        });
        haptic('success');
        onToast(c.sharedOk);
        return;
      }

      // Fallback when browser/WebView does not support sharing image files natively:
      // save the generated PNG directly so the user has the card ready.
      triggerBlobDownload(card.blob, card.filename);
      haptic('success');
      onToast(c.sharedFallback);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      triggerBlobDownload(card.blob, card.filename);
      haptic('success');
      onToast(c.sharedFallback);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = () => {
    if (!card || busyAction) return;
    setBusyAction('download');
    triggerBlobDownload(card.blob, card.filename);
    haptic('success');
    onToast(c.savedPng);
    window.setTimeout(() => setBusyAction(null), 260);
  };

  const handleTelegram = () => {
    haptic('tap');
    const postUrl = botMiniAppLink(`p_${confession.number}`);
    const caption = `DBU Secret ${num}\n\n${confession.content}`;
    if (shareInTelegram(caption, postUrl)) return;
    if (navigator.share) {
      void navigator.share({ title: `DBU Secret ${num}`, text: shareText, url: postUrl }).catch(() => undefined);
      return;
    }
    void navigator.clipboard?.writeText(`${caption}\n${postUrl}`).then(() => onToast(c.copiedText));
  };

  const handleCopyText = async () => {
    haptic('tap');
    try {
      await navigator.clipboard?.writeText(shareText);
      setCopiedText(true);
      onToast(c.copiedText);
      window.setTimeout(() => setCopiedText(false), 1800);
    } catch {
      onToast(c.renderError);
    }
  };

  return (
    <div
      className="sheet-overlay report-overlay share-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={c.title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet report-sheet share-sheet">
        <div className="report-grab" aria-hidden="true" />

        <header className="report-sheet-head">
          <span className="share-sheet-badge" aria-hidden="true">
            <IconShare width={18} height={18} />
          </span>
          <div className="report-sheet-titles">
            <h2>{c.title}</h2>
            <p>{c.subtitle(num, cat)}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={c.close}>
            <IconClose width={18} height={18} />
          </button>
        </header>

        <div className="sheet-body share-sheet-body">
          <div className="share-themes" role="radiogroup" aria-label={c.themeLabel}>
            {SHARE_CARD_THEMES.map((item) => {
              const active = theme === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  role="radio"
                  aria-checked={active}
                  className="share-theme-btn"
                  data-active={active}
                  onClick={() => {
                    haptic('tap');
                    setTheme(item.id);
                  }}
                >
                  <span
                    className="share-theme-swatch"
                    style={{ background: item.swatchBg, color: item.swatchFg }}
                    aria-hidden="true"
                  >
                    {active ? <IconCheck width={12} height={12} /> : 'Aa'}
                  </span>
                  <span>{lang === 'am' ? item.am : item.en}</span>
                </button>
              );
            })}
          </div>

          <div className="share-preview-stage">
            <div className="share-preview-frame" data-loading={rendering}>
              {rendering && (
                <div className="share-preview-loading" aria-live="polite">
                  <span className="skel share-preview-skel" />
                  <small>{c.rendering}</small>
                </div>
              )}
              {!rendering && error && (
                <p className="share-preview-error">{c.renderError}</p>
              )}
              {card && (
                <img
                  src={card.dataUrl}
                  alt={c.previewAlt(num)}
                  className="share-preview-img"
                  data-ready={!rendering}
                  data-blurred={!previewUnlocked || undefined}
                />
              )}
              {!previewUnlocked && !rendering && card && (
                <div className="share-preview-lock">
                  <p>{c.matureLocked}</p>
                  <button
                    type="button"
                    className="share-reveal-btn"
                    onClick={() => {
                      haptic('tap');
                      setPreviewUnlocked(true);
                      onReveal?.();
                    }}
                  >
                    <IconEye width={16} height={16} />
                    <span>{c.revealCard}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="share-actions-stack">
            <div className="share-primary-row">
              <button
                type="button"
                className="share-btn-primary"
                disabled={!card || rendering || !previewUnlocked || busyAction !== null}
                onClick={() => void handleShareImage()}
              >
                <IconShare width={17} height={17} />
                <span>{c.shareImage}</span>
              </button>
              <button
                type="button"
                className="share-btn-secondary"
                disabled={!card || rendering || !previewUnlocked || busyAction !== null}
                onClick={handleDownload}
              >
                <IconDownload width={17} height={17} />
                <span>{c.savePng}</span>
              </button>
            </div>

            <div className="share-quick-row">
              <button type="button" className="share-btn-ghost" onClick={handleTelegram}>
                <IconSend width={15} height={15} />
                <span>{c.telegram}</span>
              </button>
              <button type="button" className="share-btn-ghost" onClick={() => void handleCopyText()}>
                {copiedText ? <IconCheck width={15} height={15} /> : <IconCopy width={15} height={15} />}
                <span>{copiedText ? c.copiedText : c.copyText}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
