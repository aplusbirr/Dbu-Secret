import { useId } from 'react';

/**
 * Custom 3D-shaded vector character illustrations mapped to every avatar key in `avatar.ts`.
 * Uses per-instance gradient IDs (`useId`) so multiple avatars render with full 3D lighting
 * without SVG `<defs>` collisions, plus crisp rim contours for clarity from 22px to 96px.
 */
export function CharacterArt({ emoji, className = 'ua-art' }: { emoji: string; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const g = (name: string) => `${uid}-${name}`;
  const url = (name: string) => `url(#${g(name)})`;

  const defs = (
    <defs>
      <radialGradient id={g('gold')} cx="32%" cy="26%" r="74%">
        <stop offset="0%" stopColor="#FFFBEB" />
        <stop offset="38%" stopColor="#FACC15" />
        <stop offset="100%" stopColor="#B45309" />
      </radialGradient>
      <radialGradient id={g('skinA')} cx="35%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#E6AC80" />
        <stop offset="58%" stopColor="#C98A5B" />
        <stop offset="100%" stopColor="#8E542E" />
      </radialGradient>
      <radialGradient id={g('skinB')} cx="35%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#B87E56" />
        <stop offset="58%" stopColor="#9A623C" />
        <stop offset="100%" stopColor="#63391E" />
      </radialGradient>
      <radialGradient id={g('hair')} cx="35%" cy="22%" r="75%">
        <stop offset="0%" stopColor="#4A352C" />
        <stop offset="55%" stopColor="#261914" />
        <stop offset="100%" stopColor="#120B08" />
      </radialGradient>
      <radialGradient id={g('devil')} cx="34%" cy="26%" r="74%">
        <stop offset="0%" stopColor="#FCA5A5" />
        <stop offset="32%" stopColor="#EF4444" />
        <stop offset="75%" stopColor="#DC2626" />
        <stop offset="100%" stopColor="#7F1D1D" />
      </radialGradient>
      <radialGradient id={g('cream')} cx="32%" cy="24%" r="76%">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="65%" stopColor="#F1F5F9" />
        <stop offset="100%" stopColor="#CBD5E1" />
      </radialGradient>
      <radialGradient id={g('fox')} cx="34%" cy="28%" r="74%">
        <stop offset="0%" stopColor="#FDBA74" />
        <stop offset="45%" stopColor="#F47C34" />
        <stop offset="100%" stopColor="#9A3412" />
      </radialGradient>
      <radialGradient id={g('owl')} cx="34%" cy="26%" r="75%">
        <stop offset="0%" stopColor="#C08F65" />
        <stop offset="58%" stopColor="#8E6645" />
        <stop offset="100%" stopColor="#4E341F" />
      </radialGradient>
      <radialGradient id={g('sky')} cx="30%" cy="24%" r="76%">
        <stop offset="0%" stopColor="#BAE6FD" />
        <stop offset="48%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#0369A1" />
      </radialGradient>
      <radialGradient id={g('slate')} cx="32%" cy="24%" r="76%">
        <stop offset="0%" stopColor="#64748B" />
        <stop offset="45%" stopColor="#27313F" />
        <stop offset="100%" stopColor="#0F172A" />
      </radialGradient>
      <radialGradient id={g('emerald')} cx="32%" cy="24%" r="76%">
        <stop offset="0%" stopColor="#A7F3D0" />
        <stop offset="50%" stopColor="#10B981" />
        <stop offset="100%" stopColor="#065F46" />
      </radialGradient>
      <radialGradient id={g('rose')} cx="32%" cy="24%" r="76%">
        <stop offset="0%" stopColor="#FECDD3" />
        <stop offset="45%" stopColor="#FB7185" />
        <stop offset="100%" stopColor="#9F1239" />
      </radialGradient>
      <radialGradient id={g('amber')} cx="32%" cy="26%" r="75%">
        <stop offset="0%" stopColor="#FEF08A" />
        <stop offset="48%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#92400E" />
      </radialGradient>
      <radialGradient id={g('wolf')} cx="32%" cy="26%" r="76%">
        <stop offset="0%" stopColor="#CBD5E1" />
        <stop offset="52%" stopColor="#788699" />
        <stop offset="100%" stopColor="#334155" />
      </radialGradient>
      <radialGradient id={g('violet')} cx="32%" cy="24%" r="76%">
        <stop offset="0%" stopColor="#E9D5FF" />
        <stop offset="48%" stopColor="#A855F7" />
        <stop offset="100%" stopColor="#581C87" />
      </radialGradient>
    </defs>
  );

  const outline = 'rgba(18, 14, 12, 0.34)';

  switch (emoji) {
    case '👩🏽': // Girl
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M15 32c0-11 7.5-19 17-19s17 8 17 19v13c0 3.5-3 5.5-6.5 5.5h-21C18 50.5 15 48.5 15 45V32Z" fill={url('hair')} stroke={outline} strokeWidth="1.3" />
          <path d="M21 18c4-3.5 13-4 19 0" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M19 54c1.2-6.5 6.2-10 13-10s11.8 3.5 13 10H19Z" fill={url('rose')} stroke={outline} strokeWidth="1.2" />
          <ellipse cx="32" cy="43.5" rx="4.2" ry="2.4" fill="#8E542E" />
          <circle cx="32" cy="31" r="12.4" fill={url('skinA')} stroke={outline} strokeWidth="1.2" />
          <path d="M20 28.5c1.2-7 6-11 12-11s10.8 4 12 11c-3.2-3.8-7.2-5.6-12-5.6s-8.8 1.8-12 5.6Z" fill={url('hair')} />
          <rect x="37.5" y="18.5" width="6.5" height="3.2" rx="1.6" transform="rotate(24 37.5 18.5)" fill={url('gold')} stroke={outline} strokeWidth="0.8" />
          <circle cx="27.2" cy="31.5" r="2.2" fill="#1C1411" />
          <circle cx="36.8" cy="31.5" r="2.2" fill="#1C1411" />
          <circle cx="27.9" cy="30.7" r="0.85" fill="#FFFFFF" />
          <circle cx="37.5" cy="30.7" r="0.85" fill="#FFFFFF" />
          <circle cx="23.8" cy="35" r="2.1" fill="#FB7185" fillOpacity="0.45" />
          <circle cx="40.2" cy="35" r="2.1" fill="#FB7185" fillOpacity="0.45" />
          <path d="M28.8 37.2c1.6 1.9 4.8 1.9 6.4 0" stroke="#4A2518" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '👩🏾': // Braids
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="16.5" cy="21" r="7.8" fill={url('hair')} stroke={outline} strokeWidth="1.2" />
          <circle cx="47.5" cy="21" r="7.8" fill={url('hair')} stroke={outline} strokeWidth="1.2" />
          <path d="M13 18c2-2 5-2 7 0M44 18c2-2 5-2 7 0" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M19 54c1.2-6.5 6.2-10 13-10s11.8 3.5 13 10H19Z" fill={url('violet')} stroke={outline} strokeWidth="1.2" />
          <ellipse cx="32" cy="43.5" rx="4.2" ry="2.4" fill="#63391E" />
          <circle cx="32" cy="32" r="12.6" fill={url('skinB')} stroke={outline} strokeWidth="1.2" />
          <path d="M20 29c1.2-7 6-11 12-11s10.8 4 12 11c-4-3-8-4-12-4s-8 1-12 4Z" fill={url('hair')} />
          <circle cx="19" cy="34.5" r="2.5" stroke={url('gold')} strokeWidth="1.8" />
          <circle cx="45" cy="34.5" r="2.5" stroke={url('gold')} strokeWidth="1.8" />
          <circle cx="27.2" cy="32" r="2.2" fill="#17100D" />
          <circle cx="36.8" cy="32" r="2.2" fill="#17100D" />
          <circle cx="27.9" cy="31.2" r="0.85" fill="#FFFFFF" />
          <circle cx="37.5" cy="31.2" r="0.85" fill="#FFFFFF" />
          <path d="M28.5 37.8c2 2 5 2 7 0" stroke="#3B1D12" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '👩🏽‍🎓': // Campus Girl
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M17.5 33c0-9.5 6.5-16.5 14.5-16.5S46.5 23.5 46.5 33v13h-29V33Z" fill={url('hair')} stroke={outline} strokeWidth="1.2" />
          <path d="M19.5 54c1.2-6 6-9.5 12.5-9.5s11.3 3.5 12.5 9.5h-25Z" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
          <circle cx="32" cy="33.5" r="11.6" fill={url('skinA')} stroke={outline} strokeWidth="1.2" />
          <path d="m13 20 19-7.5L51 20l-19 7.5L13 20Z" fill={url('slate')} stroke={outline} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M20 19.5 32 15l12 4.5" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M47 21v9.5" stroke={url('gold')} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="47" cy="31" r="2.1" fill={url('gold')} />
          <circle cx="27.2" cy="33.2" r="4" stroke="#0F172A" strokeWidth="1.7" fill="#FFFFFF" fillOpacity="0.24" />
          <circle cx="36.8" cy="33.2" r="4" stroke="#0F172A" strokeWidth="1.7" fill="#FFFFFF" fillOpacity="0.24" />
          <path d="M31.2 33.2h1.6" stroke="#0F172A" strokeWidth="1.7" />
          <circle cx="27.2" cy="33.2" r="1.6" fill="#1F1612" />
          <circle cx="36.8" cy="33.2" r="1.6" fill="#1F1612" />
          <circle cx="27.8" cy="32.5" r="0.6" fill="#FFFFFF" />
          <circle cx="37.4" cy="32.5" r="0.6" fill="#FFFFFF" />
          <path d="M29.4 39.2c1.6 1.6 3.6 1.6 5.2 0" stroke="#4A2518" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case '👨🏽': // Boy
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M18.5 54c1.2-6.8 6.2-10 13.5-10s12.3 3.2 13.5 10h-27Z" fill={url('emerald')} stroke={outline} strokeWidth="1.2" />
          <path d="M25.5 44.5 32 50l6.5-5.5" stroke="#ECFDF5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <ellipse cx="32" cy="43.5" rx="4.2" ry="2.4" fill="#8E542E" />
          <circle cx="32" cy="31.5" r="12.6" fill={url('skinA')} stroke={outline} strokeWidth="1.2" />
          <path d="M19.4 28c0-8 5.5-14 12.6-14s12.6 5.5 12.6 13c-2-3-5-5-12.6-5s-10 2-12.6 6Z" fill={url('hair')} />
          <circle cx="26.5" cy="18.8" r="3.8" fill={url('hair')} />
          <circle cx="32.5" cy="17.2" r="4.3" fill={url('hair')} />
          <circle cx="38.2" cy="19.2" r="3.5" fill={url('hair')} />
          <path d="M27 16.5c2-1 6-1 8.5.4" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="27.2" cy="31.6" r="2.1" fill="#1A120E" />
          <circle cx="36.8" cy="31.6" r="2.1" fill="#1A120E" />
          <circle cx="27.9" cy="30.8" r="0.8" fill="#FFFFFF" />
          <circle cx="37.5" cy="30.8" r="0.8" fill="#FFFFFF" />
          <path d="M28.4 37.6c2.2 1.8 5 1.8 7.2 0" stroke="#4A2518" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '👨🏾': // Cool Guy
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M18.5 54c1.2-6.8 6.2-10 13.5-10s12.3 3.2 13.5 10h-27Z" fill={url('amber')} stroke={outline} strokeWidth="1.2" />
          <ellipse cx="32" cy="43.5" rx="4.2" ry="2.4" fill="#63391E" />
          <circle cx="32" cy="31.5" r="12.6" fill={url('skinB')} stroke={outline} strokeWidth="1.2" />
          <path d="M19.8 27c0-7.5 5.2-12.6 12.2-12.6S44.2 19.5 44.2 27c-3-3-7-4.5-12.2-4.5S22.8 24 19.8 27Z" fill={url('hair')} />
          <rect x="20.6" y="27.2" width="10" height="6.4" rx="2.6" fill={url('slate')} stroke="#0F172A" strokeWidth="1" />
          <rect x="33.4" y="27.2" width="10" height="6.4" rx="2.6" fill={url('slate')} stroke="#0F172A" strokeWidth="1" />
          <path d="M30.6 30h2.8" stroke="#0F172A" strokeWidth="1.8" />
          <path d="M22.5 29.2l3.4 2.4M35.3 29.2l3.4 2.4" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M28.8 38.6c2.2 1.4 5 1.1 6.8-.7" stroke="#3B1D12" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );

    case '👨🏽‍🎓': // Campus Boy
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M18.5 54c1.2-6 6-9.5 13.5-9.5S44.3 48 45.5 54h-27Z" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
          <circle cx="32" cy="33.5" r="12" fill={url('skinA')} stroke={outline} strokeWidth="1.2" />
          <path d="m13 20 19-7.5L51 20l-19 7.5L13 20Z" fill={url('slate')} stroke={outline} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M20 19.5 32 15l12 4.5" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M47 21v9.5" stroke={url('gold')} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="47" cy="31" r="2.1" fill={url('gold')} />
          <rect x="22.8" y="29.5" width="7.8" height="5.8" rx="2" stroke="#0F172A" strokeWidth="1.7" fill="#FFFFFF" fillOpacity="0.24" />
          <rect x="33.4" y="29.5" width="7.8" height="5.8" rx="2" stroke="#0F172A" strokeWidth="1.7" fill="#FFFFFF" fillOpacity="0.24" />
          <path d="M30.6 32.2h2.8" stroke="#0F172A" strokeWidth="1.7" />
          <circle cx="26.7" cy="32.4" r="1.5" fill="#1A120E" />
          <circle cx="37.3" cy="32.4" r="1.5" fill="#1A120E" />
          <path d="M29 39.2c2 1.6 4 1.6 6 0" stroke="#4A2518" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case '😈': // Devil
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M18.5 22c-5-4-7.5-9.5-5-14.5 4.2 2 7.5 5.2 9.5 9.5l-4.5 5Z" fill="#7F1D1D" stroke={outline} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M45.5 22c5-4 7.5-9.5 5-14.5-4.2 2-7.5 5.2-9.5 9.5l4.5 5Z" fill="#7F1D1D" stroke={outline} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M13.5 31c2.2-2.2 5.2-1 6.2 1.2l-3 5-3.2-6.2Z" fill={url('devil')} stroke={outline} strokeWidth="1.1" />
          <path d="M50.5 31c-2.2-2.2-5.2-1-6.2 1.2l3 5 3.2-6.2Z" fill={url('devil')} stroke={outline} strokeWidth="1.1" />
          <circle cx="32" cy="34.5" r="16.8" fill={url('devil')} stroke={outline} strokeWidth="1.3" />
          <path d="M23 22c4-2.5 11-2.5 15 0" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="2" strokeLinecap="round" />
          <path d="M21.5 28.5 29 31.8M42.5 28.5 35 31.8" stroke="#450A0A" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="25.8" cy="33.5" r="3" fill="#FEF08A" stroke="#450A0A" strokeWidth="1" />
          <circle cx="38.2" cy="33.5" r="3" fill="#FEF08A" stroke="#450A0A" strokeWidth="1" />
          <circle cx="26" cy="33.5" r="1.3" fill="#450A0A" />
          <circle cx="38" cy="33.5" r="1.3" fill="#450A0A" />
          <path d="M24 41c3.2 4.2 12.8 4.2 16 0" stroke="#450A0A" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M26.8 42.6 28.5 45.4 30.2 43M33.8 43l1.7 2.4 1.7-2.8" fill="#FFFFFF" />
        </svg>
      );

    case '😇': // Angel
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <ellipse cx="32" cy="14" rx="13.5" ry="4" stroke={url('gold')} strokeWidth="3.6" />
          <path d="M11.5 37c-3-4.2-2-9.5 3.2-10.5 2.2 4 3 8 2 12.2-2.2 0-4.2-.8-5.2-1.7Z" fill={url('cream')} stroke={outline} strokeWidth="1.1" />
          <path d="M52.5 37c3-4.2 2-9.5-3.2-10.5-2.2 4-3 8-2 12.2 2.2 0 4.2-.8 5.2-1.7Z" fill={url('cream')} stroke={outline} strokeWidth="1.1" />
          <circle cx="32" cy="36.5" r="15.8" fill={url('amber')} stroke={outline} strokeWidth="1.2" />
          <path d="M23 25.5c4-2.5 11-2.5 15 0" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M23.5 34.5c1-1.7 3-1.7 4 0M36.5 34.5c1-1.7 3-1.7 4 0" stroke="#78350F" strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="22.5" cy="39" r="2.4" fill="#FB7185" fillOpacity="0.6" />
          <circle cx="41.5" cy="39" r="2.4" fill="#FB7185" fillOpacity="0.6" />
          <path d="M27.5 42c2.2 2.2 6.8 2.2 9 0" stroke="#78350F" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );

    case '🥷': // Stealth
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="32" cy="34" r="17.2" fill={url('slate')} stroke={outline} strokeWidth="1.3" />
          <path d="M16.5 23.5h31l2 3.2-35-1 2-2.2Z" fill={url('devil')} stroke={outline} strokeWidth="1" />
          <rect x="19.5" y="28" width="25" height="9.2" rx="4.6" fill={url('skinA')} stroke="#0F172A" strokeWidth="1.1" />
          <circle cx="26.8" cy="32.6" r="2.1" fill="#0F172A" />
          <circle cx="37.2" cy="32.6" r="2.1" fill="#0F172A" />
          <circle cx="27.5" cy="31.9" r="0.8" fill="#FFFFFF" />
          <circle cx="37.9" cy="31.9" r="0.8" fill="#FFFFFF" />
          <path d="M24 20c4-2 10-2 14 0" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '👻': // Ghost
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M16.5 31c0-9.2 6.9-17.2 15.5-17.2S47.5 21.8 47.5 31v18.5l-5.2-3.2-5.1 3.2-5.2-3.2-5.2 3.2-5.1-3.2-5.2 3.2V31Z" fill={url('cream')} stroke={outline} strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M23 20c3-2 7-2.5 11-1.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="26.5" cy="30.5" r="2.8" fill="#1E293B" />
          <circle cx="37.5" cy="30.5" r="2.8" fill="#1E293B" />
          <circle cx="27.3" cy="29.6" r="0.9" fill="#FFFFFF" />
          <circle cx="38.3" cy="29.6" r="0.9" fill="#FFFFFF" />
          <circle cx="22.3" cy="35.5" r="2.3" fill="#FB7185" fillOpacity="0.65" />
          <circle cx="41.7" cy="35.5" r="2.3" fill="#FB7185" fillOpacity="0.65" />
          <ellipse cx="32" cy="37" rx="2.3" ry="2.9" fill="#1E293B" />
        </svg>
      );

    case '✝️': // Meskel Cross
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path
            d="M32 9.5 36.2 15l-2 8.2h10.3l6.2-3.2-2.1 7.2 6.2 4.8-6.2 4.8 2.1 7.2-6.2-3.2H34.2l2 8.2-4.2 5.5-4.2-5.5 2-8.2H19.5l-6.2 3.2 2.1-7.2L9.2 32l6.2-4.8-2.1-7.2 6.2 3.2h10.3l-2-8.2 4.2-5.5Z"
            fill={url('gold')}
            stroke="#78350F"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="32" r="5.5" fill="#92400E" stroke="#FEF08A" strokeWidth="1.6" />
          <circle cx="32" cy="32" r="2.2" fill="#FEF08A" />
          <circle cx="32" cy="17" r="1.7" fill="#92400E" />
          <circle cx="32" cy="47" r="1.7" fill="#92400E" />
          <circle cx="17" cy="32" r="1.7" fill="#92400E" />
          <circle cx="47" cy="32" r="1.7" fill="#92400E" />
        </svg>
      );

    case '⛪': // Church
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 8.5v7.5M28.5 11.8h7" stroke={url('gold')} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M17.5 29.5c0-7.8 6.5-13.5 14.5-13.5s14.5 5.7 14.5 13.5h-29Z" fill={url('amber')} stroke={outline} strokeWidth="1.2" />
          <path d="M14 29.5h36l-3 4.2H17l-3-4.2Z" fill={url('gold')} stroke={outline} strokeWidth="1.1" strokeLinejoin="round" />
          <rect x="17.5" y="33.7" width="29" height="19" rx="2.5" fill={url('cream')} stroke={outline} strokeWidth="1.2" />
          <path d="M27 52.7V40.5a5 5 0 0 1 10 0v12.2H27Z" fill="#78350F" stroke={outline} strokeWidth="1" />
          <circle cx="22.5" cy="40.5" r="2.1" fill="#B45309" />
          <circle cx="41.5" cy="40.5" r="2.1" fill="#B45309" />
        </svg>
      );

    case '🫖': // Jebena
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M29.5 10.5c-2 2.5 1.5 4 0 6.5M35 11.5c-1.5 2 1 3.5 0 5.5" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeOpacity="0.9" />
          <path d="M22.5 30c-4.2-4-8.2-2-9.2 2s3 8 7.2 8" stroke={url('slate')} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M42.5 36.5 51 27" stroke={url('slate')} strokeWidth="3.6" strokeLinecap="round" />
          <rect x="29" y="18" width="6" height="13" rx="2" fill={url('slate')} stroke={outline} strokeWidth="1.1" />
          <ellipse cx="32" cy="18.5" rx="4.2" ry="1.9" fill="#64748B" stroke={outline} strokeWidth="0.9" />
          <circle cx="32" cy="40.5" r="12.8" fill={url('slate')} stroke={outline} strokeWidth="1.2" />
          <path d="M24 37.5c2.5-3.2 5.5-4.5 8-4.5" stroke="#FFFFFF" strokeOpacity="0.34" strokeWidth="2.2" strokeLinecap="round" />
          <ellipse cx="32" cy="52.6" rx="9" ry="2.2" fill="#475569" stroke={outline} strokeWidth="1" />
        </svg>
      );

    case '🥁': // Kebero
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M17.5 18h29l-3.2 28.5H20.7L17.5 18Z" fill={url('amber')} stroke={outline} strokeWidth="1.3" strokeLinejoin="round" />
          <ellipse cx="32" cy="18" rx="14.5" ry="4.6" fill={url('cream')} stroke="#78350F" strokeWidth="1.6" />
          <ellipse cx="32" cy="46.5" rx="11.3" ry="3.6" fill="#FDE68A" stroke="#78350F" strokeWidth="1.5" />
          <path d="M20 21.5 42 43.5M44 21.5 22 43.5M27 22l10 21.5M37 22 27 43.5" stroke="#FEF08A" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case '📜': // Brana
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <rect x="16.5" y="14" width="29" height="36" rx="4.5" fill={url('cream')} stroke="#B45309" strokeWidth="1.3" />
          <circle cx="45.5" cy="17" r="4.2" fill={url('gold')} stroke="#B45309" strokeWidth="1.4" />
          <circle cx="18.5" cy="47" r="4.2" fill={url('gold')} stroke="#B45309" strokeWidth="1.4" />
          <path d="M22.5 23h16.5M22.5 29h14.5M22.5 35h16.5M22.5 41h10" stroke="#92400E" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="38.5" cy="41" r="3.5" fill={url('devil')} stroke="#7F1D1D" strokeWidth="1" />
        </svg>
      );

    case '👑': // Crown
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M11.5 43 16 20.5 26 31l6-15 6 15 10-10.5L52.5 43h-41Z" fill={url('gold')} stroke="#78350F" strokeWidth="1.4" strokeLinejoin="round" />
          <rect x="11.5" y="43" width="41" height="6.5" rx="3.2" fill={url('amber')} stroke="#78350F" strokeWidth="1.3" />
          <circle cx="32" cy="34" r="2.8" fill={url('devil')} stroke="#FFFFFF" strokeWidth="0.8" />
          <circle cx="21.5" cy="36" r="2.2" fill={url('emerald')} stroke="#FFFFFF" strokeWidth="0.7" />
          <circle cx="42.5" cy="36" r="2.2" fill={url('sky')} stroke="#FFFFFF" strokeWidth="0.7" />
        </svg>
      );

    case '🦊': // Fox
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M12.5 13.5 25 22l-8 12-6.2-16.5a2 2 0 0 1 1.7-4Z" fill={url('fox')} stroke={outline} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M51.5 13.5 39 22l8 12 6.2-16.5a2 2 0 0 0-1.7-4Z" fill={url('fox')} stroke={outline} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M15 17l7 5-5 7-2-12Z" fill="#2A1C19" />
          <path d="M49 17l-7 5 5 7 2-12Z" fill="#2A1C19" />
          <path d="M14 31c0-9 8-14 18-14s18 5 18 14c0 10-8 21-18 23-10-2-18-12-18-23Z" fill={url('fox')} stroke={outline} strokeWidth="1.3" />
          <path d="M14.3 33c4 2 9 6 12 12 2 4 4 8 5.7 8.8-9.5-2-17.2-11.5-17.7-20.8Z" fill={url('cream')} />
          <path d="M49.7 33c-4 2-9 6-12 12-2 4-4 8-5.7 8.8 9.5-2 17.2-11.5 17.7-20.8Z" fill={url('cream')} />
          <path d="M23 21.5c5-2 13-2 18 0" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="2" strokeLinecap="round" />
          <circle cx="24" cy="33" r="2.8" fill="#1F1815" />
          <circle cx="40" cy="33" r="2.8" fill="#1F1815" />
          <circle cx="25" cy="32" r="0.95" fill="#FFFFFF" />
          <circle cx="41" cy="32" r="0.95" fill="#FFFFFF" />
          <ellipse cx="32" cy="43" rx="3.9" ry="2.7" fill="#1F1815" />
          <path d="M29 47c1.5 1.5 4.5 1.5 6 0" stroke="#1F1815" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '🦉': // Owl
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M15.5 13.5c3.2 1 7.2 3 9.2 6l-9.2 3v-9Z" fill={url('owl')} stroke={outline} strokeWidth="1.1" />
          <path d="M48.5 13.5c-3.2 1-7.2 3-9.2 6l9.2 3v-9Z" fill={url('owl')} stroke={outline} strokeWidth="1.1" />
          <rect x="14" y="16" width="36" height="36" rx="18" fill={url('owl')} stroke={outline} strokeWidth="1.3" />
          <path d="M21 38c0-6 5-9 11-9s11 3 11 9v10c0 2-5 4-11 4s-11-2-11-4V38Z" fill={url('cream')} />
          <circle cx="24" cy="29" r="8.2" fill="#FFFDF8" stroke="#593C24" strokeWidth="1.6" />
          <circle cx="40" cy="29" r="8.2" fill="#FFFDF8" stroke="#593C24" strokeWidth="1.6" />
          <circle cx="24.5" cy="29" r="4.2" fill={url('gold')} />
          <circle cx="39.5" cy="29" r="4.2" fill={url('gold')} />
          <circle cx="24.5" cy="29" r="2.2" fill="#1B1612" />
          <circle cx="39.5" cy="29" r="2.2" fill="#1B1612" />
          <circle cx="25.5" cy="27.8" r="1" fill="#FFFFFF" />
          <circle cx="40.5" cy="27.8" r="1" fill="#FFFFFF" />
          <path d="M32 32l4 5-4 4-4-4 4-5Z" fill={url('amber')} stroke="#78350F" strokeWidth="0.9" />
          <path d="M26 42c2 1 4 1 6 0M34 45c1.5 1 3 1 4.5 0M25.5 45c1.5 1 3 1 4.5 0" stroke="#A67E58" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case '🐺': // Wolf
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M13.5 12 26 22 16 33l-4.2-18a2 2 0 0 1 1.7-3Z" fill={url('wolf')} stroke={outline} strokeWidth="1.2" />
          <path d="M50.5 12 38 22l10 11 4.2-18a2 2 0 0 0-1.7-3Z" fill={url('wolf')} stroke={outline} strokeWidth="1.2" />
          <path d="M16 16l6 6-4 7-2-13Z" fill="#CBD5E1" />
          <path d="M48 16l-6 6 4 7 2-13Z" fill="#CBD5E1" />
          <path d="M14 31c0-9 8-14 18-14s18 5 18 14c0 11-8 21-18 23-10-2-18-12-18-23Z" fill={url('wolf')} stroke={outline} strokeWidth="1.3" />
          <path d="M15 34c5 0 9 4 11 10 2 5 4 9 6 9.8-9-2-16-10-17-19.8Z" fill={url('cream')} />
          <path d="M49 34c-5 0-9 4-11 10-2 5-4 9-6 9.8 9-2 16-10 17-19.8Z" fill={url('cream')} />
          <path d="M22 29l5 2M42 29l-5 2" stroke="#1E293B" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="24" cy="33" r="2.6" fill={url('gold')} />
          <circle cx="40" cy="33" r="2.6" fill={url('gold')} />
          <circle cx="24" cy="33" r="1.2" fill="#171B21" />
          <circle cx="40" cy="33" r="1.2" fill="#171B21" />
          <ellipse cx="32" cy="43" rx="3.9" ry="2.6" fill="#1D222B" />
        </svg>
      );

    case '🦁': // Lion
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 9l5 4 6-1 2 6 6 2-1 6 4 5-4 5 1 6-6 2-2 6-6-1-5 4-5-4-6 1-2-6-6-2 1-6-4-5 4-5-1-6 6-2 2-6 6 1 5-4Z" fill="#9A3412" stroke={outline} strokeWidth="1.2" />
          <circle cx="20" cy="21" r="4.5" fill={url('amber')} />
          <circle cx="44" cy="21" r="4.5" fill={url('amber')} />
          <circle cx="32" cy="34" r="14.6" fill={url('amber')} stroke="#78350F" strokeWidth="1.1" />
          <ellipse cx="32" cy="40" rx="8.6" ry="6.5" fill={url('cream')} />
          <circle cx="26.5" cy="31.5" r="2.3" fill="#231912" />
          <circle cx="37.5" cy="31.5" r="2.3" fill="#231912" />
          <circle cx="27.3" cy="30.6" r="0.85" fill="#FFFFFF" />
          <circle cx="38.3" cy="30.6" r="0.85" fill="#FFFFFF" />
          <path d="M29 37h6l-3 3.5L29 37Z" fill="#4A2B16" />
          <path d="M32 40.5v2.5c-1.5 1-3 1-4 0M32 43c1.5 1 3 1 4 0" stroke="#4A2B16" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case '🐯': // Tiger
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="17" cy="20" r="6" fill={url('fox')} stroke={outline} strokeWidth="1.1" />
          <circle cx="47" cy="20" r="6" fill={url('fox')} stroke={outline} strokeWidth="1.1" />
          <circle cx="17" cy="20" r="3" fill="#261B14" />
          <circle cx="47" cy="20" r="3" fill="#261B14" />
          <rect x="13" y="18" width="38" height="33" rx="17" fill={url('amber')} stroke={outline} strokeWidth="1.3" />
          <path d="M32 18v7M26 20l2 5M38 20l-2 5M14 31l6 1M14 36l5 1M50 31l-6 1M50 36l-5 1" stroke="#261B14" strokeWidth="2.4" strokeLinecap="round" />
          <ellipse cx="32" cy="42" rx="10" ry="7" fill={url('cream')} />
          <circle cx="25" cy="32" r="2.5" fill="#1F1610" />
          <circle cx="39" cy="32" r="2.5" fill="#1F1610" />
          <circle cx="25.8" cy="31.1" r="0.9" fill="#FFFFFF" />
          <circle cx="39.8" cy="31.1" r="0.9" fill="#FFFFFF" />
          <path d="M29 38h6l-3 3.4L29 38Z" fill={url('rose')} />
        </svg>
      );

    case '🐼': // Panda
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="18" cy="18" r="7" fill={url('slate')} stroke={outline} strokeWidth="1.1" />
          <circle cx="46" cy="18" r="7" fill={url('slate')} stroke={outline} strokeWidth="1.1" />
          <ellipse cx="32" cy="35" rx="20" ry="18" fill={url('cream')} stroke={outline} strokeWidth="1.3" />
          <ellipse cx="23.5" cy="33" rx="5.5" ry="6.8" transform="rotate(-18 23.5 33)" fill={url('slate')} />
          <ellipse cx="40.5" cy="33" rx="5.5" ry="6.8" transform="rotate(18 40.5 33)" fill={url('slate')} />
          <circle cx="24" cy="32.5" r="2.1" fill="#FFFFFF" />
          <circle cx="40" cy="32.5" r="2.1" fill="#FFFFFF" />
          <circle cx="24" cy="32.5" r="1.1" fill="#14161A" />
          <circle cx="40" cy="32.5" r="1.1" fill="#14161A" />
          <ellipse cx="32" cy="40.5" rx="3.4" ry="2.2" fill="#22252A" />
          <circle cx="19" cy="41" r="2.8" fill="#FB7185" fillOpacity="0.55" />
          <circle cx="45" cy="41" r="2.8" fill="#FB7185" fillOpacity="0.55" />
          <path d="M29 44.5c1.5 1.5 4.5 1.5 6 0" stroke="#22252A" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case '🐨': // Koala
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="15" cy="27" r="9.5" fill={url('wolf')} stroke={outline} strokeWidth="1.2" />
          <circle cx="49" cy="27" r="9.5" fill={url('wolf')} stroke={outline} strokeWidth="1.2" />
          <circle cx="15" cy="27" r="5" fill={url('cream')} />
          <circle cx="49" cy="27" r="5" fill={url('cream')} />
          <ellipse cx="32" cy="35" rx="17" ry="16" fill={url('wolf')} stroke={outline} strokeWidth="1.3" />
          <ellipse cx="32" cy="38" rx="4.5" ry="7.2" fill={url('slate')} />
          <circle cx="23" cy="32" r="2.3" fill="#1E2228" />
          <circle cx="41" cy="32" r="2.3" fill="#1E2228" />
          <circle cx="23.7" cy="31.2" r="0.8" fill="#FFFFFF" />
          <circle cx="41.7" cy="31.2" r="0.8" fill="#FFFFFF" />
          <circle cx="20" cy="38.5" r="2.5" fill="#FB7185" fillOpacity="0.5" />
          <circle cx="44" cy="38.5" r="2.5" fill="#FB7185" fillOpacity="0.5" />
        </svg>
      );

    case '🦋': // Butterfly
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M31 31C23 14 9 14 11 26c1.5 8 11 9 20 7Z" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
          <path d="M33 31c8-17 22-17 20-5-1.5 8-11 9-20 7Z" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
          <path d="M31 35c-9 0-17 4-14 12 2.5 6 11 2 14-8Z" fill={url('violet')} stroke={outline} strokeWidth="1.2" />
          <path d="M33 35c9 0 17 4 14 12-2.5 6-11 2-14-8Z" fill={url('violet')} stroke={outline} strokeWidth="1.2" />
          <circle cx="19" cy="24" r="3.2" fill="#FFFFFF" fillOpacity="0.82" />
          <circle cx="45" cy="24" r="3.2" fill="#FFFFFF" fillOpacity="0.82" />
          <rect x="30" y="21" width="4" height="26" rx="2" fill={url('slate')} />
          <path d="M31 21c-2-4-5-6-7-6M33 21c2-4 5-6 7-6" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '🐧': // Penguin
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <ellipse cx="32" cy="34" rx="18" ry="20" fill={url('slate')} stroke={outline} strokeWidth="1.3" />
          <path d="M20 32c0-7 5-11 12-11s12 4 12 11c0 10-4 18-12 18s-12-8-12-18Z" fill={url('cream')} />
          <circle cx="25.5" cy="28" r="2.4" fill="#181D24" />
          <circle cx="38.5" cy="28" r="2.4" fill="#181D24" />
          <circle cx="26.2" cy="27.2" r="0.9" fill="#FFFFFF" />
          <circle cx="39.2" cy="27.2" r="0.9" fill="#FFFFFF" />
          <path d="M27.5 32.5h9l-4.5 5-4.5-5Z" fill={url('amber')} stroke="#78350F" strokeWidth="0.9" />
          <circle cx="22" cy="34" r="2.5" fill="#FB7185" fillOpacity="0.55" />
          <circle cx="42" cy="34" r="2.5" fill="#FB7185" fillOpacity="0.55" />
          <ellipse cx="24" cy="52" rx="4.5" ry="2.2" fill={url('amber')} />
          <ellipse cx="40" cy="52" rx="4.5" ry="2.2" fill={url('amber')} />
        </svg>
      );

    case '🐙': // Octopus
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M21 41c-4 2-7 6-5 10 2 3 6 0 7-4M28 42c-1 5-2 9 1 11 2 1 3-3 3-8M36 42c0 5 1 9 3 8 3-2 2-6 1-11M43 41c1 4 5 7 7 4 2-4-1-8-5-10" stroke="#BE123C" strokeWidth="4.4" strokeLinecap="round" />
          <path d="M17 31c0-9 6.7-16 15-16s15 7 15 16c0 5-2 9-5 11H22c-3-2-5-6-5-11Z" fill={url('rose')} stroke={outline} strokeWidth="1.3" />
          <circle cx="26.5" cy="30" r="2.6" fill="#23171B" />
          <circle cx="37.5" cy="30" r="2.6" fill="#23171B" />
          <circle cx="27.3" cy="29.1" r="0.9" fill="#FFFFFF" />
          <circle cx="38.3" cy="29.1" r="0.9" fill="#FFFFFF" />
          <path d="M29.5 35c1.5 1.5 3.5 1.5 5 0" stroke="#23171B" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '🦄': // Unicorn
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 9l4 13h-8l4-13Z" fill={url('gold')} stroke="#78350F" strokeWidth="1.1" />
          <path d="M18 19l6 4-4 6-2-10ZM46 19l-6 4 4 6 2-10Z" fill={url('rose')} stroke={outline} strokeWidth="1" />
          <ellipse cx="32" cy="36" rx="15" ry="15" fill={url('cream')} stroke={outline} strokeWidth="1.3" />
          <path d="M23 21c4-4 14-4 18 0-3 4-15 4-18 0Z" fill={url('violet')} />
          <ellipse cx="32" cy="43" rx="9" ry="6" fill="#FDE2EE" />
          <circle cx="26" cy="33" r="2.3" fill="#271E38" />
          <circle cx="38" cy="33" r="2.3" fill="#271E38" />
          <circle cx="26.7" cy="32.2" r="0.8" fill="#FFFFFF" />
          <circle cx="38.7" cy="32.2" r="0.8" fill="#FFFFFF" />
          <circle cx="29" cy="42.5" r="1.1" fill="#E879A9" />
          <circle cx="35" cy="42.5" r="1.1" fill="#E879A9" />
        </svg>
      );

    case '🐝': // Bee
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <ellipse cx="22" cy="23" rx="9" ry="6" transform="rotate(-24 22 23)" fill={url('sky')} fillOpacity="0.9" stroke={outline} strokeWidth="1" />
          <ellipse cx="42" cy="23" rx="9" ry="6" transform="rotate(24 42 23)" fill={url('sky')} fillOpacity="0.9" stroke={outline} strokeWidth="1" />
          <ellipse cx="32" cy="37" rx="14" ry="13" fill={url('gold')} stroke={outline} strokeWidth="1.3" />
          <path d="M19 35h26M19.5 41h25" stroke="#1E1B16" strokeWidth="3.6" strokeLinecap="round" />
          <circle cx="27" cy="31" r="2.2" fill="#1E1B16" />
          <circle cx="37" cy="31" r="2.2" fill="#1E1B16" />
          <path d="M28 24c-2-4-4-5-6-5M36 24c2-4 4-5 6-5" stroke="#1E1B16" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case '🦅': // Falcon
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M15 32c0-11 7.5-18 17-18s17 7 17 18c0 9-7 17-17 18-10-1-17-9-17-18Z" fill={url('owl')} stroke={outline} strokeWidth="1.3" />
          <path d="M21 25c0-6 5-10 11-10s11 4 11 10v13c0 5-5 10-11 10s-11-5-11-10V25Z" fill={url('cream')} />
          <path d="M20 26l8 3M44 26l-8 3" stroke="#3D2B20" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="25.5" cy="30" r="2.2" fill="#1B1612" />
          <circle cx="38.5" cy="30" r="2.2" fill="#1B1612" />
          <path d="M28 35c0-2 8-2 8 0l-4 9-4-9Z" fill={url('gold')} stroke="#78350F" strokeWidth="0.9" />
        </svg>
      );

    case '🦚': // Peacock
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="32" cy="31" r="20" fill={url('emerald')} stroke={outline} strokeWidth="1.2" />
          <circle cx="19" cy="22" r="4" fill={url('gold')} />
          <circle cx="45" cy="22" r="4" fill={url('gold')} />
          <circle cx="32" cy="15" r="4" fill={url('gold')} />
          <circle cx="19" cy="22" r="2" fill="#1D4ED8" />
          <circle cx="45" cy="22" r="2" fill="#1D4ED8" />
          <circle cx="32" cy="15" r="2" fill="#1D4ED8" />
          <ellipse cx="32" cy="40" rx="10" ry="12" fill={url('sky')} stroke={outline} strokeWidth="1.1" />
          <circle cx="28.5" cy="36" r="1.8" fill="#FFFFFF" />
          <circle cx="35.5" cy="36" r="1.8" fill="#FFFFFF" />
          <circle cx="28.5" cy="36" r="0.9" fill="#101828" />
          <circle cx="35.5" cy="36" r="0.9" fill="#101828" />
          <path d="M30 40h4l-2 3.5L30 40Z" fill={url('amber')} />
        </svg>
      );

    case '🐬': // Dolphin
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M16 40c2-13 12-22 25-21 7 .5 11 4 12 8-4 0-7 2-9 4 0 8-7 15-16 17l-5 4-1-6c-3-1-5-3-6-6Z" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
          <path d="M22 41c3-8 10-14 19-14 3 0 5 .5 6 1-2 6-8 13-17 15l-8-2Z" fill={url('cream')} />
          <circle cx="39" cy="28" r="2" fill="#142334" />
          <circle cx="39.6" cy="27.4" r="0.7" fill="#FFFFFF" />
        </svg>
      );

    case '🦌': // Stag
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M23 22c-3-5-6-8-9-11M20 18l-5 1M23 15l1-5M41 22c3-5 6-8 9-11M44 18l5 1M41 15l-1-5" stroke="#FDE68A" strokeWidth="2.5" strokeLinecap="round" />
          <ellipse cx="32" cy="37" rx="13" ry="14" fill={url('owl')} stroke={outline} strokeWidth="1.3" />
          <ellipse cx="32" cy="43" rx="7" ry="5.5" fill={url('cream')} />
          <circle cx="26.5" cy="34" r="2.2" fill="#1F1711" />
          <circle cx="37.5" cy="34" r="2.2" fill="#1F1711" />
          <ellipse cx="32" cy="41.5" rx="3" ry="2.1" fill="#2A1D16" />
        </svg>
      );

    case '🌙': // Moon
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M39 14c-9 1-16 9-16 18.5C23 43 31.5 51 42 51c3.5 0 6.7-1 9.5-2.7C47.5 51 42.5 53 37 53c-12 0-21-9-21-21s9-21 21-21c.7 0 1.4.1 2 .2Z" fill={url('gold')} stroke="#92400E" strokeWidth="1.2" />
          <circle cx="44" cy="21" r="2.6" fill="#FEF08A" />
          <circle cx="48" cy="30" r="1.6" fill="#FEF08A" />
        </svg>
      );

    case '⭐': // Star
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="m32 10.5 6.5 13 14.4 2.1-10.4 10.2 2.4 14.2L32 43.3 19.1 50l2.4-14.2L11.1 25.6l14.4-2.1L32 10.5Z" fill={url('gold')} stroke="#92400E" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="m32 17 3.8 7.8 8.5 1.2-6.1 6 1.4 8.5-7.6-4-7.6 4 1.4-8.5-6.1-6 8.5-1.2L32 17Z" fill="#FFFFFF" fillOpacity="0.32" />
        </svg>
      );

    case '💫': // Comet
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M13 47c11-3 21-9 29-18" stroke="#FDE047" strokeWidth="4.2" strokeLinecap="round" strokeOpacity="0.88" />
          <path d="M18 52c8-2 15-7 21-13" stroke="#93C5FD" strokeWidth="2.8" strokeLinecap="round" strokeOpacity="0.88" />
          <path d="m42 15 3.6 7.4 8.2 1.2-5.9 5.7 1.4 8.1-7.3-3.8-7.3 3.8 1.4-8.1-5.9-5.7 8.2-1.2L42 15Z" fill={url('gold')} stroke="#92400E" strokeWidth="1.1" />
        </svg>
      );

    case '🔥': // Ember
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M33 11c2 9-4 13-6 18-3-2-4-5-4-8-6 5-9 12-9 18 0 9 8 15 18 15s18-6 18-16c0-11-9-20-17-27Z" fill={url('fox')} stroke="#7C2D12" strokeWidth="1.2" />
          <path d="M32 25c2 6-2 9-3 13-2-1-3-3-3-5-3 3-5 7-5 11 0 5 5 9 11 9s11-4 11-10c0-7-5-13-11-18Z" fill={url('gold')} />
        </svg>
      );

    case '🌊': // Wave
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M12 42c0-13 10-24 24-24 7 0 12 4 12 9 0 4-4 7-8 5 2-4-2-7-6-6-7 1-11 7-10 13 6-4 16-3 24 4 2 2 4 4 4 7H12v-8Z" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
          <path d="M12 45c8-4 18-3 26 2 5 3 10 3 14 0v5H12v-7Z" fill={url('cream')} />
        </svg>
      );

    case '⚡': // Spark
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M36 10 17 35h13l-2 19 19-25H34l2-19Z" fill={url('gold')} stroke="#92400E" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );

    case '☀️': // Sun
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="32" cy="32" r="12.5" fill={url('gold')} stroke="#92400E" strokeWidth="1.1" />
          <path d="M32 10v6M32 48v6M10 32h6M48 32h6M16.4 16.4l4.2 4.2M43.4 43.4l4.2 4.2M47.6 16.4l-4.2 4.2M20.6 43.4l-4.2 4.2" stroke="#FEF08A" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );

    case '🪐': // Saturn
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="32" cy="32" r="13" fill={url('amber')} stroke="#78350F" strokeWidth="1.1" />
          <path d="M21 26c6 2 16 2 22 0" stroke="#FDE68A" strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.65" />
          <ellipse cx="32" cy="32" rx="23" ry="6.8" transform="rotate(-20 32 32)" stroke={url('gold')} strokeWidth="3.4" />
        </svg>
      );

    case '☄️': // Meteor
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M18 46 47 17" stroke="#FDBA74" strokeWidth="5.2" strokeLinecap="round" />
          <path d="M24 50 50 24" stroke="#F97316" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="21" cy="43" r="9.5" fill={url('fox')} stroke="#7C2D12" strokeWidth="1.2" />
          <circle cx="19" cy="41" r="2.2" fill="#FED7AA" />
          <circle cx="24" cy="46" r="1.4" fill="#FED7AA" />
        </svg>
      );

    case '🌈': // Prism
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M14 44a18 18 0 0 1 36 0" stroke="#F87171" strokeWidth="4.4" strokeLinecap="round" />
          <path d="M19 44a13 13 0 0 1 26 0" stroke="#FACC15" strokeWidth="4.4" strokeLinecap="round" />
          <path d="M24 44a8 8 0 0 1 16 0" stroke="#38BDF8" strokeWidth="4.4" strokeLinecap="round" />
        </svg>
      );

    case '☕': // Buna
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M24 14c-2 3 2 5 0 8M32 13c-2 3 2 5 0 8M40 14c-2 3 2 5 0 8" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeOpacity="0.88" />
          <path d="M17 26h24v12a12 12 0 0 1-24 0V26Z" fill={url('cream')} stroke={outline} strokeWidth="1.2" />
          <path d="M41 28h4a5 5 0 0 1 0 10h-4" stroke={url('cream')} strokeWidth="3.2" strokeLinecap="round" />
          <rect x="20" y="28" width="18" height="3.5" rx="1.75" fill="#6F4E37" />
          <path d="M14 50h32" stroke={url('gold')} strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case '🎧': // Beats
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M16 36v-4a16 16 0 0 1 32 0v4" stroke={url('cream')} strokeWidth="4.6" strokeLinecap="round" />
          <rect x="12" y="33" width="9.5" height="16.5" rx="4.75" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
          <rect x="42.5" y="33" width="9.5" height="16.5" rx="4.75" fill={url('sky')} stroke={outline} strokeWidth="1.2" />
        </svg>
      );

    case '📚': // Scholar
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <rect x="15" y="38" width="34" height="10" rx="3" fill={url('sky')} stroke={outline} strokeWidth="1.1" />
          <rect x="18" y="27" width="30" height="10" rx="3" fill={url('gold')} stroke={outline} strokeWidth="1.1" />
          <rect x="14" y="16" width="32" height="10" rx="3" fill={url('rose')} stroke={outline} strokeWidth="1.1" />
          <path d="M21 21h18M24 32h18M21 43h20" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.8" />
        </svg>
      );

    case '🎮': // Gamer
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M18 25h28c5 0 8 5 7 12l-1.5 8a4 4 0 0 1-7 1.5L40 41H24l-4.5 5.5a4 4 0 0 1-7-1.5L11 37c-1-7 2-12 7-12Z" fill={url('cream')} stroke={outline} strokeWidth="1.3" />
          <path d="M22 30v7M18.5 33.5h7" stroke="#334155" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="41" cy="31.5" r="2.1" fill="#EC4899" />
          <circle cx="45" cy="35.5" r="2.1" fill="#3B82F6" />
        </svg>
      );

    case '🎨': // Palette
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 14c-11 0-19 7.5-19 18 0 10 7.5 18 17 18 3.5 0 5-2 4.5-4.5-.5-2.5 1-4.5 4-4.5h3c5.5 0 9.5-3.5 9.5-9.5C51 21 42.5 14 32 14Z" fill={url('cream')} stroke={outline} strokeWidth="1.3" />
          <circle cx="22" cy="27" r="3" fill="#EF4444" />
          <circle cx="31" cy="22" r="3" fill="#FACC15" />
          <circle cx="41" cy="26" r="3" fill="#3B82F6" />
          <circle cx="23" cy="37" r="3" fill="#10B981" />
        </svg>
      );

    case '🎭': // Mask
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M13 20c0-3 3-5 6-5h13c3 0 6 2 6 5v11c0 8-5.5 14-12.5 14S13 39 13 31V20Z" fill={url('gold')} stroke={outline} strokeWidth="1.2" />
          <path d="M29 24c0-3 3-5 6-5h11c3 0 6 2 6 5v10c0 7.5-5 13-11.5 13S29 41.5 29 34V24Z" fill={url('cream')} stroke={outline} strokeWidth="1.2" />
          <circle cx="36" cy="30" r="2" fill="#1E293B" />
          <circle cx="45" cy="30" r="2" fill="#1E293B" />
          <path d="M36 37c2.5 2.5 6.5 2.5 9 0" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case '🎸': // Strings
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M38 14l9 9-15 15c2 4 0 10-5 13s-12 2-15-2-3-10 1-14c3-4 8-5 12-3l13-18Z" fill={url('fox')} stroke={outline} strokeWidth="1.3" />
          <circle cx="24" cy="40" r="4" fill="#431407" />
          <path d="M39 15l6 6" stroke="#FDE68A" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case '🧭': // Compass
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="32" cy="32" r="19" fill={url('cream')} stroke={url('gold')} strokeWidth="3.2" />
          <path d="m38 20-4 14-14 4 4-14 14-4Z" fill={url('devil')} />
          <path d="m34 34-14 4 4-14 10 10Z" fill={url('sky')} />
          <circle cx="32" cy="32" r="2.2" fill="#0F172A" />
        </svg>
      );

    case '🕯️': // Lantern
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 11c2.5 4 4 7 4 9.5a4 4 0 0 1-8 0C28 18 29.5 15 32 11Z" fill={url('gold')} />
          <rect x="24" y="27" width="16" height="24" rx="3" fill={url('cream')} stroke={outline} strokeWidth="1.2" />
          <path d="M24 31h16" stroke={url('gold')} strokeWidth="2.5" />
        </svg>
      );

    case '📷': // Lens
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M23 18h18l3 5h6a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V27a4 4 0 0 1 4-4h6l3-5Z" fill={url('slate')} stroke={outline} strokeWidth="1.3" />
          <circle cx="32" cy="36" r="9" fill={url('sky')} stroke="#E2E8F0" strokeWidth="2.6" />
          <circle cx="34.5" cy="33.5" r="2.3" fill="#FFFFFF" fillOpacity="0.85" />
        </svg>
      );

    case '🌿': // Cedar
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M18 48c6-14 16-24 29-31" stroke="#ECFDF5" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M24 38c-8-1-10-8-7-14 6 0 12 5 7 14ZM34 29c-8-1-10-7-7-13 6 0 12 4 7 13ZM29 41c4-7 11-9 17-5-1 6-8 10-17 5Z" fill={url('emerald')} stroke={outline} strokeWidth="1" />
        </svg>
      );

    case '🌹': // Rose
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 37v16" stroke="#86EFAC" strokeWidth="3" strokeLinecap="round" />
          <path d="M21 26c0-7 5-12 11-12s11 5 11 12c0 8-5 13-11 13s-11-5-11-13Z" fill={url('rose')} stroke={outline} strokeWidth="1.2" />
          <path d="M26 24c1-4 5-6 8-4 3 2 2 7-2 8-3 1-5-1-6-4Z" fill="#FFE4E6" fillOpacity="0.72" />
        </svg>
      );

    case '🌸': // Blossom
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          {[0, 72, 144, 216, 288].map((deg) => (
            <ellipse
              key={deg}
              cx="32"
              cy="19"
              rx="6.2"
              ry="9.5"
              transform={`rotate(${deg} 32 32)`}
              fill={url('rose')}
              stroke={outline}
              strokeWidth="0.9"
            />
          ))}
          <circle cx="32" cy="32" r="5.5" fill={url('gold')} />
        </svg>
      );

    case '🍀': // Clover
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 34v18" stroke="#BBF7D0" strokeWidth="3" strokeLinecap="round" />
          <circle cx="24" cy="24" r="7.5" fill={url('emerald')} stroke={outline} strokeWidth="1" />
          <circle cx="40" cy="24" r="7.5" fill={url('emerald')} stroke={outline} strokeWidth="1" />
          <circle cx="24" cy="38" r="7.5" fill={url('emerald')} stroke={outline} strokeWidth="1" />
          <circle cx="40" cy="38" r="7.5" fill={url('emerald')} stroke={outline} strokeWidth="1" />
        </svg>
      );

    case '🌻': // Sunflower
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
            <ellipse
              key={deg}
              cx="32"
              cy="16"
              rx="3.8"
              ry="7.5"
              transform={`rotate(${deg} 32 32)`}
              fill={url('gold')}
            />
          ))}
          <circle cx="32" cy="32" r="10.5" fill={url('owl')} stroke="#451A03" strokeWidth="1.2" />
        </svg>
      );

    case '💖': // Heart
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <path d="M32 50S13 38.5 13 25a10.5 10.5 0 0 1 19-6.2A10.5 10.5 0 0 1 51 25c0 13.5-19 25-19 25Z" fill={url('rose')} stroke="#881337" strokeWidth="1.3" />
          <path d="M20 22c1-3 4-5 7-4" stroke="#FFF1F2" strokeWidth="2.4" strokeLinecap="round" strokeOpacity="0.85" />
        </svg>
      );

    default:
      return (
        <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          {defs}
          <circle cx="32" cy="26" r="10" fill={url('cream')} stroke={outline} strokeWidth="1.2" />
          <path d="M16 50c2.5-8 9-12 16-12s13.5 4 16 12" fill={url('cream')} stroke={outline} strokeWidth="1.2" />
        </svg>
      );
  }
}
