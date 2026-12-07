import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { BotAdminAlerts, BotAdminRecord, BotAdminRole } from '@dbu/shared';
import { API, AdminSearchField, initialsOf, relTime } from './shared';

type Lang = 'en' | 'am';

interface BotAdminsResponse {
  rootIds: string[];
  admins: BotAdminRecord[];
  botUsername: string;
}

interface InviteResult {
  token: string;
  link: string;
  role: BotAdminRole;
  expiresAt: string;
}

interface CandidateUser {
  id: string;
  telegramId: string | null;
  username: string | null;
  name: string | null;
}

export interface BotAdminsSectionProps {
  token: string;
  lang: Lang;
  canManageFullAdmins: boolean;
  refreshTrigger?: number;
  onUnauthorized: () => void;
  onToast: (message: string) => void;
  onError: (message: string | null) => void;
}

const COPY = {
  en: {
    title: 'Telegram Bot Admins',
    subtitle: 'Add multiple admins and support moderators to receive Telegram alerts and access the bot Staff Console.',
    loading: 'Loading bot admins…',
    rootTitle: 'Root bot admins (server environment)',
    rootHint: 'Configured via ADMIN_TELEGRAM_IDS. Protected and always active for all alert types.',
    rootEmpty: 'No root Telegram IDs are configured in ADMIN_TELEGRAM_IDS yet.',
    rootBadge: 'Root · Protected',
    addTitle: 'Add bot admin directly',
    identifierLabel: 'Telegram ID or @username',
    identifierPlaceholder: 'e.g. 123456789 or @username',
    labelField: 'Display label (optional)',
    labelPlaceholder: 'e.g. Abebe · Evening shift',
    roleField: 'Bot role',
    roleModerator: 'Support Moderator',
    roleAdmin: 'Bot Admin',
    alertsField: 'Telegram alerts',
    alertConfessions: 'Confessions',
    alertReports: 'Reports',
    alertMedia: 'Comment media',
    sendWelcome: 'Send welcome message on Telegram',
    addBtn: 'Add bot admin',
    addingBtn: 'Adding…',
    inviteTitle: 'Or create a one-time invite link',
    inviteHint: 'Share a single-use 24h link. When the teammate opens it in Telegram and taps Start, they join automatically.',
    inviteLabelPlaceholder: 'Optional label (e.g. Campus Mod)',
    inviteBtn: 'Create invite link',
    invitingBtn: 'Creating…',
    copyLink: 'Copy link',
    shareTelegram: 'Share on Telegram',
    copiedLink: 'Invite link copied',
    quickPickLabel: 'Quick-pick from Telegram users (optional)',
    quickPickPlaceholder: 'Type a name or @username to pick…',
    quickPickEmpty: 'No matching Telegram users found.',
    searchPlaceholder: 'Search bot admins by name, @username, ID or role…',
    clearSearch: 'Clear search',
    emptyTitle: 'No added bot admins yet',
    emptyBody: 'Add a colleague by Telegram ID, @username, or one-time invite link above.',
    noMatch: 'No bot admins match your search.',
    active: 'Active',
    paused: 'Paused',
    pause: 'Pause',
    activate: 'Activate',
    remove: 'Remove',
    addedBy: (by: string, when: string) => `Added by ${by} · ${when}`,
    confirmPause: (name: string) => `Pause ${name}? They will stop receiving Telegram alerts and lose bot Staff Console access until re-activated.`,
    confirmRemove: (name: string) => `Remove ${name} from Telegram bot admins? They will immediately lose bot access.`,
    confirmRole: (name: string, role: string) => `Change ${name}’s bot role to ${role}?`,
    toastAdded: 'Bot admin added',
    toastAddedNoDm: 'Bot admin added (ask them to press Start in the bot to receive alerts)',
    toastUpdated: 'Bot admin updated',
    toastRemoved: 'Bot admin removed',
    toastInvite: 'One-time invite link created',
    testAlert: 'Test alert',
    testDelivered: 'Test alert sent to their Telegram',
    testFailed: 'Not delivered — ask them to press Start in the bot first.',
    roleCapAdmin: 'Approves in Telegram · Manages moderators',
    roleCapMod: 'Approves & moderates in Telegram',
    protectedTip: 'Only super admins can modify full Bot Admins.',
  },
  am: {
    title: 'የቴሌግራም ቦት አስተዳዳሪዎች',
    subtitle: 'የቴሌግራም ማሳወቂያዎችን እንዲቀበሉና የቦቱን የአስተዳዳሪ ማዕከል እንዲጠቀሙ ብዙ አስተዳዳሪዎችንና ገምጋሚዎችን ያክሉ።',
    loading: 'የቦት አስተዳዳሪዎች በመጫን ላይ…',
    rootTitle: 'ዋና የቦት አስተዳዳሪዎች (የአገልጋይ ቅንብር)',
    rootHint: 'በADMIN_TELEGRAM_IDS የተቀመጡ፤ የተጠበቁና ሁሉንም ማሳወቂያዎች ሁልጊዜ የሚቀበሉ።',
    rootEmpty: 'በADMIN_TELEGRAM_IDS ውስጥ የተቀመጠ ዋና የቴሌግራም መለያ የለም።',
    rootBadge: 'ዋና · የተጠበቀ',
    addTitle: 'አዲስ የቦት አስተዳዳሪ ያክሉ',
    identifierLabel: 'የቴሌግራም መለያ ቁጥር ወይም @username',
    identifierPlaceholder: 'ለምሳሌ 123456789 ወይም @username',
    labelField: 'የመለያ ስም (አማራጭ)',
    labelPlaceholder: 'ለምሳሌ አበበ · የማታ ፈረቃ',
    roleField: 'የቦት ሚና',
    roleModerator: 'ረዳት ገምጋሚ',
    roleAdmin: 'የቦት አስተዳዳሪ',
    alertsField: 'የቴሌግራም ማሳወቂያዎች',
    alertConfessions: 'ኑዛዜዎች',
    alertReports: 'ሪፖርቶች',
    alertMedia: 'የአስተያየት ሚዲያ',
    sendWelcome: 'በቴሌግራም የእንኳን ደህና መጡ መልእክት ላክ',
    addBtn: 'አስተዳዳሪ አክል',
    addingBtn: 'በማከል ላይ…',
    inviteTitle: 'ወይም የአንድ ጊዜ የመጋበዣ አገናኝ ይፍጠሩ',
    inviteHint: 'ለ24 ሰዓት የሚያገለግል የአንድ ጊዜ አገናኝ ያጋሩ። ተቀባዩ በቴሌግራም ሲከፍተው በራስ-ሰር ይጨመራል።',
    inviteLabelPlaceholder: 'አማራጭ ስም (ለምሳሌ የካምፓስ ገምጋሚ)',
    inviteBtn: 'የመጋበዣ አገናኝ ፍጠር',
    invitingBtn: 'በመፍጠር ላይ…',
    copyLink: 'አገናኝ ቅዳ',
    shareTelegram: 'በቴሌግራም አጋራ',
    copiedLink: 'የመጋበዣ አገናኙ ተቀድቷል',
    quickPickLabel: 'ከቴሌግራም ተጠቃሚዎች በፍጥነት ይምረጡ (አማራጭ)',
    quickPickPlaceholder: 'ለመምረጥ ስም ወይም @username ይጻፉ…',
    quickPickEmpty: 'ተዛማጅ የቴሌግራም ተጠቃሚ አልተገኘም።',
    searchPlaceholder: 'በስም፣ @username፣ መለያ ቁጥር ወይም ሚና ፈልግ…',
    clearSearch: 'ፍለጋውን አጽዳ',
    emptyTitle: 'እስካሁን የተጨመረ የቦት አስተዳዳሪ የለም',
    emptyBody: 'ከላይ በቴሌግራም መለያ ቁጥር፣ @username ወይም በመጋበዣ አገናኝ ያክሉ።',
    noMatch: 'ከፍለጋዎ ጋር የሚዛመድ አስተዳዳሪ የለም።',
    active: 'ንቁ',
    paused: 'ቆሟል',
    pause: 'አቁም',
    activate: 'አንቃ',
    remove: 'አስወግድ',
    addedBy: (by: string, when: string) => `በ${by} የተጨመረ · ${when}`,
    confirmPause: (name: string) => `${name} ይቁም? እስኪነቃ ድረስ የቴሌግራም ማሳወቂያዎችንና የቦት መዳረሻውን ያጣል።`,
    confirmRemove: (name: string) => `${name} ከቦት አስተዳዳሪዎች ይወገድ? ወዲያውኑ የቦት መዳረሻውን ያጣል።`,
    confirmRole: (name: string, role: string) => `የ${name} የቦት ሚና ወደ ${role} ይቀየር?`,
    toastAdded: 'የቦት አስተዳዳሪ ተጨምሯል',
    toastAddedNoDm: 'የቦት አስተዳዳሪ ተጨምሯል (ማሳወቂያ ለመቀበል በቦቱ ውስጥ Start እንዲጫኑ ይንገሯቸው)',
    toastUpdated: 'የቦት አስተዳዳሪ ተዘምኗል',
    toastRemoved: 'የቦት አስተዳዳሪ ተወግዷል',
    toastInvite: 'የአንድ ጊዜ የመጋበዣ አገናኝ ተፈጥሯል',
    testAlert: 'ሙከራ ላክ',
    testDelivered: 'የሙከራ ማሳወቂያ ወደ ቴሌግራማቸው ተልኳል',
    testFailed: 'አልተላከም — በመጀመሪያ በቦቱ ውስጥ Start እንዲጫኑ ይንገሯቸው።',
    roleCapAdmin: 'በቴሌግራም ያጸድቃል · ገምጋሚዎችን ያስተዳድራል',
    roleCapMod: 'በቴሌግራም ያጸድቃል እና ይገመግማል',
    protectedTip: 'ሙሉ የቦት አስተዳዳሪዎችን ማስተካከል የሚችሉት ዋና አስተዳዳሪዎች ብቻ ናቸው።',
  },
} as const;

