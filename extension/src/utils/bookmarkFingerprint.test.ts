import { describe, expect, it } from 'bun:test';
import type { BookmarkItem } from '../types';
import { buildBookmarkFingerprint } from './bookmarkFingerprint';

describe('buildBookmarkFingerprint', () => {
  it('produces identical hash across browsers despite different IDs, root titles, and timestamps', async () => {
    const chromeItems: BookmarkItem[] = [
      { id: '1', rootRole: 'bar', title: '书签栏', order: 0, createdAt: 0 },
      { id: 'f-1', parentId: '1', title: 'Work', order: 1, createdAt: 1700000000000 },
      { id: 'b-1', parentId: 'f-1', title: 'Repo', url: 'https://example.com/repo', order: 2, createdAt: 1700000001000 }
    ];

    const firefoxItems: BookmarkItem[] = [
      { id: 'toolbar_____', title: 'Bookmarks Toolbar', order: 0, createdAt: 999 },
      { id: 'x-folder', parentId: 'toolbar_____', title: 'Work', order: 1, createdAt: 1800000000000 },
      { id: 'x-item', parentId: 'x-folder', title: 'Repo', url: 'https://example.com/repo', order: 2, createdAt: 1800000005000 }
    ];

    const hashChrome = await buildBookmarkFingerprint(chromeItems);
    const hashFirefox = await buildBookmarkFingerprint(firefoxItems);
    expect(hashChrome).toBe(hashFirefox);
  });

  it('produces different hash when title, URL, or order changes', async () => {
    const base: BookmarkItem[] = [
      { id: 'r1', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'b1', parentId: 'r1', title: 'Alpha', url: 'https://a.example', order: 1, createdAt: 0 },
      { id: 'b2', parentId: 'r1', title: 'Beta', url: 'https://b.example', order: 2, createdAt: 0 }
    ];

    const renamed: BookmarkItem[] = [
      base[0]!,
      { ...base[1]!, title: 'Alpha Renamed' },
      base[2]!
    ];

    const reordered: BookmarkItem[] = [
      base[0]!,
      { ...base[2]!, order: 1 },
      { ...base[1]!, order: 2 }
    ];

    const baseHash = await buildBookmarkFingerprint(base);
    expect(await buildBookmarkFingerprint(renamed)).not.toBe(baseHash);
    expect(await buildBookmarkFingerprint(reordered)).not.toBe(baseHash);
  });

  it('tracks Firefox Bookmarks Menu edits while keeping empty menu hash identical to Chrome trees', async () => {
    const chromeOnly: BookmarkItem[] = [
      { id: '1', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'b1', parentId: '1', title: 'Home', url: 'https://home.example', order: 1, createdAt: 0 }
    ];

    const firefoxEmptyMenu: BookmarkItem[] = [
      ...chromeOnly,
      { id: 'menu________', rootRole: 'menu', title: 'Bookmarks Menu', order: 2, createdAt: 0 }
    ];

    const firefoxWithMenuBookmark: BookmarkItem[] = [
      ...firefoxEmptyMenu,
      { id: 'm1', parentId: 'menu________', title: 'MDN', url: 'https://mdn.dev', order: 3, createdAt: 0 }
    ];

    const chromeHash = await buildBookmarkFingerprint(chromeOnly);
    expect(await buildBookmarkFingerprint(firefoxEmptyMenu)).toBe(chromeHash);
    expect(await buildBookmarkFingerprint(firefoxWithMenuBookmark)).not.toBe(chromeHash);
  });
});
