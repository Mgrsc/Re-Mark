import { describe, expect, it } from 'bun:test';
import {
  countBookmarkTree,
  flattenBookmarkTree,
  flattenBookmarkTreeForSearch,
  getFolderFacets,
  getRecentBookmarks,
  resolveBrowserRootIds,
  searchBookmarkItems,
  type BookmarkTreeNode
} from './bookmarks';

function makeNode(
  node: Omit<BookmarkTreeNode, 'syncing'> & Partial<Pick<BookmarkTreeNode, 'syncing'>>
): BookmarkTreeNode {
  return {
    syncing: false,
    ...node
  };
}

describe('resolveBrowserRootIds', () => {
  it('resolves Chrome root IDs accurately', () => {
    const chromeTree = [
      makeNode({
        id: '0',
        title: '',
        children: [
          makeNode({ id: '1', title: '书签栏', children: [] }),
          makeNode({ id: '2', title: '其他书签', children: [] }),
          makeNode({ id: '3', title: '移动书签', children: [] })
        ]
      })
    ];

    expect(resolveBrowserRootIds(chromeTree)).toEqual({
      bar: '1',
      other: '2',
      mobile: '3',
      menu: '2'
    });
  });

  it('resolves Firefox root IDs including dedicated Bookmarks Menu root', () => {
    const firefoxTree = [
      makeNode({
        id: 'root________',
        title: '',
        children: [
          makeNode({ id: 'menu________', title: 'Bookmarks Menu', children: [] }),
          makeNode({ id: 'toolbar_____', title: 'Bookmarks Toolbar', children: [] }),
          makeNode({ id: 'unfiled_____', title: 'Other Bookmarks', children: [] }),
          makeNode({ id: 'mobile______', title: 'Mobile Bookmarks', children: [] })
        ]
      })
    ];

    expect(resolveBrowserRootIds(firefoxTree)).toEqual({
      bar: 'toolbar_____',
      other: 'unfiled_____',
      mobile: 'mobile______',
      menu: 'menu________'
    });
  });

  it('falls back missing mobile and menu roots to other root and skips managed roots', () => {
    const managedRoot = {
      ...makeNode({ id: '99', title: 'Managed Bookmarks', children: [] }),
      unmodifiable: 'managed'
    } as BookmarkTreeNode;

    const tree = [
      makeNode({
        id: '0',
        title: '',
        children: [
          makeNode({ id: '1', title: 'Bookmarks Bar', children: [] }),
          makeNode({ id: '2', title: 'Other Bookmarks', children: [] }),
          managedRoot
        ]
      })
    ];

    expect(resolveBrowserRootIds(tree)).toEqual({
      bar: '1',
      other: '2',
      mobile: '2',
      menu: '2'
    });
  });
});

