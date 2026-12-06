import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onScreen, startCommentPoll } from '../apps/miniapp/src/commentPoll';

/** A live check's answer: where the next check starts, and the comments it found. */
function answer(pollFrom: string | null, ids: string[] = []) {
  return { pollFrom, items: ids.map((id) => ({ id, content: id, createdAt: 'just now' })) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('live comment checks', () => {
  it('checks every 5 seconds from where the server said', async () => {
    const load = vi.fn().mockResolvedValueOnce(answer('P2', ['c-9'])).mockResolvedValue(answer('P3'));
    const onItems = vi.fn();
    startCommentPoll({ pollFrom: 'P1', load, onItems, everyMs: 5000, visible: () => true });
    await vi.advanceTimersByTimeAsync(4999);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenLastCalledWith('P1');
    expect(onItems).toHaveBeenCalledWith([expect.objectContaining({ id: 'c-9' })]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(load).toHaveBeenLastCalledWith('P2');
    expect(onItems).toHaveBeenCalledTimes(1);
  });

  it('does not check while the app is hidden', async () => {
    const load = vi.fn().mockResolvedValue(answer('P2'));
    startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => false });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(load).not.toHaveBeenCalled();
  });

  it('checks at once when poked while visible', () => {
    let visible = false;
    const load = vi.fn().mockResolvedValue(answer('P2'));
    const poll = startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => visible });
    poll.poke();
    expect(load).not.toHaveBeenCalled();
    visible = true;
    poll.poke();
    expect(load).toHaveBeenCalledWith('P1');
  });

  it('never runs two checks at once', async () => {
    let finish!: (value: ReturnType<typeof answer>) => void;
    const load = vi.fn()
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValue(answer('P3'));
    const poll = startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => true });
    await vi.advanceTimersByTimeAsync(15_000);
    poll.poke();
    expect(load).toHaveBeenCalledTimes(1);
    finish(answer('P2'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith('P2');
  });

  it('keeps its place when a check fails', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(answer('P2'));
    startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load.mock.calls.map(([since]) => since)).toEqual(['P1', 'P1']);
  });

  it('stops for good, even with a check in flight', async () => {
    let finish!: (value: ReturnType<typeof answer>) => void;
    const load = vi.fn().mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const onItems = vi.fn();
    const poll = startCommentPoll({ pollFrom: 'P1', load, onItems, everyMs: 5000, visible: () => true });
    await vi.advanceTimersByTimeAsync(5000);
    poll.stop();
    finish(answer('P2', ['late']));
    await vi.advanceTimersByTimeAsync(20_000);
    poll.poke();
    expect(onItems).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('whether the app is on screen for live checks', () => {
  it('is while the page is visible and Telegram has not minimized the app', () => {
    expect(onScreen({ visibilityState: 'visible' }, { isActive: true })).toBe(true);
    expect(onScreen({ visibilityState: 'visible' }, { isActive: false })).toBe(false);
    expect(onScreen({ visibilityState: 'hidden' }, { isActive: true })).toBe(false);
  });

  it('goes by the page alone where Telegram does not say (an older app, or a browser)', () => {
    expect(onScreen({ visibilityState: 'visible' }, {})).toBe(true);
    expect(onScreen({ visibilityState: 'visible' }, undefined)).toBe(true);
    expect(onScreen({ visibilityState: 'hidden' }, undefined)).toBe(false);
  });
});
