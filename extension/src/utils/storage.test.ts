import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

type StorageValues = Record<string, unknown>;
type StorageGetInput = StorageValues | string[];

let localValues: StorageValues;
let syncValues: StorageValues;
let localGetCalls = 0;
let localSetCalls = 0;
let failSetOnLargeSnapshot = false;

mock.module('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: async (input: StorageGetInput) => {
          localGetCalls += 1;
          return getStorageValues(input, localValues);
        },
        set: async (values: StorageValues) => {
          localSetCalls += 1;
          if (failSetOnLargeSnapshot && 'baseBookmarkSnapshot' in values) {
            throw new Error('QUOTA_BYTES quota exceeded');
          }
          localValues = { ...localValues, ...values };
        },
        remove: async (keys: string[]) => {
          for (const key of keys) {
            delete localValues[key];
          }
        }
      },
      sync: {
        get: async (input: StorageGetInput) => getStorageValues(input, syncValues),
        remove: async (keys: string[]) => {
          for (const key of keys) {
            delete syncValues[key];
          }
        }
      }
    }
  }
}));

function getStorageValues(input: StorageGetInput, values: StorageValues): StorageValues {
  if (Array.isArray(input)) {
    return Object.fromEntries(input.filter(key => key in values).map(key => [key, values[key]]));
  }
  return { ...input, ...values };
}

