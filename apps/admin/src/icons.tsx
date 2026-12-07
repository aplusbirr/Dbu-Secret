import type { ReactNode } from 'react';

/* Line icons for the console, drawn on a 24px grid in the current text colour. */
function Icon({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function GlobeIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z" />
    </Icon>
  );
}

export function ChatIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </Icon>
  );
}

export function BotIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M22 2 11 13" />
      <path d="M22 2 15 22l-4-9-9-4z" />
    </Icon>
  );
}

export function ProfileIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </Icon>
  );
}

export function LogoutIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </Icon>
  );
}

export function RefreshIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
      <path d="M21 3v5h-5" />
    </Icon>
  );
}

export function MoreIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </Icon>
  );
}

export function TrashIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </Icon>
  );
}

export type SectionIconName =
  | 'overview'
  | 'queue'
  | 'reports'
  | 'history'
  | 'replies'
  | 'users'
  | 'bot-admins'
  | 'staff'
  | 'broadcast'
  | 'buttons'
  | 'autopost'
  | 'cleanup';

/* One icon per console section, used in the sidebar and the phone tab bar. */
export function SectionIcon({ name, size = 18 }: { name: SectionIconName; size?: number }) {
  switch (name) {
    case 'overview':
      return (
        <Icon size={size}>
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </Icon>
      );
    case 'queue':
      return (
        <Icon size={size}>
          <path d="M22 12h-6l-2 3h-4l-2-3H2" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </Icon>
      );
    case 'reports':
      return (
        <Icon size={size}>
          <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
          <path d="M4 22v-7" />
        </Icon>
      );
    case 'history':
      return (
        <Icon size={size}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </Icon>
      );
    case 'replies':
      return (
        <Icon size={size}>
          <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          <path d="M8 8h8" />
          <path d="M8 12h5" />
        </Icon>
      );
    case 'users':
      return (
        <Icon size={size}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </Icon>
      );
    case 'bot-admins':
      return (
        <Icon size={size}>
          <path d="m3 18 2-9 5 4 2-7 2 7 5-4 2 9z" />
          <path d="M5 21h14" />
        </Icon>
      );
    case 'staff':
      return (
        <Icon size={size}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </Icon>
      );
    case 'broadcast':
      return (
        <Icon size={size}>
          <path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </Icon>
      );
    case 'buttons':
      return (
        <Icon size={size}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 9h10" />
          <path d="M7 13h4" />
          <path d="M13 13h4" />
          <path d="M7 17h10" />
        </Icon>
      );
    case 'autopost':
      return (
        <Icon size={size}>
          <rect x="2" y="7" width="20" height="10" rx="5" />
          <circle cx="16" cy="12" r="2.5" />
        </Icon>
      );
    case 'cleanup':
      return (
        <Icon size={size}>
          <path d="M4 7h16" />
          <path d="M10 11v6M14 11v6" />
          <path d="m6 7 1 14h10l1-14" />
          <path d="M9 7V4h6v3" />
        </Icon>
      );
  }
}
