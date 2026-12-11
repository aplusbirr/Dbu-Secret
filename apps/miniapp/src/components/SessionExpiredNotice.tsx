import { useEffect, useState } from 'react';
import { isInitDataStale, SESSION_EXPIRED_EVENT } from '../sessionExpiry';
import { webApp } from '../telegram';

/**
 * Shown when Telegram's launch data has expired (the app was left open over a day): sending would be refused,
 * so ask the person to close and reopen the app instead of letting every comment or reply fail.
 */
export function SessionExpiredNotice({ lang }: { lang: 'en' | 'am' }) {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const check = () => {
      if (webApp?.initData && isInitDataStale(webApp.initData)) setExpired(true);
    };
    const onExpired = () => setExpired(true);
    check();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 60_000);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
    };
  }, []);

  if (!expired) return null;
  const am = lang === 'am';
  return (
    <div className="session-expired" role="alert">
      <span>{am ? 'ክፍለ ጊዜው አልቋል። መተግበሪያውን ዘግተው እንደገና ይክፈቱ።' : 'This session has expired. Close and reopen the app to keep posting.'}</span>
      {webApp?.close && (
        <button type="button" onClick={() => webApp?.close?.()}>{am ? 'ዝጋ' : 'Close'}</button>
      )}
    </div>
  );
}
