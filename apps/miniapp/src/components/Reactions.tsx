import type { ReactionKind } from '../data';

/*
 * Reaction glyphs drawn as filled artwork on a yellow or tinted coin,
 * like Telegram's reaction chips: the face fills the coin so it reads
 * clearly at 24px.
 */

function HahaGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#F8B51E" />
      <circle cx="12" cy="12" r="12" fill="url(#haha-shade)" />
      <ellipse cx="8.6" cy="5.8" rx="4.8" ry="2.5" fill="#FFF2B8" opacity=".62" />
      <ellipse cx="6.2" cy="13.2" rx="2.1" ry="1.2" fill="#F46B6B" opacity=".45" />
      <ellipse cx="17.8" cy="13.2" rx="2.1" ry="1.2" fill="#F46B6B" opacity=".45" />
      <path d="M7 10.4c1.1-1.8 3.2-1.8 4.2 0" fill="none" stroke="#533200" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M12.8 10.4c1-1.8 3.1-1.8 4.2 0" fill="none" stroke="#533200" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M7.2 13h9.6a4.8 4.8 0 0 1-9.6 0Z" fill="#533200" />
      <path d="M8.1 13h7.8v1.6H8.1Z" fill="#FFF9E6" />
      <ellipse cx="12" cy="16.4" rx="1.8" ry="1.15" fill="#EF6452" />
      <defs>
        <radialGradient id="haha-shade" cx=".5" cy=".2" r=".95">
          <stop offset="0" stopColor="#FFE169" />
          <stop offset="1" stopColor="#E5920A" stopOpacity=".6" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function SadGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#F2724B" />
      <circle cx="12" cy="12" r="12" fill="url(#sad-shade)" />
      <ellipse cx="8.6" cy="5.8" rx="4.8" ry="2.5" fill="#FFD3C4" opacity=".55" />
      <path d="M6.8 8.3c1.1-.4 2.1-1.1 2.7-1.9" fill="none" stroke="#5A1C0C" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M17.2 8.3c-1.1-.4-2.1-1.1-2.7-1.9" fill="none" stroke="#5A1C0C" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="8.7" cy="10.8" r="1.5" fill="#4B1406" />
      <circle cx="15.3" cy="10.8" r="1.5" fill="#4B1406" />
      <circle cx="8.2" cy="10.3" r=".48" fill="#FFF" />
      <circle cx="14.8" cy="10.3" r=".48" fill="#FFF" />
      <path d="M8.3 17.2c1.2-1.8 6.2-1.8 7.4 0" fill="none" stroke="#4B1406" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M16.8 12.6c1.2 1.1 1.7 2.2 1.1 3.1a1.45 1.45 0 0 1-2.5-.2c-.3-.8.3-1.8 1.4-2.9Z" fill="#CFEAFF" />
      <defs>
        <radialGradient id="sad-shade" cx=".5" cy=".2" r=".95">
          <stop offset="0" stopColor="#FF9E7A" />
          <stop offset="1" stopColor="#C93F1E" stopOpacity=".6" />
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

function LoveGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path
        d="M12 19.6s-6.8-4-6.8-8.8a3.9 3.9 0 0 1 6.8-2.6 3.9 3.9 0 0 1 6.8 2.6c0 4.8-6.8 8.8-6.8 8.8Z"
        fill="#fff"
      />
      <path
        d="M8.8 8.4a2.3 2.3 0 0 0-1.9 2.2c0 .6.2 1.2.5 1.8"
        fill="none"
        stroke="rgb(255 182 198 / 0.55)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function VomitGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#82D146" />
      <circle cx="12" cy="12" r="12" fill="url(#vomit-shade)" />
      <ellipse cx="8.6" cy="5.8" rx="4.8" ry="2.4" fill="#E3FFC2" opacity=".55" />
      <path d="M6.4 7.8 9.8 9.5 6.8 11" fill="none" stroke="#1E4609" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17.6 7.8 14.2 9.5 17.2 11" fill="none" stroke="#1E4609" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <ellipse cx="6.1" cy="12.6" rx="1.6" ry="1.1" fill="#46961B" opacity=".55" />
      <ellipse cx="17.9" cy="12.6" rx="1.6" ry="1.1" fill="#46961B" opacity=".55" />
      <path d="M7.6 13.8c1-1.3 7.8-1.3 8.8 0 .7.9.4 2.4-.5 2.7H8.1c-.9-.3-1.2-1.8-.5-2.7Z" fill="#1E4609" />
      <path d="M8.7 15.2h6.6c.5 2.4 1.3 5.2 1.6 7.7a12 12 0 0 1-9.8 0c.3-2.5 1.1-5.3 1.6-7.7Z" fill="#4BAE27" />
      <path d="M10.4 15.2h3.2c.2 2.4.5 5.4.7 8.1-.7.2-1.5.3-2.3.3s-1.6-.1-2.3-.3c.2-2.7.5-5.7.7-8.1Z" fill="#9EE854" opacity=".68" />
      <defs>
        <radialGradient id="vomit-shade" cx=".5" cy=".2" r=".95">
          <stop offset="0" stopColor="#BAEE6D" />
          <stop offset="1" stopColor="#489C1B" stopOpacity=".6" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function Glyph({ kind }: { kind: ReactionKind }) {
  if (kind === 'like') return <ThumbGlyph />;
  if (kind === 'love') return <LoveGlyph />;
  if (kind === 'dislike') return <ThumbGlyph down />;
  if (kind === 'haha') return <HahaGlyph />;
  if (kind === 'cry') return <CryGlyph />;
  if (kind === 'vomit') return <VomitGlyph />;
  return <SadGlyph />;
}

export function ReactionBadge({ kind }: { kind: ReactionKind }) {
  return (
    <span className={`rbadge rbadge-${kind}`} aria-hidden="true">
      <Glyph kind={kind} />
    </span>
  );
}
