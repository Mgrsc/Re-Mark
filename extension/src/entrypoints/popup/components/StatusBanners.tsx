import { memo, useEffect, useState } from 'react';
import { Icons } from '../../../components/Icons';
import type { BackgroundRequest, Locale, SyncStatusRecord } from '../../../types';
import { isAuthFailureCode } from '../../../utils/gist';
import { formatCountdown, formatRelativeTime, getSyncErrorMessage } from '../../../utils/i18n';
import type { PopupCopy } from '../copy';

export type BannerSyncRequest = Extract<
  BackgroundRequest,
  { action: 'sync' | 'upload' | 'download' | 'merge' | 'refresh' }
>;

interface StatusBannersProps {
  locale: Locale;
  t: PopupCopy;
  nowTick: number;
  isConfigured: boolean;
  isBusy: boolean;
  pendingAction: string | null;
  syncStatus: SyncStatusRecord;
  counts: { local: number; remote: number };
  showDownloadConfirm: boolean;
  onOpenSettings: () => void;
  onSyncAction: (request: BannerSyncRequest) => void;
  onCancelDownloadConfirm: () => void;
}

export const StatusBanners = memo(function StatusBanners({
  locale,
  t,
  nowTick,
  isConfigured,
  isBusy,
  pendingAction,
  syncStatus,
  counts,
  showDownloadConfirm,
  onOpenSettings,
  onSyncAction,
  onCancelDownloadConfirm
}: StatusBannersProps) {
  const [showDiff, setShowDiff] = useState(false);

  useEffect(() => {
    if (syncStatus.state !== 'conflict') {
      setShowDiff(false);
    }
  }, [syncStatus.state, syncStatus.conflict?.remoteUpdatedAt]);

  if (!isConfigured) {
    return null;
  }

  if (showDownloadConfirm) {
    return (
      <section className="banner warning">
        <div className="banner-copy">
          <strong className="banner-title">{t.downloadConfirmTitle}</strong>
          <p className="banner-text">{t.downloadConfirmBody(counts.remote, counts.local)}</p>
        </div>
        <div className="banner-actions">
          <button
            type="button"
            className="btn-sm primary"
            onClick={() => onSyncAction({ action: 'download' })}
            disabled={isBusy}
          >
            {t.confirmDownload}
          </button>
          <button type="button" className="btn-sm ghost" onClick={onCancelDownloadConfirm}>
            {t.cancel}
          </button>
        </div>
      </section>
    );
  }

  if (syncStatus.state === 'error') {
    const isAuthError =
      isAuthFailureCode(syncStatus.errorCode) || syncStatus.errorCode === 'MISSING_TOKEN';
    const isGistError =
      syncStatus.errorCode === 'NOT_FOUND' || syncStatus.errorCode === 'MISSING_GIST';
    const message = getSyncErrorMessage(syncStatus.errorCode, locale, {
      retryAfterMinutes: syncStatus.retryAfterMinutes,
      fallback: syncStatus.errorMessage
    });
    const retryCountdown = formatCountdown(syncStatus.retryScheduledAt, locale, nowTick);

    return (
      <section className="banner danger thin-scroll" role="alert">
        <div className="banner-head">
          <span className="banner-icon danger">
            <Icons.Alert size={15} />
          </span>
          <div className="banner-copy">
            <p className="banner-text primary">{message}</p>
            {(syncStatus.errorDetail || retryCountdown) && (
              <p className="banner-detail thin-scroll">
                {[retryCountdown ? t.retryScheduled(retryCountdown) : '', syncStatus.errorDetail]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
        </div>
        <div className="banner-actions">
          {(isAuthError || isGistError) && (
            <button type="button" className="btn-sm danger" onClick={onOpenSettings}>
              {isAuthError ? t.fixInSettings : t.fixGistInSettings}
            </button>
          )}
          <button
            type="button"
            className="btn-sm subtle"
            onClick={() => onSyncAction({ action: 'sync' })}
            disabled={isBusy}
          >
            {t.retry}
          </button>
        </div>
      </section>
    );
  }

  if (syncStatus.state === 'shrinkage' && syncStatus.shrinkage) {
    return (
      <section className="banner danger" role="alert">
        <div className="banner-head">
          <span className="banner-icon danger">
            <Icons.Alert size={15} />
          </span>
          <div className="banner-copy">
            <strong className="banner-title">{t.shrinkageTitle}</strong>
            <p className="banner-text">
              {t.shrinkageBody(syncStatus.shrinkage.previousCount, syncStatus.shrinkage.localCount)}
            </p>
          </div>
        </div>
        <div className="banner-actions">
          <button
            type="button"
            className="btn-sm primary"
            onClick={() => onSyncAction({ action: 'download' })}
            disabled={isBusy}
          >
            {t.restoreFromRemote}
          </button>
          <button
            type="button"
            className="btn-sm subtle"
            onClick={() => onSyncAction({ action: 'upload', force: true })}
            disabled={isBusy}
          >
            {t.forceUploadAnyway}
          </button>
        </div>
      </section>
    );
  }

  if (syncStatus.state === 'remote_ahead' && syncStatus.conflict) {
    return (
      <section className="banner info">
        <div className="banner-row">
          <div className="banner-copy">
            <strong className="banner-title">{t.remoteAheadTitle}</strong>
            <p className="banner-text">
              {t.remoteAheadBody(
                syncStatus.conflict.remoteCount,
                formatRelativeTime(syncStatus.conflict.remoteUpdatedAt, locale, nowTick, t.unknownTime)
              )}
            </p>
          </div>
          <button
            type="button"
            className="btn-sm primary"
            onClick={() => onSyncAction({ action: 'download' })}
            disabled={isBusy}
          >
            {t.pullLatest}
          </button>
        </div>
      </section>
    );
  }

  if (syncStatus.state === 'conflict' && syncStatus.conflict) {
    const diff = syncStatus.conflict.diff;
    const modifiedCount = diff?.modified ?? 0;
    const modifiedSamples = diff?.modifiedSamples ?? [];
    const hasDiffStats =
      diff &&
      (diff.localAdded > 0 ||
        diff.localRemoved > 0 ||
        diff.remoteAdded > 0 ||
        diff.remoteRemoved > 0 ||
        modifiedCount > 0);

    return (
      <section className="banner warning thin-scroll" role="alert">
        <div className="banner-copy">
          <div className="banner-title-line">
            <strong className="banner-title">{t.conflictTitle}</strong>
            {hasDiffStats && (
              <button
                type="button"
                className="diff-toggle-btn"
                onClick={() => setShowDiff(prev => !prev)}
              >
                <span>{showDiff ? t.diffHide : t.diffShow}</span>
              </button>
            )}
          </div>
          <p className="banner-text">
            {t.conflictSummary(
              syncStatus.conflict.localCount,
              syncStatus.conflict.remoteCount,
              formatRelativeTime(syncStatus.conflict.remoteUpdatedAt, locale, nowTick, t.unknownTime)
            )}
          </p>
        </div>

        {hasDiffStats && (
          <div className="diff-pills">
            {diff.localAdded > 0 && <span className="diff-pill add">{t.diffLocalAdded(diff.localAdded)}</span>}
            {diff.localRemoved > 0 && <span className="diff-pill del">{t.diffLocalRemoved(diff.localRemoved)}</span>}
            {diff.remoteAdded > 0 && <span className="diff-pill info">{t.diffRemoteAdded(diff.remoteAdded)}</span>}
            {diff.remoteRemoved > 0 && <span className="diff-pill warn">{t.diffRemoteRemoved(diff.remoteRemoved)}</span>}
            {modifiedCount > 0 && <span className="diff-pill mod">{t.diffModified(modifiedCount)}</span>}
          </div>
        )}

        {showDiff && diff && (
          <div className="diff-samples thin-scroll">
            {diff.remoteAddedSamples.map((sample, idx) => (
              <div key={`ra-${idx}`} className="diff-sample-row">
                <span className="diff-tag info">+R</span>
                <span className="diff-sample-title">{sample.title}</span>
              </div>
            ))}
            {diff.localAddedSamples.map((sample, idx) => (
              <div key={`la-${idx}`} className="diff-sample-row">
                <span className="diff-tag add">+L</span>
                <span className="diff-sample-title">{sample.title}</span>
              </div>
            ))}
            {modifiedSamples.map((sample, idx) => (
              <div key={`mod-${idx}`} className="diff-sample-row">
                <span className="diff-tag mod">~</span>
                <span className="diff-sample-title">{sample.title}</span>
              </div>
            ))}
            {diff.remoteRemovedSamples.map((sample, idx) => (
              <div key={`rr-${idx}`} className="diff-sample-row">
                <span className="diff-tag del">-R</span>
                <span className="diff-sample-title">{sample.title}</span>
              </div>
            ))}
            {diff.localRemovedSamples.map((sample, idx) => (
              <div key={`lr-${idx}`} className="diff-sample-row">
                <span className="diff-tag del">-L</span>
                <span className="diff-sample-title">{sample.title}</span>
              </div>
            ))}
          </div>
        )}

        <div className="banner-actions stack">
          <button
            type="button"
            className="btn-sm primary full"
            onClick={() => onSyncAction({ action: 'merge' })}
            disabled={isBusy}
          >
            {pendingAction === 'merge' ? <Icons.Spinner size={13} /> : <Icons.Merge size={13} />}
            <span>{t.mergeRecommended}</span>
          </button>
          <div className="banner-split">
            <button
              type="button"
              className="btn-sm subtle"
              onClick={() => onSyncAction({ action: 'download' })}
              disabled={isBusy}
            >
              {t.overwriteLocal}
            </button>
            <button
              type="button"
              className="btn-sm subtle"
              onClick={() => onSyncAction({ action: 'upload', force: true })}
              disabled={isBusy}
            >
              {t.overwriteRemote}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return null;
});
