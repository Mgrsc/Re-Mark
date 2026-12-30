import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type {
  BackgroundActionResponse,
  BackgroundRequest,
  BookmarkItem,
  SyncStatusRecord
} from '../types';
import type { BookmarkTreeNode } from '../utils/bookmarks';

type StorageValues = Record<string, unknown>;
type StorageChangeMap = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type MessageListener = (
  msg: unknown,
  sender: unknown,
  sendResponse: (res: BackgroundActionResponse) => void
) => boolean | undefined;
type StorageListener = (changes: StorageChangeMap, areaName: string) => void;
type AlarmListener = (alarm: { name: string }) => void;
type OmniboxChangedListener = (
  text: string,
  suggest: (items: Array<{ content: string; description: string }>) => void
) => void;
type OmniboxEnteredListener = (text: string, disposition: string) => void;

let localStorageData: StorageValues = {};
let syncStorageData: StorageValues = {};
let bookmarkTree: BookmarkTreeNode[] = [];
let nextBookmarkId = 500;
let activeAlarms = new Map<string, { name: string; scheduledTime: number }>();
let createdNotifications: Array<{ id?: string; title: string; message: string }> = [];
let badgeText = '';
let openedTabUrls: string[] = [];

const messageListeners: MessageListener[] = [];
const storageListeners: StorageListener[] = [];
const alarmListeners: AlarmListener[] = [];
const omniboxChangedListeners: OmniboxChangedListener[] = [];
const omniboxEnteredListeners: OmniboxEnteredListener[] = [];
let backgroundMain: (() => void) | null = null;
let initialized = false;

const originalFetch = globalThis.fetch;
const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(navigator, 'userAgent');

function setUserAgent(ua: string): void {
  Object.defineProperty(navigator, 'userAgent', {
    value: ua,
    configurable: true
  });
}

function restoreUserAgent(): void {
  if (originalUserAgentDescriptor) {
    Object.defineProperty(navigator, 'userAgent', originalUserAgentDescriptor);
  }
}

function getStorageSlice(input: unknown, store: StorageValues): StorageValues {
  if (Array.isArray(input)) {
    return Object.fromEntries(input.filter(key => key in store).map(key => [key, store[key]]));
  }
  if (typeof input === 'string') {
    return input in store ? { [input]: store[input] } : {};
  }
  return { ...(input as StorageValues), ...store };
}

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

mock.module('wxt/utils/define-background', () => ({
  defineBackground: (cb: () => void) => {
    backgroundMain = cb;
    return cb;
  }
}));

