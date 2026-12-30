export type ThemeName = 'system' | 'light' | 'dark';
export type EffectiveTheme = 'light' | 'dark';
export type LanguagePreference = 'auto' | 'en' | 'zh';
export type Locale = 'en' | 'zh';
export type BookmarkRootRole = 'bar' | 'other' | 'mobile' | 'menu';

export interface BookmarkItem {
  id: string;
  parentId?: string;
  rootRole?: BookmarkRootRole;
  title: string;
  url?: string;
  order: number;
  createdAt: number;
}

export interface SearchableBookmarkItem {
  id: string;
  title: string;
  url: string;
  host: string;
  displayUrl: string;
  folderPath: string;
  leafFolder: string;
  dateAdded: number;
  order: number;
  titleLower: string;
  urlLower: string;
  folderLower: string;
  hostLower: string;
}

export interface SyncData {
  version: string;
  updatedAt: number;
  browser: string;
  items: BookmarkItem[];
}

export interface Settings {
  githubToken: string;
  gistId: string;
  autoSync: boolean;
  syncDelay: number;
  autoPull: boolean;
  remoteCheckInterval: number;
  theme: ThemeName;
  language: LanguagePreference;
}

export type SyncErrorCode =
  | 'MISSING_TOKEN'
  | 'MISSING_GIST'
  | 'AUTH_EXPIRED'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'REMOTE_CONFLICT'
  | 'SHRINKAGE_GUARD'
  | 'EMPTY_REMOTE'
  | 'INVALID_DATA'
  | 'UNKNOWN';

export type SyncActionType =
  | 'sync'
  | 'upload'
  | 'download'
  | 'merge'
  | 'refresh'
  | 'auto-upload'
  | 'auto-pull'
  | 'clear'
  | 'restore'
  | 'undo';

export type SyncStateKind =
  | 'idle'
  | 'synced'
  | 'dirty'
  | 'syncing'
  | 'remote_ahead'
  | 'conflict'
  | 'shrinkage'
  | 'error';

export interface SyncDiffSample {
  title: string;
  url?: string;
  folderPath?: string;
}

export interface SyncDiffPreview {
  localAdded: number;
  localRemoved: number;
  remoteAdded: number;
  remoteRemoved: number;
  modified?: number;
  localAddedSamples: SyncDiffSample[];
  remoteAddedSamples: SyncDiffSample[];
  localRemovedSamples: SyncDiffSample[];
  remoteRemovedSamples: SyncDiffSample[];
  modifiedSamples?: SyncDiffSample[];
}

export interface SyncConflictInfo {
  remoteUpdatedAt: number;
  remoteCount: number;
  localCount: number;
  diff?: SyncDiffPreview;
}

export interface ShrinkageGuardInfo {
  localCount: number;
  previousCount: number;
  droppedCount: number;
}

export interface SyncStatusRecord {
  state: SyncStateKind;
  lastSyncedAt?: number;
  lastCheckedAt?: number;
  lastAction?: SyncActionType;
  errorCode?: SyncErrorCode;
  errorMessage?: string;
  errorDetail?: string;
  errorAt?: number;
  retryAfterMinutes?: number;
  retryScheduledAt?: number;
  conflict?: SyncConflictInfo;
  shrinkage?: ShrinkageGuardInfo;
  autoSyncScheduledAt?: number;
  skippedCount?: number;
}

export interface SyncLogEntry {
  id: string;
  timestamp: number;
  action: SyncActionType;
  source: 'manual' | 'auto' | 'startup' | 'popup';
  outcome: 'success' | 'skipped' | 'conflict' | 'warning' | 'error';
  summary: string;
  detail?: string;
  errorCode?: SyncErrorCode;
  durationMs: number;
  localCount?: number;
  remoteCount?: number;
}

export interface UndoSnapshotMeta {
  createdAt: number;
  reason: 'download' | 'merge' | 'restore' | 'clear' | 'auto-pull';
  bookmarkCount: number;
}

export interface UndoSnapshotRecord extends UndoSnapshotMeta {
  items: BookmarkItem[];
}

export interface DiscoveredGist {
  id: string;
  description: string;
  isPublic: boolean;
  updatedAt: number;
  filename: string;
  htmlUrl: string;
}

export interface GitHubConnectionResult {
  ok: boolean;
  username?: string;
  hasGistScope?: boolean | null;
  gistAccessible?: boolean;
  gistBookmarkCount?: number;
  gistUpdatedAt?: number;
  latencyMs: number;
  errorCode?: SyncErrorCode;
  errorDetail?: string;
  retryAfterMinutes?: number;
}

export type BackgroundRequest =
  | { action: 'sync' }
  | { action: 'saveSettingsAndSync'; settings: Partial<Settings> }
  | { action: 'upload'; force?: boolean }
  | { action: 'download' }
  | { action: 'merge' }
  | { action: 'refresh'; source?: SyncLogEntry['source']; force?: boolean }
  | { action: 'clear' }
  | { action: 'restoreBackup'; content: string; filename?: string }
  | { action: 'undo' };

export interface BackgroundActionResponse {
  success: boolean;
  code?: SyncErrorCode;
  error?: string;
  detail?: string;
  retryAfterMinutes?: number;
  conflict?: SyncConflictInfo;
  shrinkage?: ShrinkageGuardInfo;
  data?: Record<string, unknown>;
}