describe('storage settings and sync metadata', () => {
  beforeEach(() => {
    localValues = {};
    syncValues = {};
    localGetCalls = 0;
    localSetCalls = 0;
    failSetOnLargeSnapshot = false;
  });

  afterEach(() => {
    mock.restore();
  });

  it('defaults to system theme, autoPull enabled, 15m remote check, and auto language', async () => {
    const { getSettings } = await import('./storage');
    await expect(getSettings()).resolves.toEqual({
      githubToken: '',
      gistId: '',
      autoSync: false,
      syncDelay: 5,
      autoPull: true,
      remoteCheckInterval: 15,
      theme: 'system',
      language: 'auto'
    });
  });

  it('migrates legacy theme names smoothly', async () => {
    const { getSettings } = await import('./storage');

    localValues = { theme: 'terminal', legacySyncMigrated: true };
    await expect(getSettings()).resolves.toMatchObject({ theme: 'dark' });

    localValues = { theme: 'brutalist', legacySyncMigrated: true };
    await expect(getSettings()).resolves.toMatchObject({ theme: 'light' });
  });

  it('migrates legacy sync credentials only once and never resurrects cleared tokens', async () => {
    syncValues = { githubToken: 'legacy-token', gistId: 'legacy-gist' };
    const { getSettings, saveSettings } = await import('./storage');

    const first = await getSettings();
    expect(first.githubToken).toBe('legacy-token');

    await saveSettings({ githubToken: '', gistId: '' });
    const afterClear = await getSettings();
    expect(afterClear.githubToken).toBe('');
    expect(afterClear.gistId).toBe('');
  });

  it('clamps syncDelay and remoteCheckInterval safely', async () => {
    const { normalizeRemoteCheckInterval, normalizeSyncDelay } = await import('./storage');
    expect(normalizeSyncDelay('')).toBe(5);
    expect(normalizeSyncDelay(Number.NaN)).toBe(5);
    expect(normalizeSyncDelay(0)).toBe(1);
    expect(normalizeSyncDelay(120)).toBe(60);
    expect(normalizeSyncDelay('12')).toBe(12);

    expect(normalizeRemoteCheckInterval(0)).toBe(0);
    expect(normalizeRemoteCheckInterval('0')).toBe(0);
    expect(normalizeRemoteCheckInterval(2)).toBe(5);
    expect(normalizeRemoteCheckInterval(300)).toBe(180);
    expect(normalizeRemoteCheckInterval('30')).toBe(30);
  });

  it('retains a bounded ring buffer of sync logs and undo snapshots', async () => {
    const { appendSyncLog, getSyncLogs, getUndoSnapshot, getUndoSnapshotMeta, saveUndoSnapshot } = await import(
      './storage'
    );

    for (let i = 0; i < 30; i += 1) {
      await appendSyncLog({
        timestamp: 1000 + i,
        action: 'sync',
        source: 'manual',
        outcome: 'success',
        summary: `Entry ${i}`,
        durationMs: 10
      });
    }

    const logs = await getSyncLogs();
    expect(logs).toHaveLength(25);
    expect(logs[0]?.summary).toBe('Entry 29');

    await saveUndoSnapshot({
      createdAt: 5000,
      reason: 'download',
      bookmarkCount: 2,
      items: []
    });
    expect(await getUndoSnapshotMeta()).toEqual({
      createdAt: 5000,
      reason: 'download',
      bookmarkCount: 2
    });
    expect((await getUndoSnapshot())?.bookmarkCount).toBe(2);
  });

  it('loads popup and options bootstrap state in a single local storage IPC and commits batches atomically', async () => {
    const {
      commitStorageBatch,
      getOptionsBootstrapState,
      getPopupBootstrapState,
      SYNC_STATUS_KEY
    } = await import('./storage');

    localValues = {
      legacySyncMigrated: true,
      githubToken: 'ghp_batch',
      gistId: 'gist_batch',
      localCount: 42,
      remoteCount: 40,
      [SYNC_STATUS_KEY]: { state: 'synced', lastSyncedAt: 9999 }
    };

    localGetCalls = 0;
    const popupState = await getPopupBootstrapState();
    expect(localGetCalls).toBe(1);
    expect(popupState.settings.githubToken).toBe('ghp_batch');
    expect(popupState.counts).toEqual({ local: 42, remote: 40 });
    expect(popupState.syncStatus.state).toBe('synced');

    localGetCalls = 0;
    localSetCalls = 0;
    await commitStorageBatch(
      {
        localCount: 43,
        remoteCount: 43,
        [SYNC_STATUS_KEY]: { state: 'synced', lastSyncedAt: 10000 }
      },
      {
        timestamp: 10000,
        action: 'upload',
        source: 'manual',
        outcome: 'success',
        summary: 'Synced 43 bookmarks',
        durationMs: 120,
        localCount: 43,
        remoteCount: 43
      }
    );
    expect(localSetCalls).toBe(1);

    localGetCalls = 0;
    const optionsState = await getOptionsBootstrapState();
    expect(localGetCalls).toBe(1);
    expect(optionsState.localCount).toBe(43);
    expect(optionsState.remoteCount).toBe(43);
    expect(optionsState.syncLogs).toHaveLength(1);
    expect(optionsState.syncLogs[0]?.summary).toBe('Synced 43 bookmarks');
  });

  it('removes stale keys via removeKeys and falls back safely if BASE_SNAPSHOT_KEY hits quota', async () => {
    const {
      BASE_SNAPSHOT_KEY,
      commitStorageBatch,
      GIST_ETAG_KEY,
      SYNC_STATUS_KEY
    } = await import('./storage');

    localValues = {
      [GIST_ETAG_KEY]: '"stale-etag"',
      [BASE_SNAPSHOT_KEY]: [{ id: 'old', title: 'Old', order: 0, createdAt: 0 }]
    };

    failSetOnLargeSnapshot = true;
    await commitStorageBatch(
      {
        [BASE_SNAPSHOT_KEY]: [{ id: 'huge', title: 'Huge', order: 0, createdAt: 0 }],
        [SYNC_STATUS_KEY]: { state: 'synced', lastSyncedAt: 20000 }
      },
      undefined,
      [GIST_ETAG_KEY]
    );

    expect(localValues[SYNC_STATUS_KEY]).toEqual({ state: 'synced', lastSyncedAt: 20000 });
    expect(localValues[BASE_SNAPSHOT_KEY]).toBeUndefined();
    expect(localValues[GIST_ETAG_KEY]).toBeUndefined();
  });

  it('scrubs legacy credentials from browser.storage.sync after migration and during cleanup', async () => {
    const { cleanupLegacyStorage, getSettings } = await import('./storage');

    syncValues = {
      githubToken: 'ghp_legacy_sync',
      gistId: 'gist_legacy_sync'
    };

    const migrated = await getSettings();
    expect(migrated.githubToken).toBe('ghp_legacy_sync');
    expect(syncValues.githubToken).toBeUndefined();
    expect(syncValues.gistId).toBeUndefined();

    syncValues = {
      githubToken: 'ghp_lingering',
      gistId: 'gist_lingering'
    };
    await cleanupLegacyStorage();
    expect(syncValues.githubToken).toBeUndefined();
    expect(syncValues.gistId).toBeUndefined();
  });
});
