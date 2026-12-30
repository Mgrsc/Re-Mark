import { browser } from 'wxt/browser';
import type {
  BookmarkItem,
  LanguagePreference,
  Settings,
  SyncLogEntry,
  SyncStatusRecord,
  UndoSnapshotMeta,
  UndoSnapshotRecord
} from '../types';
import type { SkippedBookmarkRecord } from './bookmarks';
import { normalizeTheme } from './themes';

export const MIN_SYNC_DELAY_MINUTES = 1;
export const MAX_SYNC_DELAY_MINUTES = 60;
export const DEFAULT_SYNC_DELAY_MINUTES = 5;

export const MIN_REMOTE_CHECK_INTERVAL_MINUTES = 5;
export const MAX_REMOTE_CHECK_INTERVAL_MINUTES = 180;
export const DEFAULT_REMOTE_CHECK_INTERVAL_MINUTES = 15;

export const MAX_SYNC_LOG_ENTRIES = 25;

const LEGACY_SYNC_MIGRATED_KEY = 'legacySyncMigrated';
export const SYNC_STATUS_KEY = 'syncStatus';
export const SYNC_LOGS_KEY = 'syncLogs';
export const BASE_SNAPSHOT_KEY = 'baseBookmarkSnapshot';
export const UNDO_SNAPSHOT_KEY = 'undoBookmarkSnapshot';
export const UNDO_SNAPSHOT_META_KEY = 'undoBookmarkSnapshotMeta';
export const GIST_ETAG_KEY = 'gistEtag';
export const TRACKED_GIST_ID_KEY = 'trackedGistId';
export const BASE_REMOTE_UPDATED_AT_KEY = 'baseRemoteUpdatedAt';
export const REMOTE_UPDATED_AT_KEY = 'remoteUpdatedAt';
export const BASE_REMOTE_REVISION_KEY = 'baseRemoteRevision';
export const REMOTE_REVISION_KEY = 'remoteRevision';
export const BASE_LOCAL_FINGERPRINT_KEY = 'baseLocalFingerprint';
export const BASE_BOOKMARK_COUNT_KEY = 'baseBookmarkCount';
export const AUTO_SYNC_RETRY_COUNT_KEY = 'autoSyncRetryCount';
export const SKIPPED_REMOTE_ITEMS_KEY = 'skippedRemoteItems';
export const PENDING_RETRY_ACTION_KEY = 'pendingRetryAction';

const LEGACY_REMOVED_KEYS = [
  'aiApiKey',
  'aiApiUrl',
  'aiModel',
  'jinaApiKey',
  'enableSmartEnrichment',
  'enrichmentConcurrency',
  'titleLanguage',
  'enrichJob',
  'enrichmentRecords',
  'webUrl',
  'apiSecret'
];

export const DEFAULT_SETTINGS: Settings = {
  githubToken: '',
  gistId: '',
  autoSync: false,
  syncDelay: DEFAULT_SYNC_DELAY_MINUTES,
  autoPull: true,
  remoteCheckInterval: DEFAULT_REMOTE_CHECK_INTERVAL_MINUTES,
  theme: 'system',
  language: 'auto'
};

export interface PopupBootstrapState {
  settings: Settings;
  syncStatus: SyncStatusRecord;
  undoMeta: UndoSnapshotMeta | null;
  counts: { local: number; remote: number };
}

export interface OptionsBootstrapState {
  settings: Settings;
  syncStatus: SyncStatusRecord;
  syncLogs: SyncLogEntry[];
  undoMeta: UndoSnapshotMeta | null;
  localCount: number;
  remoteCount: number;
}

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];
const POPUP_BOOTSTRAP_KEYS = [
  ...SETTING_KEYS,
  LEGACY_SYNC_MIGRATED_KEY,
  SYNC_STATUS_KEY,
  UNDO_SNAPSHOT_META_KEY,
  'localCount',
  'remoteCount'
];
const OPTIONS_BOOTSTRAP_KEYS = [
  ...SETTING_KEYS,
  LEGACY_SYNC_MIGRATED_KEY,
  SYNC_STATUS_KEY,
  SYNC_LOGS_KEY,
  UNDO_SNAPSHOT_META_KEY,
  'localCount',
  'remoteCount'
];