export function BotAdminsSection({
  token,
  lang,
  canManageFullAdmins,
  refreshTrigger = 0,
  onUnauthorized,
  onToast,
  onError,
}: BotAdminsSectionProps) {
  const t = COPY[lang];
  const am = lang === 'am';

  const [loading, setLoading] = useState(true);
  const [rootIds, setRootIds] = useState<string[]>([]);
  const [admins, setAdmins] = useState<BotAdminRecord[]>([]);
  const [search, setSearch] = useState('');

  const [identifier, setIdentifier] = useState('');
  const [label, setLabel] = useState('');
  const [role, setRole] = useState<BotAdminRole>('moderator');
  const [alerts, setAlerts] = useState<BotAdminAlerts>({ confessions: true, reports: true, commentMedia: true });
  const [sendWelcome, setSendWelcome] = useState(true);
  const [saving, setSaving] = useState(false);

  const [inviteRole, setInviteRole] = useState<BotAdminRole>('moderator');
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState<InviteResult | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [pickQuery, setPickQuery] = useState('');
  const [pickResults, setPickResults] = useState<CandidateUser[]>([]);
  const [pickLoading, setPickLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/staff/bot-admins`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not load bot admins (${res.status})`);
      const data = body as BotAdminsResponse;
      setRootIds(Array.isArray(data.rootIds) ? data.rootIds : []);
      setAdmins(Array.isArray(data.admins) ? data.admins : []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load bot admins.');
    } finally {
      setLoading(false);
    }
  }, [token, onUnauthorized, onError]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  useEffect(() => {
    const q = pickQuery.trim();
    if (!q) {
      setPickResults([]);
      return;
    }
    let active = true;
    setPickLoading(true);
    const timer = window.setTimeout(() => {
      fetch(`${API}/staff/users?kind=telegram&status=active&page=1&search=${encodeURIComponent(q)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
          if (!active || !body || !Array.isArray(body.items)) return;
          setPickResults(body.items.slice(0, 6));
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setPickLoading(false);
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [pickQuery, token]);

  const activeCount = useMemo(() => {
    const set = new Set(rootIds);
    for (const a of admins) {
      if (a.isActive) set.add(a.telegramId);
    }
    return set.size;
  }, [rootIds, admins]);

  const visibleAdmins = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return admins;
    return admins.filter((item) =>
      `${item.label} ${item.username ?? ''} ${item.telegramId} ${item.role} ${item.isActive ? t.active : t.paused}`
        .toLowerCase()
        .includes(needle),
    );
  }, [admins, search, t.active, t.paused]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !identifier.trim()) return;
    setSaving(true);
    onError(null);
    try {
      const res = await fetch(`${API}/staff/bot-admins`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          identifier: identifier.trim(),
          label: label.trim() || undefined,
          role: canManageFullAdmins ? role : 'moderator',
          alerts,
          sendWelcome,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not add bot admin (${res.status})`);
      const created = body.admin as BotAdminRecord;
      setAdmins((prev) => [...prev, created]);
      setIdentifier('');
      setLabel('');
      onToast(body.welcomeDelivered ? t.toastAdded : t.toastAddedNoDm);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not add bot admin.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (inviting) return;
    setInviting(true);
    onError(null);
    try {
      const res = await fetch(`${API}/staff/bot-admins/invite`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          role: canManageFullAdmins ? inviteRole : 'moderator',
          label: inviteLabel.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not create invite (${res.status})`);
      setInviteResult(body as InviteResult);
      setInviteLabel('');
      onToast(t.toastInvite);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create invite link.');
    } finally {
      setInviting(false);
    }
  };

  const handlePatch = async (
    target: BotAdminRecord,
    patch: { isActive?: boolean; role?: BotAdminRole; alerts?: Partial<BotAdminAlerts> },
  ) => {
    if (busyId) return;
    if (patch.isActive === false && !window.confirm(t.confirmPause(target.label))) return;
    if (patch.role && patch.role !== target.role) {
      const roleWord = patch.role === 'admin' ? t.roleAdmin : t.roleModerator;
      if (!window.confirm(t.confirmRole(target.label, roleWord))) return;
    }
    setBusyId(target.telegramId);
    onError(null);
    try {
      const res = await fetch(`${API}/staff/bot-admins/${encodeURIComponent(target.telegramId)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(patch),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not update bot admin (${res.status})`);
      setAdmins((prev) => prev.map((item) => (item.telegramId === target.telegramId ? (body as BotAdminRecord) : item)));
      onToast(t.toastUpdated);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update bot admin.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (target: BotAdminRecord) => {
    if (busyId) return;
    if (!window.confirm(t.confirmRemove(target.label))) return;
    setBusyId(target.telegramId);
    onError(null);
    try {
      const res = await fetch(`${API}/staff/bot-admins/${encodeURIComponent(target.telegramId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not remove bot admin (${res.status})`);
      setAdmins((prev) => prev.filter((item) => item.telegramId !== target.telegramId));
      onToast(t.toastRemoved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not remove bot admin.');
    } finally {
      setBusyId(null);
    }
  };

  const copyInvite = async () => {
    if (!inviteResult) return;
    try {
      await navigator.clipboard.writeText(inviteResult.link);
      onToast(t.copiedLink);
    } catch {
      onToast(inviteResult.link);
    }
  };

  const handleTestAlert = async (target: BotAdminRecord) => {
    if (busyId) return;
    setBusyId(target.telegramId);
    onError(null);
    try {
      const res = await fetch(`${API}/staff/bot-admins/${encodeURIComponent(target.telegramId)}/test-alert`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not test alert (${res.status})`);
      if (body?.delivered) {
        onToast(t.testDelivered);
      } else {
        onError(t.testFailed);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : t.testFailed);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bot-admins-stack">
      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{t.title}</h2>
            <span>{t.subtitle}</span>
          </div>
          <span className="admin-card-value">{activeCount}</span>
        </div>

        <div className="bot-admin-root-strip">
          <div className="bot-admin-root-head">
            <strong>{t.rootTitle}</strong>
            <small>{t.rootHint}</small>
          </div>
          {rootIds.length === 0 ? (
            <p className="bot-admin-muted">{t.rootEmpty}</p>
          ) : (
            <div className="bot-admin-root-chips">
              {rootIds.map((id) => (
                <span className="bot-admin-root-chip" key={id}>
                  <code>{id}</code>
                  <span className="staff-protected">{t.rootBadge}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="bot-admin-forms-grid">
          <form className="bot-admin-panel-box" onSubmit={(e) => void handleAdd(e)}>
            <h3>{t.addTitle}</h3>
            <div className="bot-admin-quickpick">
              <label className="field">
                <span>{t.quickPickLabel}</span>
                <input
                  className="field-input"
                  value={pickQuery}
                  onChange={(e) => setPickQuery(e.target.value)}
                  placeholder={t.quickPickPlaceholder}
                />
              </label>
              {pickQuery.trim() && (
                <div className="bot-admin-quickpick-results">
                  {pickLoading ? (
                    <span className="bot-admin-muted">{t.loading}</span>
                  ) : pickResults.filter((u) => u.telegramId && !rootIds.includes(u.telegramId) && !admins.some((a) => a.telegramId === u.telegramId)).length === 0 ? (
                    <span className="bot-admin-muted">{t.quickPickEmpty}</span>
                  ) : (
                    pickResults
                      .filter((u) => u.telegramId && !rootIds.includes(u.telegramId) && !admins.some((a) => a.telegramId === u.telegramId))
                      .map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          className="bot-quickpick-chip"
                          onClick={() => {
                            setIdentifier(u.telegramId ?? '');
                            setLabel(u.name || (u.username ? `@${u.username}` : ''));
                            setPickQuery('');
                            setPickResults([]);
                          }}
                        >
                          <strong>{u.name || (u.username ? `@${u.username}` : u.telegramId)}</strong>
                          <span>{u.username ? `@${u.username}` : u.telegramId}</span>
                        </button>
                      ))
                  )}
                </div>
              )}
            </div>
            <div className="bot-admin-form-fields">
              <label className="field">
                <span>{t.identifierLabel}</span>
                <input
                  className="field-input"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t.identifierPlaceholder}
                  required
                />
              </label>
              <label className="field">
                <span>{t.labelField}</span>
                <input
                  className="field-input"
                  value={label}
                  maxLength={64}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={t.labelPlaceholder}
                />
              </label>
              <label className="field">
                <span>{t.roleField}</span>
                <select
                  className="field-input"
                  value={canManageFullAdmins ? role : 'moderator'}
                  disabled={!canManageFullAdmins}
                  onChange={(e) => setRole(e.target.value as BotAdminRole)}
                >
                  <option value="moderator">{t.roleModerator}</option>
                  {canManageFullAdmins && <option value="admin">{t.roleAdmin}</option>}
                </select>
              </label>
            </div>

            <div className="bot-admin-checkboxes">
              <span className="bot-admin-group-label">{t.alertsField}</span>
              <label className="bot-admin-check">
                <input
                  type="checkbox"
                  checked={alerts.confessions}
                  onChange={(e) => setAlerts((prev) => ({ ...prev, confessions: e.target.checked }))}
                />
                <span>{t.alertConfessions}</span>
              </label>
              <label className="bot-admin-check">
                <input
                  type="checkbox"
                  checked={alerts.reports}
                  onChange={(e) => setAlerts((prev) => ({ ...prev, reports: e.target.checked }))}
                />
                <span>{t.alertReports}</span>
              </label>
              <label className="bot-admin-check">
                <input
                  type="checkbox"
                  checked={alerts.commentMedia}
                  onChange={(e) => setAlerts((prev) => ({ ...prev, commentMedia: e.target.checked }))}
                />
                <span>{t.alertMedia}</span>
              </label>
              <label className="bot-admin-check bot-admin-check-dm">
                <input
                  type="checkbox"
                  checked={sendWelcome}
                  onChange={(e) => setSendWelcome(e.target.checked)}
                />
                <span>{t.sendWelcome}</span>
              </label>
            </div>

            <div className="bot-admin-form-actions">
              <button type="submit" className="admin-cta" disabled={saving || !identifier.trim()}>
                {saving ? t.addingBtn : t.addBtn}
              </button>
            </div>
          </form>

          <form className="bot-admin-panel-box" onSubmit={(e) => void handleCreateInvite(e)}>
            <h3>{t.inviteTitle}</h3>
            <p className="bot-admin-muted">{t.inviteHint}</p>
            <div className="bot-admin-invite-fields">
              <label className="field">
                <span>{t.roleField}</span>
                <select
                  className="field-input"
                  value={canManageFullAdmins ? inviteRole : 'moderator'}
                  disabled={!canManageFullAdmins}
                  onChange={(e) => setInviteRole(e.target.value as BotAdminRole)}
                >
                  <option value="moderator">{t.roleModerator}</option>
                  {canManageFullAdmins && <option value="admin">{t.roleAdmin}</option>}
                </select>
              </label>
              <label className="field">
                <span>{t.labelField}</span>
                <input
                  className="field-input"
                  value={inviteLabel}
                  maxLength={64}
                  onChange={(e) => setInviteLabel(e.target.value)}
                  placeholder={t.inviteLabelPlaceholder}
                />
              </label>
            </div>
            <div className="bot-admin-form-actions">
              <button type="submit" className="pill-btn" disabled={inviting}>
                {inviting ? t.invitingBtn : t.inviteBtn}
              </button>
            </div>

            {inviteResult && (
              <div className="bot-admin-invite-output">
                <code>{inviteResult.link}</code>
                <div className="bot-admin-invite-actions">
                  <button type="button" className="pill-btn" onClick={() => void copyInvite()}>
                    {t.copyLink}
                  </button>
                  <a
                    className="pill-btn"
                    href={`https://t.me/share/url?url=${encodeURIComponent(inviteResult.link)}&text=${encodeURIComponent(`Join DBU Secret as a Bot ${inviteResult.role === 'admin' ? 'Admin' : 'Moderator'}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t.shareTelegram}
                  </a>
                </div>
              </div>
            )}
          </form>
        </div>

        <div className="admin-section-search">
          <AdminSearchField
            value={search}
            onChange={setSearch}
            placeholder={t.searchPlaceholder}
            clearLabel={t.clearSearch}
          />
        </div>

        <div className="bot-admin-list">
          {loading ? (
            <div className="admin-empty" role="status">{t.loading}</div>
          ) : admins.length === 0 ? (
            <div className="admin-empty">
              <strong>{t.emptyTitle}</strong>
              {t.emptyBody}
            </div>
          ) : visibleAdmins.length === 0 ? (
            <div className="admin-empty">{t.noMatch}</div>
          ) : (
            visibleAdmins.map((item) => {
              const locked = item.role === 'admin' && !canManageFullAdmins;
              const busy = busyId === item.telegramId;
              return (
                <article className="bot-admin-row" key={item.telegramId}>
                  <div className="bot-admin-identity">
                    <span className="bot-admin-avatar" aria-hidden="true">{initialsOf(item.label)}</span>
                    <div className="bot-admin-meta">
                      <div className="bot-admin-name-line">
                        <strong>{item.label}</strong>
                        <span className="staff-account-state" data-active={item.isActive}>
                          {item.isActive ? t.active : t.paused}
                        </span>
                        {item.username && <span className="bot-admin-handle">@{item.username}</span>}
                      </div>
                      <div className="bot-admin-sub-line">
                        <code>{item.telegramId}</code>
                        <span>{item.role === 'admin' ? t.roleCapAdmin : t.roleCapMod}</span>
                        {item.addedBy && <span>{t.addedBy(item.addedBy, relTime(item.addedAt, am))}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="bot-admin-alerts-toggles" role="group" aria-label={t.alertsField}>
                    {(['confessions', 'reports', 'commentMedia'] as const).map((kind) => {
                      const on = item.alerts[kind];
                      const caption = kind === 'confessions'
                        ? t.alertConfessions
                        : kind === 'reports'
                          ? t.alertReports
                          : t.alertMedia;
                      return (
                        <button
                          key={kind}
                          type="button"
                          className="bot-alert-chip"
                          data-on={on}
                          disabled={locked || busy}
                          title={locked ? t.protectedTip : undefined}
                          onClick={() => void handlePatch(item, { alerts: { [kind]: !on } })}
                        >
                          {caption}
                        </button>
                      );
                    })}
                  </div>

                  <div className="bot-admin-controls">
                    <select
                      className="field-input bot-admin-role-select"
                      aria-label={t.roleField}
                      value={item.role}
                      disabled={!canManageFullAdmins || busy}
                      title={!canManageFullAdmins ? t.protectedTip : undefined}
                      onChange={(e) => void handlePatch(item, { role: e.target.value as BotAdminRole })}
                    >
                      <option value="moderator">{t.roleModerator}</option>
                      <option value="admin">{t.roleAdmin}</option>
                    </select>
                    <button
                      type="button"
                      className="pill-btn"
                      disabled={busy}
                      onClick={() => void handleTestAlert(item)}
                    >
                      {t.testAlert}
                    </button>
                    <button
                      type="button"
                      className="pill-btn"
                      disabled={locked || busy}
                      title={locked ? t.protectedTip : undefined}
                      onClick={() => void handlePatch(item, { isActive: !item.isActive })}
                    >
                      {busy ? '…' : item.isActive ? t.pause : t.activate}
                    </button>
                    <button
                      type="button"
                      className="mod-btn mod-btn-reject"
                      disabled={locked || busy}
                      title={locked ? t.protectedTip : undefined}
                      onClick={() => void handleRemove(item)}
                    >
                      {t.remove}
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
