import { describe, expect, it } from 'bun:test';
import {
  canUseConditionalEtag,
  getChangeState,
  hasRemoteConflict,
  resolveEffectiveSyncTracking,
  shouldSkipUpload,
  shouldTriggerShrinkageGuard
} from './syncState';

describe('getChangeState', () => {
  it('reports unchanged when current fingerprint matches the sync baseline', () => {
    expect(getChangeState('same-fingerprint', 'same-fingerprint')).toBe('unchanged');
  });

  it('reports changed when current fingerprint differs from the sync baseline', () => {
    expect(getChangeState('old-fingerprint', 'new-fingerprint')).toBe('changed');
  });

  it('reports changed when no sync baseline exists', () => {
    expect(getChangeState(undefined, 'current-fingerprint')).toBe('changed');
  });
});

describe('shouldSkipUpload', () => {
  it('skips upload only when local is unchanged, gistId exists, and remote is not diverged', () => {
    expect(shouldSkipUpload('unchanged', true, false)).toBe(true);
    expect(shouldSkipUpload('unchanged', false, false)).toBe(false);
    expect(shouldSkipUpload('unchanged', true, true)).toBe(false);
    expect(shouldSkipUpload('changed', true, false)).toBe(false);
  });
});

describe('hasRemoteConflict', () => {
  it('detects conflict when remote updatedAt diverges from baseline', () => {
    expect(hasRemoteConflict(1000, 2000, 5)).toBe(true);
    expect(hasRemoteConflict(1000, 1000, 5)).toBe(false);
  });

  it('detects conflict when no baseline exists yet and remote already has bookmarks', () => {
    expect(hasRemoteConflict(undefined, 2000, 10)).toBe(true);
    expect(hasRemoteConflict(undefined, 2000, 0)).toBe(false);
  });

  it('detects manual Gist edits via remote revision SHA even when JSON updatedAt did not change', () => {
    expect(hasRemoteConflict(1000, 1000, 5, 'rev-1', 'rev-2')).toBe(true);
    expect(hasRemoteConflict(1000, 1000, 5, 'rev-1', 'rev-1')).toBe(false);
  });
});

describe('resolveEffectiveSyncTracking and canUseConditionalEtag', () => {
  it('ignores stored baseline tracking when trackedGistId does not match current gistId', () => {
    const tracking = resolveEffectiveSyncTracking(
      {
        trackedGistId: 'gist-old',
        baseLocalFingerprint: 'fp-1',
        baseRemoteUpdatedAt: 1000,
        remoteUpdatedAt: 1000,
        baseBookmarkCount: 50,
        remoteCount: 50,
        gistEtag: '"etag-old"'
      },
      'gist-new'
    );

    expect(tracking).toEqual({ isMismatchedGist: true });
  });

  it('uses conditional ETag only when gist matches and remote is aligned with baseline', () => {
    const aligned = {
      trackedGistId: 'gist-a',
      baseRemoteUpdatedAt: 1000,
      remoteUpdatedAt: 1000,
      remoteCount: 10,
      gistEtag: '"etag-1"'
    };

    expect(canUseConditionalEtag({ stored: aligned, gistId: 'gist-a', statusState: 'synced' })).toBe(
      '"etag-1"'
    );
    expect(canUseConditionalEtag({ stored: aligned, gistId: 'gist-a', statusState: 'dirty' })).toBe(
      '"etag-1"'
    );
    expect(
      canUseConditionalEtag({ stored: aligned, gistId: 'gist-a', statusState: 'synced', force: true })
    ).toBeUndefined();
    expect(
      canUseConditionalEtag({ stored: aligned, gistId: 'gist-a', statusState: 'conflict' })
    ).toBeUndefined();
    expect(
      canUseConditionalEtag({ stored: aligned, gistId: 'gist-a', statusState: 'remote_ahead' })
    ).toBeUndefined();
    expect(
      canUseConditionalEtag({ stored: aligned, gistId: 'gist-b', statusState: 'synced' })
    ).toBeUndefined();
  });

  it('suppresses ETag when remoteUpdatedAt diverges from baseRemoteUpdatedAt', () => {
    const diverged = {
      trackedGistId: 'gist-a',
      baseRemoteUpdatedAt: 1000,
      remoteUpdatedAt: 2000,
      remoteCount: 12,
      gistEtag: '"etag-2"'
    };

    expect(
      canUseConditionalEtag({ stored: diverged, gistId: 'gist-a', statusState: 'dirty' })
    ).toBeUndefined();
  });
});

describe('shouldTriggerShrinkageGuard', () => {
  it('triggers on complete wipe of 5+ bookmarks or sharp >=30% drop of >=10 bookmarks', () => {
    expect(shouldTriggerShrinkageGuard(8, 0).triggered).toBe(true);
    expect(shouldTriggerShrinkageGuard(100, 65)).toEqual({
      triggered: true,
      droppedCount: 35,
      previousCount: 100
    });
  });

  it('does not trigger on normal edits or small libraries', () => {
    expect(shouldTriggerShrinkageGuard(100, 92).triggered).toBe(false);
    expect(shouldTriggerShrinkageGuard(12, 8).triggered).toBe(false);
    expect(shouldTriggerShrinkageGuard(3, 0).triggered).toBe(false);
    expect(shouldTriggerShrinkageGuard(undefined, 0).triggered).toBe(false);
  });
});
