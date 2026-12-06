import { useEffect, useRef, useState } from 'react';
import { reportConfession } from '../api';
import type { Confession } from '../data';
import { addUserReport } from '../storage';
import { haptic, useTelegramBack } from '../telegram';
import { IconCheck, IconClose, IconFlag, IconShield } from './Icons';

export interface ReportReasonOption {
  id: string;
  en: string;
  descEn: string;
  am: string;
  descAm: string;
}

export const REPORT_REASONS: ReportReasonOption[] = [
  {
    id: 'identifies',
    en: 'Identifies someone',
    descEn: 'Includes names, dorm numbers, phone numbers, or clear personal clues',
    am: 'ማንነትን ይገልጻል',
    descAm: 'ስም፣ የዶርም ቁጥር፣ ስልክ ቁጥር ወይም ሰውን የሚለይ ዝርዝር ይዟል',
  },
  {
    id: 'harassment',
    en: 'Harassment or hate',
    descEn: 'Targets, bullies, threatens, or demeans a person or group',
    am: 'ስድብ ወይም ማስፈራሪያ',
    descAm: 'አንድን ሰው ወይም ቡድን ያነጣጠረ ትንኮሳ፣ ስድብ ወይም ጥቃት',
  },
  {
    id: 'spam',
    en: 'Spam or advertising',
    descEn: 'Promotions, repeated links, scams, or unrelated solicitation',
    am: 'ስፓም ወይም ማስታወቂያ',
    descAm: 'ማስታወቂያ፣ ተደጋጋሚ አገናኝ ወይም ማጭበርበር',
  },
  {
    id: 'explicit',
    en: 'Explicit or 18+ violation',
    descEn: 'Graphic sexual content outside the 18+ board or non-consensual media',
    am: 'ጸያፍ ወይም ከ18+ ውጪ',
    descAm: 'ከ18+ ሰሌዳ ውጪ የሆነ ጸያፍ ይዘት ወይም ያለፈቃድ የተለጠፈ ሚዲያ',
  },
  {
    id: 'harmful',
    en: 'Harmful or dangerous',
    descEn: 'Encourages self-harm, violence, or illegal activity',
    am: 'ጎጂ ወይም አደገኛ ይዘት',
    descAm: 'ራስን መጉዳት፣ ጥቃት ወይም ህገ-ወጥ ድርጊትን ያበረታታል',
  },
  {
    id: 'offtopic',
    en: 'Off-topic or duplicate',
    descEn: 'Misplaced post, repeated confession, or unreadable filler',
    am: 'ከርዕስ ውጪ ወይም ተደጋጋሚ',
    descAm: 'ተደጋጋሚ ልጥፍ ወይም ከርዕስ ውጪ የሆነ ጽሑፍ',
  },
];

interface Props {
  confession: Confession;
  lang: 'en' | 'am';
  onClose: () => void;
  onSubmitted: () => void;
}

const copy = {
  en: {
    title: 'Report confession',
    subtitle: (num: string, cat: string) => `${num} · ${cat}`,
    prompt: 'Select why this post should be reviewed',
    noteLabel: 'Additional details (optional)',
    notePlaceholder: 'Share extra context for moderators…',
    reassure: 'Reports stay anonymous. Staff review flagged posts within the hour.',
    cancel: 'Cancel',
    submit: 'Submit report',
    submitting: 'Sending…',
    failed: 'Could not submit the report. Check your connection and try again.',
    close: 'Close',
    doneTitle: 'Report received',
    doneCopy: (num: string, reason: string) =>
      `Moderators will review ${num} for “${reason}”. Thank you for keeping campus safe.`,
    doneBtn: 'Done',
  },
  am: {
    title: 'ልጥፉን አሳውቅ',
    subtitle: (num: string, cat: string) => `${num} · ${cat}`,
    prompt: 'ይህ ልጥፍ ለምን መገምገም እንዳለበት ይምረጡ',
    noteLabel: 'ተጨማሪ ማብራሪያ (አማራጭ)',
    notePlaceholder: 'ለአስተዳዳሪዎች ተጨማሪ መረጃ ይጻፉ…',
    reassure: 'ማሳወቂያዎ በስም-አልባ ይቀመጣል። አስተዳዳሪዎች በአንድ ሰዓት ውስጥ ይገመግሙታል።',
    cancel: 'ሰርዝ',
    submit: 'አሳውቅ',
    submitting: 'በመላክ ላይ…',
    failed: 'ሪፖርቱን መላክ አልተቻለም። ግንኙነትዎን ያረጋግጡና እንደገና ይሞክሩ።',
    close: 'ዘጋ',
    doneTitle: 'ሪፖርትዎ ደርሷል',
    doneCopy: (num: string, reason: string) =>
      `አስተዳዳሪዎች ${num}ን («${reason}») ይገመግሙታል። ስለ እገዛዎ እናመሰግናለን።`,
    doneBtn: 'እሺ',
  },
};

