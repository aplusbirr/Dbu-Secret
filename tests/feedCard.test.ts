import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { emptyReactions, type Confession } from '../apps/miniapp/src/data';
import { ConfessionCard } from '../apps/miniapp/src/components/ConfessionCard';
import { ReactionBadge } from '../apps/miniapp/src/components/Reactions';
import { burstSpec } from '../apps/miniapp/src/reactions/motion';

const baseConfession = (overrides: Partial<Confession> = {}): Confession => ({
  id: 'feed-card-1',
  number: 1,
  content: 'Library second floor is always quiet before exams.',
  category: 'Love & Sex · 18+',
  categoryAm: 'ፍቅርና ጾታ · 18+',
  categorySlug: 'sex',
  mature: true,
  authorAlias: 'Calm Cedar',
  authorGender: 'female',
  createdAt: new Date().toISOString(),
  reactions: emptyReactions(),
  comments: 0,
  ...overrides,
});

const renderCard = (overrides: Partial<Confession> = {}, lang: 'en' | 'am' = 'en') =>
  renderToStaticMarkup(createElement(ConfessionCard, {
    confession: baseConfession(overrides),
    lang,
    onToast: () => {},
  }));

describe('feed confession card', () => {
  it('starts confession numbering directly from 1 without zero padding', () => {
    const html = renderCard({ number: 1 });
    expect(html).toContain('>#1<');
    expect(html).not.toContain('#001');
    expect(html).not.toContain('#0001');
  });

  it('shows admin-approved posts uncovered with no 18+ badge or eye cover icon', () => {
    const html = renderCard({ mature: true, category: 'Love & Sex · 18+' });
    expect(html).toContain('Library second floor is always quiet before exams.');
    expect(html).not.toContain('card-mature');
    expect(html).not.toContain('mature-eye');
    expect(html).not.toContain('mature-spoiler');
    expect(html).not.toContain('data-mature');
  });

  it('displays Male or Female gender in the bottom reaction row when available', () => {
    const femaleEn = renderCard({ authorGender: 'female' }, 'en');
    expect(femaleEn).toContain('class="react-gender" data-gender="female"');
    expect(femaleEn).toContain('>Female<');

    const maleEn = renderCard({ authorGender: 'male' }, 'en');
    expect(maleEn).toContain('class="react-gender" data-gender="male"');
    expect(maleEn).toContain('>Male<');

    const maleAm = renderCard({ authorGender: 'male' }, 'am');
    expect(maleAm).toContain('>ወንድ<');

    const femaleAm = renderCard({ authorGender: 'female' }, 'am');
    expect(femaleAm).toContain('>ሴት<');

    const unspecified = renderCard({ authorGender: null }, 'en');
    expect(unspecified).not.toContain('react-gender');
  });

  it('renders the Love and Vomit reaction buttons on confession cards', () => {
    const html = renderCard({}, 'en');
    expect(html).toContain('data-kind="love"');
    expect(html).toContain('rbadge-love');
    expect(html).toContain('aria-label="Love, 0"');
    expect(html).toContain('data-kind="vomit"');
    expect(html).toContain('rbadge-vomit');
    expect(html).toContain('aria-label="Vomit, 0"');

    const badgeVomit = renderToStaticMarkup(createElement(ReactionBadge, { kind: 'vomit' }));
    expect(badgeVomit).toContain('rbadge-vomit');
    expect(badgeVomit).toContain('<img');
    expect(burstSpec.vomit.particles.shape).toBe('blob');
    expect(burstSpec.vomit.move.frames.some((frame) => String(frame.transform).includes('perspective('))).toBe(true);
    expect(burstSpec.haha.move.frames.some((frame) => String(frame.transform).includes('perspective('))).toBe(true);
  });
});
