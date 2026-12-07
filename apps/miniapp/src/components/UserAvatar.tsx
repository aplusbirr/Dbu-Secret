import type { CSSProperties } from 'react';
import { themeById, type AvatarLook, type AvatarPatternId } from '../avatar';
import { CharacterArt } from './AvatarCharacters';
import { IconFemale, IconMale } from './Icons';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface Props {
  look: AvatarLook;
  size?: AvatarSize;
  label?: string;
  badge?: 'author' | 'you';
  gender?: 'male' | 'female' | null;
  animated?: boolean;
  className?: string;
}

function PatternOverlay({ pattern }: { pattern: AvatarPatternId }) {
  switch (pattern) {
    case 'rings':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="32" cy="32" r="26" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.22" />
          <circle cx="32" cy="32" r="18" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3.5 4" strokeOpacity="0.34" />
          <circle cx="49" cy="15" r="2.8" fill="currentColor" fillOpacity="0.45" />
          <circle cx="16" cy="46" r="1.8" fill="currentColor" fillOpacity="0.3" />
        </svg>
      );
    case 'grid':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
          {[14, 26, 38, 50].map((y) =>
            [14, 26, 38, 50].map((x) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fillOpacity="0.26" />
            )),
          )}
        </svg>
      );
    case 'waves':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M-4 20C10 12 22 28 36 20C50 12 58 24 68 18" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.24" />
          <path d="M-4 35C10 27 22 43 36 35C50 27 58 39 68 33" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.22" />
          <path d="M-4 50C10 42 22 58 36 50C50 42 58 54 68 48" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.18" />
        </svg>
      );
    case 'rays':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M32 32 8 8M32 32 56 8M32 32 60 32M32 32 56 56M32 32 8 56M32 32 4 32" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.18" />
          <circle cx="32" cy="32" r="20" fill="currentColor" fillOpacity="0.08" />
        </svg>
      );
    case 'stars':
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
          <path d="M16 10l1.6 3.8L21 15.4l-3.4 1.6L16 21l-1.6-4L11 15.4l3.4-1.6z" fillOpacity="0.42" />
          <path d="M50 16l1.3 3 3 1.3-3 1.3-1.3 3-1.3-3-3-1.3 3-1.3z" fillOpacity="0.38" />
          <path d="M46 44l1.5 3.4 3.5 1.5-3.5 1.5L46 54l-1.5-3.6-3.5-1.5 3.5-1.5z" fillOpacity="0.34" />
          <circle cx="15" cy="48" r="1.8" fillOpacity="0.34" />
          <circle cx="34" cy="11" r="1.4" fillOpacity="0.3" />
        </svg>
      );
    case 'glow':
    default:
      return (
        <svg className="ua-pattern" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="18" cy="16" r="22" fill="currentColor" fillOpacity="0.18" />
          <circle cx="50" cy="52" r="18" fill="currentColor" fillOpacity="0.14" />
        </svg>
      );
  }
}

export function UserAvatar({ look, size = 'md', label, badge, gender, animated, className = '' }: Props) {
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
          <CharacterArt emoji={look.emoji} className="ua-art" />
        </span>
      </span>
      {badge === 'author' && (
        <span className="ua-badge ua-badge-author" aria-hidden="true" title="Confession author">
          <svg viewBox="0 0 16 16" width="9" height="9" fill="currentColor">
            <path d="M12.1 2.2a1.7 1.7 0 0 1 2.4 2.4L6.2 12.9l-3.4.9.9-3.4 8.4-8.2z" />
          </svg>
        </span>
      )}
      {gender && !badge && (size === 'lg' || size === 'xl') && (
        <span className="ua-badge ua-badge-gender" data-gender={gender} aria-hidden="true">
          {gender === 'male' ? <IconMale width={12} height={12} /> : <IconFemale width={12} height={12} />}
        </span>
      )}
    </span>
  );
}
