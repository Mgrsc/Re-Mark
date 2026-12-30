import { browser } from 'wxt/browser';
import type { Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import type {
  BackgroundActionResponse,
  BackgroundRequest,
  BookmarkItem,
  SearchableBookmarkItem,
  Settings,
  ShrinkageGuardInfo,
  SyncActionType,
  SyncConflictInfo,
  SyncData,
  SyncErrorCode,
  SyncLogEntry,
  SyncStatusRecord,
  UndoSnapshotMeta
} from '../types';
import { MAX_BACKUP_IMPORT_BYTES, parseAnyBackupFile } from '../utils/backup';
import { buildBookmarkFingerprint } from '../utils/bookmarkFingerprint';
import {
  computeSyncDiffPreview,
  mergeBookmarkItems,
  projectLocalItemsWithPreservedContext
} from '../utils/bookmarkMerge';
import {
  clearAllBookmarks,
  countBookmarks,
  countBookmarkTree,
  flattenBookmarkTree,
  flattenBookmarkTreeForSearch,
  getBookmarkTree,
  getNativeBrowserRootRoles,
  isSafeNavigationUrl,
  searchBookmarkItems,
  syncLocalBookmarksIncremental,
  type BookmarkTreeNode,
  type SkippedBookmarkRecord
} from '../utils/bookmarks';
import {
  createGist,
  fetchGistConditional,
  type FetchGistConditionalResult,
  GistError,
  isAuthFailureCode,
  isConfigFailureCode,
  isTransientFailureCode,
  SYNC_DATA_VERSION,
  updateGist
} from '../utils/gist';
import { getSyncErrorMessage, resolveLocale, type Locale } from '../utils/i18n';
import {
  appendSyncLog,
  AUTO_SYNC_RETRY_COUNT_KEY,
  BASE_BOOKMARK_COUNT_KEY,
  BASE_LOCAL_FINGERPRINT_KEY,
  BASE_REMOTE_REVISION_KEY,
  BASE_REMOTE_UPDATED_AT_KEY,
  BASE_SNAPSHOT_KEY,
  cleanupLegacyStorage,
  clearUndoSnapshot,
  commitStorageBatch,
  getBaseSnapshot,
  getSettings,
  getSkippedRemoteItems,
  getSyncStatus,
  getUndoSnapshot,
  GIST_ETAG_KEY,
  PENDING_RETRY_ACTION_KEY,
  REMOTE_REVISION_KEY,
  REMOTE_UPDATED_AT_KEY,
  resetRemoteSyncTracking,
  saveSettings,
  saveSyncStatus,
  saveUndoSnapshot,
  SKIPPED_REMOTE_ITEMS_KEY,
  SYNC_STATUS_KEY,
  TRACKED_GIST_ID_KEY
} from '../utils/storage';
import {
  canUseConditionalEtag,
  type EffectiveSyncTracking,
  getChangeState,
  hasRemoteConflict,
  resolveEffectiveSyncTracking,
  shouldSkipUpload,
  shouldTriggerShrinkageGuard,
  type StoredSyncTracking,
  type UploadSource
} from '../utils/syncState';

const SYNC_ALARM_NAME = 'auto-sync-bookmarks';
const REMOTE_CHECK_ALARM_NAME = 'remote-check-bookmarks';
const RETRY_SYNC_ALARM_NAME = 'retry-sync-bookmarks';
const LAST_AUTH_ALERT_AT_KEY = 'lastAuthAlertAt';
const NOTIFICATION_ICON = '/icon/128.png';
const AUTH_NOTIFICATION_PREFIX = 'remark-auth-error-';
const AUTH_ALERT_COOLDOWN_MS = 30 * 60 * 1000;
const BOOKMARK_CHANGE_DEBOUNCE_MS = 500;
const BOOKMARK_MUTATION_GRACE_MS = 300;
const POPUP_REFRESH_TTL_MS = 60_000;
const RETRY_BACKOFF_MINUTES = [2, 5, 15, 30] as const;

const BADGE_STYLE = {
  syncing: { text: '...', color: '#2563eb' },
  dirty: { text: '!', color: '#d97706' },
  remote_ahead: { text: '↓', color: '#0284c7' },
  conflict: { text: '↻', color: '#ea580c' },
  shrinkage: { text: '!', color: '#dc2626' },
  error: { text: '×', color: '#dc2626' }
} as const;

const MESSAGES: Record<
  Locale,
  {
    gistCreatedTitle: string;
    gistCreatedBody: (gistId: string) => string;
    uploadSuccessBody: (count: number) => string;
    downloadSuccessBody: (count: number) => string;
    mergeSuccessBody: (total: number, added: number, removed: number) => string;
    clearSuccessBody: string;
    restoreSuccessBody: (count: number) => string;
    undoSuccessBody: (count: number) => string;
    syncErrorTitle: string;
    authErrorTitle: string;
    gistNotFoundTitle: string;
    conflictTitle: string;
    conflictBody: string;
    shrinkageTitle: string;
    shrinkageBody: (prev: number, next: number) => string;
    omniboxDefault: string;
  }
> = {
  en: {
    gistCreatedTitle: 'Gist Created',
    gistCreatedBody: gistId => `Created private Gist: ${gistId}`,
    uploadSuccessBody: count => `Synced ${count} bookmarks to GitHub Gist`,
    downloadSuccessBody: count => `Updated ${count} local bookmarks from GitHub Gist`,
    mergeSuccessBody: (total, added, removed) =>
      removed > 0
        ? `Merged ${total} bookmarks (+${added} added, -${removed} removed)`
        : `Merged ${total} bookmarks (+${added} from remote)`,
    clearSuccessBody: 'All local bookmarks were cleared (undo snapshot saved).',
    restoreSuccessBody: count => `Restored ${count} bookmarks from backup`,
    undoSuccessBody: count => `Restored previous ${count} local bookmarks`,
    syncErrorTitle: 'Sync Failed',
    authErrorTitle: 'GitHub Token Action Required',
    gistNotFoundTitle: 'Gist Not Found',
    conflictTitle: 'Bookmarks Diverged',
    conflictBody: 'Both local and remote bookmarks changed. Open Re:Mark to review diff and merge.',
    shrinkageTitle: 'Auto-Sync Paused (Safety Guard)',
    shrinkageBody: (prev, next) =>
      `Local bookmarks dropped from ${prev} to ${next}. Open Re:Mark to confirm before overwriting Gist.`,
    omniboxDefault: 'Search Re:Mark bookmarks by title, URL, or folder'
  },
  zh: {
    gistCreatedTitle: '已创建 Gist',
    gistCreatedBody: gistId => `已自动创建私有 Gist：${gistId}`,
    uploadSuccessBody: count => `已同步 ${count} 个书签到 GitHub Gist`,
    downloadSuccessBody: count => `已从 GitHub Gist 更新 ${count} 个本地书签`,
    mergeSuccessBody: (total, added, removed) =>
      removed > 0
        ? `合并完成，共 ${total} 个书签（+${added} 新增，-${removed} 删除）`
        : `合并完成，共 ${total} 个书签（从远端合并 ${added} 个）`,
    clearSuccessBody: '本地书签已清空（已保留撤销快照，远端 Gist 未受影响）。',
    restoreSuccessBody: count => `已从备份文件恢复 ${count} 个书签`,
    undoSuccessBody: count => `已恢复操作前的 ${count} 个本地书签`,
    syncErrorTitle: '同步失败',
    authErrorTitle: 'GitHub Token 异常',
    gistNotFoundTitle: '找不到目标 Gist',
    conflictTitle: '检测到双端书签冲突',
    conflictBody: '本地与远端书签均有修改，请打开 Re:Mark 查看差异并选择合并。',
    shrinkageTitle: '自动同步已暂停（防误覆盖保护）',
    shrinkageBody: (prev, next) =>
      `本地书签数量从 ${prev} 骤降至 ${next}，已阻止自动覆盖远端，请打开 Re:Mark 确认。`,
    omniboxDefault: '搜索 Re:Mark 本地书签（支持标题、域名、文件夹）'
  }
};

class RemoteConflictError extends GistError {
  conflict: SyncConflictInfo;

  constructor(conflict: SyncConflictInfo) {
    super('REMOTE_CONFLICT', 'Remote bookmarks changed since last sync');
    this.name = 'RemoteConflictError';
    this.conflict = conflict;
  }
}

class ShrinkageGuardError extends GistError {
  shrinkage: ShrinkageGuardInfo;

  constructor(shrinkage: ShrinkageGuardInfo) {
    super('SHRINKAGE_GUARD', 'Local bookmark count dropped sharply');
    this.name = 'ShrinkageGuardError';
    this.shrinkage = shrinkage;
  }
}

let operationQueue: Promise<unknown> = Promise.resolve();
let isMutatingBookmarks = false;
let isImportingBookmarks = false;
let suppressBookmarkEventsUntil = 0;
let bookmarkChangeTimer: ReturnType<typeof setTimeout> | null = null;
let cachedOmniboxIndex: SearchableBookmarkItem[] | null = null;
let omniboxIndexPromise: Promise<SearchableBookmarkItem[]> | null = null;
let omniboxIndexGeneration = 0;
let omniboxInputSeq = 0;
let lastOmniboxSuggestedUrls = new Set<string>();
let suppressNextCredentialChange = false;

interface UploadPrecomputedContext {
  settings: Settings;
  items: BookmarkItem[];
  localCount: number;
  localFingerprint: string;
  stored: StoredSyncTracking;
  tracking: EffectiveSyncTracking;
  previousStatus: SyncStatusRecord;
  remoteFetch?: FetchGistConditionalResult;
  alreadyMarkedSyncing?: boolean;
  startedAt?: number;
}

const STORED_TRACKING_KEYS = [
  TRACKED_GIST_ID_KEY,
  BASE_LOCAL_FINGERPRINT_KEY,
  BASE_REMOTE_UPDATED_AT_KEY,
  REMOTE_UPDATED_AT_KEY,
  BASE_REMOTE_REVISION_KEY,
  REMOTE_REVISION_KEY,
  BASE_BOOKMARK_COUNT_KEY,
  GIST_ETAG_KEY,
  'remoteCount'
];

function extractStoredSyncTracking(raw: Record<string, unknown>): StoredSyncTracking {
  return {
    trackedGistId: raw[TRACKED_GIST_ID_KEY],
    baseLocalFingerprint: raw[BASE_LOCAL_FINGERPRINT_KEY],
    baseRemoteUpdatedAt: raw[BASE_REMOTE_UPDATED_AT_KEY],
    remoteUpdatedAt: raw[REMOTE_UPDATED_AT_KEY],
    baseRemoteRevision: raw[BASE_REMOTE_REVISION_KEY],
    remoteRevision: raw[REMOTE_REVISION_KEY],
    baseBookmarkCount: raw[BASE_BOOKMARK_COUNT_KEY],
    remoteCount: raw.remoteCount,
    gistEtag: raw[GIST_ETAG_KEY]
  };
}

async function readStoredSyncTracking(): Promise<StoredSyncTracking> {
  const raw = await browser.storage.local.get<Record<string, unknown>>(STORED_TRACKING_KEYS);
  return extractStoredSyncTracking(raw);
}

function buildEtagMutation(etag?: string): {
  updates: Record<string, unknown>;
  removeKeys?: string[];
} {
  return etag ? { updates: { [GIST_ETAG_KEY]: etag } } : { updates: {}, removeKeys: [GIST_ETAG_KEY] };
}

function buildRevisionMutation(
  revision: string | undefined,
  includeBase: boolean
): {
  updates: Record<string, unknown>;
  removeKeys: string[];
} {
  if (revision) {
    return {
      updates: includeBase
        ? { [REMOTE_REVISION_KEY]: revision, [BASE_REMOTE_REVISION_KEY]: revision }
        : { [REMOTE_REVISION_KEY]: revision },
      removeKeys: []
    };
  }
  return {
    updates: {},
    removeKeys: includeBase
      ? [REMOTE_REVISION_KEY, BASE_REMOTE_REVISION_KEY]
      : [REMOTE_REVISION_KEY]
  };
}

function buildSkippedItemsMutation(skippedItems: SkippedBookmarkRecord[]): {
  updates: Record<string, unknown>;
  removeKeys: string[];
} {
  if (skippedItems.length > 0) {
    return {
      updates: { [SKIPPED_REMOTE_ITEMS_KEY]: skippedItems },
      removeKeys: []
    };
  }
  return {
    updates: {},
    removeKeys: [SKIPPED_REMOTE_ITEMS_KEY]
  };
}

async function buildCanonicalLocalContext(
  tree: BookmarkTreeNode[],
  tracking: EffectiveSyncTracking,
  preloadedBaseSnapshot?: BookmarkItem[] | null
): Promise<{
  rawItems: BookmarkItem[];
  canonicalItems: BookmarkItem[];
  localCount: number;
  localFingerprint: string;
}> {
  const rawItems = flattenBookmarkTree(tree);
  const localCount = countBookmarks(rawItems);
  const nativeRoles = getNativeBrowserRootRoles(tree);

  if (tracking.isMismatchedGist) {
    const localFingerprint = await buildBookmarkFingerprint(rawItems);
    return { rawItems, canonicalItems: rawItems, localCount, localFingerprint };
  }

  const [baseSnapshot, skippedItems] = await Promise.all([
    preloadedBaseSnapshot !== undefined
      ? Promise.resolve(preloadedBaseSnapshot)
      : nativeRoles.size < 4
        ? getBaseSnapshot()
        : Promise.resolve(null),
    getSkippedRemoteItems()
  ]);

  const canonicalItems = projectLocalItemsWithPreservedContext(
    rawItems,
    baseSnapshot,
    nativeRoles,
    skippedItems
  );
  const localFingerprint = await buildBookmarkFingerprint(canonicalItems);
  return { rawItems, canonicalItems, localCount, localFingerprint };
}

async function resolveDirtyAutoSyncSchedule(
  previous: SyncStatusRecord,
  settings: Settings,
  now: number
): Promise<number | undefined> {
  if (!settings.autoSync || !settings.githubToken) {
    return undefined;
  }

  const existingAlarm = await browser.alarms.get(SYNC_ALARM_NAME);
  if (existingAlarm) {
    return existingAlarm.scheduledTime;
  }

  if (
    previous.state === 'error' ||
    Boolean(previous.retryScheduledAt) ||
    previous.lastAction === 'auto-upload'
  ) {
    const rateLimitDelayMinutes =
      previous.errorCode === 'RATE_LIMITED' &&
      previous.retryScheduledAt &&
      previous.retryScheduledAt > now
        ? Math.ceil((previous.retryScheduledAt - now) / 60_000)
        : 0;
    const delayMinutes = Math.max(settings.syncDelay, rateLimitDelayMinutes);
    await browser.alarms.create(SYNC_ALARM_NAME, { delayInMinutes: delayMinutes });
    return now + delayMinutes * 60_000;
  }

  if (previous.autoSyncScheduledAt && previous.autoSyncScheduledAt > now) {
    return previous.autoSyncScheduledAt;
  }

  return undefined;
}

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = operationQueue.then(task, task);
  operationQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function withBookmarkMutationSuppressed<T>(task: () => Promise<T>): Promise<T> {
  isMutatingBookmarks = true;
  suppressBookmarkEventsUntil = Date.now() + BOOKMARK_MUTATION_GRACE_MS;
  cachedOmniboxIndex = null;
  try {
    return await task();
  } finally {
    isMutatingBookmarks = false;
    suppressBookmarkEventsUntil = Date.now() + BOOKMARK_MUTATION_GRACE_MS;
    cachedOmniboxIndex = null;
  }
}

async function getCurrentLocale(settings?: Settings): Promise<Locale> {
  const resolvedSettings = settings ?? (await getSettings());
  return resolveLocale(resolvedSettings.language);
}

async function applyBadgeForStatus(status: SyncStatusRecord): Promise<void> {
  try {
    const actionApi = browser.action ?? browser.browserAction;
    if (!actionApi) return;

    const style = BADGE_STYLE[status.state as keyof typeof BADGE_STYLE];
    if (style) {
      await actionApi.setBadgeText({ text: style.text });
      await actionApi.setBadgeBackgroundColor({ color: style.color });
      await actionApi.setBadgeTextColor?.({ color: '#ffffff' });
      return;
    }

    await actionApi.setBadgeText({ text: '' });
  } catch {}
}

async function showNotification(title: string, message: string, id?: string): Promise<void> {
  if (!title.trim() || !message.trim()) return;
  try {
    if (id) {
      await browser.notifications.create(id, {
        type: 'basic',
        iconUrl: NOTIFICATION_ICON,
        title: title.trim(),
        message: message.trim()
      });
    } else {
      await browser.notifications.create({
        type: 'basic',
        iconUrl: NOTIFICATION_ICON,
        title: title.trim(),
        message: message.trim()
      });
    }
  } catch {}
}

async function notifyConfigFailureIfAllowed(
  code: SyncErrorCode,
  message: string,
  locale: Locale,
  forceNotify: boolean
): Promise<void> {
  const text = MESSAGES[locale];

  if (!forceNotify) {
    const stored = await browser.storage.local.get<Record<string, unknown>>([LAST_AUTH_ALERT_AT_KEY]);
    const lastAlertAt = typeof stored[LAST_AUTH_ALERT_AT_KEY] === 'number' ? stored[LAST_AUTH_ALERT_AT_KEY] : 0;
    if (Date.now() - lastAlertAt < AUTH_ALERT_COOLDOWN_MS) {
      return;
    }
  }

  await browser.storage.local.set({ [LAST_AUTH_ALERT_AT_KEY]: Date.now() });
  const title = isAuthFailureCode(code) ? text.authErrorTitle : text.gistNotFoundTitle;
  await showNotification(title, message, `${AUTH_NOTIFICATION_PREFIX}${code}-${Date.now()}`);
}

async function reconcileRemoteCheckAlarm(settings: Settings): Promise<void> {
  await browser.alarms.clear(REMOTE_CHECK_ALARM_NAME);
  if (!settings.githubToken || !settings.gistId || settings.remoteCheckInterval <= 0) {
    return;
  }
  await browser.alarms.create(REMOTE_CHECK_ALARM_NAME, {
    delayInMinutes: settings.remoteCheckInterval,
    periodInMinutes: settings.remoteCheckInterval
  });
}

async function scheduleTransientRetryIfAllowed(
  code: SyncErrorCode,
  action: SyncActionType,
  retryAfterMinutes?: number
): Promise<number | undefined> {
  if (!isTransientFailureCode(code)) return undefined;

  const stored = await browser.storage.local.get<Record<string, unknown>>([
    AUTO_SYNC_RETRY_COUNT_KEY,
    PENDING_RETRY_ACTION_KEY
  ]);
  const attempt = typeof stored[AUTO_SYNC_RETRY_COUNT_KEY] === 'number' ? stored[AUTO_SYNC_RETRY_COUNT_KEY] : 0;

  if (attempt >= RETRY_BACKOFF_MINUTES.length) {
    return undefined;
  }

  const delayMinutes =
    code === 'RATE_LIMITED' && retryAfterMinutes && retryAfterMinutes > 0
      ? Math.min(retryAfterMinutes, 60)
      : RETRY_BACKOFF_MINUTES[attempt] ?? 15;

  const existingRetryAction = stored[PENDING_RETRY_ACTION_KEY];
  const nextRetryAction: 'upload' | 'refresh' =
    existingRetryAction === 'upload'
      ? 'upload'
      : action === 'refresh'
        ? 'refresh'
        : 'upload';

  await browser.storage.local.set({
    [AUTO_SYNC_RETRY_COUNT_KEY]: attempt + 1,
    [PENDING_RETRY_ACTION_KEY]: nextRetryAction
  });
  await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
  await browser.alarms.create(RETRY_SYNC_ALARM_NAME, { delayInMinutes: delayMinutes });
  return Date.now() + delayMinutes * 60_000;
}

async function clearRetryState(): Promise<void> {
  await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
  await browser.storage.local.set({ [AUTO_SYNC_RETRY_COUNT_KEY]: 0 });
  await browser.storage.local.remove([PENDING_RETRY_ACTION_KEY]).catch(() => {});
}

async function captureUndoSnapshot(
  items: BookmarkItem[],
  reason: UndoSnapshotMeta['reason']
): Promise<void> {
  const bookmarkCount = countBookmarks(items);
  if (bookmarkCount === 0) return;
  await saveUndoSnapshot({
    createdAt: Date.now(),
    reason,
    bookmarkCount,
    items
  });
}

function normalizeError(err: unknown): {
  code: SyncErrorCode;
  detail?: string;
  retryAfterMinutes?: number;
  conflict?: SyncConflictInfo;
  shrinkage?: ShrinkageGuardInfo;
} {
  if (err instanceof RemoteConflictError) {
    return {
      code: 'REMOTE_CONFLICT',
      conflict: err.conflict
    };
  }
  if (err instanceof ShrinkageGuardError) {
    return {
      code: 'SHRINKAGE_GUARD',
      shrinkage: err.shrinkage
    };
  }
  if (err instanceof GistError) {
    return {
      code: err.code,
      detail: err.detail,
      retryAfterMinutes: err.retryAfterMinutes
    };
  }
  return {
    code: 'UNKNOWN',
    detail: err instanceof Error ? err.message : String(err)
  };
}

async function recordFailure(
  action: SyncActionType,
  source: SyncLogEntry['source'],
  startedAt: number,
  err: unknown,
  options: { notify: boolean; forceAuthNotify?: boolean; allowAutoRetry?: boolean }
): Promise<BackgroundActionResponse> {
  const locale = await getCurrentLocale();
  const text = MESSAGES[locale];
  const previous = await getSyncStatus();
  const normalized = normalizeError(err);
  const localizedMessage = getSyncErrorMessage(normalized.code, locale, {
    retryAfterMinutes: normalized.retryAfterMinutes,
    fallback: normalized.detail
  });
  const now = Date.now();
  const durationMs = Math.max(0, now - startedAt);

  if (normalized.code === 'REMOTE_CONFLICT' && normalized.conflict) {
    const conflictStatus: SyncStatusRecord = {
      ...previous,
      state: 'conflict',
      lastCheckedAt: now,
      lastAction: action,
      errorCode: 'REMOTE_CONFLICT',
      errorMessage: localizedMessage,
      errorDetail: undefined,
      errorAt: now,
      conflict: normalized.conflict,
      shrinkage: undefined,
      autoSyncScheduledAt: undefined,
      retryScheduledAt: undefined
    };
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
    await commitStorageBatch(
      {
        [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
        [SYNC_STATUS_KEY]: conflictStatus
      },
      {
        timestamp: now,
        action,
        source,
        outcome: 'conflict',
        summary: localizedMessage,
        errorCode: 'REMOTE_CONFLICT',
        durationMs,
        localCount: normalized.conflict.localCount,
        remoteCount: normalized.conflict.remoteCount
      },
      [PENDING_RETRY_ACTION_KEY]
    );
    await applyBadgeForStatus(conflictStatus);

    if (options.notify) {
      await showNotification(text.conflictTitle, text.conflictBody);
    }

    return {
      success: false,
      code: 'REMOTE_CONFLICT',
      error: localizedMessage,
      conflict: normalized.conflict
    };
  }

  if (normalized.code === 'SHRINKAGE_GUARD' && normalized.shrinkage) {
    const shrinkageStatus: SyncStatusRecord = {
      ...previous,
      state: 'shrinkage',
      lastCheckedAt: now,
      lastAction: action,
      errorCode: 'SHRINKAGE_GUARD',
      errorMessage: localizedMessage,
      errorDetail: undefined,
      errorAt: now,
      shrinkage: normalized.shrinkage,
      conflict: undefined,
      autoSyncScheduledAt: undefined,
      retryScheduledAt: undefined
    };
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
    await commitStorageBatch(
      {
        [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
        [SYNC_STATUS_KEY]: shrinkageStatus
      },
      {
        timestamp: now,
        action,
        source,
        outcome: 'warning',
        summary: text.shrinkageBody(normalized.shrinkage.previousCount, normalized.shrinkage.localCount),
        errorCode: 'SHRINKAGE_GUARD',
        durationMs,
        localCount: normalized.shrinkage.localCount
      },
      [PENDING_RETRY_ACTION_KEY]
    );
    await applyBadgeForStatus(shrinkageStatus);

    if (options.notify) {
      await showNotification(
        text.shrinkageTitle,
        text.shrinkageBody(normalized.shrinkage.previousCount, normalized.shrinkage.localCount)
      );
    }

    return {
      success: false,
      code: 'SHRINKAGE_GUARD',
      error: localizedMessage,
      shrinkage: normalized.shrinkage
    };
  }

  let retryScheduledAt: number | undefined;
  if (options.allowAutoRetry && isTransientFailureCode(normalized.code)) {
    retryScheduledAt = await scheduleTransientRetryIfAllowed(
      normalized.code,
      action,
      normalized.retryAfterMinutes
    );
  } else if (
    isTransientFailureCode(normalized.code) &&
    previous.retryScheduledAt &&
    previous.retryScheduledAt > now
  ) {
    retryScheduledAt = previous.retryScheduledAt;
  }

  const errorStatus: SyncStatusRecord = {
    ...previous,
    state: 'error',
    lastCheckedAt: now,
    lastAction: action,
    errorCode: normalized.code,
    errorMessage: localizedMessage,
    errorDetail: normalized.detail,
    errorAt: now,
    retryAfterMinutes: normalized.retryAfterMinutes,
    retryScheduledAt,
    conflict: undefined,
    shrinkage: undefined,
    autoSyncScheduledAt: undefined
  };

  const shouldResetRetry = isConfigFailureCode(normalized.code);
  if (shouldResetRetry) {
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
  }

  await commitStorageBatch(
    {
      [SYNC_STATUS_KEY]: errorStatus,
      ...(shouldResetRetry ? { [AUTO_SYNC_RETRY_COUNT_KEY]: 0 } : {})
    },
    {
      timestamp: now,
      action,
      source,
      outcome: 'error',
      summary: localizedMessage,
      detail: normalized.detail,
      errorCode: normalized.code,
      durationMs
    },
    shouldResetRetry ? [PENDING_RETRY_ACTION_KEY] : undefined
  );
  await applyBadgeForStatus(errorStatus);

  if (options.notify) {
    if (isConfigFailureCode(normalized.code)) {
      await notifyConfigFailureIfAllowed(normalized.code, localizedMessage, locale, !!options.forceAuthNotify);
    } else if (!retryScheduledAt) {
      await showNotification(text.syncErrorTitle, localizedMessage);
    }
  }

  return {
    success: false,
    code: normalized.code,
    error: localizedMessage,
    detail: normalized.detail,
    retryAfterMinutes: normalized.retryAfterMinutes
  };
}

async function markSyncing(action: SyncActionType): Promise<SyncStatusRecord> {
  const previous = await getSyncStatus();
  const next: SyncStatusRecord = {
    ...previous,
    state: 'syncing',
    lastAction: action,
    autoSyncScheduledAt: undefined
  };
  await saveSyncStatus(next);
  await applyBadgeForStatus(next);
  return next;
}

async function evaluateAndPersistLocalState(options?: {
  scheduleAutoSync?: boolean;
  clearExistingSchedule?: boolean;
  previousOverride?: SyncStatusRecord;
}): Promise<{ localCount: number; localFingerprint: string }> {
  const [tree, stored, fetchedPrevious, settings] = await Promise.all([
    getBookmarkTree(),
    readStoredSyncTracking(),
    options?.previousOverride ? Promise.resolve(options.previousOverride) : getSyncStatus(),
    getSettings()
  ]);

  const previous = fetchedPrevious;
  const tracking = resolveEffectiveSyncTracking(stored, settings.gistId);
  const { localCount, localFingerprint } = await buildCanonicalLocalContext(tree, tracking);
  const changeState = getChangeState(tracking.baseLocalFingerprint, localFingerprint);

  if (!settings.githubToken) {
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await clearRetryState();
    const idleStatus: SyncStatusRecord = {
      ...previous,
      state: 'idle',
      errorCode: undefined,
      errorMessage: undefined,
      errorDetail: undefined,
      errorAt: undefined,
      retryAfterMinutes: undefined,
      conflict: undefined,
      shrinkage: undefined,
      autoSyncScheduledAt: undefined,
      retryScheduledAt: undefined
    };
    await browser.storage.local.set({ localCount, [SYNC_STATUS_KEY]: idleStatus });
    await applyBadgeForStatus(idleStatus);
    return { localCount, localFingerprint };
  }

  if (previous.state === 'error' && isConfigFailureCode(previous.errorCode)) {
    const preservedStatus: SyncStatusRecord = {
      ...previous,
      autoSyncScheduledAt: undefined
    };
    await browser.storage.local.set({ localCount, [SYNC_STATUS_KEY]: preservedStatus });
    await applyBadgeForStatus(preservedStatus);
    return { localCount, localFingerprint };
  }

  if (previous.state === 'conflict') {
    const preservedConflict: SyncStatusRecord = {
      ...previous,
      autoSyncScheduledAt: undefined,
      conflict: previous.conflict ? { ...previous.conflict, localCount } : undefined
    };
    await browser.storage.local.set({ localCount, [SYNC_STATUS_KEY]: preservedConflict });
    await applyBadgeForStatus(preservedConflict);
    return { localCount, localFingerprint };
  }

  if (previous.state === 'shrinkage') {
    const shrinkageCheck = shouldTriggerShrinkageGuard(tracking.baseBookmarkCount, localCount);
    if (changeState === 'changed' && shrinkageCheck.triggered) {
      const updatedShrinkage: SyncStatusRecord = {
        ...previous,
        autoSyncScheduledAt: undefined,
        shrinkage: {
          localCount,
          previousCount: shrinkageCheck.previousCount,
          droppedCount: shrinkageCheck.droppedCount
        }
      };
      await browser.storage.local.set({ localCount, [SYNC_STATUS_KEY]: updatedShrinkage });
      await applyBadgeForStatus(updatedShrinkage);
      return { localCount, localFingerprint };
    }
  }

  if (changeState === 'unchanged') {
    await browser.alarms.clear(SYNC_ALARM_NAME);
    const retryStore = await browser.storage.local.get<Record<string, unknown>>([
      PENDING_RETRY_ACTION_KEY
    ]);
    const isRefreshRetry = retryStore[PENDING_RETRY_ACTION_KEY] === 'refresh';
    if (!isRefreshRetry) {
      await clearRetryState();
    }
    const nextState =
      previous.state === 'remote_ahead'
        ? 'remote_ahead'
        : previous.lastSyncedAt
          ? 'synced'
          : 'idle';
    const nextStatus: SyncStatusRecord = {
      ...previous,
      state: nextState,
      errorCode: undefined,
      errorMessage: undefined,
      errorDetail: undefined,
      errorAt: undefined,
      retryAfterMinutes: undefined,
      retryScheduledAt: isRefreshRetry ? previous.retryScheduledAt : undefined,
      shrinkage: undefined,
      autoSyncScheduledAt: undefined
    };
    await browser.storage.local.set({ localCount, [SYNC_STATUS_KEY]: nextStatus });
    await applyBadgeForStatus(nextStatus);
    return { localCount, localFingerprint };
  }

  if (previous.state === 'remote_ahead') {
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await clearRetryState();
    const locale = resolveLocale(settings.language);
    const conflictMessage = getSyncErrorMessage('REMOTE_CONFLICT', locale);
    const now = Date.now();
    const escalatedStatus: SyncStatusRecord = {
      ...previous,
      state: 'conflict',
      errorCode: 'REMOTE_CONFLICT',
      errorMessage: conflictMessage,
      errorDetail: undefined,
      errorAt: now,
      retryAfterMinutes: undefined,
      retryScheduledAt: undefined,
      conflict: previous.conflict
        ? { ...previous.conflict, localCount }
        : {
            remoteUpdatedAt: tracking.remoteUpdatedAt ?? now,
            remoteCount: tracking.remoteCount ?? 0,
            localCount
          },
      shrinkage: undefined,
      autoSyncScheduledAt: undefined
    };
    await browser.storage.local.set({ localCount, [SYNC_STATUS_KEY]: escalatedStatus });
    await applyBadgeForStatus(escalatedStatus);
    return { localCount, localFingerprint };
  }

  let autoSyncScheduledAt: number | undefined;
  if (options?.scheduleAutoSync && settings.autoSync && settings.githubToken) {
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await browser.alarms.create(SYNC_ALARM_NAME, { delayInMinutes: settings.syncDelay });
    autoSyncScheduledAt = Date.now() + settings.syncDelay * 60_000;
  } else if (options?.clearExistingSchedule) {
    await browser.alarms.clear(SYNC_ALARM_NAME);
    autoSyncScheduledAt = undefined;
  } else if (previous.autoSyncScheduledAt && previous.autoSyncScheduledAt > Date.now()) {
    autoSyncScheduledAt = previous.autoSyncScheduledAt;
  }

  const dirtyStatus: SyncStatusRecord = {
    ...previous,
    state: 'dirty',
    errorCode: undefined,
    errorMessage: undefined,
    errorDetail: undefined,
    errorAt: undefined,
    retryAfterMinutes: undefined,
    conflict: undefined,
    shrinkage: undefined,
    autoSyncScheduledAt
  };
  await browser.storage.local.set({ localCount, [SYNC_STATUS_KEY]: dirtyStatus });
  await applyBadgeForStatus(dirtyStatus);
  return { localCount, localFingerprint };
}

async function applyRemoteToLocal(
  remoteData: SyncData,
  action: 'download' | 'auto-pull',
  source: SyncLogEntry['source'],
  startedAt: number,
  gistId: string,
  etag?: string,
  revision?: string
): Promise<BackgroundActionResponse> {
  const locale = await getCurrentLocale();
  const text = MESSAGES[locale];

  const currentTree = await getBookmarkTree();
  const currentItems = flattenBookmarkTree(currentTree);
  await captureUndoSnapshot(currentItems, action);

  const summary = await withBookmarkMutationSuppressed(async () => {
    return syncLocalBookmarksIncremental(remoteData.items);
  });

  const localTree = await getBookmarkTree();
  const localItems = flattenBookmarkTree(localTree);
  const localCount = countBookmarks(localItems);
  const nativeRoles = getNativeBrowserRootRoles(localTree);
  const projectedLocalItems = projectLocalItemsWithPreservedContext(
    localItems,
    remoteData.items,
    nativeRoles,
    summary.skippedItems
  );
  const localFingerprint = await buildBookmarkFingerprint(projectedLocalItems);
  const remoteCount = countBookmarks(remoteData.items);
  const now = Date.now();
  const remoteUpdatedAt = remoteData.updatedAt || now;

  await browser.alarms.clear(SYNC_ALARM_NAME);
  await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);

  const syncedStatus: SyncStatusRecord = {
    state: 'synced',
    lastSyncedAt: now,
    lastCheckedAt: now,
    lastAction: action,
    skippedCount: summary.skipped > 0 ? summary.skipped : undefined
  };

  const logSummary = text.downloadSuccessBody(localCount);
  const etagMutation = buildEtagMutation(etag);
  const revisionMutation = buildRevisionMutation(revision, true);
  const skippedMutation = buildSkippedItemsMutation(summary.skippedItems);
  const removeKeys = [
    ...(etagMutation.removeKeys ?? []),
    ...revisionMutation.removeKeys,
    ...skippedMutation.removeKeys,
    PENDING_RETRY_ACTION_KEY
  ];
  await commitStorageBatch(
    {
      [BASE_SNAPSHOT_KEY]: remoteData.items,
      [TRACKED_GIST_ID_KEY]: gistId,
      localCount,
      remoteCount,
      [REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
      [BASE_REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
      [BASE_LOCAL_FINGERPRINT_KEY]: localFingerprint,
      [BASE_BOOKMARK_COUNT_KEY]: localCount,
      [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
      [SYNC_STATUS_KEY]: syncedStatus,
      ...etagMutation.updates,
      ...revisionMutation.updates,
      ...skippedMutation.updates
    },
    {
      timestamp: now,
      action,
      source,
      outcome: 'success',
      summary: logSummary,
      detail:
        summary.skipped > 0
          ? `created=${summary.created} updated=${summary.updated} moved=${summary.moved} removed=${summary.removed} skipped=${summary.skipped}`
          : `created=${summary.created} updated=${summary.updated} moved=${summary.moved} removed=${summary.removed}`,
      durationMs: Math.max(0, now - startedAt),
      localCount,
      remoteCount
    },
    removeKeys
  );
  await applyBadgeForStatus(syncedStatus);

  return {
    success: true,
    data: {
      mode: 'pulled',
      count: localCount,
      remoteCount,
      created: summary.created,
      updated: summary.updated,
      moved: summary.moved,
      removed: summary.removed,
      skipped: summary.skipped
    }
  };
}

async function handleUpload(
  force = false,
  source: UploadSource = 'manual',
  precomputed?: UploadPrecomputedContext
): Promise<BackgroundActionResponse> {
  const action: SyncActionType = source === 'auto' ? 'auto-upload' : 'upload';
  const logSource: SyncLogEntry['source'] = source === 'auto' ? 'auto' : 'manual';
  const startedAt = precomputed?.startedAt ?? Date.now();
  const settings = precomputed?.settings ?? (await getSettings());
  const locale = resolveLocale(settings.language);
  const text = MESSAGES[locale];

  try {
    if (!settings.githubToken) {
      throw new GistError('MISSING_TOKEN', 'GitHub token is missing');
    }

    const previousStatus = precomputed?.previousStatus ?? (await getSyncStatus());

    if (!precomputed?.alreadyMarkedSyncing) {
      await markSyncing(action);
    }

    let items: BookmarkItem[];
    let localCount: number;
    let localFingerprint: string;
    let stored: StoredSyncTracking;
    let tracking: EffectiveSyncTracking;

    if (precomputed) {
      items = precomputed.items;
      localCount = precomputed.localCount;
      localFingerprint = precomputed.localFingerprint;
      stored = precomputed.stored;
      tracking = precomputed.tracking;
    } else {
      const [tree, loadedStored] = await Promise.all([getBookmarkTree(), readStoredSyncTracking()]);
      stored = loadedStored;
      tracking = resolveEffectiveSyncTracking(stored, settings.gistId);
      const localContext = await buildCanonicalLocalContext(tree, tracking);
      items = localContext.canonicalItems;
      localCount = localContext.localCount;
      localFingerprint = localContext.localFingerprint;
    }

    const changeState = getChangeState(tracking.baseLocalFingerprint, localFingerprint);
    const remoteKnownDiverged =
      previousStatus.state === 'remote_ahead' ||
      previousStatus.state === 'conflict' ||
      hasRemoteConflict(
        tracking.baseRemoteUpdatedAt,
        tracking.remoteUpdatedAt,
        tracking.remoteCount ?? 0,
        tracking.baseRemoteRevision,
        tracking.remoteRevision
      );

    if (
      previousStatus.state !== 'error' &&
      shouldSkipUpload(changeState, Boolean(settings.gistId), remoteKnownDiverged) &&
      !force
    ) {
      const now = Date.now();
      await browser.alarms.clear(SYNC_ALARM_NAME);
      await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
      const syncedStatus: SyncStatusRecord = {
        ...previousStatus,
        state: 'synced',
        lastCheckedAt: now,
        lastAction: action,
        errorCode: undefined,
        errorMessage: undefined,
        errorDetail: undefined,
        errorAt: undefined,
        retryAfterMinutes: undefined,
        conflict: undefined,
        shrinkage: undefined,
        autoSyncScheduledAt: undefined,
        retryScheduledAt: undefined
      };
      await commitStorageBatch(
        {
          localCount,
          [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
          [SYNC_STATUS_KEY]: syncedStatus
        },
        undefined,
        [PENDING_RETRY_ACTION_KEY]
      );
      await applyBadgeForStatus(syncedStatus);
      return { success: true, data: { mode: 'noop', skipped: true, count: localCount } };
    }

    if (!force) {
      const shrinkage = shouldTriggerShrinkageGuard(tracking.baseBookmarkCount, localCount);
      if (shrinkage.triggered) {
        throw new ShrinkageGuardError({
          localCount,
          previousCount: shrinkage.previousCount,
          droppedCount: shrinkage.droppedCount
        });
      }
    }

    const now = Date.now();
    const syncData: SyncData = {
      version: SYNC_DATA_VERSION,
      updatedAt: now,
      browser: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      items
    };

    let gistId = settings.gistId;
    let nextEtag: string | undefined;
    let nextRevision: string | undefined;

    if (!gistId) {
      const created = await createGist(settings.githubToken, syncData);
      gistId = created.id;
      nextEtag = created.etag;
      nextRevision = created.revision;
      await browser.storage.local.set({ gistId, [TRACKED_GIST_ID_KEY]: gistId });
      await reconcileRemoteCheckAlarm({ ...settings, gistId });
      await showNotification(text.gistCreatedTitle, text.gistCreatedBody(gistId));
    } else {
      const conditionalEtag = canUseConditionalEtag({
        stored,
        gistId,
        statusState: previousStatus.state,
        force
      });
      const remoteFetch =
        precomputed?.remoteFetch ?? (await fetchGistConditional(settings.githubToken, gistId, conditionalEtag));

      if (!remoteFetch.notModified && remoteFetch.data) {
        const remoteCount = countBookmarks(remoteFetch.data.items);
        const remoteUpdatedAt = remoteFetch.data.updatedAt || 0;
        if (!precomputed?.remoteFetch) {
          const revUpdate = buildRevisionMutation(remoteFetch.revision, false);
          await commitStorageBatch(
            {
              remoteCount,
              [REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
              ...revUpdate.updates
            },
            undefined,
            revUpdate.removeKeys
          );
        }

        if (!force) {
          const remoteFingerprint = await buildBookmarkFingerprint(remoteFetch.data.items);
          if (remoteFingerprint === localFingerprint) {
            await browser.alarms.clear(SYNC_ALARM_NAME);
            await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
            const syncedStatus: SyncStatusRecord = {
              state: 'synced',
              lastSyncedAt: now,
              lastCheckedAt: now,
              lastAction: action
            };
            const alignedEtag = buildEtagMutation(remoteFetch.etag);
            const alignedRevision = buildRevisionMutation(remoteFetch.revision, true);
            await commitStorageBatch(
              {
                [BASE_SNAPSHOT_KEY]: remoteFetch.data.items,
                [TRACKED_GIST_ID_KEY]: gistId,
                localCount,
                remoteCount,
                [REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
                [BASE_REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
                [BASE_LOCAL_FINGERPRINT_KEY]: localFingerprint,
                [BASE_BOOKMARK_COUNT_KEY]: localCount,
                [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
                [SYNC_STATUS_KEY]: syncedStatus,
                ...alignedEtag.updates,
                ...alignedRevision.updates
              },
              undefined,
              [...(alignedEtag.removeKeys ?? []), ...alignedRevision.removeKeys, PENDING_RETRY_ACTION_KEY]
            );
            await applyBadgeForStatus(syncedStatus);
            return { success: true, data: { mode: 'noop', skipped: true, count: localCount } };
          }

          const conflictDetected = hasRemoteConflict(
            tracking.baseRemoteUpdatedAt,
            remoteUpdatedAt,
            remoteCount,
            tracking.baseRemoteRevision,
            remoteFetch.revision
          );
          if (conflictDetected) {
            const baseSnapshot = tracking.isMismatchedGist ? null : await getBaseSnapshot();
            const diff = computeSyncDiffPreview(items, remoteFetch.data.items, baseSnapshot);
            throw new RemoteConflictError({
              remoteUpdatedAt,
              remoteCount,
              localCount,
              diff
            });
          }
        }
      }

      const updated = await updateGist(settings.githubToken, gistId, syncData);
      nextEtag = updated.etag;
      nextRevision = updated.revision;
    }

    await browser.alarms.clear(SYNC_ALARM_NAME);
    await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);

    const syncedStatus: SyncStatusRecord = {
      state: 'synced',
      lastSyncedAt: now,
      lastCheckedAt: now,
      lastAction: action
    };

    const remoteCount = countBookmarks(items);
    const etagMutation = buildEtagMutation(nextEtag);
    const revisionMutation = buildRevisionMutation(nextRevision, true);
    await commitStorageBatch(
      {
        [BASE_SNAPSHOT_KEY]: items,
        [TRACKED_GIST_ID_KEY]: gistId,
        localCount,
        remoteCount,
        [REMOTE_UPDATED_AT_KEY]: now,
        [BASE_REMOTE_UPDATED_AT_KEY]: now,
        [BASE_LOCAL_FINGERPRINT_KEY]: localFingerprint,
        [BASE_BOOKMARK_COUNT_KEY]: localCount,
        [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
        [SYNC_STATUS_KEY]: syncedStatus,
        ...etagMutation.updates,
        ...revisionMutation.updates
      },
      {
        timestamp: now,
        action,
        source: logSource,
        outcome: 'success',
        summary: text.uploadSuccessBody(localCount),
        durationMs: Math.max(0, Date.now() - startedAt),
        localCount,
        remoteCount
      },
      [...(etagMutation.removeKeys ?? []), ...revisionMutation.removeKeys, PENDING_RETRY_ACTION_KEY]
    );
    await applyBadgeForStatus(syncedStatus);

    return {
      success: true,
      data: { mode: 'uploaded', count: localCount, gistId, updatedAt: now }
    };
  } catch (err) {
    return recordFailure(action, logSource, startedAt, err, {
      notify: source === 'auto' || (err instanceof GistError && isConfigFailureCode(err.code)),
      forceAuthNotify: source === 'manual',
      allowAutoRetry: source === 'auto'
    });
  }
}

async function handleDownload(): Promise<BackgroundActionResponse> {
  const startedAt = Date.now();
  try {
    const settings = await getSettings();
    if (!settings.githubToken) throw new GistError('MISSING_TOKEN', 'GitHub token is missing');
    if (!settings.gistId) throw new GistError('MISSING_GIST', 'Gist ID is missing');

    await markSyncing('download');

    const remoteFetch = await fetchGistConditional(settings.githubToken, settings.gistId);
    if (!remoteFetch.data || remoteFetch.data.items.length === 0) {
      throw new GistError('EMPTY_REMOTE', 'No bookmarks found in remote Gist');
    }

    return await applyRemoteToLocal(
      remoteFetch.data,
      'download',
      'manual',
      startedAt,
      settings.gistId,
      remoteFetch.etag,
      remoteFetch.revision
    );
  } catch (err) {
    return recordFailure('download', 'manual', startedAt, err, {
      notify: err instanceof GistError && isConfigFailureCode(err.code),
      forceAuthNotify: true
    });
  }
}

async function handleMerge(): Promise<BackgroundActionResponse> {
  const startedAt = Date.now();
  const settings = await getSettings();
  const locale = resolveLocale(settings.language);
  const text = MESSAGES[locale];

  try {
    if (!settings.githubToken) throw new GistError('MISSING_TOKEN', 'GitHub token is missing');
    if (!settings.gistId) throw new GistError('MISSING_GIST', 'Gist ID is missing');

    await markSyncing('merge');

    const stored = await readStoredSyncTracking();
    const tracking = resolveEffectiveSyncTracking(stored, settings.gistId);

    const [remoteFetch, baseSnapshot, localTree] = await Promise.all([
      fetchGistConditional(settings.githubToken, settings.gistId),
      tracking.isMismatchedGist ? Promise.resolve(null) : getBaseSnapshot(),
      getBookmarkTree()
    ]);

    if (!remoteFetch.data) {
      throw new GistError('EMPTY_REMOTE', 'No bookmarks found in remote Gist');
    }

    const localContext = await buildCanonicalLocalContext(localTree, tracking, baseSnapshot);
    const merged = mergeBookmarkItems(localContext.canonicalItems, remoteFetch.data.items, baseSnapshot);
    const canonicalItemsForRemote = merged.items;
    const now = Date.now();
    const remoteCount = countBookmarks(canonicalItemsForRemote);

    const syncData: SyncData = {
      version: SYNC_DATA_VERSION,
      updatedAt: now,
      browser: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      items: canonicalItemsForRemote
    };

    const updated = await updateGist(settings.githubToken, settings.gistId, syncData);
    await captureUndoSnapshot(localContext.rawItems, 'merge');

    const applySummary = await withBookmarkMutationSuppressed(async () => {
      return syncLocalBookmarksIncremental(canonicalItemsForRemote);
    });

    const updatedTree = await getBookmarkTree();
    const updatedItems = flattenBookmarkTree(updatedTree);
    const localCount = countBookmarks(updatedItems);
    const nativeRoles = getNativeBrowserRootRoles(updatedTree);
    const projectedUpdatedItems = projectLocalItemsWithPreservedContext(
      updatedItems,
      canonicalItemsForRemote,
      nativeRoles,
      applySummary.skippedItems
    );
    const localFingerprint = await buildBookmarkFingerprint(projectedUpdatedItems);
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);

    const syncedStatus: SyncStatusRecord = {
      state: 'synced',
      lastSyncedAt: now,
      lastCheckedAt: now,
      lastAction: 'merge',
      skippedCount: applySummary.skipped > 0 ? applySummary.skipped : undefined
    };

    const summaryText = text.mergeSuccessBody(remoteCount, merged.addedFromRemote, merged.removedByRemote);
    const etagMutation = buildEtagMutation(updated.etag);
    const revisionMutation = buildRevisionMutation(updated.revision, true);
    const skippedMutation = buildSkippedItemsMutation(applySummary.skippedItems);
    await commitStorageBatch(
      {
        [BASE_SNAPSHOT_KEY]: canonicalItemsForRemote,
        [TRACKED_GIST_ID_KEY]: settings.gistId,
        localCount,
        remoteCount,
        [REMOTE_UPDATED_AT_KEY]: now,
        [BASE_REMOTE_UPDATED_AT_KEY]: now,
        [BASE_LOCAL_FINGERPRINT_KEY]: localFingerprint,
        [BASE_BOOKMARK_COUNT_KEY]: localCount,
        [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
        [SYNC_STATUS_KEY]: syncedStatus,
        ...etagMutation.updates,
        ...revisionMutation.updates,
        ...skippedMutation.updates
      },
      {
        timestamp: now,
        action: 'merge',
        source: 'manual',
        outcome: 'success',
        summary: summaryText,
        detail: merged.usedThreeWay ? '3-way merge' : 'union merge',
        durationMs: Math.max(0, Date.now() - startedAt),
        localCount,
        remoteCount
      },
      [
        ...(etagMutation.removeKeys ?? []),
        ...revisionMutation.removeKeys,
        ...skippedMutation.removeKeys,
        PENDING_RETRY_ACTION_KEY
      ]
    );
    await applyBadgeForStatus(syncedStatus);

    return {
      success: true,
      data: {
        mode: 'merged',
        count: remoteCount,
        addedFromRemote: merged.addedFromRemote,
        removedByRemote: merged.removedByRemote,
        usedThreeWay: merged.usedThreeWay
      }
    };
  } catch (err) {
    return recordFailure('merge', 'manual', startedAt, err, {
      notify: err instanceof GistError && isConfigFailureCode(err.code),
      forceAuthNotify: true
    });
  }
}

async function handleCheckRemote(options?: {
  source?: SyncLogEntry['source'];
  force?: boolean;
}): Promise<BackgroundActionResponse> {
  const source: SyncLogEntry['source'] = options?.source ?? 'manual';
  const startedAt = Date.now();
  const settings = await getSettings();
  const locale = resolveLocale(settings.language);

  try {
    const previous = await getSyncStatus();

    if (
      source === 'popup' &&
      !options?.force &&
      previous.lastCheckedAt &&
      Date.now() - previous.lastCheckedAt < POPUP_REFRESH_TTL_MS &&
      previous.state !== 'error'
    ) {
      return { success: true, data: { skippedByTtl: true } };
    }

    const localTree = await getBookmarkTree();

    if (!settings.githubToken) {
      const localCount = countBookmarkTree(localTree);
      await browser.storage.local.set({ localCount });
      if (source === 'manual') throw new GistError('MISSING_TOKEN', 'GitHub token is missing');
      return { success: true, data: { unconfigured: true } };
    }
    if (!settings.gistId) {
      const localCount = countBookmarkTree(localTree);
      await browser.storage.local.set({ localCount });
      if (source === 'manual') throw new GistError('MISSING_GIST', 'Gist ID is missing');
      return { success: true, data: { unconfigured: true } };
    }

    const stored = await readStoredSyncTracking();
    const tracking = resolveEffectiveSyncTracking(stored, settings.gistId);
    const { canonicalItems: localItems, localCount, localFingerprint } =
      await buildCanonicalLocalContext(localTree, tracking);

    if (source === 'manual') {
      await markSyncing('refresh');
    }

    const conditionalEtag = canUseConditionalEtag({
      stored,
      gistId: settings.gistId,
      statusState: previous.state,
      force: options?.force
    });

    const remoteFetch = await fetchGistConditional(settings.githubToken, settings.gistId, conditionalEtag);
    const now = Date.now();
    const localChanged = getChangeState(tracking.baseLocalFingerprint, localFingerprint) === 'changed';

    if (remoteFetch.notModified) {
      await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
      const keptRemoteCount = typeof tracking.remoteCount === 'number' ? tracking.remoteCount : localCount;
      const keptRemoteUpdatedAt = typeof tracking.remoteUpdatedAt === 'number' ? tracking.remoteUpdatedAt : 0;

      const shrinkageStillTriggered =
        previous.state === 'shrinkage' &&
        localChanged &&
        shouldTriggerShrinkageGuard(tracking.baseBookmarkCount, localCount).triggered;

      const nextState =
        previous.state === 'conflict' || previous.state === 'remote_ahead'
          ? previous.state
          : shrinkageStillTriggered
            ? 'shrinkage'
            : localChanged
              ? 'dirty'
              : previous.lastSyncedAt || keptRemoteUpdatedAt
                ? 'synced'
                : 'idle';

      const keepErrorFields = nextState === 'conflict' || nextState === 'shrinkage';
      const autoSyncScheduledAt =
        nextState === 'dirty'
          ? await resolveDirtyAutoSyncSchedule(previous, settings, now)
          : undefined;

      const nextStatus: SyncStatusRecord = {
        ...previous,
        state: nextState,
        lastCheckedAt: now,
        lastAction: source === 'manual' ? 'refresh' : previous.lastAction,
        errorCode: keepErrorFields ? previous.errorCode : undefined,
        errorMessage: keepErrorFields ? previous.errorMessage : undefined,
        errorAt: keepErrorFields ? previous.errorAt : undefined,
        errorDetail: undefined,
        retryAfterMinutes: undefined,
        shrinkage: nextState === 'shrinkage' ? previous.shrinkage : undefined,
        autoSyncScheduledAt,
        retryScheduledAt: undefined
      };

      await commitStorageBatch(
        {
          localCount,
          [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
          [SYNC_STATUS_KEY]: nextStatus
        },
        source === 'manual'
          ? {
              timestamp: now,
              action: 'refresh',
              source,
              outcome: 'skipped',
              summary:
                locale === 'zh' ? '远端无变更（304 Not Modified）' : 'Remote unchanged (304 Not Modified)',
              durationMs: Math.max(0, now - startedAt),
              localCount,
              remoteCount: keptRemoteCount
            }
          : undefined,
        [PENDING_RETRY_ACTION_KEY]
      );
      await applyBadgeForStatus(nextStatus);

      return {
        success: true,
        data: {
          notModified: true,
          localCount,
          remoteCount: keptRemoteCount,
          remoteUpdatedAt: keptRemoteUpdatedAt,
          hasConflict: nextState === 'conflict',
          remoteAhead: nextState === 'remote_ahead'
        }
      };
    }

    const remoteData = remoteFetch.data;
    const remoteCount = remoteData ? countBookmarks(remoteData.items) : 0;
    const remoteUpdatedAt = remoteData?.updatedAt ?? 0;

    const remoteRevUpdate = buildRevisionMutation(remoteFetch.revision, false);
    await commitStorageBatch(
      {
        localCount,
        remoteCount,
        [REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
        ...remoteRevUpdate.updates
      },
      undefined,
      remoteRevUpdate.removeKeys
    );

    const remoteChanged = hasRemoteConflict(
      tracking.baseRemoteUpdatedAt,
      remoteUpdatedAt,
      remoteCount,
      tracking.baseRemoteRevision,
      remoteFetch.revision
    );

    if (remoteData && remoteChanged) {
      const remoteFingerprint = await buildBookmarkFingerprint(remoteData.items);

      if (remoteFingerprint === localFingerprint) {
        await browser.alarms.clear(SYNC_ALARM_NAME);
        await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
        const syncedStatus: SyncStatusRecord = {
          state: 'synced',
          lastSyncedAt: now,
          lastCheckedAt: now,
          lastAction: 'refresh'
        };
        const etagMutation = buildEtagMutation(remoteFetch.etag);
        const revisionMutation = buildRevisionMutation(remoteFetch.revision, true);
        await commitStorageBatch(
          {
            [BASE_SNAPSHOT_KEY]: remoteData.items,
            [TRACKED_GIST_ID_KEY]: settings.gistId,
            [BASE_REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
            [BASE_LOCAL_FINGERPRINT_KEY]: localFingerprint,
            [BASE_BOOKMARK_COUNT_KEY]: localCount,
            [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
            [SYNC_STATUS_KEY]: syncedStatus,
            ...etagMutation.updates,
            ...revisionMutation.updates
          },
          undefined,
          [...(etagMutation.removeKeys ?? []), ...revisionMutation.removeKeys, PENDING_RETRY_ACTION_KEY]
        );
        await applyBadgeForStatus(syncedStatus);
        return {
          success: true,
          data: { localCount, remoteCount, remoteUpdatedAt, hasConflict: false, mode: 'noop' }
        };
      }

      const hasBaseBaseline = typeof tracking.baseLocalFingerprint === 'string';
      const localHasIndependentChanges = hasBaseBaseline ? localChanged : localCount > 0;

      if (!localHasIndependentChanges) {
        if (settings.autoPull) {
          return await applyRemoteToLocal(
            remoteData,
            'auto-pull',
            source,
            startedAt,
            settings.gistId,
            remoteFetch.etag,
            remoteFetch.revision
          );
        }

        const baseSnapshot = tracking.isMismatchedGist ? null : await getBaseSnapshot();
        const diff = computeSyncDiffPreview(localItems, remoteData.items, baseSnapshot);
        await browser.alarms.clear(SYNC_ALARM_NAME);
        await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
        const remoteAheadStatus: SyncStatusRecord = {
          ...previous,
          state: 'remote_ahead',
          lastCheckedAt: now,
          lastAction: 'refresh',
          errorCode: undefined,
          errorMessage: undefined,
          errorDetail: undefined,
          errorAt: undefined,
          retryAfterMinutes: undefined,
          retryScheduledAt: undefined,
          shrinkage: undefined,
          autoSyncScheduledAt: undefined,
          conflict: {
            remoteUpdatedAt,
            remoteCount,
            localCount,
            diff
          }
        };
        await commitStorageBatch(
          {
            [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
            [SYNC_STATUS_KEY]: remoteAheadStatus
          },
          undefined,
          [PENDING_RETRY_ACTION_KEY]
        );
        await applyBadgeForStatus(remoteAheadStatus);
        return {
          success: true,
          data: { localCount, remoteCount, remoteUpdatedAt, remoteAhead: true }
        };
      }

      const baseSnapshot = tracking.isMismatchedGist ? null : await getBaseSnapshot();
      const diff = computeSyncDiffPreview(localItems, remoteData.items, baseSnapshot);
      const conflict: SyncConflictInfo = {
        remoteUpdatedAt,
        remoteCount,
        localCount,
        diff
      };
      const conflictMessage = getSyncErrorMessage('REMOTE_CONFLICT', locale);
      const conflictStatus: SyncStatusRecord = {
        ...previous,
        state: 'conflict',
        lastCheckedAt: now,
        lastAction: 'refresh',
        errorCode: 'REMOTE_CONFLICT',
        errorMessage: conflictMessage,
        errorDetail: undefined,
        errorAt: now,
        retryAfterMinutes: undefined,
        retryScheduledAt: undefined,
        shrinkage: undefined,
        autoSyncScheduledAt: undefined,
        conflict
      };
      await browser.alarms.clear(SYNC_ALARM_NAME);
      await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
      const isNewConflict = previous.state !== 'conflict';
      await commitStorageBatch(
        {
          [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
          [SYNC_STATUS_KEY]: conflictStatus
        },
        isNewConflict
          ? {
              timestamp: now,
              action: 'refresh',
              source,
              outcome: 'conflict',
              summary: conflictMessage,
              errorCode: 'REMOTE_CONFLICT',
              durationMs: Math.max(0, now - startedAt),
              localCount,
              remoteCount
            }
          : undefined,
        [PENDING_RETRY_ACTION_KEY]
      );
      await applyBadgeForStatus(conflictStatus);
      if (isNewConflict && (source === 'auto' || source === 'startup')) {
        const text = MESSAGES[locale];
        await showNotification(text.conflictTitle, text.conflictBody);
      }
      return {
        success: true,
        data: { localCount, remoteCount, remoteUpdatedAt, hasConflict: true }
      };
    }

    await clearRetryState();
    const keepShrinkage =
      previous.state === 'shrinkage' &&
      localChanged &&
      shouldTriggerShrinkageGuard(tracking.baseBookmarkCount, localCount).triggered;
    const nextState = keepShrinkage
      ? 'shrinkage'
      : localChanged
        ? 'dirty'
        : previous.lastSyncedAt || remoteUpdatedAt
          ? 'synced'
          : 'idle';
    const autoSyncScheduledAt =
      nextState === 'dirty'
        ? await resolveDirtyAutoSyncSchedule(previous, settings, now)
        : undefined;
    const nextStatus: SyncStatusRecord = {
      ...previous,
      state: nextState,
      lastSyncedAt: previous.lastSyncedAt ?? (remoteUpdatedAt || undefined),
      lastCheckedAt: now,
      lastAction: source === 'manual' ? 'refresh' : previous.lastAction,
      errorCode: keepShrinkage ? previous.errorCode : undefined,
      errorMessage: keepShrinkage ? previous.errorMessage : undefined,
      errorAt: keepShrinkage ? previous.errorAt : undefined,
      errorDetail: undefined,
      retryAfterMinutes: undefined,
      conflict: undefined,
      shrinkage: keepShrinkage ? previous.shrinkage : undefined,
      autoSyncScheduledAt,
      retryScheduledAt: undefined
    };
    const etagMutation = buildEtagMutation(remoteFetch.etag);
    const revisionMutation = buildRevisionMutation(remoteFetch.revision, !remoteChanged);
    await commitStorageBatch(
      {
        [TRACKED_GIST_ID_KEY]: settings.gistId,
        [SYNC_STATUS_KEY]: nextStatus,
        ...etagMutation.updates,
        ...revisionMutation.updates
      },
      undefined,
      [...(etagMutation.removeKeys ?? []), ...revisionMutation.removeKeys]
    );
    await applyBadgeForStatus(nextStatus);

    return {
      success: true,
      data: { localCount, remoteCount, remoteUpdatedAt, hasConflict: false }
    };
  } catch (err) {
    return recordFailure('refresh', source, startedAt, err, {
      notify: err instanceof GistError && isConfigFailureCode(err.code),
      forceAuthNotify: source === 'manual',
      allowAutoRetry: source === 'auto'
    });
  }
}

async function handleSmartSync(): Promise<BackgroundActionResponse> {
  const startedAt = Date.now();
  const settings = await getSettings();

  try {
    if (!settings.githubToken) throw new GistError('MISSING_TOKEN', 'GitHub token is missing');
    if (!settings.gistId) {
      return await handleUpload(false, 'manual');
    }

    const previousStatus = await getSyncStatus();
    await markSyncing('sync');

    const [localTree, stored] = await Promise.all([getBookmarkTree(), readStoredSyncTracking()]);
    const tracking = resolveEffectiveSyncTracking(stored, settings.gistId);
    const { canonicalItems: localItems, localCount, localFingerprint } =
      await buildCanonicalLocalContext(localTree, tracking);

    const conditionalEtag = canUseConditionalEtag({
      stored,
      gistId: settings.gistId,
      statusState: previousStatus.state
    });

    const remoteFetch = await fetchGistConditional(settings.githubToken, settings.gistId, conditionalEtag);
    const hasBaseBaseline = typeof tracking.baseLocalFingerprint === 'string';
    const localChanged = getChangeState(tracking.baseLocalFingerprint, localFingerprint) === 'changed';
    const uploadContext: UploadPrecomputedContext = {
      settings,
      items: localItems,
      localCount,
      localFingerprint,
      stored,
      tracking,
      previousStatus,
      remoteFetch,
      alreadyMarkedSyncing: true,
      startedAt
    };

    if (remoteFetch.notModified) {
      if (!localChanged) {
        const now = Date.now();
        await browser.alarms.clear(SYNC_ALARM_NAME);
        await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
        const syncedStatus: SyncStatusRecord = {
          ...previousStatus,
          state: 'synced',
          lastSyncedAt: previousStatus.lastSyncedAt ?? now,
          lastCheckedAt: now,
          lastAction: 'sync',
          errorCode: undefined,
          errorMessage: undefined,
          errorDetail: undefined,
          errorAt: undefined,
          retryAfterMinutes: undefined,
          retryScheduledAt: undefined,
          autoSyncScheduledAt: undefined,
          conflict: undefined,
          shrinkage: undefined
        };
        await commitStorageBatch(
          {
            localCount,
            [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
            [SYNC_STATUS_KEY]: syncedStatus
          },
          undefined,
          [PENDING_RETRY_ACTION_KEY]
        );
        await applyBadgeForStatus(syncedStatus);
        return { success: true, data: { mode: 'noop', count: localCount } };
      }

      return await handleUpload(false, 'manual', uploadContext);
    }

    const remoteData = remoteFetch.data;
    const remoteCount = remoteData ? countBookmarks(remoteData.items) : 0;
    const remoteUpdatedAt = remoteData?.updatedAt ?? 0;

    const remoteRevUpdate = buildRevisionMutation(remoteFetch.revision, false);
    await commitStorageBatch(
      {
        localCount,
        remoteCount,
        [REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
        ...remoteRevUpdate.updates
      },
      undefined,
      remoteRevUpdate.removeKeys
    );

    if (!remoteData || remoteCount === 0) {
      if (localCount > 0) {
        return await handleUpload(true, 'manual', uploadContext);
      }
      const now = Date.now();
      await browser.alarms.clear(SYNC_ALARM_NAME);
      await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
      const syncedStatus: SyncStatusRecord = {
        state: 'synced',
        lastSyncedAt: now,
        lastCheckedAt: now,
        lastAction: 'sync'
      };
      const etagMutation = buildEtagMutation(remoteFetch.etag);
      const revisionMutation = buildRevisionMutation(remoteFetch.revision, true);
      await commitStorageBatch(
        {
          [TRACKED_GIST_ID_KEY]: settings.gistId,
          [BASE_REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
          [BASE_LOCAL_FINGERPRINT_KEY]: localFingerprint,
          [BASE_BOOKMARK_COUNT_KEY]: 0,
          [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
          [SYNC_STATUS_KEY]: syncedStatus,
          ...etagMutation.updates,
          ...revisionMutation.updates
        },
        undefined,
        [...(etagMutation.removeKeys ?? []), ...revisionMutation.removeKeys, PENDING_RETRY_ACTION_KEY]
      );
      await applyBadgeForStatus(syncedStatus);
      return { success: true, data: { mode: 'noop', count: 0 } };
    }

    const remoteFingerprint = await buildBookmarkFingerprint(remoteData.items);
    if (remoteFingerprint === localFingerprint) {
      const now = Date.now();
      await browser.alarms.clear(SYNC_ALARM_NAME);
      await browser.alarms.clear(RETRY_SYNC_ALARM_NAME);
      const syncedStatus: SyncStatusRecord = {
        state: 'synced',
        lastSyncedAt: now,
        lastCheckedAt: now,
        lastAction: 'sync'
      };
      const etagMutation = buildEtagMutation(remoteFetch.etag);
      const revisionMutation = buildRevisionMutation(remoteFetch.revision, true);
      await commitStorageBatch(
        {
          [BASE_SNAPSHOT_KEY]: remoteData.items,
          [TRACKED_GIST_ID_KEY]: settings.gistId,
          [BASE_REMOTE_UPDATED_AT_KEY]: remoteUpdatedAt,
          [BASE_LOCAL_FINGERPRINT_KEY]: localFingerprint,
          [BASE_BOOKMARK_COUNT_KEY]: localCount,
          [AUTO_SYNC_RETRY_COUNT_KEY]: 0,
          [SYNC_STATUS_KEY]: syncedStatus,
          ...etagMutation.updates,
          ...revisionMutation.updates
        },
        undefined,
        [...(etagMutation.removeKeys ?? []), ...revisionMutation.removeKeys, PENDING_RETRY_ACTION_KEY]
      );
      await applyBadgeForStatus(syncedStatus);
      return { success: true, data: { mode: 'noop', count: localCount } };
    }

    const remoteChanged = hasRemoteConflict(
      tracking.baseRemoteUpdatedAt,
      remoteUpdatedAt,
      remoteCount,
      tracking.baseRemoteRevision,
      remoteFetch.revision
    );
    const localHasIndependentChanges = hasBaseBaseline ? localChanged : localCount > 0;

    if (remoteChanged && !localHasIndependentChanges) {
      return await applyRemoteToLocal(
        remoteData,
        'download',
        'manual',
        startedAt,
        settings.gistId,
        remoteFetch.etag,
        remoteFetch.revision
      );
    }

    if (!remoteChanged && localHasIndependentChanges) {
      return await handleUpload(false, 'manual', uploadContext);
    }

    const baseSnapshot = tracking.isMismatchedGist ? null : await getBaseSnapshot();
    const diff = computeSyncDiffPreview(localItems, remoteData.items, baseSnapshot);
    throw new RemoteConflictError({
      remoteUpdatedAt,
      remoteCount,
      localCount,
      diff
    });
  } catch (err) {
    return recordFailure('sync', 'manual', startedAt, err, {
      notify: err instanceof GistError && isConfigFailureCode(err.code),
      forceAuthNotify: true
    });
  }
}

async function handleSaveSettingsAndSync(partial: Partial<Settings>): Promise<BackgroundActionResponse> {
  const previous = await getSettings();
  const next = await saveSettings(partial);

  const gistChanged = previous.gistId !== next.gistId;
  const tokenChanged = previous.githubToken !== next.githubToken;
  if (gistChanged || tokenChanged) {
    suppressNextCredentialChange = true;
  }

  if (gistChanged) {
    await resetRemoteSyncTracking();
    await browser.alarms.clear(SYNC_ALARM_NAME);
    await clearRetryState();
    const resetStatus: SyncStatusRecord = { state: 'idle' };
    await saveSyncStatus(resetStatus);
    await applyBadgeForStatus(resetStatus);
  } else if (tokenChanged) {
    await clearRetryState();
  }

  await reconcileRemoteCheckAlarm(next);
  if (previous.language !== next.language) {
    await refreshOmniboxDefaultSuggestion(next);
  }

  if (!next.githubToken) {
    await evaluateAndPersistLocalState({ scheduleAutoSync: false, clearExistingSchedule: true });
    return { success: true, data: { settings: next, synced: false } };
  }

  const syncResult = await handleSmartSync();
  return {
    ...syncResult,
    data: {
      ...syncResult.data,
      settings: next
    }
  };
}

async function handleClear(): Promise<BackgroundActionResponse> {
  const startedAt = Date.now();
  const locale = await getCurrentLocale();
  const text = MESSAGES[locale];
  const previousStatus = await getSyncStatus();

  try {
    await markSyncing('clear');
    await browser.alarms.clear(SYNC_ALARM_NAME);

    const currentTree = await getBookmarkTree();
    const currentItems = flattenBookmarkTree(currentTree);
    await captureUndoSnapshot(currentItems, 'clear');

    await withBookmarkMutationSuppressed(async () => {
      await clearAllBookmarks();
    });

    await browser.storage.local.remove([SKIPPED_REMOTE_ITEMS_KEY]).catch(() => {});
    await evaluateAndPersistLocalState({
      previousOverride: previousStatus,
      scheduleAutoSync: false,
      clearExistingSchedule: true
    });
    await appendSyncLog({
      timestamp: Date.now(),
      action: 'clear',
      source: 'manual',
      outcome: 'success',
      summary: text.clearSuccessBody,
      durationMs: Math.max(0, Date.now() - startedAt),
      localCount: 0
    });
    return { success: true, data: { count: 0 } };
  } catch (err) {
    return recordFailure('clear', 'manual', startedAt, err, { notify: false });
  }
}

async function handleRestoreBackup(rawContent: string, filename = ''): Promise<BackgroundActionResponse> {
  const startedAt = Date.now();
  const locale = await getCurrentLocale();
  const text = MESSAGES[locale];

  let parsed: SyncData;
  try {
    if (new TextEncoder().encode(rawContent).byteLength > MAX_BACKUP_IMPORT_BYTES) {
      throw new Error('Backup file exceeds maximum allowed size (16 MB)');
    }
    parsed = parseAnyBackupFile(rawContent, filename);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await appendSyncLog({
      timestamp: Date.now(),
      action: 'restore',
      source: 'manual',
      outcome: 'error',
      summary: getSyncErrorMessage('INVALID_DATA', locale, { fallback: message }),
      detail: message,
      errorCode: 'INVALID_DATA',
      durationMs: Math.max(0, Date.now() - startedAt)
    });
    return {
      success: false,
      code: 'INVALID_DATA',
      error: message
    };
  }

  const previousStatus = await getSyncStatus();

  try {
    await markSyncing('restore');
    await browser.alarms.clear(SYNC_ALARM_NAME);

    const currentTree = await getBookmarkTree();
    const currentItems = flattenBookmarkTree(currentTree);
    await captureUndoSnapshot(currentItems, 'restore');

    const summary = await withBookmarkMutationSuppressed(async () => {
      return syncLocalBookmarksIncremental(parsed.items);
    });

    await browser.storage.local.remove([SKIPPED_REMOTE_ITEMS_KEY]).catch(() => {});
    const { localCount: count } = await evaluateAndPersistLocalState({
      previousOverride: previousStatus,
      scheduleAutoSync: false,
      clearExistingSchedule: true
    });

    await appendSyncLog({
      timestamp: Date.now(),
      action: 'restore',
      source: 'manual',
      outcome: 'success',
      summary: text.restoreSuccessBody(count),
      detail: filename || undefined,
      durationMs: Math.max(0, Date.now() - startedAt),
      localCount: count
    });
    return { success: true, data: { count, skipped: summary.skipped } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return recordFailure(
      'restore',
      'manual',
      startedAt,
      new GistError('INVALID_DATA', message, { detail: message }),
      { notify: false }
    );
  }
}

async function handleUndo(): Promise<BackgroundActionResponse> {
  const startedAt = Date.now();
  const locale = await getCurrentLocale();
  const text = MESSAGES[locale];

  const snapshot = await getUndoSnapshot();
  if (!snapshot) {
    const message = 'No undo snapshot available';
    return {
      success: false,
      code: 'INVALID_DATA',
      error: message
    };
  }

  const previousStatus = await getSyncStatus();

  try {
    await markSyncing('undo');
    await browser.alarms.clear(SYNC_ALARM_NAME);

    await withBookmarkMutationSuppressed(async () => {
      await syncLocalBookmarksIncremental(snapshot.items);
    });

    await clearUndoSnapshot();
    await browser.storage.local.remove([SKIPPED_REMOTE_ITEMS_KEY]).catch(() => {});
    const { localCount: count } = await evaluateAndPersistLocalState({
      previousOverride: previousStatus,
      scheduleAutoSync: false,
      clearExistingSchedule: true
    });

    await appendSyncLog({
      timestamp: Date.now(),
      action: 'undo',
      source: 'manual',
      outcome: 'success',
      summary: text.undoSuccessBody(count),
      durationMs: Math.max(0, Date.now() - startedAt),
      localCount: count
    });
    return { success: true, data: { count } };
  } catch (err) {
    return recordFailure('undo', 'manual', startedAt, err, { notify: false });
  }
}

function invalidateOmniboxIndex(): void {
  omniboxIndexGeneration += 1;
  cachedOmniboxIndex = null;
  omniboxIndexPromise = null;
}

function scheduleBookmarkChangeEvaluation(): void {
  invalidateOmniboxIndex();

  if (isMutatingBookmarks || isImportingBookmarks || Date.now() < suppressBookmarkEventsUntil) {
    return;
  }

  if (bookmarkChangeTimer) {
    clearTimeout(bookmarkChangeTimer);
  }

  bookmarkChangeTimer = setTimeout(() => {
    bookmarkChangeTimer = null;
    runExclusive(async () => {
      if (isMutatingBookmarks || isImportingBookmarks || Date.now() < suppressBookmarkEventsUntil) {
        return;
      }
      await evaluateAndPersistLocalState({ scheduleAutoSync: true });
    }).catch(() => {});
  }, BOOKMARK_CHANGE_DEBOUNCE_MS);
}

async function recoverInterruptedBootState(options?: { evaluateAfter?: boolean }): Promise<boolean> {
  const raw = await browser.storage.local.get<Record<string, unknown>>([
    SYNC_STATUS_KEY,
    'gistId',
    ...STORED_TRACKING_KEYS
  ]);
  const status = (raw[SYNC_STATUS_KEY] as SyncStatusRecord | undefined) ?? { state: 'idle' };
  const gistId = typeof raw.gistId === 'string' ? raw.gistId.trim() : '';
  const stored = extractStoredSyncTracking(raw);

  if (
    gistId &&
    stored.trackedGistId === undefined &&
    (stored.baseRemoteUpdatedAt !== undefined || stored.baseLocalFingerprint !== undefined)
  ) {
    await browser.storage.local.set({ [TRACKED_GIST_ID_KEY]: gistId });
  }

  if (status.state === 'syncing') {
    const tracking = resolveEffectiveSyncTracking(stored, gistId);
    const remoteDiverged = hasRemoteConflict(
      tracking.baseRemoteUpdatedAt,
      tracking.remoteUpdatedAt,
      tracking.remoteCount ?? 0,
      tracking.baseRemoteRevision,
      tracking.remoteRevision
    );
    const restoredState: SyncStatusRecord['state'] =
      status.conflict && remoteDiverged
        ? status.errorCode === 'REMOTE_CONFLICT'
          ? 'conflict'
          : 'remote_ahead'
        : status.shrinkage
          ? 'shrinkage'
          : status.errorCode && isConfigFailureCode(status.errorCode)
            ? 'error'
            : status.lastSyncedAt
              ? 'synced'
              : 'idle';
    const recovered: SyncStatusRecord = {
      ...status,
      state: restoredState
    };
    await saveSyncStatus(recovered);
    if (options?.evaluateAfter !== false) {
      const settings = await getSettings();
      await evaluateAndPersistLocalState({
        previousOverride: recovered,
        scheduleAutoSync: settings.autoSync && Boolean(settings.githubToken)
      });
    }
    return true;
  }

  return false;
}

async function reconcileStartupState(checkRemote: boolean): Promise<void> {
  await cleanupLegacyStorage();
  await recoverInterruptedBootState({ evaluateAfter: false });
  const settings = await getSettings();

  await evaluateAndPersistLocalState({ scheduleAutoSync: false });
  await reconcileRemoteCheckAlarm(settings);

  if (checkRemote && settings.githubToken && settings.gistId) {
    await handleCheckRemote({ source: 'startup' });
  }
}

async function handleStorageChanged(
  changes: Record<string, Browser.storage.StorageChange>,
  areaName: string
): Promise<void> {
  if (areaName !== 'local') return;

  const settings = await getSettings();
  const hasCredentialChange = Boolean(changes.gistId || changes.githubToken);
  const matchesHandledCreds = suppressNextCredentialChange && hasCredentialChange;

  if (matchesHandledCreds) {
    suppressNextCredentialChange = false;
  }

  if (!matchesHandledCreds && changes.gistId && changes.gistId.oldValue !== changes.gistId.newValue) {
    const stored = await readStoredSyncTracking();
    const alreadySyncedTargetGist =
      Boolean(settings.gistId) && stored.trackedGistId === settings.gistId;

    if (!alreadySyncedTargetGist) {
      await resetRemoteSyncTracking();
      await browser.alarms.clear(SYNC_ALARM_NAME);
      await clearRetryState();
      const resetStatus: SyncStatusRecord = {
        state: 'idle'
      };
      await saveSyncStatus(resetStatus);
      await applyBadgeForStatus(resetStatus);
      await evaluateAndPersistLocalState({
        previousOverride: resetStatus,
        scheduleAutoSync: false,
        clearExistingSchedule: true
      });
    }
    await reconcileRemoteCheckAlarm(settings);
  }

  if (
    !matchesHandledCreds &&
    changes.githubToken &&
    changes.githubToken.oldValue !== changes.githubToken.newValue
  ) {
    await clearRetryState();
    if (!settings.githubToken) {
      await browser.alarms.clear(SYNC_ALARM_NAME);
      await evaluateAndPersistLocalState({ scheduleAutoSync: false, clearExistingSchedule: true });
    } else {
      const status = await getSyncStatus();
      if (
        status.state === 'error' &&
        (isConfigFailureCode(status.errorCode) || status.errorCode === 'MISSING_TOKEN')
      ) {
        const resetStatus: SyncStatusRecord = {
          ...status,
          state: 'idle',
          errorCode: undefined,
          errorMessage: undefined,
          errorDetail: undefined,
          errorAt: undefined,
          retryAfterMinutes: undefined,
          conflict: undefined,
          shrinkage: undefined,
          retryScheduledAt: undefined
        };
        await saveSyncStatus(resetStatus);
        await applyBadgeForStatus(resetStatus);
      }
    }
    await reconcileRemoteCheckAlarm(settings);
  }

  if (changes.autoSync || changes.syncDelay) {
    if (!settings.autoSync) {
      await browser.alarms.clear(SYNC_ALARM_NAME);
      const retryStore = await browser.storage.local.get<Record<string, unknown>>([
        PENDING_RETRY_ACTION_KEY
      ]);
      const isRefreshRetry = retryStore[PENDING_RETRY_ACTION_KEY] === 'refresh';
      if (!isRefreshRetry) {
        await clearRetryState();
      }
      const status = await getSyncStatus();
      if (status.autoSyncScheduledAt || (!isRefreshRetry && status.retryScheduledAt)) {
        await saveSyncStatus({
          ...status,
          autoSyncScheduledAt: undefined,
          retryScheduledAt: isRefreshRetry ? status.retryScheduledAt : undefined
        });
      }
    } else {
      const status = await getSyncStatus();
      if (status.state === 'dirty' && settings.githubToken) {
        await evaluateAndPersistLocalState({ scheduleAutoSync: true });
      }
    }
  }

  if (changes.remoteCheckInterval) {
    await reconcileRemoteCheckAlarm(settings);
  }

  if (changes.language) {
    await refreshOmniboxDefaultSuggestion(settings);
  }
}

async function refreshOmniboxDefaultSuggestion(settings?: Settings): Promise<void> {
  if (!browser.omnibox) return;
  try {
    const locale = await getCurrentLocale(settings);
    browser.omnibox.setDefaultSuggestion({
      description: MESSAGES[locale].omniboxDefault
    });
  } catch {}
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isFirefoxBrowser(): boolean {
  return typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);
}

async function getOmniboxIndex(): Promise<SearchableBookmarkItem[]> {
  if (cachedOmniboxIndex) return cachedOmniboxIndex;
  if (omniboxIndexPromise) return omniboxIndexPromise;

  const generation = omniboxIndexGeneration;
  const loader = getBookmarkTree()
    .then(tree => {
      const built = flattenBookmarkTreeForSearch(tree);
      if (omniboxIndexGeneration === generation) {
        cachedOmniboxIndex = built;
      }
      return built;
    })
    .finally(() => {
      if (omniboxIndexPromise === loader) {
        omniboxIndexPromise = null;
      }
    });

  omniboxIndexPromise = loader;
  return loader;
}

function registerOmnibox(): void {
  if (!browser.omnibox) return;

  refreshOmniboxDefaultSuggestion().catch(() => {});

  browser.omnibox.onInputCancelled?.addListener(() => {
    omniboxInputSeq += 1;
    lastOmniboxSuggestedUrls = new Set();
    invalidateOmniboxIndex();
  });

  browser.omnibox.onInputChanged.addListener((text, suggest) => {
    const seq = ++omniboxInputSeq;
    const query = text.trim();
    if (!query) {
      lastOmniboxSuggestedUrls = new Set();
      suggest([]);
      return;
    }

    getOmniboxIndex()
      .then(index => {
        if (seq !== omniboxInputSeq) return;
        const { matches } = searchBookmarkItems(index, query, 6);
        lastOmniboxSuggestedUrls = new Set(matches.map(item => item.url));
        const plainTextMode = isFirefoxBrowser();
        const suggestions = matches.map(item => {
          if (plainTextMode) {
            const folderTag = item.leafFolder ? ` [${item.leafFolder}]` : '';
            return {
              content: item.url,
              description: `${item.title}${folderTag} — ${item.displayUrl}`
            };
          }
          const folderTag = item.leafFolder ? ` <dim>[${escapeXml(item.leafFolder)}]</dim>` : '';
          return {
            content: item.url,
            description: `<match>${escapeXml(item.title)}</match>${folderTag} <dim>—</dim> <url>${escapeXml(item.displayUrl)}</url>`
          };
        });
        suggest(suggestions);
      })
      .catch(() => {
        if (seq === omniboxInputSeq) {
          suggest([]);
        }
      });
  });

  browser.omnibox.onInputEntered.addListener((text, disposition) => {
    const openUrl = async (targetUrl: string) => {
      if (!isSafeNavigationUrl(targetUrl)) return;
      if (disposition === 'currentTab') {
        const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (activeTab?.id) {
          await browser.tabs.update(activeTab.id, { url: targetUrl });
          return;
        }
      }
      await browser.tabs.create({
        url: targetUrl,
        active: disposition !== 'newBackgroundTab'
      });
    };

    const trimmed = text.trim();
    if (isSafeNavigationUrl(trimmed) && (lastOmniboxSuggestedUrls.has(trimmed) || /^https?:\/\//i.test(trimmed))) {
      openUrl(trimmed).catch(() => {});
      return;
    }

    getOmniboxIndex()
      .then(index => {
        const { matches } = searchBookmarkItems(index, trimmed, 1);
        if (matches[0] && isSafeNavigationUrl(matches[0].url)) {
          return openUrl(matches[0].url);
        }
        return undefined;
      })
      .catch(() => {});
  });
}

function isBackgroundRequest(msg: unknown): msg is BackgroundRequest {
  return Boolean(msg && typeof msg === 'object' && typeof (msg as { action?: unknown }).action === 'string');
}

export default defineBackground(() => {
  registerOmnibox();
  runExclusive(() => recoverInterruptedBootState()).catch(() => {});

  browser.runtime.onInstalled.addListener(() => {
    runExclusive(() => reconcileStartupState(false)).catch(() => {});
  });

  browser.runtime.onStartup.addListener(() => {
    runExclusive(() => reconcileStartupState(true)).catch(() => {});
  });

  browser.notifications.onClicked.addListener(notificationId => {
    if (notificationId.startsWith(AUTH_NOTIFICATION_PREFIX)) {
      browser.runtime.openOptionsPage().catch(() => {});
      browser.notifications.clear(notificationId).catch(() => {});
    }
  });

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (
      changes.gistId ||
      changes.githubToken ||
      changes.autoSync ||
      changes.syncDelay ||
      changes.remoteCheckInterval ||
      changes.language
    ) {
      runExclusive(() => handleStorageChanged(changes, areaName)).catch(() => {});
    }
  });

  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.id && sender.id !== browser.runtime.id) return undefined;
    const extensionOrigin =
      typeof browser.runtime.getURL === 'function' ? browser.runtime.getURL('') : '';
    if (extensionOrigin && sender.url && !sender.url.startsWith(extensionOrigin)) return undefined;
    if (!isBackgroundRequest(msg)) return undefined;

    let runner: (() => Promise<BackgroundActionResponse>) | null = null;

    switch (msg.action) {
      case 'sync':
        runner = handleSmartSync;
        break;
      case 'saveSettingsAndSync':
        runner = () => handleSaveSettingsAndSync(msg.settings ?? {});
        break;
      case 'upload':
        runner = () => handleUpload(Boolean(msg.force), 'manual');
        break;
      case 'download':
        runner = handleDownload;
        break;
      case 'merge':
        runner = handleMerge;
        break;
      case 'refresh':
        runner = () =>
          handleCheckRemote({
            source:
              msg.source === 'popup' || msg.source === 'auto' || msg.source === 'startup'
                ? msg.source
                : 'manual',
            force: Boolean(msg.force)
          });
        break;
      case 'clear':
        runner = handleClear;
        break;
      case 'restoreBackup':
        runner = () =>
          handleRestoreBackup(String(msg.content ?? ''), String(msg.filename ?? ''));
        break;
      case 'undo':
        runner = handleUndo;
        break;
      default:
        return undefined;
    }

    runExclusive(runner)
      .then(result => sendResponse(result))
      .catch(err => {
        const message = err instanceof Error ? err.message : String(err);
        sendResponse({
          success: false,
          code: 'UNKNOWN',
          error: message
        } satisfies BackgroundActionResponse);
      });

    return true;
  });

  browser.bookmarks.onImportBegan?.addListener(() => {
    isImportingBookmarks = true;
    cachedOmniboxIndex = null;
    if (bookmarkChangeTimer) {
      clearTimeout(bookmarkChangeTimer);
      bookmarkChangeTimer = null;
    }
  });
  browser.bookmarks.onImportEnded?.addListener(() => {
    isImportingBookmarks = false;
    scheduleBookmarkChangeEvaluation();
  });
  browser.bookmarks.onCreated.addListener(scheduleBookmarkChangeEvaluation);
  browser.bookmarks.onRemoved.addListener(scheduleBookmarkChangeEvaluation);
  browser.bookmarks.onChanged.addListener(scheduleBookmarkChangeEvaluation);
  browser.bookmarks.onMoved.addListener(scheduleBookmarkChangeEvaluation);
  browser.bookmarks.onChildrenReordered?.addListener(scheduleBookmarkChangeEvaluation);

  browser.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === SYNC_ALARM_NAME) {
      runExclusive(async () => {
        const settings = await getSettings();
        if (!settings.autoSync) return;
        await handleUpload(false, 'auto');
      }).catch(() => {});
    } else if (alarm.name === REMOTE_CHECK_ALARM_NAME) {
      runExclusive(() => handleCheckRemote({ source: 'auto' })).catch(() => {});
    } else if (alarm.name === RETRY_SYNC_ALARM_NAME) {
      runExclusive(async () => {
        const [stored, settings] = await Promise.all([
          browser.storage.local.get<Record<string, unknown>>([PENDING_RETRY_ACTION_KEY]),
          getSettings()
        ]);
        const retryAction = stored[PENDING_RETRY_ACTION_KEY];
        if (retryAction === 'refresh') {
          await handleCheckRemote({ source: 'auto' });
        } else if (retryAction === 'upload' && settings.autoSync) {
          await handleUpload(false, 'auto');
        }
      }).catch(() => {});
    }
  });
});
