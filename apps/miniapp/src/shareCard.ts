import type { Confession } from './data';
import { categories, isMature } from './data';
import { BOT_USERNAME } from './telegram';

export type ShareCardThemeId = 'paper' | 'pine' | 'night';

export interface ShareCardThemeOption {
  id: ShareCardThemeId;
  en: string;
  am: string;
  swatchBg: string;
  swatchFg: string;
}

export const SHARE_CARD_THEMES: ShareCardThemeOption[] = [
  { id: 'paper', en: 'Warm Paper', am: 'ሞቅ ያለ ወረቀት', swatchBg: '#f8f5ee', swatchFg: '#245d43' },
  { id: 'pine', en: 'Pine', am: 'ጥድ አረንጓዴ', swatchBg: '#193d2d', swatchFg: '#f8f5ee' },
  { id: 'night', en: 'Night Ink', am: 'የምሽት ቀለም', swatchBg: '#161512', swatchFg: '#6ec199' },
];

interface ThemePalette {
  bgTop: string;
  bgBottom: string;
  cardBg: string;
  cardBorder: string;
  divider: string;
  heading: string;
  body: string;
  muted: string;
  accent: string;
  accentSoft: string;
  badgeBg: string;
  badgeText: string;
  matureBg: string;
  matureText: string;
  lightCat: boolean;
}

const PALETTES: Record<ShareCardThemeId, ThemePalette> = {
  paper: {
    bgTop: '#f3efe5',
    bgBottom: '#e7e0d0',
    cardBg: '#ffffff',
    cardBorder: 'rgba(28, 25, 20, 0.11)',
    divider: 'rgba(28, 25, 20, 0.09)',
    heading: '#14120e',
    body: '#1c1914',
    muted: '#6b6457',
    accent: '#245d43',
    accentSoft: 'rgba(36, 93, 67, 0.1)',
    badgeBg: '#f4f0e6',
    badgeText: '#1c1914',
    matureBg: 'rgba(180, 60, 53, 0.12)',
    matureText: '#a8332c',
    lightCat: true,
  },
  pine: {
    bgTop: '#132e22',
    bgBottom: '#1c4432',
    cardBg: '#183b2b',
    cardBorder: 'rgba(248, 245, 238, 0.16)',
    divider: 'rgba(248, 245, 238, 0.13)',
    heading: '#f8f5ee',
    body: '#f2ede1',
    muted: '#b9cfc2',
    accent: '#86d4ad',
    accentSoft: 'rgba(134, 212, 173, 0.14)',
    badgeBg: 'rgba(248, 245, 238, 0.1)',
    badgeText: '#f8f5ee',
    matureBg: 'rgba(240, 139, 126, 0.18)',
    matureText: '#ffb3a8',
    lightCat: false,
  },
  night: {
    bgTop: '#11100e',
    bgBottom: '#1b1915',
    cardBg: '#1e1c18',
    cardBorder: 'rgba(235, 229, 216, 0.14)',
    divider: 'rgba(235, 229, 216, 0.11)',
    heading: '#f8f5ee',
    body: '#ebe5d8',
    muted: '#a29a8a',
    accent: '#6ec199',
    accentSoft: 'rgba(110, 193, 153, 0.14)',
    badgeBg: 'rgba(235, 229, 216, 0.08)',
    badgeText: '#f8f5ee',
    matureBg: 'rgba(240, 139, 126, 0.18)',
    matureText: '#f08b7e',
    lightCat: false,
  },
};

const CAT_COLORS: Record<string, { light: string; dark: string }> = {
  school: { light: '#2b5eb3', dark: '#7ca7ef' },
  'love-relationships': { light: '#b83d63', dark: '#ee89a5' },
  friendship: { light: '#237a57', dark: '#6ec199' },
  personal: { light: '#6f49b8', dark: '#b499ec' },
  career: { light: '#9e6514', dark: '#e2b165' },
  funny: { light: '#c45c1c', dark: '#f09e67' },
  crush: { light: '#b83d63', dark: '#ee89a5' },
  sex: { light: '#a33245', dark: '#e67d8e' },
  family: { light: '#2f7d6e', dark: '#6bc4b2' },
  money: { light: '#8a6d1b', dark: '#dfb95a' },
  faith: { light: '#4b6cb7', dark: '#85a4ed' },
  other: { light: '#6b6457', dark: '#a29a8a' },
};

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;

