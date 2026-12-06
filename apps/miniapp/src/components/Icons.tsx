import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;

function S({ children, ...p }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}

export const IconHome = (p: P) => (
  <S {...p}><path d="M4 10.5 12 4l8 6.5" /><path d="M6 9.5V20h12V9.5" /></S>
);

export const IconGrid = (p: P) => (
  <S {...p}><rect x="4" y="4" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" /></S>
);

export const IconUser = (p: P) => (
  <S {...p}><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.8-3.4 3.6-5.2 7-5.2s6.2 1.8 7 5.2" /></S>
);

export const IconPlus = (p: P) => (
  <S {...p} strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></S>
);

export const IconHeart = (p: P) => (
  <S {...p}><path d="M12 20s-7.5-4.3-7.5-9.2A4.3 4.3 0 0 1 12 8.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.7 12 20 12 20Z" /></S>
);

export const IconHeartFilled = (p: P) => (
  <S {...p} fill="currentColor" stroke="none"><path d="M12 20s-7.5-4.3-7.5-9.2A4.3 4.3 0 0 1 12 8.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.7 12 20 12 20Z" /></S>
);

export const IconComment = (p: P) => (
  <S {...p}><path d="M20 12a7.5 7.5 0 0 1-7.5 7.5H9l-4 3v-3.4A7.5 7.5 0 0 1 12.5 4.5 7.5 7.5 0 0 1 20 12Z" /></S>
);

export const IconShare = (p: P) => (
  <S {...p}><path d="M12 15V4" /><path d="m8 8 4-4 4 4" /><path d="M5 14v5h14v-5" /></S>
);

export const IconThumbsDown = (p: P) => (
  <S {...p}><path d="M14.5 14.5 12 21l-1.2-2.4a4 4 0 0 1-.3-1.9l.3-2.2H6.2a2 2 0 0 1-2-2.4l1.1-5A2 2 0 0 1 7.3 5.5H14v9Z" /><path d="M17 5.5h2v9h-2" /></S>
);

export const IconHaha = (p: P) => (
  <S {...p}><circle cx="12" cy="12" r="8" /><path d="M7.5 14.2a4.7 4.7 0 0 0 9 0H7.5Z" /><path d="M9 9.5h.01M15 9.5h.01" strokeWidth="2.6" /></S>
);

export const IconSad = (p: P) => (
  <S {...p}><circle cx="12" cy="12" r="8" /><path d="M7.8 16.2a4.6 4.6 0 0 1 8.4 0" /><path d="M9 9.3h.01M15 9.3h.01" strokeWidth="2.6" /></S>
);

export const IconClose = (p: P) => (
  <S {...p} strokeWidth="2"><path d="m6 6 12 12M18 6 6 18" /></S>
);

/** Three dots: a menu of more actions. */
export const IconMore = (p: P) => (
  <S {...p} fill="currentColor" stroke="none">
    <circle cx="5.5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.5" cy="12" r="1.7" />
  </S>
);

export const IconChevron = (p: P) => (
  <S {...p}><path d="m9 6 6 6-6 6" /></S>
);

export const IconLock = (p: P) => (
  <S {...p}><rect x="5" y="10.5" width="14" height="9.5" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></S>
);

export const IconShield = (p: P) => (
  <S {...p}><path d="M12 3.5 5 6.5v5.2c0 4.2 2.9 7 7 8.8 4.1-1.8 7-4.6 7-8.8V6.5L12 3.5Z" /><path d="m9 12 2 2 4-4" /></S>
);

export const IconCheck = (p: P) => (
  <S {...p} strokeWidth="2.2"><path d="m5 12.5 4.5 4.5L19 7" /></S>
);

export const IconSend = (p: P) => (
  <S {...p}><path d="M20 4 10.5 13.5" /><path d="M20 4 14 20l-3.5-6.5L4 10l16-6Z" /></S>
);

