import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { haptic, useTelegramBack } from '../telegram';

/* Only one video plays at a time: starting another pauses the first. */
let playingVideo: HTMLVideoElement | null = null;

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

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
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const [ratio, setRatio] = useState(16 / 9);

  // A video that scrolls out of view pauses, so it does not keep playing unseen or eat data.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || isImage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry && !entry.isIntersecting && !video.paused) video.pause();
      },
      { threshold: 0.25 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [isImage, attempt]);

  useEffect(() => () => {
    if (playingVideo === videoRef.current) playingVideo = null;
  }, []);

  function playVideo() {
    haptic('tap');
    const video = videoRef.current;
    if (!video) return;
    setStarted(true);
    void video.play().catch((cause: unknown) => {
      // A refused or interrupted play is not a broken file: leave the play button in place to tap again.
      const name = cause instanceof DOMException ? cause.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') setStarted(false);
      else setState('error');
    });
  }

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
        <div
          className="video-frame"
          data-started={started}
          data-playing={playing}
          style={{ aspectRatio: String(ratio) }}
        >
          <video
            ref={videoRef}
            key={attempt}
            src={`${media.url}#t=0.001`}
            controls={started}
            playsInline
            preload="metadata"
            aria-label={description}
            onLoadedMetadata={(event) => {
              const el = event.currentTarget;
              if (el.videoWidth && el.videoHeight) setRatio(Math.min(Math.max(el.videoWidth / el.videoHeight, 0.5), 2.2));
              if (Number.isFinite(el.duration)) setDuration(el.duration);
              setState('ready');
            }}
            onPlay={(event) => {
              const el = event.currentTarget;
              if (playingVideo && playingVideo !== el) playingVideo.pause();
              playingVideo = el;
              setStarted(true);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onWaiting={() => setBuffering(true)}
            onPlaying={() => setBuffering(false)}
            onCanPlay={() => setBuffering(false)}
            onError={() => setState('error')}
          />
          {!started && state !== 'loading' && (
            <button
              type="button"
              className="video-play"
              aria-label={lang === 'am' ? 'ቪዲዮውን አጫውት' : 'Play video'}
              onClick={playVideo}
            >
              <span className="video-play-disc" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
              </span>
              {duration !== null && <span className="video-duration">{formatDuration(duration)}</span>}
            </button>
          )}
          {buffering && playing && <span className="video-spinner" role="status" aria-label={lang === 'am' ? 'በመጫን ላይ…' : 'Buffering'} />}
        </div>
      )}
      {imageViewer}
    </div>
  );
}
