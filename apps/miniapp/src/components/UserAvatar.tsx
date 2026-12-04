import type { CSSProperties } from 'react';
import { themeById, type AvatarLook, type AvatarPatternId } from '../avatar';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface Props {
  look: AvatarLook;
  size?: AvatarSize;
  label?: string;
  badge?: 'author' | 'you';
  animated?: boolean;
  className?: string;
}

function PatternOverlay({ pattern }: { pattern: AvatarPatternId }) {
  switch (pattern) {
    case 'rings':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="32" cy="32" r="24" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.24" />
          <circle cx="32" cy="32" r="16" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 4" strokeOpacity="0.32" />
          <circle cx="49" cy="15" r="3" fill="currentColor" fillOpacity="0.4" />
        </svg>
      );
    case 'grid':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
          {[14, 26, 38, 50].map((y) =>
            [14, 26, 38, 50].map((x) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" fillOpacity="0.26" />
            )),
          )}
        </svg>
      );
    case 'waves':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M-4 22C10 14 22 30 36 22C50 14 58 26 68 20" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.24" />
          <path d="M-4 36C10 28 22 44 36 36C50 28 58 40 68 34" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.22" />
          <path d="M-4 50C10 42 22 58 36 50C50 42 58 54 68 48" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.18" />
        </svg>
      );
    case 'rays':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M0 0L64 36M0 0L46 64M0 0L64 14M0 0L22 64M64 0L18 64" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.2" />
        </svg>
      );
    case 'stars':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
          <path d="M16 10l1.6 3.8L21 15.4l-3.4 1.6L16 21l-1.6-4L11 15.4l3.4-1.6z" fillOpacity="0.38" />
          <path d="M50 16l1.3 3 3 1.3-3 1.3-1.3 3-1.3-3-3-1.3 3-1.3z" fillOpacity="0.34" />
          <path d="M46 44l1.5 3.4 3.5 1.5-3.5 1.5L46 54l-1.5-3.6-3.5-1.5 3.5-1.5z" fillOpacity="0.3" />
          <circle cx="15" cy="48" r="1.8" fillOpacity="0.32" />
          <circle cx="34" cy="11" r="1.4" fillOpacity="0.28" />
        </svg>
      );
    case 'glow':
    default:
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="18" cy="16" r="22" fill="currentColor" fillOpacity="0.16" />
          <circle cx="50" cy="52" r="18" fill="currentColor" fillOpacity="0.12" />
        </svg>
      );
  }
}

export function UserAvatar({ look, size = 'md', label, badge, animated, className = '' }: Props) {
  const theme = themeById(look.theme);
  const style = {
    '--av-a': theme.a,
    '--av-b': theme.b,
    '--av-c': theme.c,
  } as CSSProperties;

  return (
    <span
      className={`ua ${className}`.trim()}
      data-size={size}
      data-frame={look.frame}
      data-theme={look.theme}
      data-animated={animated ? 'true' : undefined}
      style={style}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="ua-surface" aria-hidden="true">
        <PatternOverlay pattern={look.pattern} />
        <span className="ua-sheen" />
        <span key={animated ? `${look.emoji}-${look.theme}-${look.pattern}-${look.frame}` : undefined} className="ua-glyph">
          {look.emoji}
        </span>
      </span>
      {badge === 'author' && (
        <span className="ua-badge ua-badge-author" aria-hidden="true" title="Confession author">
          <svg viewBox="0 0 16 16" width="9" height="9" fill="currentColor">
            <path d="M12.1 2.2a1.7 1.7 0 0 1 2.4 2.4L6.2 12.9l-3.4.9.9-3.4 8.4-8.2z" />
          </svg>
        </span>
      )}
    </span>
  );
}
