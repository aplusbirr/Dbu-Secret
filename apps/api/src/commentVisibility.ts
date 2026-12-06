/**
 * Students see a comment only while it, and its thread's top-level comment, are published. The comment list, the
 * console's "Visible" replies and History's reply counts all use this, so they agree on what students can see.
 */
export const VISIBLE_COMMENT = {
  status: 'published',
  OR: [{ parentId: null }, { parent: { status: 'published' } }],
};