describe('countBookmarkTree, flattenBookmarkTree, and search index', () => {
  const sampleTree = [
    makeNode({
      id: '0',
      title: '',
      children: [
        makeNode({
          id: '1',
          title: 'Bookmarks Bar',
          children: [
            makeNode({
              id: '10',
              title: 'Frontend',
              children: [
                makeNode({
                  id: '100',
                  title: 'React Docs',
                  url: 'https://react.dev/reference/react',
                  dateAdded: 1700000000000
                }),
                makeNode({
                  id: '101',
                  title: 'Re-Mark Repository',
                  url: 'https://github.com/example/re-mark',
                  dateAdded: 1700000005000
                })
              ]
            })
          ]
        }),
        makeNode({
          id: '2',
          title: 'Other Bookmarks',
          children: [
            makeNode({
              id: '200',
              title: 'Engineering Blog',
              url: 'https://example.com/react-patterns',
              dateAdded: 1700000002000
            })
          ]
        })
      ]
    })
  ];

  it('counts only bookmark URLs in nested trees', () => {
    expect(countBookmarkTree(sampleTree)).toBe(3);
  });

  it('flattens tree synchronously with deterministic root roles and parent links', () => {
    const flattened = flattenBookmarkTree(sampleTree);
    expect(
      flattened.map(item => ({
        id: item.id,
        parentId: item.parentId,
        rootRole: item.rootRole,
        title: item.title
      }))
    ).toEqual([
      { id: 'n-0', parentId: undefined, rootRole: 'bar', title: 'Bookmarks Bar' },
      { id: 'n-1', parentId: 'n-0', rootRole: undefined, title: 'Frontend' },
      { id: 'n-2', parentId: 'n-1', rootRole: undefined, title: 'React Docs' },
      { id: 'n-3', parentId: 'n-1', rootRole: undefined, title: 'Re-Mark Repository' },
      { id: 'n-4', parentId: undefined, rootRole: 'other', title: 'Other Bookmarks' },
      { id: 'n-5', parentId: 'n-4', rootRole: undefined, title: 'Engineering Blog' }
    ]);
  });

  it('builds precomputed search index, recents, and folder facets', () => {
    const index = flattenBookmarkTreeForSearch(sampleTree);
    expect(index[0]).toMatchObject({
      id: '100',
      title: 'React Docs',
      host: 'react.dev',
      displayUrl: 'react.dev/reference/react',
      folderPath: 'Bookmarks Bar / Frontend',
      leafFolder: 'Frontend',
      titleLower: 'react docs'
    });

    const recents = getRecentBookmarks(index, 2);
    expect(recents.map(item => item.id)).toEqual(['101', '200']);

    const facets = getFolderFacets(index, 5);
    expect(facets[0]).toEqual({
      path: 'Bookmarks Bar / Frontend',
      label: 'Frontend',
      count: 2
    });
  });

  it('ranks title matches ahead of URL matches and supports folder filters', () => {
    const index = flattenBookmarkTreeForSearch(sampleTree);

    expect(searchBookmarkItems(index, '   ')).toEqual({ matches: [], total: 0 });

    const ranked = searchBookmarkItems(index, 'react');
    expect(ranked.matches.map(item => item.id)).toEqual(['100', '200']);
    expect(ranked.total).toBe(2);

    const multiToken = searchBookmarkItems(index, 'frontend reference');
    expect(multiToken.matches.map(item => item.id)).toEqual(['100']);

    const folderOnly = searchBookmarkItems(index, '', 1, 'Bookmarks Bar / Frontend');
    expect(folderOnly.matches.map(item => item.id)).toEqual(['100']);
    expect(folderOnly.total).toBe(2);
  });

  it('extracts host and displayUrl consistently across standard and edge-case URLs', () => {
    const edgeTree = [
      makeNode({
        id: '0',
        title: '',
        children: [
          makeNode({
            id: '1',
            title: 'Bookmarks Bar',
            children: [
              makeNode({ id: 'u1', title: 'WWW Upper', url: 'https://WWW.GitHub.COM:443/org/repo?tab=1#top', dateAdded: 10 }),
              makeNode({ id: 'u2', title: 'Root Slash', url: 'http://www.example.com/', dateAdded: 20 }),
              makeNode({ id: 'u3', title: 'Chrome Settings', url: 'chrome://extensions/', dateAdded: 30 }),
              makeNode({ id: 'u4', title: 'Dot Segment', url: 'https://docs.example.com/a/../b/page', dateAdded: 30 }),
              makeNode({ id: 'u5', title: 'Mailto', url: 'mailto:hi@example.com', dateAdded: 5 })
            ]
          })
        ]
      })
    ];

    const index = flattenBookmarkTreeForSearch(edgeTree);
    expect(index.map(item => ({ id: item.id, host: item.host, displayUrl: item.displayUrl }))).toEqual([
      { id: 'u1', host: 'github.com', displayUrl: 'github.com/org/repo' },
      { id: 'u2', host: 'example.com', displayUrl: 'example.com' },
      { id: 'u3', host: 'extensions', displayUrl: 'extensions' },
      { id: 'u4', host: 'docs.example.com', displayUrl: 'docs.example.com/b/page' },
      { id: 'u5', host: 'mailto', displayUrl: 'hi@example.com' }
    ]);

    const top2 = getRecentBookmarks(index, 2);
    expect(top2.map(item => item.id)).toEqual(['u4', 'u3']);
  });

  it('skips Firefox separators and Chrome managed bookmarks consistently across flatten, search, and count', () => {
    const separatorNode = {
      ...makeNode({ id: 'sep-1', title: '' }),
      type: 'separator'
    } as BookmarkTreeNode;

    const managedRoot = {
      ...makeNode({
        id: 'managed-root',
        title: 'Managed Bookmarks',
        children: [
          {
            ...makeNode({ id: 'm-1', title: 'Corp Portal', url: 'https://corp.internal' }),
            unmodifiable: 'managed'
          } as BookmarkTreeNode
        ]
      }),
      unmodifiable: 'managed'
    } as BookmarkTreeNode;

    const mixedTree = [
      makeNode({
        id: 'root________',
        title: '',
        children: [
          makeNode({
            id: 'menu________',
            title: 'Bookmarks Menu',
            children: [
              makeNode({ id: 'b-1', title: 'Mozilla', url: 'https://mozilla.org', dateAdded: 100 }),
              separatorNode
            ]
          }),
          managedRoot
        ]
      })
    ];

    expect(countBookmarkTree(mixedTree)).toBe(1);
    expect(flattenBookmarkTreeForSearch(mixedTree).map(item => item.url)).toEqual(['https://mozilla.org']);
    expect(flattenBookmarkTree(mixedTree).map(item => ({ rootRole: item.rootRole, title: item.title, url: item.url }))).toEqual([
      { rootRole: 'menu', title: 'Bookmarks Menu', url: undefined },
      { rootRole: undefined, title: 'Mozilla', url: 'https://mozilla.org' }
    ]);
  });
});
