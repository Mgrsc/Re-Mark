import type { Locale } from '../../types';

export interface PopupCopy {
  statusUnconfigured: string;
  statusSyncing: string;
  statusAuthError: string;
  statusGistNotFound: string;
  statusError: string;
  statusConflict: string;
  statusRemoteAhead: string;
  statusShrinkage: string;
  statusDirty: string;
  statusSynced: (time: string) => string;
  statusReady: string;
  refreshTitle: string;
  settingsTitle: string;
  searchPlaceholder: string;
  clearSearch: string;
  tabRecent: string;
  recentHeading: (shown: number, total: number) => string;
  folderHeading: (folder: string, shown: number, total: number) => string;
  searchMatched: (shown: number, total: number) => string;
  loadMore: (remaining: number) => string;
  searchEmpty: string;
  emptyLibrary: string;
  shortcutHint: string;
  copyUrl: string;
  copiedUrl: string;
  openInNewTab: string;
  setupSyncCta: string;
  fixInSettings: string;
  fixGistInSettings: string;
  retry: string;
  retryScheduled: (countdown: string) => string;
  unknownTime: string;
  remoteAheadTitle: string;
  remoteAheadBody: (remote: number, updated: string) => string;
  pullLatest: string;
  conflictTitle: string;
  conflictSummary: (local: number, remote: number, updated: string) => string;
  diffShow: string;
  diffHide: string;
  diffLocalAdded: (n: number) => string;
  diffLocalRemoved: (n: number) => string;
  diffRemoteAdded: (n: number) => string;
  diffRemoteRemoved: (n: number) => string;
  diffModified: (n: number) => string;
  mergeRecommended: string;
  overwriteLocal: string;
  overwriteRemote: string;
  shrinkageTitle: string;
  shrinkageBody: (prev: number, current: number) => string;
  forceUploadAnyway: string;
  restoreFromRemote: string;
  downloadConfirmTitle: string;
  downloadConfirmBody: (remote: number, local: number) => string;
  confirmDownload: string;
  cancel: string;
  syncNow: string;
  syncPushChanges: string;
  syncPullRemote: string;
  syncResolve: string;
  syncingLabel: string;
  moreActions: string;
  menuForceUpload: string;
  menuDownload: string;
  menuExportJson: string;
  menuExportHtml: string;
  menuOpenGist: string;
  undoLabel: string;
  localCountShort: (n: number) => string;
  localCountOnly: (n: number) => string;
  remoteCountShort: (n: number) => string;
  autoSyncOn: (minutes: number) => string;
  autoSyncScheduled: (countdown: string) => string;
  autoSyncOff: string;
  unconfiguredHint: string;
  toastNoChanges: string;
  toastUploaded: (count: number) => string;
  toastDownloaded: (count: number) => string;
  toastMerged: (total: number, added: number, removed: number) => string;
  toastRefreshed: string;
  toastUndone: (count: number) => string;
  toastBackupExported: (count: number, ext: string) => string;
  toastUrlCopied: string;
}

