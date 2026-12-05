import { describe, expect, it } from 'vitest';
import { validateAttachment } from '../apps/miniapp/src/media';

describe('Mini App attachment selection', () => {
  it('accepts GIF photos and QuickTime videos within their media size limits', () => {
    expect(validateAttachment({ type: 'image/gif', size: 1024 } as File)).toBeNull();
    expect(validateAttachment({ type: 'video/quicktime', size: 1024 } as File)).toBeNull();
  });

  it('keeps the video size limit for QuickTime uploads', () => {
    expect(validateAttachment({ type: 'video/quicktime', size: 20 * 1024 * 1024 + 1 } as File))
      .toContain('20 MB');
  });
});
