import { useCallback, useEffect, useRef, useState } from 'react';
import { categories } from '../data';
import {
  addOwnConfession,
  clearComposerDraft,
  readAdultOk,
  readComposerDraft,
  writeAdultOk,
  writeComposerDraft,
} from '../storage';
import {
  fetchPublishingSettings,
  prepareAttachment,
  submitConfession,
  type CreatedConfession,
  type PreparedAttachment,
} from '../api';
import { postingLimitMessage } from '../postingLimit';
import { haptic, inTelegram, setClosingConfirmation, useTelegramBack, webApp } from '../telegram';
import { CategoryIcon, IconCheck, IconClose, IconPencil, IconSend, IconShield, IconSparkle, IconTrash } from './Icons';
import { validateAttachment } from '../media';
import { ConfessionMedia } from './ConfessionMedia';

const MIN = 10;
const MAX = 10000;

interface Props {
  lang: 'en' | 'am';
  initialCategory?: string | null;
  onClose: () => void;
  onBackToFeed?: () => void;
  onSent?: () => void;
}

export function Composer({ lang, initialCategory = null, onClose, onBackToFeed, onSent }: Props) {
  const [initialDraft] = useState(() => readComposerDraft());
  const [text, setText] = useState(() => initialDraft?.text ?? '');
  const [category, setCategory] = useState<string | null>(
    () => initialCategory ?? initialDraft?.categorySlug ?? null,
  );
  const [restoredDraft, setRestoredDraft] = useState(() => Boolean(initialDraft?.text));
  const [adultOk, setAdultOk] = useState(() => readAdultOk());
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ status: CreatedConfession['status'] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* Off until the server says it is on, so the button never promises instant publishing by mistake. */
  const [autoPublish, setAutoPublish] = useState(false);
  const [areaHeight, setAreaHeight] = useState(112);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  /* Upload progress from 0 to 1 while a file is on its way to storage. */
  const [progress, setProgress] = useState<number | null>(null);
  /* A finished upload is kept so a resend after a failed submit does not send the file again. */
  const uploadedRef = useRef<{ file: File; prepared: PreparedAttachment; at: number } | null>(null);

  useEffect(() => {
    if (!attachment) { setPreview(null); return; }
    const url = URL.createObjectURL(attachment);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [attachment]);

  useEffect(() => {
    let active = true;
    void fetchPublishingSettings().then((settings) => {
      if (active) setAutoPublish(settings.autoPublish);
    });
    return () => {
      active = false;
    };
  }, []);

  function selectAttachment(file?: File) {
    if (!file || sending) return;
    const problem = validateAttachment(file);
    setAttachmentError(problem);
    if (problem) return;
    setAttachment(file);
    setError(null);
  }

  const trimmed = text.trim();
  const selectedMature = categories.some((c) => c.slug === category && c.mature === true);
  const withinBounds = trimmed.length <= MAX && (trimmed.length >= MIN || Boolean(attachment));
  const valid = withinBounds && !sending && !done && (!selectedMature || adultOk);
  const percent = progress === null ? null : Math.round(progress * 100);
  const sendingLabel =
    percent !== null
      ? lang === 'am' ? `ፋይሉ በመላክ ላይ… ${percent}%` : `Uploading ${percent}%…`
      : lang === 'am' ? 'በመላክ ላይ…' : 'Sending…';
  // A verified Telegram account publishes at once only while Auto-post is on; otherwise, and from a browser,
  // an admin approves the confession first.
  const sendLabel = inTelegram && autoPublish
    ? lang === 'am' ? 'ምስጢርን አትም' : 'Publish anonymously'
    : lang === 'am' ? 'ለግምገማ ላክ' : 'Send for review';

  const submit = useCallback(async () => {
    if (!valid || busyRef.current) return;
    busyRef.current = true;
    setSending(true);
    setError(null);
    haptic('tap');
    try {
      let prepared: PreparedAttachment | undefined;
      if (attachment) {
        const kept = uploadedRef.current;
        if (kept && kept.file === attachment && Date.now() - kept.at < 45 * 60 * 1000) {
          prepared = kept.prepared;
        } else {
          setProgress(0);
          // Whole 5% steps: enough to see it move without re-rendering on every chunk.
          prepared = await prepareAttachment(attachment, (fraction) => setProgress(Math.floor(fraction * 20) / 20));
          if ('upload' in prepared) uploadedRef.current = { file: attachment, prepared, at: Date.now() };
        }
        setProgress(null);
      }
      const created = await submitConfession({ content: trimmed, categorySlug: category, language: lang, ...prepared });
      uploadedRef.current = null;
      const chosen = categories.find((c) => c.slug === category);
      addOwnConfession({
        id: created.id,
        number: created.number,
        content: trimmed,
        category: chosen?.en ?? (lang === 'am' ? 'ሌላ' : 'Other'),
        categoryAm: chosen?.am ?? 'ሌላ',
        categorySlug: category,
        createdAt: created.createdAt,
        status: created.status,
        hasMedia: Boolean(attachment),
      });
      clearComposerDraft();
      setRestoredDraft(false);
      haptic('success');
      setDone({ status: created.status });
      onSent?.();
    } catch (cause) {
      // Keep a finished upload only when the request may never have arrived (a dropped
      // connection or timeout); resending it then returns the confession already made.
      // If the server answered with an error, the next attempt sends the file again.
      const unreachable = cause instanceof TypeError || (cause instanceof DOMException && cause.name === 'TimeoutError');
      if (!unreachable) uploadedRef.current = null;
      const details = cause as { code?: string | null; max?: number | null; minutes?: number | null } | null;
      const limitText = postingLimitMessage(
        { code: details?.code ?? null, max: details?.max ?? null, minutes: details?.minutes ?? null },
        lang,
      );
      setError(limitText ?? (lang === 'am' ? 'መላክ አልተቻለም። እንደገና ይሞክሩ።' : cause instanceof Error ? cause.message : "Couldn't send that. Your draft is still here. Try again."));
      haptic('error');
    } finally {
      busyRef.current = false;
      setSending(false);
      setProgress(null);
    }
  }, [valid, trimmed, category, lang, onSent, attachment]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    setAreaHeight(Math.min(Math.max(el.scrollHeight, 112), Math.round(window.innerHeight * 0.34)));
  }, [text]);

  useEffect(() => {
    const mb = webApp?.MainButton;
    if (!mb) return;
    if (done) {
      mb.hideProgress?.();
      mb.hide();
      return;
    }
    mb.setText(sending ? sendingLabel : sendLabel);
    mb.show();
    if (sending) mb.showProgress?.(false);
    else mb.hideProgress?.();
    if (valid) mb.enable(); else mb.disable();
    const handler = () => void submit();
    mb.onClick(handler);
    return () => {
      mb.offClick(handler);
      mb.hideProgress?.();
      mb.hide();
    };
    // sendingLabel is left out on purpose: the next effect updates the text as
    // an upload advances, without hiding and re-showing the button each time.
  }, [sendLabel, valid, submit, sending, done]);

  useEffect(() => {
    if (sending && !done) webApp?.MainButton?.setText(sendingLabel);
  }, [sending, done, sendingLabel]);

  useEffect(() => {
    if (done) return;
    writeComposerDraft(text, category);
  }, [text, category, done]);

  useEffect(() => {
    const dirty = (trimmed.length > 0 || Boolean(attachment)) && !done;
    setClosingConfirmation(dirty);
    return () => setClosingConfirmation(false);
  }, [trimmed.length, attachment, done]);

  useTelegramBack(true, () => {
    if (!busyRef.current) onClose();
  });

  const remaining = Math.max(0, MIN - trimmed.length);

  return (
    <div
      className="sheet-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'am' ? 'ማሳወቂያ ጻፍ' : 'Write a confession'}
      aria-busy={sending}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busyRef.current) onClose();
        if (event.key !== 'Tab') return;
        const controls = sheetRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), input:not([hidden]):not(:disabled)');
        if (!controls?.length) return;
        const first = controls[0] as HTMLElement | undefined;
        const last = controls[controls.length - 1] as HTMLElement | undefined;
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }}
    >
      <div className="sheet composer-sheet" ref={sheetRef}>
        <div className="sheet-grab" aria-hidden="true" />
        {done ? (
          <div className="success" role="status">
            <div className="success-ring"><IconCheck width={34} height={34} /></div>
            {done.status === 'published' ? (
              <>
                <h2>{lang === 'am' ? 'ታትሟል' : 'Published'}</h2>
                <p>
                  {lang === 'am'
                    ? 'ምስጢርዎ ወዲያውኑ ታትሟል። ህጎቹን በመጣሱ ሪፖርት ከተደረገ አስተዳዳሪዎች ሊያስወግዱት ይችላሉ።'
                    : 'Your confession is live now. Admins may remove it if it is reported for breaking the rules.'}
                </p>
              </>
            ) : inTelegram ? (
              <>
                <h2>{lang === 'am' ? 'ለግምገማ ተልኳል' : 'Sent for review'}</h2>
                <p>
                  {lang === 'am'
                    ? 'አስተዳዳሪ ከመታተሙ በፊት ይመለከተዋል። ሲታተም ቦቱ መልእክት ይልክልዎታል።'
                    : 'An admin will check it before it appears. The bot will message you when it is published.'}
                </p>
              </>
            ) : (
              <>
                <h2>{lang === 'am' ? 'ለግምገማ ተልኳል' : 'Sent for review'}</h2>
                <p>
                  {lang === 'am'
                    ? `ከአሳሽ የተላኩ ምስጢሮች ከመታተማቸው በፊት በአስተዳዳሪ ይገመገማሉ።${autoPublish ? ' በቴሌግራም ከከፈቱት የሚልኩት ምስጢር ወዲያውኑ ይታተማል።' : ''}`
                    : `Confessions sent from a browser are checked by an admin before they appear.${autoPublish ? ' Open the app in Telegram to publish instantly.' : ''}`}
                </p>
              </>
            )}
            <button type="button" className="primary" autoFocus onClick={onBackToFeed ?? onClose}>
              {lang === 'am' ? 'ወደ ዜና ተመለስ' : 'Back to feed'}
            </button>
          </div>
        ) : (
          <>
            <div className="sheet-head cx-head">
              <button type="button" className="icon-btn cx-close-btn" disabled={sending} onClick={onClose} aria-label="Close" autoFocus>
                <IconClose width={18} height={18} />
              </button>
              <div className="cx-head-title">
                <span className="cx-head-badge" aria-hidden="true">
                  <IconPencil width={14} height={14} />
                </span>
                <span className="sheet-title">{lang === 'am' ? 'አዲስ ማሳወቂያ' : 'New confession'}</span>
              </div>
              <span className="sheet-anon-note cx-anon-pill">
                <IconShield width={13} height={13} />
                <span>{lang === 'am' ? 'ስም-አልባ' : 'Anonymous'}</span>
              </span>
            </div>

            <div className="sheet-body cx-body">
              <div className="field composer-field cx-editor-card">
                <div className="cx-editor-top">
                  <span className="cx-editor-kicker">
                    <IconSparkle width={13} height={13} />
                    <span>{lang === 'am' ? 'በነጻነት ይጻፉ' : 'Share honestly'}</span>
                  </span>
                  <span
                    className="cx-ready-pill"
                    data-ready={remaining <= 0 || Boolean(attachment) || undefined}
                  >
                    {remaining <= 0 || attachment ? (
                      <>
                        <IconCheck width={12} height={12} />
                        <span>{lang === 'am' ? 'ዝግጁ' : 'Ready'}</span>
                      </>
                    ) : (
                      <span>{lang === 'am' ? `${trimmed.length}/${MIN}` : `${trimmed.length}/${MIN} min`}</span>
                    )}
                  </span>
                </div>
                <textarea
                  ref={areaRef}
                  value={text}
                  disabled={sending}
                  maxLength={MAX}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={lang === 'am' ? 'መግለጫ ጻፍ… ፎቶ ወይም ቪዲዮ ካከሉ ጽሑፉ አማራጭ ነው።' : 'What is on your mind? Add a photo or video too if you want…'}
                  aria-label="Confession text"
                  aria-describedby="caption-help"
                  style={{ height: areaHeight }}
                />
                <input ref={imageRef} hidden type="file" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Choose image" onChange={(e) => { selectAttachment(e.target.files?.[0]); e.target.value = ''; }} />
                <input ref={videoRef} hidden type="file" accept="video/mp4,video/webm,video/quicktime,.mov" aria-label="Choose video" onChange={(e) => { selectAttachment(e.target.files?.[0]); e.target.value = ''; }} />
                <div className="cx-tools">
                  <button type="button" className="cx-tool" disabled={sending} onClick={() => imageRef.current?.click()} title={lang === 'am' ? 'JPG, PNG, WebP, GIF · እስከ 10 MB' : 'JPG, PNG, WebP, GIF · up to 10 MB'}>
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 16 5-5 4 4 3-3 6 6"/></svg>
                    <span>{lang === 'am' ? 'ፎቶ' : 'Photo'}</span>
                    <small>10 MB</small>
                  </button>
                  <button type="button" className="cx-tool" disabled={sending} onClick={() => videoRef.current?.click()} title={lang === 'am' ? 'MP4, MOV, WebM · እስከ 20 MB' : 'MP4, MOV, WebM · up to 20 MB'}>
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3.5"/><path d="m10.5 9.5 4 2.5-4 2.5z"/></svg>
                    <span>{lang === 'am' ? 'ቪዲዮ' : 'Video'}</span>
                    <small>20 MB</small>
                  </button>
                </div>
                {attachment && preview && (
                  <div className="attachment-preview">
                    <ConfessionMedia key={preview} media={{ type: attachment.type.startsWith('image/') ? 'image' : 'video', url: preview }} description="Your attachment preview" lang={lang} />
                    <div className="attachment-details">
                      <span>
                        <strong>{attachment.name}</strong>
                        <small>
                          {(attachment.size / 1024 / 1024).toFixed(1)} MB ·{' '}
                          {percent !== null
                            ? lang === 'am' ? `በመላክ ላይ ${percent}%` : `Uploading ${percent}%`
                            : lang === 'am' ? 'ተያይዟል' : 'Ready'}
                        </small>
                        {percent !== null && (
                          <progress
                            className="attachment-progress"
                            value={percent}
                            max={100}
                            aria-label={lang === 'am' ? 'የፋይሉ መላክ ሂደት' : 'Upload progress'}
                          />
                        )}
                      </span>
                      <button type="button" className="ghost" disabled={sending} onClick={() => { setAttachment(null); setAttachmentError(null); }}>
                        {lang === 'am' ? 'አስወግድ' : 'Remove'}
                      </button>
                    </div>
                  </div>
                )}
                {attachmentError && <p className="attachment-error" role="alert">{attachmentError}</p>}
                <div className="field-foot">
                  <span id="caption-help" data-ready={remaining <= 0 || Boolean(attachment)}>
                    {remaining > 0 && !attachment
                      ? (lang === 'am' ? `ቢያንስ ${remaining} ፊደል ቀርቷል` : `${remaining} more characters needed`)
                      : remaining > 0
                        ? (trimmed.length === 0
                            ? (lang === 'am' ? 'ሚዲያው ብቻውን ለመላክ ዝግጁ ነው' : 'Media-only post ready')
                            : (lang === 'am' ? 'መግለጫው አማራጭ ነው' : 'Caption is optional'))
                      : trimmed.length >= 450
                        ? (lang === 'am'
                            ? `ለመላክ ዝግጁ · ~${Math.max(1, Math.round(trimmed.split(/\s+/).length / 200))} ደቂቃ ንባብ`
                            : `Ready · ~${Math.max(1, Math.round(trimmed.split(/\s+/).length / 200))} min read`)
                        : (lang === 'am' ? 'ለመላክ ዝግጁ' : 'Ready to send')}
                  </span>
                  <div className="field-foot-right">
                    {(restoredDraft || text.trim().length > 0) && (
                      <button
                        type="button"
                        className="draft-clear-btn cx-clear-btn"
                        disabled={sending}
                        onClick={() => {
                          haptic('tap');
                          clearComposerDraft();
                          setText('');
                          setCategory(initialCategory);
                          setRestoredDraft(false);
                        }}
                      >
                        <IconTrash width={13} height={13} />
                        <span>
                          {restoredDraft
                            ? (lang === 'am' ? 'ረቂቅ አጽዳ' : 'Clear draft')
                            : (lang === 'am' ? 'አጽዳ' : 'Clear')}
                        </span>
                      </button>
                    )}
                    <span className="field-counter" data-limit={trimmed.length >= MAX - 200 || undefined}>
                      {trimmed.length.toLocaleString()} / {MAX.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="label cx-label">
                <span>{lang === 'am' ? 'ምድብ' : 'Category'}</span>
                <small>{lang === 'am' ? 'አማራጭ' : 'Optional'}</small>
              </div>
              <div className="cat-grid">
                {categories.map((c) => (
                  <button
                    type="button"
                    key={c.slug}
                    className="cat-btn"
                    disabled={sending}
                    data-active={category === c.slug}
                    data-cat={c.slug}
                    data-mature={c.mature || undefined}
                    aria-pressed={category === c.slug}
                    onClick={() => { haptic('tap'); setCategory(category === c.slug ? null : c.slug); }}
                  >
                    <span className="cx-cat-icon" aria-hidden="true">
                      <CategoryIcon slug={c.slug} width={14} height={14} />
                    </span>
                    <span>{lang === 'am' ? c.am : c.en}</span>
                    {c.mature && <b className="cat-18">18+</b>}
                  </button>
                ))}
              </div>

              {selectedMature && !adultOk && (
                <div className="mature-confirm" role="alert">
                  <strong>{lang === 'am' ? 'የ18+ ምድብ' : '18+ board'}</strong>
                  <p>{lang === 'am' ? 'ይህ ምድብ የጾታ ይዘት ሊኖረው ይችላል። 18 ዓመት መሙላትዎን ያረጋግጡ።' : 'This board can contain mature content. Please confirm you are 18 or older.'}</p>
                  <div className="mature-confirm-actions">
                    <button type="button" className="ghost" onClick={() => setCategory(null)}>{lang === 'am' ? 'ሰርዝ' : 'Cancel'}</button>
                    <button type="button" className="primary" onClick={() => { writeAdultOk(); setAdultOk(true); haptic('success'); }}>{lang === 'am' ? '18 ዓመት ሞልቻለሁ' : 'I am 18 or older'}</button>
                  </div>
                </div>
              )}

              <div className="cx-privacy">
                <span className="cx-privacy-badge" aria-hidden="true">
                  <IconShield width={16} height={16} />
                </span>
                <p>
                  <strong>{lang === 'am' ? 'የቴሌግራም ስምህ፣ ፎቶህ እና መታወቂያህ አይታተሙም።' : 'Your Telegram name, photo and ID are never shown.'}</strong>
                  <span>{lang === 'am' ? 'ስም አይጥቀስ · ማስፈራሪያ አይፈቀድም · ችግር ያለበትን ልጥፍ አሳውቅ' : 'No names · No threats · Report problem posts'}</span>
                </p>
              </div>
            </div>

            {error && <div className="sheet-alert"><div className="hint-box" role="alert"><IconClose width={16} height={16} /><span>{error}</span></div></div>}

            <div className="sheet-foot">
              <button type="button" className="ghost" disabled={sending} onClick={onClose}>{lang === 'am' ? 'ሰርዝ' : 'Cancel'}</button>
              <button type="button" className="primary" disabled={!valid} onClick={() => void submit()} data-busy={sending} aria-busy={sending}>
                {sending ? <span className="spinner" aria-hidden="true" /> : <IconSend width={17} height={17} />}
                <span>{sending ? sendingLabel : sendLabel}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
