import { useCallback, useEffect, useState } from 'react';
import type { BotMenuConfig } from '@dbu/shared';
import { API, AdminSearchField, relTime } from './shared';
import {
  BOT_MENU_STYLES,
  BROADCAST_TEMPLATES,
  botMenuRows,
  type Audience,
  type BroadcastTemplate,
} from './outreachData';

type Lang = 'en' | 'am';

/* A broadcast an admin saved for later. Shared by every admin. */
export interface BroadcastDraft {
  id: string;
  title: string;
  message: string;
  audience: Audience;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

const OUTREACH_COPY = {
  en: {
    templatesTitle: 'Start from a template',
    templatesHint: 'Pick one, then edit it. Words in [brackets] are blanks to fill in.',
    draftsTitle: 'Saved drafts',
    draftsHint: 'Shared with every admin. Saving a draft never sends it.',
    draftsEmpty: 'No saved drafts yet. Write a message and press "Save draft" to keep it for later.',
    draftsLoading: 'Loading drafts…',
    open: 'Open',
    opened: 'Open now',
    delete: 'Delete',
    untitled: 'Untitled draft',
    editedBy: (who: string | null, when: string) => (who ? `Edited by ${who} · ${when}` : `Edited ${when}`),
    audience: { all: 'All users', en: 'English', am: 'Amharic' } as Record<Audience, string>,
    newMessage: 'New message',
    editingDraft: (title: string) => `Editing draft: ${title}`,
    unsaved: 'Unsaved changes',
    saved: 'Saved',
    saveDraft: 'Save draft',
    saveAsNew: 'Save as new draft',
    savingDraft: 'Saving…',
    draftSaved: 'Draft saved',
    draftDeleted: 'Draft deleted',
    confirmReplace: 'Replace what you have written with this template?',
    confirmOpenDraft: 'You have unsaved changes. Open this draft anyway?',
    confirmNewMessage: 'Clear the form and start a new message? Unsaved changes will be lost.',
    confirmDeleteDraft: (title: string) => `Delete the draft "${title}"? This cannot be undone.`,
    blanksTitle: 'Still to fill in:',
    blanksHint: 'Replace these before sending, or students will see the brackets.',
    previewTitle: 'Preview in Telegram',
    previewBot: 'DBU Secret',
    previewButton: '✨ Open DBU Secret',
    characters: (used: number, max: number) => `${used}/${max}`,
    stylesTitle: 'Button styles',
    stylesHint: 'Apply a style, adjust it, then save. Nothing changes in the bot until you press Save.',
    styleCurrent: 'Current',
    menuPreviewTitle: 'How the bot menu looks',
    menuPreviewIntro: 'Welcome to DBU Secret',
    menuPreviewSub: 'A space to share stories and perspectives anonymously.',
    menuEmpty: 'No buttons are switched on.',
    previewLanguage: 'Preview language',
    draftFailed: 'Could not save the draft.',
    draftsFailed: 'Could not load saved drafts.',
    deleteFailed: 'Could not delete the draft.',
    primaryOff: 'Keep "Open" or "Write" switched on. The bot needs at least one of them.',
    undoChanges: 'Undo changes',
    searchTemplates: 'Search templates…',
    noTemplatesMatch: 'No templates match your search.',
    searchDrafts: 'Search drafts by title, text, or author…',
    noDraftsMatch: 'No saved drafts match your search.',
    clearSearch: 'Clear search',
  },
  am: {
    templatesTitle: 'ከዝግጁ አብነት ይጀምሩ',
    templatesHint: 'አንዱን ይምረጡና ያስተካክሉት። በ[ቅንፍ] ያሉ ቃላት የሚሞሉ ባዶ ቦታዎች ናቸው።',
    draftsTitle: 'የተቀመጡ ረቂቆች',
    draftsHint: 'ለሁሉም አስተዳዳሪዎች ይታያሉ። ረቂቅ ማስቀመጥ መልእክቱን አይልክም።',
    draftsEmpty: 'እስካሁን የተቀመጠ ረቂቅ የለም። መልእክት ጽፈው "ረቂቅ አስቀምጥ"ን ይጫኑ።',
    draftsLoading: 'ረቂቆች በመጫን ላይ…',
    open: 'ክፈት',
    opened: 'ክፍት ነው',
    delete: 'ሰርዝ',
    untitled: 'ርዕስ የሌለው ረቂቅ',
    editedBy: (who: string | null, when: string) => (who ? `በ${who} ተስተካክሏል · ${when}` : `ተስተካክሏል · ${when}`),
    audience: { all: 'ሁሉም ተጠቃሚዎች', en: 'እንግሊዝኛ', am: 'አማርኛ' } as Record<Audience, string>,
    newMessage: 'አዲስ መልእክት',
    editingDraft: (title: string) => `ረቂቅ በማስተካከል ላይ፦ ${title}`,
    unsaved: 'ያልተቀመጡ ለውጦች',
    saved: 'ተቀምጧል',
    saveDraft: 'ረቂቅ አስቀምጥ',
    saveAsNew: 'እንደ አዲስ ረቂቅ አስቀምጥ',
    savingDraft: 'በማስቀመጥ ላይ…',
    draftSaved: 'ረቂቁ ተቀምጧል',
    draftDeleted: 'ረቂቁ ተሰርዟል',
    confirmReplace: 'የጻፉትን በዚህ አብነት ይተኩት?',
    confirmOpenDraft: 'ያልተቀመጡ ለውጦች አሉ። ቢሆንም ይህን ረቂቅ ይክፈቱ?',
    confirmNewMessage: 'ቅጹን አጽድተው አዲስ መልእክት ይጀምሩ? ያልተቀመጡ ለውጦች ይጠፋሉ።',
    confirmDeleteDraft: (title: string) => `"${title}" የሚለው ረቂቅ ይሰረዝ? ይህ ሊቀለበስ አይችልም።`,
    blanksTitle: 'ገና የሚሞሉ፦',
    blanksHint: 'ከመላክዎ በፊት እነዚህን ይተኩ፤ አለበለዚያ ተማሪዎች ቅንፎቹን ያያሉ።',
    previewTitle: 'በቴሌግራም ላይ ቅድመ እይታ',
    previewBot: 'DBU Secret',
    previewButton: '✨ Open DBU Secret',
    characters: (used: number, max: number) => `${used}/${max}`,
    stylesTitle: 'የቁልፍ ቅጦች',
    stylesHint: 'ቅጥ ይምረጡ፣ ያስተካክሉ፣ ከዚያም ያስቀምጡ። "አስቀምጥ"ን እስኪጫኑ ድረስ ቦቱ አይቀየርም።',
    styleCurrent: 'አሁን ያለው',
    menuPreviewTitle: 'የቦቱ ምናሌ እንዲህ ይታያል',
    menuPreviewIntro: 'ወደ ደብረ ብርሃን ምስጢሮች እንኳን በደህና መጡ',
    menuPreviewSub: 'ልምዶችዎንና ሀሳቦችዎን በስም-አልባነት ያካፍሉ።',
    menuEmpty: 'ምንም ቁልፍ አልበራም።',
    previewLanguage: 'የቅድመ እይታ ቋንቋ',
    draftFailed: 'ረቂቁን ማስቀመጥ አልተቻለም።',
    draftsFailed: 'የተቀመጡ ረቂቆችን መጫን አልተቻለም።',
    deleteFailed: 'ረቂቁን መሰረዝ አልተቻለም።',
    primaryOff: '"ክፈት" ወይም "ጻፍ" ቁልፍ እንደበራ ይቆይ። ቦቱ ቢያንስ አንዱን ይፈልጋል።',
    undoChanges: 'ለውጦችን መልስ',
    searchTemplates: 'አብነቶችን ፈልግ…',
    noTemplatesMatch: 'ከፍለጋዎ ጋር የሚዛመድ አብነት የለም።',
    searchDrafts: 'ረቂቆችን በርዕስ፣ ጽሑፍ ወይም ደራሲ ፈልግ…',
    noDraftsMatch: 'ከፍለጋዎ ጋር የሚዛመድ ረቂቅ የለም።',
    clearSearch: 'ፍለጋውን አጽዳ',
  },
};

export function outreachCopy(lang: Lang) {
  return OUTREACH_COPY[lang];
}

/* ---------- saved drafts ---------- */

interface DraftsOptions {
  token: string | null;
  lang: Lang;
  /* Loads only while the Broadcast page is open. */
  enabled: boolean;
  onUnauthorized: () => void;
  onError: (message: string | null) => void;
}

/* The team's saved drafts, and the calls that change them. */
export function useBroadcastDrafts({ token, lang, enabled, onUnauthorized, onError }: DraftsOptions) {
  const [items, setItems] = useState<BroadcastDraft[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) setItems([]);
    if (!token || !enabled) return;
    let active = true;
    setLoading(true);
    fetch(`${API}/moderation/broadcast/drafts`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? OUTREACH_COPY[lang].draftsFailed);
        if (active) setItems(Array.isArray(body?.items) ? body.items : []);
      })
      .catch((err) => {
        if (active) onError(err instanceof Error ? err.message : OUTREACH_COPY[lang].draftsFailed);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, enabled, lang, onUnauthorized, onError]);

  /* Creates a draft, or updates `id`. Returns the saved draft, or null after reporting why not. */
  const save = useCallback(
    async (input: { title: string; message: string; audience: Audience }, id: string | null) => {
      if (!token) return null;
      onError(null);
      setBusy(true);
      try {
        const res = await fetch(`${API}/moderation/broadcast/drafts${id ? `/${encodeURIComponent(id)}` : ''}`, {
          method: id ? 'PUT' : 'POST',
          headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(input),
        });
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          onUnauthorized();
          return null;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? OUTREACH_COPY[lang].draftFailed);
        const draft = body as BroadcastDraft;
        setItems((prev) => [draft, ...prev.filter((item) => item.id !== draft.id)]);
        return draft;
      } catch (err) {
        onError(err instanceof Error ? err.message : OUTREACH_COPY[lang].draftFailed);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [token, lang, onUnauthorized, onError],
  );

  const remove = useCallback(
    async (id: string) => {
      if (!token) return false;
      onError(null);
      setBusy(true);
      try {
        const res = await fetch(`${API}/moderation/broadcast/drafts/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          onUnauthorized();
          return false;
        }
        // 404: someone else already deleted it, which is what was wanted.
        if (!res.ok && res.status !== 404) throw new Error(body?.error?.message ?? OUTREACH_COPY[lang].deleteFailed);
        setItems((prev) => prev.filter((item) => item.id !== id));
        return true;
      } catch (err) {
        onError(err instanceof Error ? err.message : OUTREACH_COPY[lang].deleteFailed);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [token, lang, onUnauthorized, onError],
  );

  return { items, loading, busy, save, remove };
}

/* ---------- broadcast pieces ---------- */

export function TemplatePicker({
  lang,
  disabled,
  onPick,
}: {
  lang: Lang;
  disabled?: boolean;
  onPick: (template: BroadcastTemplate) => void;
}) {
  const copy = OUTREACH_COPY[lang];
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const visible = !needle
    ? BROADCAST_TEMPLATES
    : BROADCAST_TEMPLATES.filter((template) =>
        `${template.name[lang]} ${template[lang].title} ${template[lang].message}`.toLowerCase().includes(needle),
      );
  return (
    <section className="outreach-block" aria-labelledby="templates-title">
      <div className="outreach-block-head">
        <h3 id="templates-title">{copy.templatesTitle}</h3>
        <p>{copy.templatesHint}</p>
      </div>
      <div className="admin-section-search">
        <AdminSearchField
          value={query}
          onChange={setQuery}
          placeholder={copy.searchTemplates}
          clearLabel={copy.clearSearch}
        />
      </div>
      {visible.length === 0 ? (
        <p className="outreach-empty">{copy.noTemplatesMatch}</p>
      ) : (
        <div className="template-grid">
          {visible.map((template) => (
            <button
              type="button"
              key={template.id}
              className="template-chip"
              disabled={disabled}
              onClick={() => onPick(template)}
              title={template[lang].title}
            >
              <span className="template-chip-icon" aria-hidden="true">{template.icon}</span>
              <span>{template.name[lang]}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function DraftsPanel({
  lang,
  items,
  loading,
  busy,
  openId,
  onOpen,
  onDelete,
}: {
  lang: Lang;
  items: BroadcastDraft[];
  loading: boolean;
  busy: boolean;
  openId: string | null;
  onOpen: (draft: BroadcastDraft) => void;
  onDelete: (draft: BroadcastDraft) => void;
}) {
  const copy = OUTREACH_COPY[lang];
  const am = lang === 'am';
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const visible = !needle
    ? items
    : items.filter((draft) =>
        `${draft.title} ${draft.message} ${draft.updatedBy ?? ''} ${draft.audience}`.toLowerCase().includes(needle),
      );
  return (
    <section className="outreach-block" aria-labelledby="drafts-title">
      <div className="outreach-block-head">
        <h3 id="drafts-title">
          {copy.draftsTitle}
          {items.length > 0 && <span className="outreach-count">{needle ? `${visible.length}/${items.length}` : items.length}</span>}
        </h3>
        <p>{copy.draftsHint}</p>
      </div>
      {items.length > 0 && (
        <div className="admin-section-search">
          <AdminSearchField
            value={query}
            onChange={setQuery}
            placeholder={copy.searchDrafts}
            clearLabel={copy.clearSearch}
          />
        </div>
      )}
      {loading && items.length === 0 ? (
        <p className="outreach-empty" role="status">{copy.draftsLoading}</p>
      ) : items.length === 0 ? (
        <p className="outreach-empty">{copy.draftsEmpty}</p>
      ) : visible.length === 0 ? (
        <p className="outreach-empty">{copy.noDraftsMatch}</p>
      ) : (
        <ul className="draft-list">
          {visible.map((draft) => {
            const open = draft.id === openId;
            const title = draft.title || copy.untitled;
            return (
              <li className="draft-row" key={draft.id} data-open={open}>
                <div className="draft-row-text">
                  <div className="draft-row-title">
                    <strong>{title}</strong>
                    <span className="draft-audience">{copy.audience[draft.audience] ?? draft.audience}</span>
                  </div>
                  {draft.message && <p>{draft.message}</p>}
                  <small>{copy.editedBy(draft.updatedBy, relTime(draft.updatedAt, am))}</small>
                </div>
                <div className="draft-row-actions">
                  <button type="button" className="pill-btn" disabled={open || busy} onClick={() => onOpen(draft)}>
                    {open ? copy.opened : copy.open}
                  </button>
                  <button type="button" className="mod-btn mod-btn-reject" disabled={busy} onClick={() => onDelete(draft)}>
                    {copy.delete}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function BlanksWarning({ lang, blanks }: { lang: Lang; blanks: string[] }) {
  if (blanks.length === 0) return null;
  const copy = OUTREACH_COPY[lang];
  return (
    <div className="blanks-warning" role="status">
      <strong>{copy.blanksTitle}</strong>
      <span className="blanks-list">
        {blanks.map((blank) => (
          <code key={blank}>{blank}</code>
        ))}
      </span>
      <small>{copy.blanksHint}</small>
    </div>
  );
}

/* What students will receive: a bot message with the bold title, the text and the open button. */
export function TelegramPreview({
  lang,
  title,
  message,
  emptyTitle,
  emptyMessage,
}: {
  lang: Lang;
  title: string;
  message: string;
  emptyTitle: string;
  emptyMessage: string;
}) {
  const copy = OUTREACH_COPY[lang];
  return (
    <div className="tg-preview">
      <span className="tg-preview-label">{copy.previewTitle}</span>
      <div className="tg-chat">
        <div className="tg-msg">
          <span className="tg-msg-from">{copy.previewBot}</span>
          <b data-empty={!title.trim()}>{title.trim() || emptyTitle}</b>
          <p data-empty={!message.trim()}>{message.trim() || emptyMessage}</p>
          <span className="tg-msg-time">{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        <div className="tg-keyboard">
          <span className="tg-key">{copy.previewButton}</span>
        </div>
      </div>
    </div>
  );
}

/* ---------- bot button pieces ---------- */

function sameConfig(a: BotMenuConfig, b: BotMenuConfig) {
  return JSON.stringify(a.buttons) === JSON.stringify(b.buttons);
}

export function BotMenuStyles({
  lang,
  current,
  disabled,
  onApply,
}: {
  lang: Lang;
  current: BotMenuConfig;
  disabled?: boolean;
  onApply: (config: BotMenuConfig) => void;
}) {
  const copy = OUTREACH_COPY[lang];
  return (
    <section className="outreach-block" aria-labelledby="styles-title">
      <div className="outreach-block-head">
        <h3 id="styles-title">{copy.stylesTitle}</h3>
        <p>{copy.stylesHint}</p>
      </div>
      <div className="style-grid">
        {BOT_MENU_STYLES.map((style) => {
          const active = sameConfig(style.config, current);
          return (
            <button
              type="button"
              key={style.id}
              className="style-card"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onApply({ buttons: style.config.buttons.map((button) => ({ ...button })) })}
            >
              <span className="style-card-name">
                {style.name[lang]}
                {active && <small>{copy.styleCurrent}</small>}
              </span>
              <span className="style-card-desc">{style.description[lang]}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function BotMenuPreview({ lang, config }: { lang: Lang; config: BotMenuConfig }) {
  const copy = OUTREACH_COPY[lang];
  const [previewLang, setPreviewLang] = useState<Lang>(lang);
  const shown = OUTREACH_COPY[previewLang];
  const rows = botMenuRows(config, previewLang);
  return (
    <div className="tg-preview">
      <div className="tg-preview-top">
        <span className="tg-preview-label">{copy.menuPreviewTitle}</span>
        <div className="admin-seg tg-preview-lang" role="tablist" aria-label={copy.previewLanguage}>
          {(['en', 'am'] as Lang[]).map((key) => (
            <button
              type="button"
              key={key}
              role="tab"
              aria-selected={previewLang === key}
              className="admin-seg-btn"
              onClick={() => setPreviewLang(key)}
            >
              <span>{key === 'en' ? 'English' : 'አማርኛ'}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="tg-chat">
        <div className="tg-msg">
          <span className="tg-msg-from">{copy.previewBot}</span>
          <b>{shown.menuPreviewIntro}</b>
          <p><i>{shown.menuPreviewSub}</i></p>
        </div>
        {rows.length === 0 ? (
          <p className="tg-keyboard-empty">{copy.menuEmpty}</p>
        ) : (
          <div className="tg-keyboard">
            {rows.map((row, index) => (
              <div className="tg-key-row" key={index}>
                {row.map((label, column) => (
                  <span className="tg-key" key={column}>{label}</span>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