export function normalizeSyncDelay(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_SYNC_DELAY_MINUTES;
  return Math.min(Math.max(Math.round(parsed), MIN_SYNC_DELAY_MINUTES), MAX_SYNC_DELAY_MINUTES);
}

export function normalizeRemoteCheckInterval(value: unknown): number {
  if (value === 0 || value === '0') return 0;
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_REMOTE_CHECK_INTERVAL_MINUTES;
  if (parsed <= 0) return 0;
  return Math.min(
    Math.max(Math.round(parsed), MIN_REMOTE_CHECK_INTERVAL_MINUTES),
    MAX_REMOTE_CHECK_INTERVAL_MINUTES
  );
}

export function normalizeLanguage(value: unknown): LanguagePreference {
  if (value === 'en' || value === 'zh' || value === 'auto') {
    return value;
  }
  return 'auto';
}

export function normalizeSettings(raw: Partial<Record<string, unknown>>): Settings {
  return {
    githubToken: typeof raw.githubToken === 'string' ? raw.githubToken.trim() : DEFAULT_SETTINGS.githubToken,
    gistId: typeof raw.gistId === 'string' ? raw.gistId.trim() : DEFAULT_SETTINGS.gistId,
    autoSync: Boolean(raw.autoSync),
    syncDelay: normalizeSyncDelay(raw.syncDelay),
    autoPull: raw.autoPull === undefined ? DEFAULT_SETTINGS.autoPull : Boolean(raw.autoPull),
    remoteCheckInterval:
      raw.remoteCheckInterval === undefined
        ? DEFAULT_SETTINGS.remoteCheckInterval
        : normalizeRemoteCheckInterval(raw.remoteCheckInterval),
    theme: normalizeTheme(raw.theme),
    language: normalizeLanguage(raw.language)
  };
}

async function clearLegacySyncCredentials(): Promise<void> {
  try {
    await browser.storage.sync?.remove(['githubToken', 'gistId']);
  } catch {}
}

async function resolveSettingsFromLocal(rawLocal: Record<string, unknown>): Promise<Settings> {
  const hasMigrated = rawLocal[LEGACY_SYNC_MIGRATED_KEY] === true;
  const hasLocalCredentials = Boolean(rawLocal.githubToken || rawLocal.gistId);

  if (!hasMigrated && !hasLocalCredentials) {
    try {
      const rawSync = await browser.storage.sync.get<Record<string, unknown>>(SETTING_KEYS);
      const merged = normalizeSettings({
        ...rawSync,
        ...Object.fromEntries(Object.entries(rawLocal).filter(([, value]) => value !== undefined))
      });
      await browser.storage.local.set({
        ...merged,
        [LEGACY_SYNC_MIGRATED_KEY]: true
      });
      await clearLegacySyncCredentials();
      return merged;
    } catch {
      await browser.storage.local.set({ [LEGACY_SYNC_MIGRATED_KEY]: true });
    }
  }

  return normalizeSettings(rawLocal);
}

function parseUndoSnapshotMeta(raw: unknown): UndoSnapshotMeta | null {
  const meta = raw as UndoSnapshotMeta | undefined;
  if (!meta || typeof meta.createdAt !== 'number') return null;
  return meta;
}

function parseSyncStatus(raw: unknown): SyncStatusRecord {
  const record = raw as SyncStatusRecord | undefined;
  return record ?? { state: 'idle' };
}

function parseSyncLogs(raw: unknown): SyncLogEntry[] {
  return Array.isArray(raw) ? (raw as SyncLogEntry[]) : [];
}

function buildNextSyncLogs(current: SyncLogEntry[], entry: Omit<SyncLogEntry, 'id'>): SyncLogEntry[] {
  const nextEntry: SyncLogEntry = {
    ...entry,
    id: `${entry.timestamp}-${Math.random().toString(36).slice(2, 7)}`
  };
  return [nextEntry, ...current].slice(0, MAX_SYNC_LOG_ENTRIES);
}