mock.module('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: async (input: unknown) => getStorageSlice(input, localStorageData),
        set: async (values: StorageValues) => {
          const changes: StorageChangeMap = {};
          for (const [key, newValue] of Object.entries(values)) {
            const oldValue = localStorageData[key];
            if (oldValue !== newValue) {
              changes[key] = { oldValue, newValue };
            }
          }
          localStorageData = { ...localStorageData, ...values };
          if (Object.keys(changes).length > 0) {
            for (const listener of storageListeners) {
              listener(changes, 'local');
            }
          }
        },
        remove: async (keys: string | string[]) => {
          const keyList = Array.isArray(keys) ? keys : [keys];
          for (const key of keyList) {
            delete localStorageData[key];
          }
        }
      },
      sync: {
        get: async (input: unknown) => getStorageSlice(input, syncStorageData)
      },
      onChanged: {
        addListener: (fn: StorageListener) => storageListeners.push(fn)
      }
    },
    bookmarks: {
      getTree: async () => structuredClone(bookmarkTree),
      create: async (details: { parentId?: string; index?: number; title?: string; url?: string }) => {
        if (details.url?.startsWith('invalid://')) {
          throw new Error('Invalid URL');
        }
        const parentInfo = details.parentId ? findNodeAndParent(bookmarkTree, details.parentId) : null;
        if (!parentInfo) throw new Error('Parent not found');
        const created: BookmarkTreeNode = {
          id: String(nextBookmarkId++),
          parentId: details.parentId,
          title: details.title ?? '',
          url: details.url,
          syncing: false,
          dateAdded: Date.now(),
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
        const found = findNodeAndParent(bookmarkTree, id);
        if (!found) throw new Error('Node not found');
        if (changes.title !== undefined) found.node.title = changes.title;
        return structuredClone(found.node);
      },
      move: async (id: string, dest: { parentId?: string; index?: number }) => {
        const found = findNodeAndParent(bookmarkTree, id);
        if (!found || !found.parent?.children) throw new Error('Node not found');
        found.parent.children.splice(found.index, 1);
        const destParent = dest.parentId
          ? findNodeAndParent(bookmarkTree, dest.parentId)?.node
          : found.parent;
        if (!destParent) throw new Error('Dest not found');
        destParent.children = destParent.children ?? [];
        const idx =
          typeof dest.index === 'number'
            ? Math.min(Math.max(0, dest.index), destParent.children.length)
            : destParent.children.length;
        destParent.children.splice(idx, 0, found.node);
        return structuredClone(found.node);
      },
      removeTree: async (id: string) => {
        const found = findNodeAndParent(bookmarkTree, id);
        if (!found || !found.parent?.children) return;
        found.parent.children.splice(found.index, 1);
      },
      onImportBegan: { addListener: () => {} },
      onImportEnded: { addListener: () => {} },
      onCreated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
      onChanged: { addListener: () => {} },
      onMoved: { addListener: () => {} },
      onChildrenReordered: { addListener: () => {} }
    },
    alarms: {
      create: async (name: string, info: { delayInMinutes?: number }) => {
        activeAlarms.set(name, {
          name,
          scheduledTime: Date.now() + (info.delayInMinutes ?? 1) * 60_000
        });
      },
      clear: async (name: string) => activeAlarms.delete(name),
      get: async (name: string) => activeAlarms.get(name),
      onAlarm: {
        addListener: (fn: AlarmListener) => alarmListeners.push(fn)
      }
    },
    action: {
      setBadgeText: async ({ text }: { text: string }) => {
        badgeText = text;
      },
      setBadgeBackgroundColor: async () => {},
      setBadgeTextColor: async () => {}
    },
    notifications: {
      create: async (arg1: string | { title: string; message: string }, arg2?: { title: string; message: string }) => {
        if (typeof arg1 === 'string' && arg2) {
          createdNotifications.push({ id: arg1, title: arg2.title, message: arg2.message });
        } else if (typeof arg1 === 'object') {
          createdNotifications.push({ title: arg1.title, message: arg1.message });
        }
      },
      clear: async () => true,
      onClicked: { addListener: () => {} }
    },
    omnibox: {
      setDefaultSuggestion: () => {},
      onInputChanged: {
        addListener: (fn: OmniboxChangedListener) => omniboxChangedListeners.push(fn)
      },
      onInputEntered: {
        addListener: (fn: OmniboxEnteredListener) => omniboxEnteredListeners.push(fn)
      }
    },
    tabs: {
      query: async () => [{ id: 1 }],
      update: async (_id: number, props: { url?: string }) => {
        if (props.url) openedTabUrls.push(props.url);
      },
      create: async (props: { url?: string }) => {
        if (props.url) openedTabUrls.push(props.url);
      }
    },
    runtime: {
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: {
        addListener: (fn: MessageListener) => messageListeners.push(fn)
      },
      openOptionsPage: async () => {}
    }
  }
}));

async function ensureBackgroundBooted(): Promise<void> {
  if (!initialized) {
    await import('../entrypoints/background');
    backgroundMain?.();
    initialized = true;
  }
}