function loadBrandLogo(): Promise<HTMLImageElement | null> {
  if (!cachedLogoPromise) {
    cachedLogoPromise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = '/dbu-secret-logo.png';
    });
  }
  return cachedLogoPromise;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapParagraphs(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): { lines: string[]; truncated: boolean } {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  let truncated = false;

  const pushWrappedWord = (token: string, currentLine: string): string => {
    const candidate = currentLine ? `${currentLine} ${token}` : token;
    if (ctx.measureText(candidate).width <= maxWidth) {
      return candidate;
    }

    if (currentLine) {
      lines.push(currentLine);
      if (lines.length >= maxLines) {
        truncated = true;
        return '';
      }
    }

    if (ctx.measureText(token).width <= maxWidth) {
      return token;
    }

    // Break an extra-long unspaced token cleanly across lines.
    let chunk = '';
    for (const ch of Array.from(token)) {
      if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
        lines.push(chunk);
        chunk = ch;
        if (lines.length >= maxLines) {
          truncated = true;
          return '';
        }
      } else {
        chunk += ch;
      }
    }
    return chunk;
  };

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const raw = (paragraphs[pIdx] ?? '').trim();
    if (!raw) {
      if (lines.length > 0 && lines[lines.length - 1] !== '' && lines.length < maxLines - 1) {
        lines.push('');
      }
      continue;
    }

    const words = raw.split(/\s+/);
    let current = '';
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const word = words[wIdx];
      if (!word) continue;
      current = pushWrappedWord(word, current);
      if (truncated) {
        // Check if there was still remaining text in this or subsequent paragraphs.
        break;
      }
    }

    if (!truncated && current) {
      lines.push(current);
      if (lines.length >= maxLines && (pIdx < paragraphs.length - 1)) {
        const hasMoreText = paragraphs.slice(pIdx + 1).some((p) => p.trim().length > 0);
        if (hasMoreText) truncated = true;
      }
    }

    if (truncated) break;

    if (pIdx < paragraphs.length - 1 && lines.length < maxLines - 1) {
      lines.push('');
    }
  }

  // Trim trailing blank line if truncation stopped on a spacer.
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1] ?? '';
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}…`;
  }

  return { lines, truncated };
}

function chooseTypography(text: string) {
  const len = text.trim().length;
  const lineBreaks = (text.match(/\n/g) ?? []).length;
  const effectiveLen = len + lineBreaks * 42;

  if (effectiveLen <= 140) {
    return { fontSize: 46, lineHeight: 68, maxLines: 10 };
  }
  if (effectiveLen <= 280) {
    return { fontSize: 40, lineHeight: 59, maxLines: 12 };
  }
  if (effectiveLen <= 520) {
    return { fontSize: 34, lineHeight: 50, maxLines: 15 };
  }
  return { fontSize: 30, lineHeight: 44, maxLines: 17 };
}

export interface RenderedShareCard {
  blob: Blob;
  dataUrl: string;
  filename: string;
}

export async function renderConfessionShareCard(options: {
  confession: Confession;
  authorName: string;
  lang: 'en' | 'am';
  theme: ShareCardThemeId;
}): Promise<RenderedShareCard> {
  const { confession, authorName, lang, theme } = options;
  const p = PALETTES[theme];

  try {
    await document.fonts?.ready;
  } catch {
    // Proceed cleanly if FontFaceSet readiness is unavailable.
  }

  const logo = await loadBrandLogo();

  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable');
  }

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, p.bgTop);
  bgGrad.addColorStop(1, p.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle corner warmth / tonal depth
  const glow = ctx.createRadialGradient(W * 0.85, H * 0.14, 20, W * 0.85, H * 0.14, 540);
  glow.addColorStop(0, p.accentSoft);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Inner editorial card
  const cardX = 64;
  const cardY = 68;
  const cardW = W - cardX * 2;
  const cardH = H - cardY * 2;

  ctx.save();
  ctx.shadowColor = theme === 'paper' ? 'rgba(20, 18, 14, 0.10)' : 'rgba(0, 0, 0, 0.34)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 18;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 38);
  ctx.fillStyle = p.cardBg;
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 38);
  ctx.strokeStyle = p.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const padX = 72;
  const contentX = cardX + padX;
  const contentW = cardW - padX * 2;

  // --- Header: Brand Logo + DBU Secret + Number ---
  const headerY = cardY + 62;
  const logoSize = 72;

  ctx.save();
  ctx.beginPath();
  ctx.arc(contentX + logoSize / 2, headerY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (logo) {
    ctx.drawImage(logo, contentX, headerY, logoSize, logoSize);
  } else {
    ctx.fillStyle = p.accent;
    ctx.fillRect(contentX, headerY, logoSize, logoSize);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px "Fraunces", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('D', contentX + logoSize / 2, headerY + logoSize / 2 + 2);
  }
  ctx.restore();

  ctx.beginPath();
  ctx.arc(contentX + logoSize / 2, headerY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
  ctx.strokeStyle = p.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand title & campus subtitle
  const brandTextX = contentX + logoSize + 20;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = p.heading;
  ctx.font = '700 32px "Fraunces", Georgia, serif';
  ctx.fillText('DBU Secret', brandTextX, headerY + 4);

  ctx.fillStyle = p.muted;
  ctx.font = '500 21px "Plus Jakarta Sans", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(
    lang === 'am' ? 'ደብረ ብርሃን ዩኒቨርሲቲ · @' + BOT_USERNAME : `Debre Birhan University · @${BOT_USERNAME}`,
    brandTextX,
    headerY + 43,
  );

  // Right-aligned confession number (+ optional 18+ badge)
  const numLabel = `#${String(confession.number).padStart(4, '0')}`;
  ctx.font = '600 24px "JetBrains Mono", monospace';
  const numMetrics = ctx.measureText(numLabel);
  const numPadX = 18;
  const numBoxW = numMetrics.width + numPadX * 2;
  const numBoxH = 44;
  const numBoxX = contentX + contentW - numBoxW;
  const numBoxY = headerY + 14;

  drawRoundedRect(ctx, numBoxX, numBoxY, numBoxW, numBoxH, 12);
  ctx.fillStyle = p.badgeBg;
  ctx.fill();
  ctx.fillStyle = p.badgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numLabel, numBoxX + numBoxW / 2, numBoxY + numBoxH / 2 + 1);

  const mature = isMature(confession);
  if (mature) {
    const mLabel = '18+';
    ctx.font = '700 20px "JetBrains Mono", monospace';
    const mW = ctx.measureText(mLabel).width + 26;
    const mX = numBoxX - mW - 10;
    drawRoundedRect(ctx, mX, numBoxY, mW, numBoxH, 12);
    ctx.fillStyle = p.matureBg;
    ctx.fill();
    ctx.fillStyle = p.matureText;
    ctx.fillText(mLabel, mX + mW / 2, numBoxY + numBoxH / 2 + 1);
  }

  // Divider line below brand header
  const topDividerY = headerY + logoSize + 34;
  ctx.strokeStyle = p.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(contentX, topDividerY);
  ctx.lineTo(contentX + contentW, topDividerY);
  ctx.stroke();

  // --- Topic & Time Metadata Row ---
  const slug =
    categories.find((c) => c.en === confession.category || c.am === confession.categoryAm)?.slug ?? 'other';
  const catTone = CAT_COLORS[slug] ?? { light: '#6b6457', dark: '#a29a8a' };
  const catColor = p.lightCat ? catTone.light : catTone.dark;
  const topicLabel = lang === 'am' ? confession.categoryAm : confession.category;

  const metaY = topDividerY + 34;
  ctx.beginPath();
  ctx.arc(contentX + 7, metaY + 12, 7, 0, Math.PI * 2);
  ctx.fillStyle = catColor;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = catColor;
  ctx.font = '700 24px "Plus Jakarta Sans", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(topicLabel, contentX + 26, metaY);

  ctx.textAlign = 'right';
  ctx.fillStyle = p.muted;
  ctx.font = '500 21px "Plus Jakarta Sans", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(confession.createdAt, contentX + contentW, metaY + 2);

  // --- Confession Body Text ---
  const typo = chooseTypography(confession.content);
  ctx.font = `500 ${typo.fontSize}px "Plus Jakarta Sans", "Noto Sans Ethiopic", -apple-system, sans-serif`;
  const { lines, truncated } = wrapParagraphs(ctx, confession.content, contentW, typo.maxLines);

  const footerH = 148;
  const bodyTopMin = metaY + 60;
  const bodyBottomMax = cardY + cardH - footerH - (truncated ? 44 : 18);
  const availableBodyH = Math.max(200, bodyBottomMax - bodyTopMin);
  const blockH = lines.length * typo.lineHeight;
  const startY =
    blockH < availableBodyH
      ? bodyTopMin + Math.min(72, Math.floor((availableBodyH - blockH) * 0.34))
      : bodyTopMin;

  // Decorative subtle opening quotation mark in editorial serif
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '700 96px "Fraunces", Georgia, serif';
  ctx.fillStyle = p.accentSoft;
  ctx.fillText('“', contentX - 8, bodyTopMin - 28);
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = p.body;
  ctx.font = `500 ${typo.fontSize}px "Plus Jakarta Sans", "Noto Sans Ethiopic", -apple-system, sans-serif`;

  lines.forEach((line, idx) => {
    const y = startY + idx * typo.lineHeight;
    if (y + typo.lineHeight <= bodyBottomMax + 12) {
      ctx.fillText(line, contentX, y);
    }
  });

  if (truncated) {
    ctx.fillStyle = p.accent;
    ctx.font = '600 22px "Plus Jakarta Sans", "Noto Sans Ethiopic", sans-serif';
    ctx.fillText(
      lang === 'am' ? `ሙሉውን በ @${BOT_USERNAME} ያንብቡ` : `Read full confession on @${BOT_USERNAME}`,
      contentX,
      cardY + cardH - footerH - 36,
    );
  }

  // --- Bottom Footer Attribution ---
  const footDividerY = cardY + cardH - footerH + 14;
  ctx.strokeStyle = p.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(contentX, footDividerY);
  ctx.lineTo(contentX + contentW, footDividerY);
  ctx.stroke();

  const totalReactions =
    confession.reactions.like +
    confession.reactions.dislike +
    confession.reactions.haha +
    confession.reactions.sad +
    confession.reactions.cry;

  const footTextY = footDividerY + 32;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = p.heading;
  ctx.font = '600 24px "Plus Jakarta Sans", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(authorName, contentX, footTextY);

  ctx.fillStyle = p.muted;
  ctx.font = '500 21px "Plus Jakarta Sans", "Noto Sans Ethiopic", sans-serif';
  const engagementText =
    lang === 'am'
      ? `${totalReactions} ምላሾች · ${confession.comments} አስተያየቶች`
      : `${totalReactions} reactions · ${confession.comments} comments`;
  ctx.fillText(engagementText, contentX, footTextY + 36);

  // Right pill/handle CTA
  const linkLabel = `t.me/${BOT_USERNAME}`;
  ctx.font = '600 22px "JetBrains Mono", monospace';
  const linkW = ctx.measureText(linkLabel).width + 36;
  const linkH = 48;
  const linkX = contentX + contentW - linkW;
  const linkY = footTextY + 10;

  drawRoundedRect(ctx, linkX, linkY, linkW, linkH, 14);
  ctx.fillStyle = p.accentSoft;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.accent;
  ctx.fillText(linkLabel, linkX + linkW / 2, linkY + linkH / 2 + 1);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Failed to encode share card image'));
    }, 'image/png');
  });

  const dataUrl = canvas.toDataURL('image/png');
  const padded = String(confession.number).padStart(4, '0');
  return {
    blob,
    dataUrl,
    filename: `dbu-secret-${padded}.png`,
  };
}