export async function getSettings(): Promise<Settings> {
  const rawLocal = await browser.storage.local.get<Record<string, unknown>>([
    ...SETTING_KEYS,
    LEGACY_SYNC_MIGRATED_KEY
  ]);
  return resolveSettingsFromLocal(rawLocal);
}

export async function getPopupBootstrapState(): Promise<PopupBootstrapState> {
  const rawLocal = await browser.storage.local.get<Record<string, unknown>>(POPUP_BOOTSTRAP_KEYS);
  const settings = await resolveSettingsFromLocal(rawLocal);
  return {
    settings,
    syncStatus: parseSyncStatus(rawLocal[SYNC_STATUS_KEY]),
    undoMeta: parseUndoSnapshotMeta(rawLocal[UNDO_SNAPSHOT_META_KEY]),
    counts: {
      local: typeof rawLocal.localCount === 'number' ? rawLocal.localCount : 0,
      remote: typeof rawLocal.remoteCount === 'number' ? rawLocal.remoteCount : 0
    }
  };
}

export async function getOptionsBootstrapState(): Promise<OptionsBootstrapState> {
  const rawLocal = await browser.storage.local.get<Record<string, unknown>>(OPTIONS_BOOTSTRAP_KEYS);
  const settings = await resolveSettingsFromLocal(rawLocal);
  return {
    settings,
    syncStatus: parseSyncStatus(rawLocal[SYNC_STATUS_KEY]),
    syncLogs: parseSyncLogs(rawLocal[SYNC_LOGS_KEY]),
    undoMeta: parseUndoSnapshotMeta(rawLocal[UNDO_SNAPSHOT_META_KEY]),
    localCount: typeof rawLocal.localCount === 'number' ? rawLocal.localCount : 0,
    remoteCount: typeof rawLocal.remoteCount === 'number' ? rawLocal.remoteCount : 0
  };
}

let settingsWriteQueue: Promise<unknown> = Promise.resolve();

export async function saveSettings(partial: Partial<Settings>): Promise<Settings> {
  const nextWrite = settingsWriteQueue.then(
    async () => {
      const current = await getSettings();
      const next = normalizeSettings({ ...current, ...partial });
      await browser.storage.local.set({
        ...next,
        [LEGACY_SYNC_MIGRATED_KEY]: true
      });
      return next;
    },
    async () => {
      const current = await getSettings();
      const next = normalizeSettings({ ...current, ...partial });
      await browser.storage.local.set({
        ...next,
        [LEGACY_SYNC_MIGRATED_KEY]: true
      });
      return next;
    }
  );
  settingsWriteQueue = nextWrite.then(
    () => undefined,
    () => undefined
  );
  return nextWrite;
}

export async function getSyncStatus(): Promise<SyncStatusRecord> {
  const data = await browser.storage.local.get<Record<string, unknown>>([SYNC_STATUS_KEY]);
  return parseSyncStatus(data[SYNC_STATUS_KEY]);
}

export async function saveSyncStatus(status: SyncStatusRecord): Promise<void> {
  await browser.storage.local.set({ [SYNC_STATUS_KEY]: status });
}

export async function getSyncLogs(): Promise<SyncLogEntry[]> {
  const data = await browser.storage.local.get<Record<string, unknown>>([SYNC_LOGS_KEY]);
  return parseSyncLogs(data[SYNC_LOGS_KEY]);
}

export async function appendSyncLog(entry: Omit<SyncLogEntry, 'id'>): Promise<void> {
  const current = await getSyncLogs();
  await browser.storage.local.set({ [SYNC_LOGS_KEY]: buildNextSyncLogs(current, entry) });
}