export const POPUP_COPY: Record<Locale, PopupCopy> = {
  en: {
    statusUnconfigured: 'Not configured',
    statusSyncing: 'Syncing...',
    statusAuthError: 'Token issue',
    statusGistNotFound: 'Gist not found',
    statusError: 'Sync failed',
    statusConflict: 'Conflict',
    statusRemoteAhead: 'Remote updated',
    statusShrinkage: 'Paused',
    statusDirty: 'Unsynced',
    statusSynced: time => `Synced · ${time}`,
    statusReady: 'Ready',
    refreshTitle: 'Check remote status now',
    settingsTitle: 'Open Settings',
    searchPlaceholder: 'Search bookmarks, domains, folders...',
    clearSearch: 'Clear search',
    tabRecent: 'Recent',
    recentHeading: (shown, total) =>
      shown < total ? `Showing ${shown} of ${total}` : `${total} bookmarks`,
    folderHeading: (folder, shown, total) =>
      shown < total ? `${folder} · ${shown} of ${total}` : `${folder} · ${total}`,
    searchMatched: (shown, total) => (shown < total ? `${shown} of ${total} matches` : `${total} matches`),
    loadMore: remaining => `Show more (${remaining} remaining)`,
    searchEmpty: 'No matching bookmarks',
    emptyLibrary: 'No bookmarks yet in this browser',
    shortcutHint: '↑↓ · ↵ open',
    copyUrl: 'Copy URL',
    copiedUrl: 'Copied',
    openInNewTab: 'Open in background tab',
    setupSyncCta: 'Connect GitHub Gist',
    fixInSettings: 'Update Token',
    fixGistInSettings: 'Check Settings',
    retry: 'Retry',
    retryScheduled: countdown => `Auto-retry ${countdown}`,
    unknownTime: 'unknown time',
    remoteAheadTitle: 'Newer bookmarks on GitHub Gist',
    remoteAheadBody: (remote, updated) => `Remote has ${remote} bookmarks (updated ${updated}).`,
    pullLatest: 'Pull Latest',
    conflictTitle: 'Local & Remote Both Changed',
    conflictSummary: (local, remote, updated) => `Local ${local} · Remote ${remote} · ${updated}`,
    diffShow: 'Preview changes',
    diffHide: 'Hide diff',
    diffLocalAdded: n => `Local +${n}`,
    diffLocalRemoved: n => `Local -${n}`,
    diffRemoteAdded: n => `Remote +${n}`,
    diffRemoteRemoved: n => `Remote -${n}`,
    diffModified: n => `~${n} edited`,
    mergeRecommended: 'Smart 3-Way Merge',
    overwriteLocal: 'Use Remote',
    overwriteRemote: 'Use Local',
    shrinkageTitle: 'Auto-Sync Paused (Safety Guard)',
    shrinkageBody: (prev, current) =>
      `Local count dropped from ${prev} to ${current}. Confirm before overwriting Gist.`,
    forceUploadAnyway: 'Upload Anyway',
    restoreFromRemote: 'Restore Remote',
    downloadConfirmTitle: 'Replace local bookmarks with remote?',
    downloadConfirmBody: (remote, local) =>
      `Replaces ${local} local bookmarks with ${remote} from Gist. An undo snapshot is saved first.`,
    confirmDownload: 'Pull & Replace',
    cancel: 'Cancel',
    syncNow: 'Sync Now',
    syncPushChanges: 'Sync Changes',
    syncPullRemote: 'Pull Remote Updates',
    syncResolve: 'Merge & Sync',
    syncingLabel: 'Syncing...',
    moreActions: 'More sync actions',
    menuForceUpload: 'Upload Local to Remote',
    menuDownload: 'Pull Remote to Local',
    menuExportJson: 'Export JSON Backup',
    menuExportHtml: 'Export HTML Bookmarks',
    menuOpenGist: 'View Gist on GitHub',
    undoLabel: 'Undo',
    localCountShort: n => `Local ${n}`,
    localCountOnly: n => `${n} local bookmarks`,
    remoteCountShort: n => `Remote ${n}`,
    autoSyncOn: minutes => `Auto ${minutes}m`,
    autoSyncScheduled: countdown => (countdown ? `Push ${countdown}` : 'Scheduled'),
    autoSyncOff: 'Manual',
    unconfiguredHint: 'Cloud sync off',
    toastNoChanges: 'Already up to date.',
    toastUploaded: count => `Synced ${count} bookmarks to Gist.`,
    toastDownloaded: count => `Updated ${count} bookmarks from Gist.`,
    toastMerged: (total, added, removed) =>
      removed > 0
        ? `Merged ${total} bookmarks (+${added}, -${removed}).`
        : `Merged ${total} bookmarks (+${added} from remote).`,
    toastRefreshed: 'Remote Gist is up to date.',
    toastUndone: count => `Undid change — restored ${count} bookmarks.`,
    toastBackupExported: (count, ext) => `Exported ${count} bookmarks (${ext}).`,
    toastUrlCopied: 'URL copied to clipboard.'
  },
  zh: {
    statusUnconfigured: '未配置',
    statusSyncing: '同步中...',
    statusAuthError: 'Token 异常',
    statusGistNotFound: '找不到 Gist',
    statusError: '同步失败',
    statusConflict: '双端冲突',
    statusRemoteAhead: '远端有更新',
    statusShrinkage: '保护暂停',
    statusDirty: '待同步',
    statusSynced: time => `已同步 · ${time}`,
    statusReady: '就绪',
    refreshTitle: '立即检查远端状态',
    settingsTitle: '打开设置',
    searchPlaceholder: '搜索书签标题、域名或文件夹...',
    clearSearch: '清空搜索',
    tabRecent: '最近添加',
    recentHeading: (shown, total) =>
      shown < total ? `显示最近 ${shown} / 共 ${total} 条` : `共 ${total} 条书签`,
    folderHeading: (folder, shown, total) =>
      shown < total ? `${folder} · 显示前 ${shown} / 共 ${total} 条` : `${folder} · ${total} 条`,
    searchMatched: (shown, total) => (shown < total ? `显示前 ${shown} / 共 ${total} 条` : `找到 ${total} 条`),
    loadMore: remaining => `展开更多（剩余 ${remaining} 条）`,
    searchEmpty: '未找到匹配的书签',
    emptyLibrary: '当前浏览器还没有书签',
    shortcutHint: '↑↓ · ↵ 打开',
    copyUrl: '复制链接',
    copiedUrl: '已复制',
    openInNewTab: '后台新标签打开',
    setupSyncCta: '连接 GitHub Gist 开始同步',
    fixInSettings: '更新 Token',
    fixGistInSettings: '检查设置',
    retry: '重试',
    retryScheduled: countdown => `${countdown}自动重试`,
    unknownTime: '未知时间',
    remoteAheadTitle: '检测到远端书签已有更新',
    remoteAheadBody: (remote, updated) => `远端共 ${remote} 条书签（更新于 ${updated}）。`,
    pullLatest: '拉取最新',
    conflictTitle: '本地与远端书签均有变更',
    conflictSummary: (local, remote, updated) => `本地 ${local} · 远端 ${remote} · ${updated}`,
    diffShow: '查看变更差异',
    diffHide: '收起差异',
    diffLocalAdded: n => `本地 +${n}`,
    diffLocalRemoved: n => `本地 -${n}`,
    diffRemoteAdded: n => `远端 +${n}`,
    diffRemoteRemoved: n => `远端 -${n}`,
    diffModified: n => `变更 ${n}`,
    mergeRecommended: '智能三路合并（推荐）',
    overwriteLocal: '以远端为准',
    overwriteRemote: '以本地为准',
    shrinkageTitle: '已暂停自动推送（防误覆盖保护）',
    shrinkageBody: (prev, current) =>
      `本地书签从 ${prev} 骤降至 ${current} 条，请确认后再覆盖远端 Gist。`,
    forceUploadAnyway: '仍要上传覆盖',
    restoreFromRemote: '从远端恢复',
    downloadConfirmTitle: '确认从远端拉取并替换本地？',
    downloadConfirmBody: (remote, local) =>
      `将用远端 ${remote} 条书签同步替换本地 ${local} 条（自动保存一键撤销快照）。`,
    confirmDownload: '确认拉取',
    cancel: '取消',
    syncNow: '立即同步',
    syncPushChanges: '推送本地改动',
    syncPullRemote: '拉取远端更新',
    syncResolve: '合并并同步',
    syncingLabel: '同步中...',
    moreActions: '更多同步与备份操作',
    menuForceUpload: '推送本地到远端',
    menuDownload: '从远端拉取到本地',
    menuExportJson: '导出 JSON 备份',
    menuExportHtml: '导出标准 HTML 书签',
    menuOpenGist: '在 GitHub 查看 Gist',
    undoLabel: '撤销',
    localCountShort: n => `本地 ${n}`,
    localCountOnly: n => `本地共 ${n} 条书签`,
    remoteCountShort: n => `远端 ${n}`,
    autoSyncOn: minutes => `自动 ${minutes}m`,
    autoSyncScheduled: countdown => (countdown ? `${countdown}推送` : '已排程'),
    autoSyncOff: '手动同步',
    unconfiguredHint: '未连接云端',
    toastNoChanges: '本地与远端已完全一致。',
    toastUploaded: count => `已推送 ${count} 个书签到远端 Gist。`,
    toastDownloaded: count => `已从远端同步 ${count} 个书签。`,
    toastMerged: (total, added, removed) =>
      removed > 0
        ? `三路合并完成，共 ${total} 条（+${added} / -${removed}）。`
        : `合并完成，共 ${total} 条（新增远端 ${added} 条）。`,
    toastRefreshed: '远端已是最新状态。',
    toastUndone: count => `已撤销，恢复之前 ${count} 个本地书签。`,
    toastBackupExported: (count, ext) => `已导出 ${count} 个书签（${ext}）。`,
    toastUrlCopied: '已复制书签链接。'
  }
};
