import { useState } from 'react';
import { haptic, useTelegramBack } from '../telegram';
import { IconChevron } from './Icons';

type Lang = 'en' | 'am';

interface Props {
  lang: Lang;
  theme?: 'light' | 'dark';
  onClose: () => void;
  onToast: (message: string) => void;
  onFeedChange?: () => void;
}

/**
 * Opens the real Staff Console (/admin/) inside the Mini App so admins see the
 * exact same moderation, people, and outreach tools as the standalone /admin page.
 */
export function Admin({ lang, theme = 'light', onClose, onFeedChange }: Props) {
  const [loaded, setLoaded] = useState(false);

  const handleClose = () => {
    haptic('tap');
    onFeedChange?.();
    onClose();
  };

  useTelegramBack(true, handleClose);

  const params = new URLSearchParams({ lang, theme, embed: '1' });
  const consoleUrl = `/admin/?${params.toString()}`;

  return (
    <div className="admin-panel" role="dialog" aria-modal="true" aria-label={lang === 'am' ? 'የሰራተኞች መቆጣጠሪያ' : 'Staff Console'}>
      <header className="admin-head">
        <button
          type="button"
          className="icon-btn"
          onClick={handleClose}
          aria-label={lang === 'am' ? 'ተመለስ' : 'Back'}
        >
          <IconChevron width={18} height={18} style={{ transform: 'rotate(180deg)' }} />
        </button>
        <div className="admin-head-text">
          <h1>{lang === 'am' ? 'የሰራተኞች መቆጣጠሪያ' : 'Staff Console'}</h1>
          <span>DBU Secret · /admin</span>
        </div>
        <a
          className="admin-open-link"
          href={consoleUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {lang === 'am' ? 'በአዲስ ትር ክፈት' : 'Open tab'}
        </a>
      </header>

      <div className="admin-frame-wrap">
        {!loaded && (
          <div className="admin-frame-loading" role="status">
            {lang === 'am' ? 'የሰራተኞች መቆጣጠሪያ በመጫን ላይ…' : 'Loading Staff Console…'}
          </div>
        )}
        <iframe
          className="admin-frame"
          src={consoleUrl}
          title={lang === 'am' ? 'የሰራተኞች መቆጣጠሪያ' : 'DBU Secret — Staff Console'}
          onLoad={() => setLoaded(true)}
        />
      </div>
    </div>
  );
}
