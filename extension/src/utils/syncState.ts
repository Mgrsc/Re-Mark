import type { SyncStateKind } from '../types';

export type LocalChangeState = 'changed' | 'unchanged';
export type UploadSource = 'manual' | 'auto';

export interface StoredSyncTracking {
  trackedGistId?: unknown;
  baseLocalFingerprint?: unknown;
  baseRemoteUpdatedAt?: unknown;
  remoteUpdatedAt?: unknown;
  baseRemoteRevision?: unknown;
  remoteRevision?: unknown;
  baseBookmarkCount?: unknown;
  remoteCount?: unknown;
  gistEtag?: unknown;
}

export interface EffectiveSyncTracking {
  isMismatchedGist: boolean;
  baseLocalFingerprint?: string;
  baseRemoteUpdatedAt?: number;
  remoteUpdatedAt?: number;
  baseRemoteRevision?: string;
  remoteRevision?: string;
  baseBookmarkCount?: number;
  remoteCount?: number;
  gistEtag?: string;
}

const SHRINKAGE_MIN_BASE_COUNT = 10;
const SHRINKAGE_MIN_DROP_COUNT = 10;
const SHRINKAGE_RATIO_THRESHOLD = 0.3;
const COMPLETE_WIPE_MIN_BASE_COUNT = 5;

export function getChangeState(baseFingerprint: unknown, currentFingerprint: string): LocalChangeState {
  return typeof baseFingerprint === 'string' && baseFingerprint === currentFingerprint ? 'unchanged' : 'changed';
}

export function shouldSkipUpload(
  changeState: LocalChangeState,
  hasGistId = true,
  remoteDiverged = false
): boolean {
  return hasGistId && changeState === 'unchanged' && !remoteDiverged;
}

export function hasRemoteConflict(
  baseRemoteUpdatedAt: unknown,
  remoteUpdatedAt: number | undefined,
  remoteBookmarkCount: number,
  baseRemoteRevision?: unknown,
  remoteRevision?: string
): boolean {
  if (
    typeof baseRemoteRevision === 'string' &&
    baseRemoteRevision.length > 0 &&
    typeof remoteRevision === 'string' &&
    remoteRevision.length > 0
  ) {
    return baseRemoteRevision !== remoteRevision;
  }
  if (typeof remoteUpdatedAt !== 'number' || remoteUpdatedAt <= 0) {
    return typeof baseRemoteRevision !== 'string' && remoteBookmarkCount > 0 && !baseRemoteUpdatedAt;
  }
  if (typeof baseRemoteUpdatedAt === 'number' && baseRemoteUpdatedAt > 0) {
    return baseRemoteUpdatedAt !== remoteUpdatedAt;
  }
  return remoteBookmarkCount > 0;
}

export function resolveEffectiveSyncTracking(
  stored: StoredSyncTracking,
  currentGistId: string
): EffectiveSyncTracking {
  const normalizedGistId = currentGistId.trim();
  const storedTrackedGistId =
    typeof stored.trackedGistId === 'string' && stored.trackedGistId.trim()
      ? stored.trackedGistId.trim()
      : undefined;

  if (!normalizedGistId || (storedTrackedGistId && storedTrackedGistId !== normalizedGistId)) {
    return { isMismatchedGist: true };
  }

  return {
    isMismatchedGist: false,
    baseLocalFingerprint:
      typeof stored.baseLocalFingerprint === 'string' ? stored.baseLocalFingerprint : undefined,
    baseRemoteUpdatedAt:
      typeof stored.baseRemoteUpdatedAt === 'number' ? stored.baseRemoteUpdatedAt : undefined,
    remoteUpdatedAt: typeof stored.remoteUpdatedAt === 'number' ? stored.remoteUpdatedAt : undefined,
    baseRemoteRevision:
      typeof stored.baseRemoteRevision === 'string' && stored.baseRemoteRevision
        ? stored.baseRemoteRevision
        : undefined,
    remoteRevision:
      typeof stored.remoteRevision === 'string' && stored.remoteRevision
        ? stored.remoteRevision
        : undefined,
    baseBookmarkCount: typeof stored.baseBookmarkCount === 'number' ? stored.baseBookmarkCount : undefined,
    remoteCount: typeof stored.remoteCount === 'number' ? stored.remoteCount : undefined,
    gistEtag: typeof stored.gistEtag === 'string' && stored.gistEtag ? stored.gistEtag : undefined
  };
}

export function canUseConditionalEtag(input: {
  stored: StoredSyncTracking;
  gistId: string;
  statusState: SyncStateKind;
  force?: boolean;
}): string | undefined {
  if (input.force) return undefined;
  if (input.statusState === 'remote_ahead' || input.statusState === 'conflict') return undefined;

  const normalizedGistId = input.gistId.trim();
  if (!normalizedGistId) return undefined;
  if (input.stored.trackedGistId !== normalizedGistId) return undefined;

  const etag =
    typeof input.stored.gistEtag === 'string' && input.stored.gistEtag ? input.stored.gistEtag : undefined;
  if (!etag) return undefined;

  const remoteUpdatedAt =
    typeof input.stored.remoteUpdatedAt === 'number' ? input.stored.remoteUpdatedAt : undefined;
  const remoteRevision =
    typeof input.stored.remoteRevision === 'string' && input.stored.remoteRevision
      ? input.stored.remoteRevision
      : undefined;
  const remoteCount = typeof input.stored.remoteCount === 'number' ? input.stored.remoteCount : 0;

  if (
    hasRemoteConflict(
      input.stored.baseRemoteUpdatedAt,
      remoteUpdatedAt,
      remoteCount,
      input.stored.baseRemoteRevision,
      remoteRevision
    )
  ) {
    return undefined;
  }

  return etag;
}

export function shouldTriggerShrinkageGuard(
  baseBookmarkCount: unknown,
  currentLocalCount: number
): { triggered: boolean; droppedCount: number; previousCount: number } {
  if (typeof baseBookmarkCount !== 'number' || baseBookmarkCount <= 0) {
    return { triggered: false, droppedCount: 0, previousCount: 0 };
  }

  const droppedCount = Math.max(0, baseBookmarkCount - currentLocalCount);
  if (droppedCount <= 0) {
    return { triggered: false, droppedCount: 0, previousCount: baseBookmarkCount };
  }

  const isCompleteWipe = baseBookmarkCount >= COMPLETE_WIPE_MIN_BASE_COUNT && currentLocalCount === 0;
  const isMassiveDrop =
    baseBookmarkCount >= SHRINKAGE_MIN_BASE_COUNT &&
    droppedCount >= SHRINKAGE_MIN_DROP_COUNT &&
    droppedCount / baseBookmarkCount >= SHRINKAGE_RATIO_THRESHOLD;

  return {
    triggered: isCompleteWipe || isMassiveDrop,
    droppedCount,
    previousCount: baseBookmarkCount
  };
}