export const IconReply = (p: P) => (
  <S {...p}><path d="M9 10 4.5 14.5 9 19" /><path d="M4.5 14.5H15a5 5 0 0 0 5-5V4.5" /></S>
);

export const IconGlobe = (p: P) => (
  <S {...p}><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.2 2.2 3.2 5 3.2 8s-1 5.8-3.2 8c-2.2-2.2-3.2-5-3.2-8s1-5.8 3.2-8Z" /></S>
);

export const IconBell = (p: P) => (
  <S {...p}><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2H4.5l1.5-2Z" /><path d="M10 20a2 2 0 0 0 4 0" /></S>
);

export const IconCamera = (p: P) => (
  <S {...p}><path d="M9 6.5 10.2 4.5h3.6L15 6.5" /><path d="M4.5 8.5h15a1 1 0 0 1 1 1v8a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-8a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3.2" /></S>
);

export const IconPencil = (p: P) => (
  <S {...p}><path d="m14.5 5.5 4 4L8 20H4v-4L14.5 5.5Z" /><path d="m13 7 4 4" /></S>
);

export const IconMic = (p: P) => (
  <S {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" /><path d="M12 18v3" /></S>
);

export const IconPlay = (p: P) => (
  <S {...p}><path d="M8 5.5 18 12 8 18.5v-13Z" /></S>
);

export const IconFlame = (p: P) => (
  <S {...p}><path d="M12 3s5 4 5 9a5 5 0 0 1-10 0c0-2 1-3.5 2-5 .5 1.5 1.5 2.5 2.5 3 .8-2.5.5-5 .5-7Z" /></S>
);

export const IconSparkle = (p: P) => (
  <S {...p}><path d="M12 4l1.8 4.8L18.5 10l-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.2L12 4Z" /><path d="M18 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" /></S>
);

export const IconSearch = (p: P) => (
  <S {...p}><circle cx="11" cy="11" r="6.2" /><path d="m16 16 4 4" /></S>
);

export const IconTrend = (p: P) => (
  <S {...p}><path d="M4 17l5-6 4 3 6-8" /><path d="M15 6h4v4" /></S>
);

export const IconCopy = (p: P) => (
  <S {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M15 6.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1.5" /></S>
);

export const IconLink = (p: P) => (
  <S {...p}><path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7l-1.3 1.3" /><path d="M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3" /></S>
);

export const IconMoon = (p: P) => (
  <S {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></S>
);

export const IconSun = (p: P) => (
  <S {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" /></S>
);

export const IconDownload = (p: P) => (
  <S {...p}><path d="M12 3v11" /><path d="M7.5 10 12 14.5 16.5 10" /><path d="M4 17v2.5a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5V17" /></S>
);

export const IconBookmark = (p: P) => (
  <S {...p}><path d="M6.5 4.5h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4v-15a1 1 0 0 1 1-1Z" /></S>
);

export const IconBookmarkFilled = (p: P) => (
  <S {...p} fill="currentColor" stroke="none"><path d="M6.5 4.5h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4v-15a1 1 0 0 1 1-1Z" /></S>
);

export const IconTrash = (p: P) => (
  <S {...p}><path d="M4.5 6.5h15" /><path d="M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7" /><path d="M7 6.5l.8 12a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4l.8-12" /></S>
);

export const IconFlag = (p: P) => (
  <S {...p}><path d="M5 20.5V4.5" /><path d="M5 5.2c2.5-1.3 5-1.3 7 0s4.5 1.3 7 0v8.6c-2.5 1.3-5 1.3-7 0s-4.5-1.3-7 0" /></S>
);

export const IconEye = (p: P) => (
  <S {...p}>
    <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.8" />
  </S>
);

export const IconEyeOff = (p: P) => (
  <S {...p}>
    <path d="M3 3l18 18" />
    <path d="M10.6 5.7A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.4 16.4 0 0 1-3.3 4.2" />
    <path d="M6.4 7.7A16 16 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.9-.3 4.1-.9" />
    <path d="M10 10a2.8 2.8 0 0 0 4 4" />
  </S>
);
