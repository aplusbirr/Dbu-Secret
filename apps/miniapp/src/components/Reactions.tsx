import type { ReactionKind } from '../data';

/*
 * Reaction glyphs drawn as filled artwork on a yellow or tinted coin,
 * like Telegram's reaction chips: the face fills the coin so it reads
 * clearly at 24px.
 */

function HahaGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#F6B928" />
      <circle cx="12" cy="12" r="12" fill="url(#haha-shade)" />
      <ellipse cx="8.6" cy="6.2" rx="4.6" ry="2.6" fill="#FFE9A8" opacity=".55" />
      <path d="M7.1 10.4c1-1.6 3.1-1.6 4.1 0" fill="none" stroke="#5A3A00" strokeWidth="2" strokeLinecap="round" />
      <path d="M12.8 10.4c1-1.6 3.1-1.6 4.1 0" fill="none" stroke="#5A3A00" strokeWidth="2" strokeLinecap="round" />
      <path d="M7.4 13.2h9.2a4.6 4.6 0 0 1-9.2 0Z" fill="#5A3A00" />
      <path d="M8.2 13.2h7.6v1.5H8.2Z" fill="#FFF6D8" />
      <ellipse cx="12" cy="16.3" rx="1.7" ry="1.1" fill="#E4775C" />
      <defs>
        <radialGradient id="haha-shade" cx=".5" cy=".22" r=".95">
          <stop offset="0" stopColor="#FFD75E" />
          <stop offset="1" stopColor="#EDA310" stopOpacity=".55" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function SadGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#E8443A" />
      <circle cx="12" cy="12" r="12" fill="url(#sad-shade)" />
      <ellipse cx="8.6" cy="6.2" rx="4.6" ry="2.6" fill="#FFB9B2" opacity=".5" />
      <circle cx="8.7" cy="10.2" r="1.55" fill="#5C0B06" />
      <circle cx="15.3" cy="10.2" r="1.55" fill="#5C0B06" />
      <path d="M8.1 17.2c1-2 6.8-2 7.8 0" fill="none" stroke="#5C0B06" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M17.4 12.4c1.6.7 2.3 2 1.8 3.2-.5 1.2-1.9 1.8-3.1 1.2l1.3-4.4Z" fill="#FFF3F1" stroke="#5C0B06" strokeWidth=".9" strokeLinejoin="round" />
      <defs>
        <radialGradient id="sad-shade" cx=".5" cy=".22" r=".95">
          <stop offset="0" stopColor="#FF7A6E" />
          <stop offset="1" stopColor="#B32219" stopOpacity=".55" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function CryGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#63B0FF" />
      <circle cx="12" cy="12" r="12" fill="url(#cry-shade)" />
      <ellipse cx="8.6" cy="6" rx="4.8" ry="2.8" fill="#DCEFFF" opacity=".6" />

      <path d="M6.5 9.4c1.1 1.5 2.9 1.5 4 0" fill="none" stroke="#0B3368" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M13.5 9.4c1.1 1.5 2.9 1.5 4 0" fill="none" stroke="#0B3368" strokeWidth="2.2" strokeLinecap="round" />

      <ellipse cx="12" cy="15.4" rx="3.7" ry="3.5" fill="#0B3368" />
      <path d="M10.2 17.9c.5-.7 3.1-.7 3.6 0-.4.7-1.2 1.1-1.8 1.1s-1.4-.4-1.8-1.1Z" fill="#F07A63" />

      <path d="M7 11.4c-.8 2.1-.9 4.6.2 6" fill="none" stroke="#EAF5FF" strokeWidth="2" strokeLinecap="round" />
      <path d="M17 11.4c.8 2.1.9 4.6-.2 6" fill="none" stroke="#EAF5FF" strokeWidth="2" strokeLinecap="round" />
      <circle cx="7.1" cy="18.2" r="1.1" fill="#EAF5FF" />
      <circle cx="16.9" cy="18.2" r="1.1" fill="#EAF5FF" />

      <defs>
        <radialGradient id="cry-shade" cx=".5" cy=".2" r="1">
          <stop offset="0" stopColor="#B7DBFF" />
          <stop offset="1" stopColor="#2170CC" stopOpacity=".55" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function ThumbGlyph({ down }: { down?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" style={down ? { transform: 'scaleY(-1)' } : undefined}>
      <path d="M5.6 10.2h2.6v8.6h-2.6c-.6 0-1-.4-1-1v-6.6c0-.6.4-1 1-1Z" fill="rgb(255 255 255 / 0.85)" />
      <path d="M9.8 18.8v-8.5l3-6.6c.2-.5.7-.8 1.2-.7l.7.1c1.1.2 1.8 1.2 1.6 2.3l-.7 3.6h3.9c1.2 0 2.1 1.1 1.9 2.3l-1.2 5.9a2.3 2.3 0 0 1-2.2 1.8h-6.4c-.7 0-1.3-.3-1.8-.8v.6Z" fill="#fff" />
      <path d="M9.8 18.8v-8.5l3-6.6c.2-.5.7-.8 1.2-.7l.7.1c1.1.2 1.8 1.2 1.6 2.3l-.7 3.6h3.9c1.2 0 2.1 1.1 1.9 2.3l-1.2 5.9a2.3 2.3 0 0 1-2.2 1.8h-6.4c-.7 0-1.3-.3-1.8-.8Z" fill="rgb(0 0 0 / 0.06)" />
    </svg>
  );
}

function Glyph({ kind }: { kind: ReactionKind }) {
  if (kind === 'like') return <ThumbGlyph />;
  if (kind === 'dislike') return <ThumbGlyph down />;
  if (kind === 'haha') return <HahaGlyph />;
  if (kind === 'cry') return <CryGlyph />;
  return <SadGlyph />;
}

export function ReactionBadge({ kind }: { kind: ReactionKind }) {
  return (
    <span className={`rbadge rbadge-${kind}`} aria-hidden="true">
      <Glyph kind={kind} />
    </span>
  );
}
