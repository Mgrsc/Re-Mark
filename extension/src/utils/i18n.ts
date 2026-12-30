import type { LanguagePreference, Locale, SyncErrorCode } from '../types';

export type { Locale };

export function detectLocale(): Locale {
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')) {
    return 'zh';
  }
  return 'en';
}

export function resolveLocale(preference?: LanguagePreference): Locale {
  if (preference === 'en' || preference === 'zh') {
    return preference;
  }
  return detectLocale();
}

export function getSyncErrorMessage(
  code: SyncErrorCode | undefined,
  locale: Locale,
  options?: { retryAfterMinutes?: number; fallback?: string }
): string {
  const retryMin = options?.retryAfterMinutes;

  if (locale === 'zh') {
    switch (code) {
      case 'MISSING_TOKEN':
        return '尚未配置 GitHub Token，请先前往设置填写。';
      case 'MISSING_GIST':
        return '尚未配置 Gist ID，请先上传创建或在设置中选择已有 Gist。';
      case 'AUTH_EXPIRED':
        return 'GitHub Token 已过期或无效（401），同步已暂停，请前往设置更新 Token。';
      case 'PERMISSION_DENIED':
        return 'GitHub Token 缺少 gist 读写权限（403），请检查 Token 权限范围。';
      case 'NOT_FOUND':
        return '找不到目标 Gist（404），请确认 Gist ID 是否正确或未被删除。';
      case 'RATE_LIMITED':
        return retryMin
          ? `触发 GitHub API 速率限制，将在约 ${retryMin} 分钟后自动重试。`
          : '触发 GitHub API 速率限制，请稍后重试。';
      case 'NETWORK_ERROR':
        return '无法连接 GitHub（网络异常或请求超时），请检查网络后重试。';
      case 'REMOTE_CONFLICT':
        return '检测到远端与本地书签均已变更，请选择增量合并或覆盖方式。';
      case 'SHRINKAGE_GUARD':
        return '检测到本地书签数量大幅减少，为防止误覆盖远端数据，自动上传已暂停。';
      case 'EMPTY_REMOTE':
        return '远端 Gist 中没有可恢复的书签数据。';
      case 'INVALID_DATA':
        return '书签数据格式无效或已损坏，操作已中止以保护本地数据。';
      default:
        return options?.fallback || '同步操作失败，请稍后重试。';
    }
  }

  switch (code) {
    case 'MISSING_TOKEN':
      return 'GitHub Token is missing. Please configure it in Settings.';
    case 'MISSING_GIST':
      return 'Gist ID is missing. Sync once to auto-create one, or pick an existing Gist in Settings.';
    case 'AUTH_EXPIRED':
      return 'GitHub Token expired or invalid (401). Sync paused — update your token in Settings.';
    case 'PERMISSION_DENIED':
      return 'GitHub Token lacks gist write permission (403). Please verify token scopes.';
    case 'NOT_FOUND':
      return 'Target Gist was not found (404). Verify the Gist ID or check if it was deleted.';
    case 'RATE_LIMITED':
      return retryMin
        ? `GitHub API rate limit reached. Auto-retry scheduled in ~${retryMin} min.`
        : 'GitHub API rate limit reached. Please try again later.';
    case 'NETWORK_ERROR':
      return 'Unable to reach GitHub (network error or timeout). Check your connection and retry.';
    case 'REMOTE_CONFLICT':
      return 'Both local and remote bookmarks changed. Choose how to merge or overwrite.';
    case 'SHRINKAGE_GUARD':
      return 'Local bookmark count dropped sharply. Auto-upload paused to protect your remote Gist.';
    case 'EMPTY_REMOTE':
      return 'No bookmarks found in remote Gist.';
    case 'INVALID_DATA':
      return 'Bookmark data is invalid or malformed. Local bookmarks were left untouched.';
    default:
      return options?.fallback || 'Sync operation failed. Please try again.';
  }
}

export function formatRelativeTime(
  timestamp: number | undefined,
  locale: Locale,
  now = Date.now(),
  emptyFallback?: string
): string {
  if (!timestamp || timestamp <= 0) {
    return emptyFallback ?? (locale === 'zh' ? '从未同步' : 'Never synced');
  }

  const diffSeconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSeconds < 45) return locale === 'zh' ? '刚刚' : 'Just now';

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return locale === 'zh' ? `${diffMinutes} 分钟前` : `${diffMinutes}m ago`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return locale === 'zh' ? `${diffHours} 小时前` : `${diffHours}h ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return locale === 'zh' ? `${diffDays} 天前` : `${diffDays}d ago`;
  }

  return new Date(timestamp).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US');
}

export function formatCountdown(targetTimestamp: number | undefined, locale: Locale, now = Date.now()): string {
  if (!targetTimestamp || targetTimestamp <= now) return '';
  const diffSeconds = Math.ceil((targetTimestamp - now) / 1000);
  if (diffSeconds < 60) {
    return locale === 'zh' ? '1 分钟内' : '<1m';
  }
  const diffMinutes = Math.ceil(diffSeconds / 60);
  return locale === 'zh' ? `${diffMinutes} 分钟后` : `in ${diffMinutes}m`;
}
