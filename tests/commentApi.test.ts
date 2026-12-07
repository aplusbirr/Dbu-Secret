import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMENT_MAX_LENGTH } from '@dbu/types';
import {
  COMMENT_MAX,
  deleteConfession,
  deleteRemoteComment,
  editComment,
  editConfession,
  failureNote,
  loadComments,
  postComment,
  reportComment,
  setCommentDislike,
  setCommentLike,
} from '../apps/miniapp/src/api';

function respond(body: unknown, status = 200) {
  // Like a real Response, each answer's body can be read once.
  const fetchMock = vi.fn().mockImplementation(async () => {
    let read = false;
    return {
      ok: status < 400,
      status,
      json: async () => {
        if (read) throw new TypeError('Body has already been consumed.');
        read = true;
        return body;
      },
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

/** One comment as the server sends it. */
function raw(id: string) {
  return {
    id,
    content: 'Hi',
    createdAt: '2026-12-06T09:00:00.000Z',
    authorAlias: 'Bold River',
    mine: false,
    asConfessor: false,
    parentId: null,
    replyToId: null,
    likes: 0,
    liked: false,
  };
}

describe('the comment client', () => {
  it('loads threads, likes and whether the viewer wrote the confession', async () => {
    respond({
      items: [
        {
          id: 'c-1',
          content: 'Thank you all.',
          createdAt: '2026-12-06T08:00:00.000Z',
          authorAlias: null,
          mine: true,
          asConfessor: true,
          parentId: null,
          replyToId: null,
          likes: 2,
          liked: false,
        },
        {
          id: 'c-2',
          content: 'Same here.',
          createdAt: '2026-12-06T09:00:00.000Z',
          authorAlias: 'Bold River',
          mine: false,
          asConfessor: false,
          parentId: 'c-1',
          replyToId: 'c-1',
          likes: 3,
          liked: true,
        },
      ],
      viewerIsAuthor: true,
    });

    const result = await loadComments('conf-1');

    expect(result.viewerIsAuthor).toBe(true);
    expect(result.items[0]).toMatchObject({ id: 'c-1', asConfessor: true, mine: true, likes: 2, liked: false });
    expect(result.items[0]?.parentId).toBeUndefined();
    expect(result.items[0]?.authorAlias).toBeUndefined();
    expect(result.items[1]).toMatchObject({
      id: 'c-2',
      authorAlias: 'Bold River',
      parentId: 'c-1',
      replyToId: 'c-1',
      likes: 3,
      liked: true,
      asConfessor: false,
    });
  });

  it('treats an older server answer as no Author and no likes', async () => {
    respond({ items: [{ id: 'c-1', content: 'Hi', createdAt: '2026-12-06T08:00:00.000Z', mine: false }] });

    const result = await loadComments('conf-1');

    expect(result.viewerIsAuthor).toBe(false);
    expect(result.items[0]).toMatchObject({ likes: 0, liked: false, asConfessor: false });
  });

  it('sends a reply with its target and the Author choice', async () => {
    const fetchMock = respond({
      id: 'n-1',
      content: 'Answering you.',
      createdAt: '2026-12-06T10:00:00.000Z',
      authorAlias: null,
      mine: true,
      asConfessor: true,
      parentId: 'c-1',
      replyToId: 'c-2',
      likes: 0,
      liked: false,
    }, 201);

    const saved = await postComment('conf-1', { content: 'Answering you.', replyToId: 'c-2', asConfessor: true });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/confessions\/conf-1\/comments$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ content: 'Answering you.', replyToId: 'c-2', asConfessor: true });
    expect(saved).toMatchObject({
      id: 'n-1',
      mine: true,
      asConfessor: true,
      parentId: 'c-1',
      replyToId: 'c-2',
      likes: 0,
      liked: false,
    });
    expect(saved.authorAlias).toBeUndefined();
  });

  it('sends a top-level comment with only its text', async () => {
    const fetchMock = respond({ id: 'n-2', content: 'Hello.', authorAlias: 'Bold River', mine: true }, 201);

    await postComment('conf-1', { content: 'Hello.' });

    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({ content: 'Hello.' });
  });

  it("explains the server's refusal of a comment", async () => {
    respond({ error: { code: 'not_found', message: 'That comment is not available any more.' } }, 404);

    await expect(postComment('conf-1', { content: 'Late.', replyToId: 'c-9' })).rejects.toThrow('That comment is not available any more.');
  });

  it('likes with PUT and unlikes with DELETE', async () => {
    const fetchMock = respond({ likes: 3, dislikes: 0, liked: true, disliked: false });
    await expect(setCommentLike('conf-1', 'c-1', true)).resolves.toEqual({
      likes: 3,
      dislikes: 0,
      liked: true,
      disliked: false,
    });
    const [likeUrl, likeInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(likeUrl).toMatch(/\/confessions\/conf-1\/comments\/c-1\/like$/);
    expect(likeInit.method).toBe('PUT');

    const unlikeMock = respond({ likes: 2, dislikes: 0, liked: false, disliked: false });
    await expect(setCommentLike('conf-1', 'c-1', false)).resolves.toEqual({
      likes: 2,
      dislikes: 0,
      liked: false,
      disliked: false,
    });
    expect((unlikeMock.mock.calls[0] as [string, RequestInit])[1].method).toBe('DELETE');
  });

  it('dislikes with PUT and undislikes with DELETE', async () => {
    const fetchMock = respond({ likes: 1, dislikes: 2, liked: false, disliked: true });
    await expect(setCommentDislike('conf-1', 'c-1', true)).resolves.toEqual({
      likes: 1,
      dislikes: 2,
      liked: false,
      disliked: true,
    });
    const [dislikeUrl, dislikeInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(dislikeUrl).toMatch(/\/confessions\/conf-1\/comments\/c-1\/dislike$/);
    expect(dislikeInit.method).toBe('PUT');

    const undislikeMock = respond({ likes: 1, dislikes: 1, liked: false, disliked: false });
    await expect(setCommentDislike('conf-1', 'c-1', false)).resolves.toEqual({
      likes: 1,
      dislikes: 1,
      liked: false,
      disliked: false,
    });
    expect((undislikeMock.mock.calls[0] as [string, RequestInit])[1].method).toBe('DELETE');
  });

  it('rejects a failed like', async () => {
    respond({ error: { code: 'banned', message: 'You cannot like comments right now.' } }, 403);

    await expect(setCommentLike('conf-1', 'c-1', true)).rejects.toThrow('You cannot like comments right now.');
  });

  it("tells the person the server's reason for a refused comment or like, and the app's own message otherwise", async () => {
    const fallback = 'Could not send. Try again.';

    respond({ error: { code: 'not_found', message: 'That comment is not available any more.' } }, 404);
    const gone = await postComment('conf-1', { content: 'Late.', replyToId: 'c-9' }).catch((error: unknown) => error);
    expect(failureNote(gone, fallback)).toBe('That comment is not available any more.');

    respond({ error: { code: 'banned', message: 'You cannot like comments right now.' } }, 403);
    const banned = await setCommentLike('conf-1', 'c-1', true).catch((error: unknown) => error);
    expect(failureNote(banned, fallback)).toBe('You cannot like comments right now.');

    // A crash with no reason, or no connection at all, shows the app's own words, not "Comment failed (500)".
    respond(null, 500);
    const crashed = await postComment('conf-1', { content: 'Hi.' }).catch((error: unknown) => error);
    expect(failureNote(crashed, fallback)).toBe(fallback);
    expect(failureNote(new TypeError('Failed to fetch'), fallback)).toBe(fallback);
  });

  it('keeps the same length limit as the server', () => {
    expect(COMMENT_MAX).toBe(COMMENT_MAX_LENGTH);
  });

  it('loads every page and starts live checks from the first answer', async () => {
    const page = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(page({ items: [raw('c-1')], viewerIsAuthor: true, nextCursor: 'c-1', pollFrom: '2026-12-06T09:59:30.000Z' }))
      .mockResolvedValueOnce(page({ items: [raw('c-2')], viewerIsAuthor: true, nextCursor: null, pollFrom: '2026-12-06T09:59:31.000Z' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await loadComments('conf-1');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/confessions/conf-1/comments',
      '/api/v1/confessions/conf-1/comments?cursor=c-1',
    ]);
    expect(result.items.map((item) => item.id)).toEqual(['c-1', 'c-2']);
    expect(result).toMatchObject({ viewerIsAuthor: true, pollFrom: '2026-12-06T09:59:30.000Z' });
  });

  it('asks only for comments since the last check', async () => {
    const fetchMock = respond({ items: [raw('c-3')], viewerIsAuthor: false, nextCursor: null, pollFrom: '2026-12-06T10:00:05.000Z' });
    const result = await loadComments('conf-1', '2026-12-06T09:59:30.000Z');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/confessions/conf-1/comments?since=2026-12-06T09%3A59%3A30.000Z');
    expect(result.pollFrom).toBe('2026-12-06T10:00:05.000Z');
  });

  it('stops when the server repeats a page', async () => {
    const fetchMock = respond({ items: [raw('c-1')], viewerIsAuthor: false, nextCursor: 'c-1', pollFrom: 'P' });
    await loadComments('conf-1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('treats an older server answer as one page with no live checks', async () => {
    const fetchMock = respond({ items: [raw('c-1')] });
    const result = await loadComments('conf-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.pollFrom).toBeNull();
  });

  it("uses the app's own words for a refusal it knows by code", async () => {
    respond({ error: { code: 'comment_rate_limited', message: "You're commenting very fast. Wait a moment, then send it again." } }, 429);
    const cause = await postComment('conf-1', { content: 'Hi' }).catch((error: unknown) => error);
    expect(failureNote(cause, 'Failed', { comment_rate_limited: 'በጣም በፍጥነት' })).toBe('በጣም በፍጥነት');
    expect(failureNote(cause, 'Failed')).toBe("You're commenting very fast. Wait a moment, then send it again.");
  });

  it('keeps the reason and its code when editing, deleting or reporting a comment is refused', async () => {
    respond({ error: { code: 'not_found', message: 'That comment is not available any more.' } }, 404);
    const edit = await editComment('conf-1', 'c-1', 'Better.').catch((error: unknown) => error);
    expect(failureNote(edit, 'Failed', { not_found: 'የለም' })).toBe('የለም');

    respond({ error: { code: 'unauthorized', message: 'Reload the app and try deleting your comment.' } }, 401);
    const removal = await deleteRemoteComment('conf-1', 'c-1').catch((error: unknown) => error);
    expect(failureNote(removal, 'Failed')).toBe('Reload the app and try deleting your comment.');
    expect(failureNote(removal, 'Failed', { unauthorized: 'ይክፈቱ' })).toBe('ይክፈቱ');

    respond({ error: { code: 'validation_error', message: 'Invalid report.' } }, 400);
    const report = await reportComment({ confessionId: 'conf-1', commentId: 'c-1', reason: 'spam' }).catch((error: unknown) => error);
    expect(failureNote(report, 'Failed', { validation_error: 'አልተቀበለም' })).toBe('አልተቀበለም');

    // A crash with no reason shows the app's own words.
    respond(null, 500);
    const crashed = await editComment('conf-1', 'c-1', 'Better.').catch((error: unknown) => error);
    expect(failureNote(crashed, 'Failed')).toBe('Failed');
  });

  it('keeps the reason and its code when editing or deleting your own confession is refused', async () => {
    respond({ error: { code: 'not_editable', message: 'This confession is no longer awaiting review.' } }, 409);
    const edit = await editConfession('conf-1', { content: 'A longer confession text.', categorySlug: 'study' }).catch((error: unknown) => error);
    expect(failureNote(edit, 'Failed')).toBe('This confession is no longer awaiting review.');
    expect(failureNote(edit, 'Failed', { not_editable: 'አይስተካከልም' })).toBe('አይስተካከልም');

    respond({ error: { code: 'not_deletable', message: 'This confession can no longer be deleted.' } }, 409);
    const removal = await deleteConfession('conf-1').catch((error: unknown) => error);
    expect(failureNote(removal, 'Failed', { not_deletable: 'አይሰረዝም' })).toBe('አይሰረዝም');

    respond(null, 500);
    const crashed = await deleteConfession('conf-1').catch((error: unknown) => error);
    expect(failureNote(crashed, 'Failed')).toBe('Failed');
  });
});
