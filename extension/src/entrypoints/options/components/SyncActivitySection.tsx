import { memo } from 'react';
import { Icons } from '../../../components/Icons';
import type { Locale, SyncLogEntry } from '../../../types';
import { formatRelativeTime } from '../../../utils/i18n';
import type { OptionsCopy } from '../copy';

interface SyncActivitySectionProps {
  logs: SyncLogEntry[];
  locale: Locale;
  nowTick: number;
  t: OptionsCopy;
  onClearLogs: () => void;
}

export const SyncActivitySection = memo(function SyncActivitySection({
  logs,
  locale,
  nowTick,
  t,
  onClearLogs
}: SyncActivitySectionProps) {
  return (
    <section className="card">
      <div className="card-header">
        <span className="card-icon">
          <Icons.Activity size={17} />
        </span>
        <div className="card-header-copy">
          <h2>{t.activitySection}</h2>
          <p>{t.activitySectionDesc}</p>
        </div>
        {logs.length > 0 && (
          <button type="button" className="btn ghost sm" onClick={onClearLogs}>
            {t.clearLogsBtn}
          </button>
        )}
      </div>

      <div className="card-body">
        {logs.length === 0 ? (
          <p className="empty-hint">{t.activityEmpty}</p>
        ) : (
          <div className="log-list thin-scroll">
            {logs.map(entry => (
              <div key={entry.id} className="log-row">
                <span className={`log-dot ${entry.outcome}`} />
                <div className="log-main">
                  <div className="log-top">
                    <span className="log-action">{t.actionNames[entry.action] ?? entry.action}</span>
                    <span className="log-source">{t.sourceNames[entry.source] ?? entry.source}</span>
                    <span className="log-duration">{entry.durationMs}ms</span>
                    <span className="log-time">{formatRelativeTime(entry.timestamp, locale, nowTick)}</span>
                  </div>
                  <div className="log-summary">{entry.summary}</div>
                  {entry.detail && <div className="log-detail mono">{entry.detail}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
});
