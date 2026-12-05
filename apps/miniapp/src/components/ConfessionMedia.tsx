import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { haptic, useTelegramBack } from '../telegram';

export function ConfessionMedia({ media, description, lang = 'en' }: {
  media: { type: 'image' | 'video'; url: string };
  description: string;
  lang?: 'en' | 'am';
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [imageOpen, setImageOpen] = useState(false);
  const imageButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const isImage = media.type === 'image';

  useTelegramBack(imageOpen, () => setImageOpen(false));

  useEffect(() => {
    if (!imageOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setImageOpen(false);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        closeButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
      else imageButtonRef.current?.focus();
    };
  }, [imageOpen]);

  const imageViewer = imageOpen && isImage
    ? createPortal(
        <div
          className="media-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'am' ? 'ሙሉ መጠን ያለው ምስል' : 'Full-size image'}
          onClick={() => setImageOpen(false)}
        >
          <button
            ref={closeButtonRef}
            className="media-lightbox-close"
            type="button"
            aria-label={lang === 'am' ? 'ምስሉን ዝጋ' : 'Close image'}
            onClick={() => setImageOpen(false)}
          >
            ×
          </button>
          <img
            className="media-lightbox-image"
            src={media.url}
            alt={description}
            onClick={(event) => event.stopPropagation()}
          />
        </div>,
        document.body,
      )
    : null;

  return (
    <div className="confession-media" aria-busy={state === 'loading'}>
      {state === 'loading' && (
        <span className="media-status" role="status">
          {lang === 'am' ? 'በመጫን ላይ…' : `Loading ${media.type}…`}
        </span>
      )}
      {state === 'error' ? (
        <div className="media-failure" role="status">
          <p>
            {lang === 'am'
              ? 'ይህን ፋይል ማሳየት አልተቻለም።'
              : `This ${media.type} could not be displayed.`}
          </p>
          <button
            className="ghost-btn"
            type="button"
            onClick={() => {
              setState('loading');
              setAttempt((value) => value + 1);
            }}
          >
            {lang === 'am' ? 'እንደገና ሞክር' : 'Try again'}
          </button>
        </div>
      ) : isImage ? (
        <button
          ref={imageButtonRef}
          key={attempt}
          className="media-image-trigger"
          type="button"
          aria-label={lang === 'am' ? 'ሙሉ መጠን ለማየት ምስሉን ክፈት' : 'Open full-size image'}
          onClick={() => {
            haptic('tap');
            setImageOpen(true);
          }}
        >
          <img
            src={media.url}
            alt={description}
            loading="lazy"
            onLoad={() => setState('ready')}
            onError={() => setState('error')}
          />
          <span className="media-zoom-hint" aria-hidden="true">
            {lang === 'am' ? 'ለማስፋት ይንኩ' : 'Tap to expand'}
          </span>
        </button>
      ) : (
        <video
          key={attempt}
          src={media.url}
          controls
          playsInline
          preload="metadata"
          aria-label={description}
          onLoadedMetadata={() => setState('ready')}
          onError={() => setState('error')}
        />
      )}
      {imageViewer}
    </div>
  );
}