export async function commitStorageBatch(
  updates: Record<string, unknown>,
  logEntry?: Omit<SyncLogEntry, 'id'>,
  removeKeys?: string[]
): Promise<void> {
  const payload = logEntry
    ? { ...updates, [SYNC_LOGS_KEY]: buildNextSyncLogs(await getSyncLogs(), logEntry) }
    : updates;

  try {
    await browser.storage.local.set(payload);
  } catch (err) {
    if (!(BASE_SNAPSHOT_KEY in payload)) {
      throw err;
    }
    const fallbackPayload = { ...payload };
    delete fallbackPayload[BASE_SNAPSHOT_KEY];
    await browser.storage.local.remove([BASE_SNAPSHOT_KEY]).catch(() => {});
    await browser.storage.local.set(fallbackPayload);
  }

  if (removeKeys && removeKeys.length > 0) {
    await browser.storage.local.remove(removeKeys).catch(() => {});
  }
}

export async function clearSyncLogs(): Promise<void> {
  await browser.storage.local.set({ [SYNC_LOGS_KEY]: [] });
}

export async function getBaseSnapshot(): Promise<BookmarkItem[] | null> {
  const data = await browser.storage.local.get<Record<string, unknown>>([BASE_SNAPSHOT_KEY]);
  const items = data[BASE_SNAPSHOT_KEY];
  return Array.isArray(items) ? (items as BookmarkItem[]) : null;
}

export async function getSkippedRemoteItems(): Promise<SkippedBookmarkRecord[]> {
  const data = await browser.storage.local.get<Record<string, unknown>>([SKIPPED_REMOTE_ITEMS_KEY]);
  const items = data[SKIPPED_REMOTE_ITEMS_KEY];
  return Array.isArray(items) ? (items as SkippedBookmarkRecord[]) : [];
}

export async function getUndoSnapshot(): Promise<UndoSnapshotRecord | null> {
  const data = await browser.storage.local.get<Record<string, unknown>>([UNDO_SNAPSHOT_KEY]);
  const record = data[UNDO_SNAPSHOT_KEY] as UndoSnapshotRecord | undefined;
  if (!record || !Array.isArray(record.items)) return null;
  return record;
}

export async function getUndoSnapshotMeta(): Promise<UndoSnapshotMeta | null> {
  const data = await browser.storage.local.get<Record<string, unknown>>([UNDO_SNAPSHOT_META_KEY]);
  return parseUndoSnapshotMeta(data[UNDO_SNAPSHOT_META_KEY]);
}

export async function saveUndoSnapshot(record: UndoSnapshotRecord): Promise<void> {
  const meta: UndoSnapshotMeta = {
    createdAt: record.createdAt,
    reason: record.reason,
    bookmarkCount: record.bookmarkCount
  };
  try {
    await browser.storage.local.set({
      [UNDO_SNAPSHOT_KEY]: record,
      [UNDO_SNAPSHOT_META_KEY]: meta
    });
  } catch {
    await browser.storage.local.remove([UNDO_SNAPSHOT_KEY, UNDO_SNAPSHOT_META_KEY]).catch(() => {});
  }
}

export async function clearUndoSnapshot(): Promise<void> {
  await browser.storage.local.remove([UNDO_SNAPSHOT_KEY, UNDO_SNAPSHOT_META_KEY]);
}

export async function resetRemoteSyncTracking(): Promise<void> {
  await browser.storage.local.remove([
    GIST_ETAG_KEY,
    TRACKED_GIST_ID_KEY,
    BASE_REMOTE_UPDATED_AT_KEY,
    REMOTE_UPDATED_AT_KEY,
    BASE_REMOTE_REVISION_KEY,
    REMOTE_REVISION_KEY,
    BASE_LOCAL_FINGERPRINT_KEY,
    BASE_BOOKMARK_COUNT_KEY,
    BASE_SNAPSHOT_KEY,
    SKIPPED_REMOTE_ITEMS_KEY,
    AUTO_SYNC_RETRY_COUNT_KEY,
    PENDING_RETRY_ACTION_KEY,
    'remoteCount'
  ]);
}

export async function cleanupLegacyStorage(): Promise<void> {
  try {
    await browser.storage.local.remove(LEGACY_REMOVED_KEYS);
  } catch {}
  await clearLegacySyncCredentials();
}
