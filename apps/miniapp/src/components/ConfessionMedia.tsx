import { useState } from 'react';

export function ConfessionMedia({ media, description }: {
  media: { type: 'image' | 'video'; url: string };
  description: string;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  return (
    <div className="confession-media" aria-busy={state === 'loading'}>
      {state === 'loading' && <span className="media-status" role="status">Loading {media.type}…</span>}
      {state === 'error' ? (
        <div className="media-failure" role="status">
          <p>This {media.type} could not be displayed.</p>
          <button className="ghost-btn" onClick={() => { setState('loading'); setAttempt((value) => value + 1); }}>Try again</button>
        </div>
      ) : media.type === 'image' ? (
        <img key={attempt} src={media.url} alt={description} loading="lazy" onLoad={() => setState('ready')} onError={() => setState('error')} />
      ) : (
        <video key={attempt} src={media.url} controls playsInline preload="metadata" aria-label={description} onLoadedMetadata={() => setState('ready')} onError={() => setState('error')} />
      )}
    </div>
  );
}
