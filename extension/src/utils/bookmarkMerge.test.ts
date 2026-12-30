import { describe, expect, it } from 'bun:test';
import type { BookmarkItem } from '../types';
import { computeSyncDiffPreview, mergeBookmarkItems } from './bookmarkMerge';

describe('mergeBookmarkItems', () => {
  it('merges bookmarks added on both sides inside the same folder (2-way fallback)', () => {
    const local: BookmarkItem[] = [
      { id: 'r1', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'r1', title: 'Dev', order: 1, createdAt: 0 },
      { id: 'b1', parentId: 'f1', title: 'Shared', url: 'https://shared.dev', order: 2, createdAt: 0 },
      { id: 'b2', parentId: 'f1', title: 'Local Only', url: 'https://local.dev', order: 3, createdAt: 0 }
    ];

    const remote: BookmarkItem[] = [
      { id: 'rr1', title: '书签栏', order: 0, createdAt: 0 },
      { id: 'rf1', parentId: 'rr1', title: 'dev', order: 1, createdAt: 0 },
      { id: 'rb1', parentId: 'rf1', title: 'Shared', url: 'https://shared.dev', order: 2, createdAt: 0 },
      { id: 'rb2', parentId: 'rf1', title: 'Remote Only', url: 'https://remote.dev', order: 3, createdAt: 0 }
    ];

    const result = mergeBookmarkItems(local, remote);
    const urls = result.items.filter(item => item.url).map(item => item.url);

    expect(urls).toEqual(['https://shared.dev', 'https://local.dev', 'https://remote.dev']);
    expect(result.addedFromRemote).toBe(1);
    expect(result.removedByRemote).toBe(0);
    expect(result.usedThreeWay).toBe(false);
  });

  it('honors deletions from both sides when base snapshot is provided (3-way merge)', () => {
    const base: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Keep', url: 'https://keep.dev', order: 1, createdAt: 0 },
      { id: 'b2', parentId: 'r0', title: 'Deleted Locally', url: 'https://del-local.dev', order: 2, createdAt: 0 },
      { id: 'b3', parentId: 'r0', title: 'Deleted Remotely', url: 'https://del-remote.dev', order: 3, createdAt: 0 }
    ];

    const local: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Keep', url: 'https://keep.dev', order: 1, createdAt: 0 },
      { id: 'b3', parentId: 'r0', title: 'Deleted Remotely', url: 'https://del-remote.dev', order: 2, createdAt: 0 },
      { id: 'b4', parentId: 'r0', title: 'Added Locally', url: 'https://add-local.dev', order: 3, createdAt: 0 }
    ];

    const remote: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Keep', url: 'https://keep.dev', order: 1, createdAt: 0 },
      { id: 'b2', parentId: 'r0', title: 'Deleted Locally', url: 'https://del-local.dev', order: 2, createdAt: 0 },
      { id: 'b5', parentId: 'r0', title: 'Added Remotely', url: 'https://add-remote.dev', order: 3, createdAt: 0 }
    ];

    const result = mergeBookmarkItems(local, remote, base);
    const urls = result.items.filter(item => item.url).map(item => item.url);

    expect(result.usedThreeWay).toBe(true);
    expect(urls).toEqual(['https://keep.dev', 'https://add-local.dev', 'https://add-remote.dev']);
    expect(result.addedFromRemote).toBe(1);
    expect(result.removedByRemote).toBe(1);

    const diff = computeSyncDiffPreview(local, remote, base);
    expect(diff.localAdded).toBe(1);
    expect(diff.localRemoved).toBe(1);
    expect(diff.remoteAdded).toBe(1);
    expect(diff.remoteRemoved).toBe(1);
  });

  it('preserves a locally edited bookmark even if remote deleted the unmodified version', () => {
    const base: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Old Title', url: 'https://edited.dev', order: 1, createdAt: 0 }
    ];

    const local: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'New Important Title', url: 'https://edited.dev', order: 1, createdAt: 0 }
    ];

    const remote: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 }
    ];

    const result = mergeBookmarkItems(local, remote, base);
    const urls = result.items.filter(item => item.url).map(item => item.url);
    expect(urls).toEqual(['https://edited.dev']);
    expect(result.removedByRemote).toBe(0);
  });

  it('imports remote-only folders and deduplicates URLs already moved locally', () => {
    const local: BookmarkItem[] = [
      { id: 'r1', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'r1', title: 'Moved Here', order: 1, createdAt: 0 },
      { id: 'b1', parentId: 'f1', title: 'GitHub', url: 'https://github.com', order: 2, createdAt: 0 }
    ];

    const remote: BookmarkItem[] = [
      { id: 'rr1', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'rb1', parentId: 'rr1', title: 'GitHub', url: 'https://github.com', order: 1, createdAt: 0 },
      { id: 'rf2', parentId: 'rr1', title: 'Reading', order: 2, createdAt: 0 },
      { id: 'rb2', parentId: 'rf2', title: 'MDN', url: 'https://developer.mozilla.org', order: 3, createdAt: 0 }
    ];

    const result = mergeBookmarkItems(local, remote);
    const urls = result.items.filter(item => item.url).map(item => item.url);
    const folderTitles = result.items.filter(item => !item.url && item.parentId).map(item => item.title);

    expect(urls).toEqual(['https://github.com', 'https://developer.mozilla.org']);
    expect(folderTitles).toEqual(['Moved Here', 'Reading']);
    expect(result.addedFromRemote).toBe(1);
  });

  it('propagates remote title edits and unique folder moves in 3-way merge while reporting modified diffs', () => {
    const base: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'r0', title: 'Inbox', order: 1, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Old Title', url: 'https://rename.dev', order: 2, createdAt: 0 },
      { id: 'b2', parentId: 'r0', title: 'Both Edited', url: 'https://both.dev', order: 3, createdAt: 0 },
      { id: 'b3', parentId: 'f1', title: 'Move Me', url: 'https://move.dev', order: 4, createdAt: 0 }
    ];

    const local: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'r0', title: 'Inbox', order: 1, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Old Title', url: 'https://rename.dev', order: 2, createdAt: 0 },
      { id: 'b2', parentId: 'r0', title: 'Local Title', url: 'https://both.dev', order: 3, createdAt: 0 },
      { id: 'b3', parentId: 'f1', title: 'Move Me', url: 'https://move.dev', order: 4, createdAt: 0 }
    ];

    const remote: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f2', parentId: 'r0', title: 'Archive', order: 1, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Remote Renamed', url: 'https://rename.dev', order: 2, createdAt: 0 },
      { id: 'b2', parentId: 'r0', title: 'Remote Title', url: 'https://both.dev', order: 3, createdAt: 0 },
      { id: 'b3', parentId: 'f2', title: 'Moved & Renamed', url: 'https://move.dev', order: 4, createdAt: 0 }
    ];

    const diff = computeSyncDiffPreview(local, remote, base);
    expect(diff.localAdded).toBe(0);
    expect(diff.remoteAdded).toBe(0);
    expect(diff.modified).toBe(3);
    expect(diff.modifiedSamples?.length).toBe(3);

    const merged = mergeBookmarkItems(local, remote, base);
    expect(merged.usedThreeWay).toBe(true);
    expect(merged.addedFromRemote).toBe(0);
    expect(merged.removedByRemote).toBe(0);
    expect(merged.updatedFromRemote).toBe(2);

    const byUrl = new Map(merged.items.filter(item => item.url).map(item => [item.url, item]));
    expect(byUrl.get('https://rename.dev')?.title).toBe('Remote Renamed');
    expect(byUrl.get('https://both.dev')?.title).toBe('Local Title');
    const movedBookmark = byUrl.get('https://move.dev');
    expect(movedBookmark?.title).toBe('Moved & Renamed');
    const archiveFolder = merged.items.find(item => !item.url && item.title === 'Archive');
    expect(movedBookmark?.parentId).toBe(archiveFolder?.id);
  });

  it('handles empty-title bookmarks and duplicate URLs across folders in 3-way merge and diff', () => {
    const base: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'r0', title: 'Work', order: 1, createdAt: 0 },
      { id: 'f2', parentId: 'r0', title: 'Study', order: 2, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: '', url: 'https://icon-only.dev', order: 3, createdAt: 0 },
      { id: 'd1', parentId: 'f1', title: 'Docs Work', url: 'https://docs.dev', order: 4, createdAt: 0 },
      { id: 'd2', parentId: 'f2', title: 'Docs Study', url: 'https://docs.dev', order: 5, createdAt: 0 }
    ];

    const local: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'r0', title: 'Work', order: 1, createdAt: 0 },
      { id: 'f2', parentId: 'r0', title: 'Study', order: 2, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: '', url: 'https://icon-only.dev', order: 3, createdAt: 0 },
      { id: 'd1', parentId: 'f1', title: 'Docs Work', url: 'https://docs.dev', order: 4, createdAt: 0 },
      { id: 'd2', parentId: 'f2', title: 'Docs Study Edited', url: 'https://docs.dev', order: 5, createdAt: 0 }
    ];

    const remote: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'r0', title: 'Work', order: 1, createdAt: 0 },
      { id: 'f2', parentId: 'r0', title: 'Study', order: 2, createdAt: 0 },
      { id: 'f3', parentId: 'r0', title: 'Extra', order: 3, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Now Named', url: 'https://icon-only.dev', order: 4, createdAt: 0 },
      { id: 'd2', parentId: 'f2', title: 'Docs Study', url: 'https://docs.dev', order: 5, createdAt: 0 },
      { id: 'd3', parentId: 'f3', title: 'Docs Extra', url: 'https://docs.dev', order: 6, createdAt: 0 }
    ];

    const diff = computeSyncDiffPreview(local, remote, base);
    expect(diff.remoteRemoved).toBe(1);
    expect(diff.remoteAdded).toBe(1);
    expect(diff.modified).toBe(2);

    const merged = mergeBookmarkItems(local, remote, base);
    const mergedBookmarks = merged.items.filter(item => item.url);
    expect(mergedBookmarks.find(item => item.url === 'https://icon-only.dev')?.title).toBe('Now Named');

    const docsCopies = mergedBookmarks.filter(item => item.url === 'https://docs.dev');
    expect(docsCopies.map(item => item.title).sort()).toEqual(['Docs Extra', 'Docs Study Edited']);
    expect(merged.removedByRemote).toBe(1);
    expect(merged.addedFromRemote).toBe(1);
  });

  it('preserves Firefox menu bookmarks and skipped restricted URLs when projected on Chrome', async () => {
    const { projectLocalItemsWithPreservedContext } = await import('./bookmarkMerge');

    const baseFromFirefox: BookmarkItem[] = [
      { id: 'r1', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'r2', rootRole: 'other', title: 'Other Bookmarks', order: 1, createdAt: 0 },
      { id: 'b-other', parentId: 'r2', title: 'Other Link', url: 'https://other.dev', order: 2, createdAt: 0 },
      { id: 'r3', rootRole: 'menu', title: 'Bookmarks Menu', order: 3, createdAt: 0 },
      { id: 'b-menu', parentId: 'r3', title: 'Menu Link', url: 'https://menu.dev', order: 4, createdAt: 0 },
      { id: 'b-place', parentId: 'r3', title: 'Most Visited', url: 'place:sort=8', order: 5, createdAt: 0 }
    ];

    const chromeLocalFolded: BookmarkItem[] = [
      { id: 'n-0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'n-1', parentId: 'n-0', title: 'Chrome New', url: 'https://chrome.dev', order: 1, createdAt: 0 },
      { id: 'n-2', rootRole: 'other', title: 'Other Bookmarks', order: 2, createdAt: 0 },
      { id: 'n-3', parentId: 'n-2', title: 'Other Link', url: 'https://other.dev', order: 3, createdAt: 0 },
      { id: 'n-4', parentId: 'n-2', title: 'Menu Link', url: 'https://menu.dev', order: 4, createdAt: 0 }
    ];

    const projected = projectLocalItemsWithPreservedContext(
      chromeLocalFolded,
      baseFromFirefox,
      new Set(['bar', 'other']),
      [{ role: 'menu', folderPath: [], title: 'Most Visited', url: 'place:sort=8', createdAt: 0 }]
    );

    const menuRoot = projected.find(item => item.rootRole === 'menu');
    const otherRoot = projected.find(item => item.rootRole === 'other');
    expect(menuRoot).toBeDefined();
    expect(projected.filter(item => item.parentId === menuRoot?.id).map(item => item.url)).toEqual([
      'https://menu.dev',
      'place:sort=8'
    ]);
    expect(projected.filter(item => item.parentId === otherRoot?.id).map(item => item.url)).toEqual([
      'https://other.dev'
    ]);
  });

  it('survives cyclic and duplicate-id BookmarkItem arrays without stack overflow', () => {
    const cyclic: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'f1', parentId: 'f2', title: 'Cycle A', order: 1, createdAt: 0 },
      { id: 'f2', parentId: 'f1', title: 'Cycle B', order: 2, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Safe', url: 'https://safe.dev', order: 3, createdAt: 0 },
      { id: 'b1', parentId: 'r0', title: 'Dup ID', url: 'https://dup-id.dev', order: 4, createdAt: 0 }
    ];

    const merged = mergeBookmarkItems(cyclic, cyclic);
    expect(merged.items.filter(item => item.url).map(item => item.url)).toEqual(['https://safe.dev']);
  });
});