function sendBgRequest(req: BackgroundRequest): Promise<BackgroundActionResponse> {
  return new Promise(resolve => {
    const listener = messageListeners[0];
    if (!listener) throw new Error('No message listener registered');
    listener(req, {}, resolve);
  });
}

async function flushQueue(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 25));
}

function makeChromeTree(barLinks: Array<{ id: string; title: string; url: string }>): BookmarkTreeNode[] {
  return [
    {
      id: '0',
      title: '',
      syncing: false,
      children: [
        {
          id: '1',
          title: 'Bookmarks Bar',
          syncing: false,
          children: barLinks.map(link => ({
            id: link.id,
            parentId: '1',
            title: link.title,
            url: link.url,
            dateAdded: 1700000000000,
            syncing: false
          }))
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
}

function makeGistResponse(items: BookmarkItem[], updatedAt: number, revision = 'rev-1'): Response {
  return new Response(
    JSON.stringify({
      updated_at: new Date(updatedAt).toISOString(),
      history: [{ version: revision }],
      files: {
        'bookmarks.json': {
          content: JSON.stringify({
            version: '3.0',
            updatedAt,
            browser: 'Test',
            items
          })
        }
      }
    }),
    { status: 200, headers: { etag: `"${revision}"` } }
  );
}

describe('background state machine and Omnibox', () => {
  beforeEach(async () => {
    localStorageData = {
      legacySyncMigrated: true,
      language: 'en'
    };
    syncStorageData = {};
    bookmarkTree = makeChromeTree([
      { id: '10', title: 'Re:Mark Docs', url: 'https://remark.dev' }
    ]);
    nextBookmarkId = 500;
    activeAlarms = new Map();
    createdNotifications = [];
    badgeText = '';
    openedTabUrls = [];
    globalThis.fetch = originalFetch;
    setUserAgent('Mozilla/5.0 Chrome/134.0.0.0');
    await ensureBackgroundBooted();
    await flushQueue();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    restoreUserAgent();
  });

  it('saveSettingsAndSync does not let storage.onChanged wipe a fresh conflict back to idle', async () => {
    const remoteItems: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'r1', parentId: 'r0', title: 'Remote Link', url: 'https://remote.dev', order: 1, createdAt: 0 }
    ];
    globalThis.fetch = (async () => makeGistResponse(remoteItems, 1700001000000, 'rev-remote')) as unknown as typeof fetch;

    const response = await sendBgRequest({
      action: 'saveSettingsAndSync',
      settings: {
        githubToken: 'ghp_valid_token',
        gistId: 'gist-new-1'
      }
    });
    await flushQueue();

    expect(response.success).toBe(false);
    expect(response.code).toBe('REMOTE_CONFLICT');
    const status = localStorageData.syncStatus as SyncStatusRecord;
    expect(status.state).toBe('conflict');
    expect(status.errorCode).toBe('REMOTE_CONFLICT');
  });

  it('clears pending alarms and resets status to idle when githubToken is cleared', async () => {
    localStorageData = {
      ...localStorageData,
      githubToken: 'ghp_old',
      gistId: 'gist-1',
      syncStatus: {
        state: 'dirty',
        autoSyncScheduledAt: Date.now() + 60_000
      } satisfies SyncStatusRecord
    };
    activeAlarms.set('auto-sync-bookmarks', { name: 'auto-sync-bookmarks', scheduledTime: Date.now() + 60_000 });
    activeAlarms.set('retry-sync-bookmarks', { name: 'retry-sync-bookmarks', scheduledTime: Date.now() + 120_000 });

    const { saveSettings } = await import('../utils/storage');
    await saveSettings({ githubToken: '' });
    await flushQueue();

    expect(activeAlarms.has('auto-sync-bookmarks')).toBe(false);
    expect(activeAlarms.has('retry-sync-bookmarks')).toBe(false);
    expect((localStorageData.syncStatus as SyncStatusRecord).state).toBe('idle');
    expect(badgeText).toBe('');
  });

  it('preserves AUTH_EXPIRED across invalid backup, clear, and undo', async () => {
    const authStatus: SyncStatusRecord = {
      state: 'error',
      errorCode: 'AUTH_EXPIRED',
      errorMessage: 'Token expired',
      errorAt: Date.now()
    };
    localStorageData = {
      ...localStorageData,
      githubToken: 'ghp_expired',
      gistId: 'gist-1',
      syncStatus: authStatus
    };

    const invalidRes = await sendBgRequest({
      action: 'restoreBackup',
      content: '{not-valid-json',
      filename: 'bad.json'
    });
    expect(invalidRes.success).toBe(false);
    expect(invalidRes.code).toBe('INVALID_DATA');
    expect((localStorageData.syncStatus as SyncStatusRecord).errorCode).toBe('AUTH_EXPIRED');

    const clearRes = await sendBgRequest({ action: 'clear' });
    expect(clearRes.success).toBe(true);
    expect((localStorageData.syncStatus as SyncStatusRecord).errorCode).toBe('AUTH_EXPIRED');

    const undoRes = await sendBgRequest({ action: 'undo' });
    expect(undoRes.success).toBe(true);
    expect((localStorageData.syncStatus as SyncStatusRecord).errorCode).toBe('AUTH_EXPIRED');
  });

  it('clears shrinkage state when deleted bookmarks are restored back above threshold', async () => {
    const tenLinks = Array.from({ length: 10 }, (_, idx) => ({
      id: String(100 + idx),
      title: `Link ${idx}`,
      url: `https://link${idx}.dev`
    }));
    bookmarkTree = makeChromeTree([]);
    localStorageData = {
      ...localStorageData,
      githubToken: 'ghp_valid',
      gistId: 'gist-1',
      trackedGistId: 'gist-1',
      baseBookmarkCount: 10,
      baseLocalFingerprint: 'old-fp',
      syncStatus: {
        state: 'shrinkage',
        errorCode: 'SHRINKAGE_GUARD',
        shrinkage: { localCount: 0, previousCount: 10, droppedCount: 10 }
      } satisfies SyncStatusRecord
    };

    const backupPayload = JSON.stringify({
      version: '3.0',
      updatedAt: Date.now(),
      browser: 'Test',
      items: [
        { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
        ...tenLinks.map((link, idx) => ({
          id: `n-${idx + 1}`,
          parentId: 'r0',
          title: link.title,
          url: link.url,
          order: idx + 1,
          createdAt: 0
        }))
      ]
    });

    const restoreRes = await sendBgRequest({
      action: 'restoreBackup',
      content: backupPayload,
      filename: 'restore.json'
    });
    expect(restoreRes.success).toBe(true);
    expect((localStorageData.syncStatus as SyncStatusRecord).state).toBe('dirty');
    expect((localStorageData.syncStatus as SyncStatusRecord).shrinkage).toBeUndefined();
  });

  it('labels 404 Gist missing with Gist Not Found notification and clears alarms on remote_ahead', async () => {
    localStorageData = {
      ...localStorageData,
      githubToken: 'ghp_valid',
      gistId: 'missing-gist',
      trackedGistId: 'missing-gist',
      autoPull: false,
      syncStatus: { state: 'synced', lastSyncedAt: 1000 } satisfies SyncStatusRecord
    };
    activeAlarms.set('auto-sync-bookmarks', { name: 'auto-sync-bookmarks', scheduledTime: Date.now() + 60_000 });
    activeAlarms.set('retry-sync-bookmarks', { name: 'retry-sync-bookmarks', scheduledTime: Date.now() + 60_000 });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })) as unknown as typeof fetch;

    const notFoundRes = await sendBgRequest({ action: 'sync' });
    expect(notFoundRes.success).toBe(false);
    expect(notFoundRes.code).toBe('NOT_FOUND');
    expect(createdNotifications[0]?.title).toBe('Gist Not Found');
    expect(activeAlarms.has('auto-sync-bookmarks')).toBe(false);
    expect(activeAlarms.has('retry-sync-bookmarks')).toBe(false);

    bookmarkTree = makeChromeTree([]);
    activeAlarms.set('auto-sync-bookmarks', { name: 'auto-sync-bookmarks', scheduledTime: Date.now() + 60_000 });
    activeAlarms.set('retry-sync-bookmarks', { name: 'retry-sync-bookmarks', scheduledTime: Date.now() + 60_000 });
    localStorageData = {
      ...localStorageData,
      gistId: 'gist-2',
      trackedGistId: 'gist-2',
      baseLocalFingerprint: undefined,
      syncStatus: {
        state: 'error',
        errorCode: 'NETWORK_ERROR',
        retryScheduledAt: Date.now() + 60_000,
        autoSyncScheduledAt: Date.now() + 60_000
      } satisfies SyncStatusRecord
    };

    const remoteItems: BookmarkItem[] = [
      { id: 'r0', rootRole: 'bar', title: 'Bookmarks Bar', order: 0, createdAt: 0 },
      { id: 'r1', parentId: 'r0', title: 'Remote', url: 'https://remote.dev', order: 1, createdAt: 0 }
    ];
    globalThis.fetch = (async () => makeGistResponse(remoteItems, 1700005000000, 'rev-2')) as unknown as typeof fetch;

    const refreshRes = await sendBgRequest({ action: 'refresh', force: true });
    expect(refreshRes.success).toBe(true);
    expect(refreshRes.data?.remoteAhead).toBe(true);
    expect(activeAlarms.has('auto-sync-bookmarks')).toBe(false);
    expect(activeAlarms.has('retry-sync-bookmarks')).toBe(false);
    const nextStatus = localStorageData.syncStatus as SyncStatusRecord;
    expect(nextStatus.state).toBe('remote_ahead');
    expect(nextStatus.retryScheduledAt).toBeUndefined();
    expect(nextStatus.autoSyncScheduledAt).toBeUndefined();
  });

  it('preserves pending upload retry intent even if a popup refresh fails transiently before retry alarm fires', async () => {
    localStorageData = {
      ...localStorageData,
      githubToken: 'ghp_valid',
      gistId: 'gist-retry',
      trackedGistId: 'gist-retry',
      autoSync: true,
      baseLocalFingerprint: 'stale-fp',
      syncStatus: { state: 'dirty' } satisfies SyncStatusRecord
    };

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Upstream 502' }), { status: 502 })) as unknown as typeof fetch;

    alarmListeners[0]?.({ name: 'auto-sync-bookmarks' });
    await flushQueue();
    expect(localStorageData.pendingRetryAction).toBe('upload');
    expect(activeAlarms.has('retry-sync-bookmarks')).toBe(true);

    await sendBgRequest({ action: 'refresh', source: 'popup', force: true });
    expect(localStorageData.pendingRetryAction).toBe('upload');

    let patched = false;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patched = true;
        return new Response(JSON.stringify({ history: [{ version: 'rev-uploaded' }] }), {
          status: 200,
          headers: { etag: '"etag-up"' }
        });
      }
      return makeGistResponse([], 0, 'rev-0');
    }) as unknown as typeof fetch;

    alarmListeners[0]?.({ name: 'retry-sync-bookmarks' });
    await flushQueue();
    expect(patched).toBe(true);
    expect((localStorageData.syncStatus as SyncStatusRecord).state).toBe('synced');
  });

  it('emits plain text Omnibox suggestions on Firefox, searches colon queries, and blocks javascript: URLs', async () => {
    setUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0');

    const suggestions = await new Promise<Array<{ content: string; description: string }>>(resolve => {
      omniboxChangedListeners[0]?.('re:mark', resolve);
    });
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]?.content).toBe('https://remark.dev');
    expect(suggestions[0]?.description).not.toContain('<match>');
    expect(suggestions[0]?.description).not.toContain('<url>');

    omniboxEnteredListeners[0]?.('re:mark', 'currentTab');
    await flushQueue();
    expect(openedTabUrls).toEqual(['https://remark.dev']);

    openedTabUrls = [];
    omniboxEnteredListeners[0]?.('javascript:alert(1)', 'currentTab');
    await flushQueue();
    expect(openedTabUrls).toEqual([]);
  });

  it('does not silently mark synced on upload when previous state is AUTH_EXPIRED with unchanged local bookmarks', async () => {
    const initialTree = makeChromeTree([
      { id: '10', title: 'Re:Mark', url: 'https://remark.dev' }
    ]);
    bookmarkTree = initialTree;
    const { flattenBookmarkTree } = await import('../utils/bookmarks');
    const { buildBookmarkFingerprint } = await import('../utils/bookmarkFingerprint');
    const fp = await buildBookmarkFingerprint(flattenBookmarkTree(initialTree));

    localStorageData = {
      ...localStorageData,
      githubToken: 'ghp_expired',
      gistId: 'gist-auth',
      trackedGistId: 'gist-auth',
      baseLocalFingerprint: fp,
      baseBookmarkCount: 1,
      syncStatus: {
        state: 'error',
        errorCode: 'AUTH_EXPIRED',
        lastSyncedAt: 1000
      } satisfies SyncStatusRecord
    };

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
    }) as unknown as typeof fetch;

    const res = await sendBgRequest({ action: 'upload' });
    expect(fetchCount).toBeGreaterThan(0);
    expect(res.success).toBe(false);
    expect(res.code).toBe('AUTH_EXPIRED');
    expect((localStorageData.syncStatus as SyncStatusRecord).state).toBe('error');
  });

  it('stops retry upload alarms when autoSync is disabled', async () => {
    localStorageData = {
      ...localStorageData,
      githubToken: 'ghp_valid',
      gistId: 'gist-auto-off',
      trackedGistId: 'gist-auto-off',
      autoSync: false,
      pendingRetryAction: 'upload',
      baseLocalFingerprint: 'stale-fp',
      syncStatus: {
        state: 'error',
        errorCode: 'NETWORK_ERROR',
        retryScheduledAt: Date.now() + 60_000
      } satisfies SyncStatusRecord
    };
    activeAlarms.set('retry-sync-bookmarks', {
      name: 'retry-sync-bookmarks',
      scheduledTime: Date.now() + 60_000
    });

    storageListeners[0]?.(
      { autoSync: { oldValue: true, newValue: false } },
      'local'
    );
    await flushQueue();
    expect(activeAlarms.has('retry-sync-bookmarks')).toBe(false);

    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return makeGistResponse([], 0, 'rev-0');
    }) as unknown as typeof fetch;

    localStorageData.pendingRetryAction = 'upload';
    alarmListeners[0]?.({ name: 'retry-sync-bookmarks' });
    await flushQueue();
    expect(fetchCalled).toBe(false);
  });

  it('blocks javascript: bookmark matches on Omnibox fallback search and rejects oversized backup payloads', async () => {
    bookmarkTree = makeChromeTree([
      { id: '99', title: 'Evil Bookmarklet', url: 'javascript:alert(1)' }
    ]);
    openedTabUrls = [];
    omniboxEnteredListeners[0]?.('evil bookmarklet', 'currentTab');
    await flushQueue();
    expect(openedTabUrls).toEqual([]);

    const oversized = 'a'.repeat(16 * 1024 * 1024 + 16);
    const restoreRes = await sendBgRequest({
      action: 'restoreBackup',
      content: oversized,
      filename: 'huge.json'
    });
    expect(restoreRes.success).toBe(false);
    expect(restoreRes.code).toBe('INVALID_DATA');
  });
});