export function ReportSheet({ confession, lang, onClose, onSubmitted }: Props) {
  const c = copy[lang];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedReason, setSubmittedReason] = useState<ReportReasonOption | null>(null);
  const onSubmittedRef = useRef(onSubmitted);
  onSubmittedRef.current = onSubmitted;

  const dismiss = () => {
    if (submittedReason) onSubmittedRef.current();
    else onClose();
  };

  useTelegramBack(true, dismiss);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (submittedReason) onSubmittedRef.current();
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, submittedReason]);

  useEffect(() => {
    if (!submittedReason) return;
    const timer = window.setTimeout(() => onSubmittedRef.current(), 1650);
    return () => window.clearTimeout(timer);
  }, [submittedReason]);

  const num = `#${String(confession.number).padStart(4, '0')}`;
  const cat = lang === 'am' ? confession.categoryAm : confession.category;
  const chosen = REPORT_REASONS.find((r) => r.id === selectedId) ?? null;

  const submit = async () => {
    if (!chosen || sending || submittedReason) return;
    setSending(true);
    setError(null);
    const trimmed = note.trim() || undefined;
    try {
      if (!confession.id.startsWith('demo-')) {
        await reportConfession({
          confessionId: confession.id,
          reason: chosen.id,
          note: trimmed,
        });
      }
      addUserReport({
        id: `ur-${confession.id}-${Date.now()}`,
        confessionId: confession.id,
        number: confession.number,
        category: confession.category,
        categoryAm: confession.categoryAm,
        content: confession.content,
        reasonId: chosen.id,
        reasonEn: chosen.en,
        reasonAm: chosen.am,
        note: trimmed,
        createdAt: new Date().toISOString(),
      });
      haptic('success');
      setSubmittedReason(chosen);
    } catch {
      setError(c.failed);
      haptic('error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="sheet-overlay report-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={submittedReason ? c.doneTitle : c.title}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="sheet report-sheet">
        <div className="report-grab" aria-hidden="true" />
        {submittedReason ? (
          <div className="report-done" role="status" aria-live="polite">
            <div className="report-done-ring" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width="34"
                height="34"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path className="report-done-check" d="m5 12.5 4.5 4.5L19 7" />
              </svg>
            </div>
            <h2>{c.doneTitle}</h2>
            <p>{c.doneCopy(num, lang === 'am' ? submittedReason.am : submittedReason.en)}</p>
            <button type="button" className="report-done-btn" autoFocus onClick={onSubmitted}>
              {c.doneBtn}
            </button>
          </div>
        ) : (
          <>
        <header className="report-sheet-head">
          <span className="report-sheet-badge" aria-hidden="true">
            <IconFlag width={18} height={18} />
          </span>
          <div className="report-sheet-titles">
            <h2>{c.title}</h2>
            <p>{c.subtitle(num, cat)}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={c.close}>
            <IconClose width={18} height={18} />
          </button>
        </header>

        <div className="sheet-body report-sheet-body">
          <p className="report-excerpt">“{confession.content}”</p>

          <p className="report-prompt">{c.prompt}</p>

          <div className="report-reasons" role="radiogroup" aria-label={c.prompt}>
            {REPORT_REASONS.map((option) => {
              const active = selectedId === option.id;
              return (
                <button
                  type="button"
                  key={option.id}
                  role="radio"
                  aria-checked={active}
                  className="report-reason-btn"
                  data-selected={active}
                  onClick={() => {
                    haptic('tap');
                    setSelectedId(option.id);
                  }}
                >
                  <span className="report-reason-copy">
                    <strong>{lang === 'am' ? option.am : option.en}</strong>
                    <small>{lang === 'am' ? option.descAm : option.descEn}</small>
                  </span>
                  <span className="report-radio" aria-hidden="true">
                    {active && <IconCheck width={13} height={13} />}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="report-note-wrap">
            <span>{c.noteLabel}</span>
            <textarea
              rows={2}
              maxLength={240}
              value={note}
              placeholder={c.notePlaceholder}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          <p className="report-reassure">
            <IconShield width={14} height={14} />
            <span>{c.reassure}</span>
          </p>
          {error && <p className="report-error" role="alert">{error}</p>}
        </div>

        <footer className="report-sheet-foot">
          <button type="button" className="report-btn-cancel" onClick={onClose}>
            {c.cancel}
          </button>
          <button
            type="button"
            className="report-btn-submit"
            disabled={!chosen || sending}
            onClick={() => void submit()}
          >
            {sending ? c.submitting : c.submit}
          </button>
        </footer>
          </>
        )}
      </div>
    </div>
  );
}
