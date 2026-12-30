import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { BookmarkItem } from '../types';
import type { BookmarkTreeNode } from './bookmarks';

let tree: BookmarkTreeNode[];
let nextId = 1000;
let createdCalls = 0;
let removedCalls = 0;
let updatedCalls = 0;
let movedCalls = 0;

function findNodeAndParent(
  nodes: BookmarkTreeNode[],
  targetId: string,
  parent: BookmarkTreeNode | null = null
): { node: BookmarkTreeNode; parent: BookmarkTreeNode | null; index: number } | null {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if (node.id === targetId) return { node, parent, index: i };
    if (node.children) {
      const found = findNodeAndParent(node.children, targetId, node);
      if (found) return found;
    }
  }
  return null;
}

mock.module('wxt/browser', () => ({
  browser: {
    bookmarks: {
      getTree: async () => structuredClone(tree),
      create: async (details: { parentId?: string; index?: number; title?: string; url?: string }) => {
        createdCalls += 1;
        if (details.url?.startsWith('invalid://')) {
          throw new Error('Invalid URL');
        }
        const parentInfo = details.parentId ? findNodeAndParent(tree, details.parentId) : null;
        if (!parentInfo) throw new Error('Parent not found');
        const created: BookmarkTreeNode = {
          id: String(nextId++),
          parentId: details.parentId,
          title: details.title ?? '',
          url: details.url,
          syncing: false,
          dateAdded: 999999,
          children: details.url ? undefined : []
        };
        parentInfo.node.children = parentInfo.node.children ?? [];
        const idx =
          typeof details.index === 'number'
            ? Math.min(Math.max(0, details.index), parentInfo.node.children.length)
            : parentInfo.node.children.length;
        parentInfo.node.children.splice(idx, 0, created);
        return structuredClone(created);
      },
      update: async (id: string, changes: { title?: string }) => {
        updatedCalls += 1;
        const found = findNodeAndParent(tree, id);
        if (!found) throw new Error('Node not found');
        if (changes.title !== undefined) found.node.title = changes.title;
        return structuredClone(found.node);
      },
      move: async (id: string, destination: { parentId?: string; index?: number }) => {
        movedCalls += 1;
        const found = findNodeAndParent(tree, id);
        if (!found || !found.parent?.children) throw new Error('Node not found');
        found.parent.children.splice(found.index, 1);
        const destParent = destination.parentId
          ? findNodeAndParent(tree, destination.parentId)?.node
          : found.parent;
        if (!destParent) throw new Error('Destination not found');
        destParent.children = destParent.children ?? [];
        const idx =
          typeof destination.index === 'number'
            ? Math.min(Math.max(0, destination.index), destParent.children.length)
            : destParent.children.length;
        destParent.children.splice(idx, 0, found.node);
        return structuredClone(found.node);
      },
      removeTree: async (id: string) => {
        removedCalls += 1;
        const found = findNodeAndParent(tree, id);
        if (!found || !found.parent?.children) return;
        found.parent.children.splice(found.index, 1);
      }
    }
  }
}));

