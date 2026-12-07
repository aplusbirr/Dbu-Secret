import type { AvatarLook } from '../avatar';
import { IconGrid, IconGridFilled, IconHome, IconHomeFilled, IconPlus, IconUser } from './Icons';
import { UserAvatar } from './UserAvatar';

export type Tab = 'feed' | 'explore' | 'profile';

interface Props {
  tab: Tab;
  onChange: (tab: Tab) => void;
  onCompose: () => void;
  lang: 'en' | 'am';
  avatarLook?: AvatarLook;
}

export function TabBar({ tab, onChange, onCompose, lang, avatarLook }: Props) {
  const label = (en: string, am: string) => (lang === 'am' ? am : en);
  return (
    <nav className="tabbar" data-tab={tab} aria-label="Main">
      <span className="tabbar-rail" aria-hidden="true">
        <span className="tabbar-indicator" />
      </span>
      <button
        type="button"
        className="tab"
        data-active={tab === 'feed'}
        aria-current={tab === 'feed' ? 'page' : undefined}
        onClick={() => onChange('feed')}
      >
        {tab === 'feed' ? <IconHomeFilled width={22} height={22} /> : <IconHome width={22} height={22} />}
        <span>{label('Feed', 'ዜና')}</span>
      </button>
      <button
        type="button"
        className="tab"
        data-active={tab === 'explore'}
        aria-current={tab === 'explore' ? 'page' : undefined}
        onClick={() => onChange('explore')}
      >
        {tab === 'explore' ? <IconGridFilled width={22} height={22} /> : <IconGrid width={22} height={22} />}
        <span>{label('Browse', 'ምድብ')}</span>
      </button>
      <button
        type="button"
        className="tab tab-compose"
        onClick={onCompose}
        aria-label={label('Write a confession', 'ማሳወቂያ ጻፍ')}
      >
        <span className="tab-compose-mark" aria-hidden="true">
          <IconPlus width={20} height={20} />
        </span>
        <span>{label('Write', 'ጻፍ')}</span>
      </button>
      <button
        type="button"
        className="tab"
        data-active={tab === 'profile'}
        aria-current={tab === 'profile' ? 'page' : undefined}
        onClick={() => onChange('profile')}
      >
        {avatarLook ? (
          <span className="tab-avatar-ring" data-active={tab === 'profile' || undefined}>
            <UserAvatar look={avatarLook} size="xs" />
          </span>
        ) : (
          <IconUser width={21} height={21} />
        )}
        <span>{label('You', 'እኔ')}</span>
      </button>
    </nav>
  );
}