describe('syncLocalBookmarksIncremental', () => {
  beforeEach(() => {
    nextId = 1000;
    createdCalls = 0;
    removedCalls = 0;
    updatedCalls = 0;
    movedCalls = 0;
    tree = [
      {
        id: '0',
        title: '',
        syncing: false,
        children: [
          {
            id: '1',
            title: 'Bookmarks Bar',
            syncing: false,
            children: [
              { id: '10', parentId: '1', title: 'Alpha', url: 'https://a.dev', dateAdded: 111, syncing: false },
              { id: '11', parentId: '1', title: 'Beta Old', url: 'https://b.dev', dateAdded: 222, syncing: false },
              { id: '12', parentId: '1', title: 'Obsolete', url: 'https://old.dev', dateAdded: 333, syncing: false }
            ]
          },
          {
            id: '2',
            title: 'Other Bookmarks',
            syncing: false,
            children: []
          }
        ]
      }
    ];
  });

  it('updates titles, reorders left-to-right, preserves existing IDs and dateAdded, and reports skipped URLs', async () => {
    const { syncLocalBookmarksIncremental } = await import('./bookmarks');

    const target: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 't1', parentId: 'r0', title: 'Beta Renamed', url: 'https://b.dev', order: 1, createdAt: 0 },
      { id: 't2', parentId: 'r0', title: 'Alpha', url: 'https://a.dev', order: 2, createdAt: 0 },
      { id: 't3', parentId: 'r0', title: 'Gamma New', url: 'https://c.dev', order: 3, createdAt: 0 },
      { id: 't4', parentId: 'r0', title: 'Bad Scheme', url: 'invalid://bad', order: 4, createdAt: 0 }
    ];

    const summary = await syncLocalBookmarksIncremental(target);

    expect(summary).toEqual({
      created: 1,
      updated: 1,
      moved: 1,
      removed: 1,
      skipped: 1,
      skippedItems: [
        {
          role: 'bar',
          folderPath: [],
          title: 'Bad Scheme',
          url: 'invalid://bad',
          createdAt: 0
        }
      ]
    });

    const barChildren = tree[0]!.children![0]!.children!;
    expect(barChildren.map(c => ({ id: c.id, title: c.title, url: c.url, dateAdded: c.dateAdded }))).toEqual([
      { id: '11', title: 'Beta Renamed', url: 'https://b.dev', dateAdded: 222 },
      { id: '10', title: 'Alpha', url: 'https://a.dev', dateAdded: 111 },
      { id: '1000', title: 'Gamma New', url: 'https://c.dev', dateAdded: 999999 }
    ]);
    expect(removedCalls).toBe(1);
    expect(updatedCalls).toBe(1);
    expect(movedCalls).toBe(1);
    expect(createdCalls).toBe(2);
  });

  it('folds mobile bookmarks into other root without clobbering other bookmarks when mobile root is absent', async () => {
    const { syncLocalBookmarksIncremental } = await import('./bookmarks');

    const target: BookmarkItem[] = [
      { id: 'r1', rootRole: 'other', title: 'Other Bookmarks', order: 0, createdAt: 0 },
      { id: 'o1', parentId: 'r1', title: 'From Other', url: 'https://other.dev', order: 1, createdAt: 0 },
      { id: 'r2', rootRole: 'mobile', title: 'Mobile Bookmarks', order: 2, createdAt: 0 },
      { id: 'm1', parentId: 'r2', title: 'From Mobile', url: 'https://mobile.dev', order: 3, createdAt: 0 }
    ];

    await syncLocalBookmarksIncremental(target);

    const otherChildren = tree[0]!.children![1]!.children!;
    expect(otherChildren.map(c => c.url)).toEqual(['https://other.dev', 'https://mobile.dev']);
  });

  it('reconciles multiple sibling folders concurrently while preserving exact child order', async () => {
    const { syncLocalBookmarksIncremental } = await import('./bookmarks');

    tree[0]!.children![0]!.children = [
      {
        id: 'f-a',
        parentId: '1',
        title: 'Folder A',
        syncing: false,
        children: [
          { id: 'a-1', parentId: 'f-a', title: 'A1', url: 'https://a1.dev', dateAdded: 10, syncing: false },
          { id: 'a-2', parentId: 'f-a', title: 'A2', url: 'https://a2.dev', dateAdded: 20, syncing: false }
        ]
      },
      {
        id: 'f-b',
        parentId: '1',
        title: 'Folder B',
        syncing: false,
        children: [
          { id: 'b-1', parentId: 'f-b', title: 'B1 Old', url: 'https://b1.dev', dateAdded: 30, syncing: false }
        ]
      }
    ];

    const target: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'fa', parentId: 'r0', title: 'Folder A', order: 1, createdAt: 0 },
      { id: 'ta2', parentId: 'fa', title: 'A2', url: 'https://a2.dev', order: 2, createdAt: 0 },
      { id: 'ta1', parentId: 'fa', title: 'A1', url: 'https://a1.dev', order: 3, createdAt: 0 },
      { id: 'fb', parentId: 'r0', title: 'Folder B', order: 4, createdAt: 0 },
      { id: 'tb1', parentId: 'fb', title: 'B1 Renamed', url: 'https://b1.dev', order: 5, createdAt: 0 },
      { id: 'tb2', parentId: 'fb', title: 'B2 New', url: 'https://b2.dev', order: 6, createdAt: 0 },
      { id: 'fc', parentId: 'r0', title: 'Folder C', order: 7, createdAt: 0 },
      { id: 'tc1', parentId: 'fc', title: 'C1', url: 'https://c1.dev', order: 8, createdAt: 0 }
    ];

    const summary = await syncLocalBookmarksIncremental(target);
    expect(summary).toEqual({
      created: 3,
      updated: 1,
      moved: 1,
      removed: 0,
      skipped: 0,
      skippedItems: []
    });

    const folders = tree[0]!.children![0]!.children!;
    expect(folders.map(f => f.title)).toEqual(['Folder A', 'Folder B', 'Folder C']);
    expect(folders[0]!.children!.map(c => c.id)).toEqual(['a-2', 'a-1']);
    expect(folders[1]!.children!.map(c => c.title)).toEqual(['B1 Renamed', 'B2 New']);
    expect(folders[2]!.children!.map(c => c.url)).toEqual(['https://c1.dev']);
  });

  it('preserves Firefox menu________ root and separator nodes without touching Chrome managed roots', async () => {
    const { syncLocalBookmarksIncremental } = await import('./bookmarks');

    const separator = {
      id: 'sep-1',
      parentId: 'menu________',
      title: '',
      syncing: false,
      type: 'separator'
    } as BookmarkTreeNode;

    const managedRoot = {
      id: 'managed-1',
      title: 'Managed Bookmarks',
      syncing: false,
      unmodifiable: 'managed',
      children: [
        {
          id: 'managed-item',
          parentId: 'managed-1',
          title: 'Intranet',
          url: 'https://intranet.corp',
          syncing: false,
          unmodifiable: 'managed'
        } as BookmarkTreeNode
      ]
    } as BookmarkTreeNode;

    tree = [
      {
        id: 'root________',
        title: '',
        syncing: false,
        children: [
          {
            id: 'menu________',
            title: 'Bookmarks Menu',
            syncing: false,
            children: [
              { id: 'm1', parentId: 'menu________', title: 'MDN', url: 'https://mdn.dev', syncing: false },
              separator
            ]
          },
          { id: 'toolbar_____', title: 'Bookmarks Toolbar', syncing: false, children: [] },
          { id: 'unfiled_____', title: 'Other Bookmarks', syncing: false, children: [] },
          { id: 'mobile______', title: 'Mobile Bookmarks', syncing: false, children: [] },
          managedRoot
        ]
      }
    ];

    const target: BookmarkItem[] = [
      { id: 'rm', rootRole: 'menu', title: 'Bookmarks Menu', order: 0, createdAt: 0 },
      { id: 'tm1', parentId: 'rm', title: 'MDN Docs', url: 'https://mdn.dev', order: 1, createdAt: 0 },
      { id: 'ru', rootRole: 'other', title: 'Other Bookmarks', order: 2, createdAt: 0 },
      { id: 'tu1', parentId: 'ru', title: 'Unfiled Item', url: 'https://unfiled.dev', order: 3, createdAt: 0 }
    ];

    const summary = await syncLocalBookmarksIncremental(target);
    expect(summary).toEqual({
      created: 1,
      updated: 1,
      moved: 0,
      removed: 0,
      skipped: 0,
      skippedItems: []
    });

    const menuChildren = tree[0]!.children![0]!.children!;
    expect(menuChildren.map(c => c.id)).toEqual(['m1', 'sep-1']);
    expect(menuChildren[0]!.title).toBe('MDN Docs');
    expect(tree[0]!.children![2]!.children!.map(c => c.url)).toEqual(['https://unfiled.dev']);
    expect(tree[0]!.children![4]!.children!.map(c => c.id)).toEqual(['managed-item']);
  });

  it('does not wipe secondary Chrome 134 multi-root folders or folderType managed roots', async () => {
    const { syncLocalBookmarksIncremental } = await import('./bookmarks');

    tree = [
      {
        id: '0',
        title: '',
        syncing: false,
        children: [
          {
            id: 'acc-bar',
            title: 'Bookmarks Bar',
            folderType: 'bookmarks-bar',
            syncing: true,
            children: [
              { id: 'ab1', parentId: 'acc-bar', title: 'Old', url: 'https://old.dev', syncing: true }
            ]
          },
          {
            id: 'local-bar',
            title: 'Bookmarks Bar',
            folderType: 'bookmarks-bar',
            syncing: false,
            children: [
              { id: 'lb1', parentId: 'local-bar', title: 'Local Only', url: 'https://local-only.dev', syncing: false }
            ]
          },
          {
            id: 'acc-other',
            title: 'Other Bookmarks',
            folderType: 'other',
            syncing: true,
            children: []
          },
          {
            id: 'managed-ft',
            title: 'Work Managed',
            folderType: 'managed',
            syncing: false,
            children: [
              { id: 'mf1', parentId: 'managed-ft', title: 'Corp', url: 'https://corp.dev', syncing: false }
            ]
          }
        ]
      }
    ];

    const target: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 't1', parentId: 'r0', title: 'New', url: 'https://new.dev', order: 1, createdAt: 0 }
    ];

    await syncLocalBookmarksIncremental(target);

    expect(tree[0]!.children![0]!.children!.map(c => c.url)).toEqual(['https://new.dev']);
    expect(tree[0]!.children![1]!.children!.map(c => c.id)).toEqual(['lb1']);
    expect(tree[0]!.children![3]!.children!.map(c => c.id)).toEqual(['mf1']);
  });

  it('prevents separator index drift and two-pass matches exact title before URL fallback', async () => {
    const { syncLocalBookmarksIncremental } = await import('./bookmarks');

    const leadingSep = {
      id: 'sep-0',
      parentId: '1',
      title: '',
      syncing: false,
      type: 'separator'
    } as BookmarkTreeNode;

    tree[0]!.children![0]!.children = [
      leadingSep,
      { id: 'dup-1', parentId: '1', title: 'Old Name', url: 'https://dup.dev', dateAdded: 1, syncing: false },
      { id: 'dup-2', parentId: '1', title: 'Keep Exact', url: 'https://dup.dev', dateAdded: 2, syncing: false }
    ];

    const target: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 't1', parentId: 'r0', title: 'New Name', url: 'https://dup.dev', order: 1, createdAt: 0 },
      { id: 't2', parentId: 'r0', title: 'Keep Exact', url: 'https://dup.dev', order: 2, createdAt: 0 }
    ];

    const summary = await syncLocalBookmarksIncremental(target);
    expect(summary.updated).toBe(1);
    expect(summary.moved).toBe(0);
    expect(tree[0]!.children![0]!.children!.map(c => ({ id: c.id, title: c.title }))).toEqual([
      { id: 'sep-0', title: '' },
      { id: 'dup-1', title: 'New Name' },
      { id: 'dup-2', title: 'Keep Exact' }
    ]);
  });
});
