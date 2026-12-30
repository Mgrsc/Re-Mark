import type { Locale, SyncActionType } from '../../types';
import { MAX_SYNC_DELAY_MINUTES, MIN_SYNC_DELAY_MINUTES } from '../../utils/storage';

export interface OptionsCopy {
  pageTitle: string;
  pageSubtitle: string;
  badgeConnected: string;
  badgeSyncing: string;
  badgeAuthError: string;
  badgeGistNotFound: string;
  badgeError: string;
  badgeConflict: string;
  badgeShrinkage: string;
  badgeRemoteAhead: string;
  badgeUnconfigured: string;
  sidebarLocalCount: (count: number) => string;
  sidebarRemoteCount: (count: number) => string;
  sidebarLastSync: (time: string) => string;
  sidebarSyncNow: string;
  sidebarSyncing: string;
  sidebarResolveConflict: string;
  sidebarPullRemote: string;
  navSync: string;
  navPreferences: string;
  navData: string;
  navActivity: string;
  alertAuthTitle: string;
  alertGistNotFoundTitle: string;
  alertErrorTitle: string;
  alertRetryScheduled: (countdown: string) => string;
  alertConflictTitle: string;
  alertConflictBody: (local: number, remote: number, updated: string) => string;
  alertShrinkageTitle: string;
  alertShrinkageBody: (prev: number, current: number) => string;
  alertRemoteAheadTitle: string;
  alertRemoteAheadBody: (remote: number, updated: string) => string;
  alertLastAt: (time: string) => string;
  unknownTime: string;
  actionRetry: string;
  actionMerge: string;
  actionUseRemote: string;
  actionUseLocal: string;
  actionPullLatest: string;
  actionRestoreRemote: string;
  actionUploadAnyway: string;
  githubSection: string;
  githubSectionDesc: string;
  githubToken: string;
  githubTokenPlaceholder: string;
  createTokenLink: string;
  createTokenSuffix: string;
  showToken: string;
  hideToken: string;
  gistId: string;
  gistIdPlaceholder: string;
  gistIdHint: string;
  copyGistId: string;
  openGistExternal: string;
  discoverGists: string;
  discoveringGists: string;
  discoveredEmpty: string;
  discoveredTitle: (count: number) => string;
  discoveredPrivate: string;
  discoveredPublic: string;
  useThisGist: string;
  selectedGistTag: string;
  testConnection: string;
  testingConnection: string;
  saveAndSyncNow: string;
  testOkWithGist: (user: string, count: number, ms: number) => string;
  testOkNoGist: (user: string, ms: number) => string;
  testFineGrainedHint: string;
  syncPolicySection: string;
  syncPolicySectionDesc: string;
  enableAutoSync: string;
  enableAutoSyncDesc: string;
  syncDelay: string;
  syncDelayCustom: string;
  syncDelayUnit: string;
  syncDelayHint: string;
  enableAutoPull: string;
  enableAutoPullDesc: string;
  remoteCheckInterval: string;
  remoteCheckHint: string;
  intervalOff: string;
  intervalMinutes: (m: number) => string;
  appearanceSection: string;
  appearanceSectionDesc: string;
  themeLabel: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  languageLabel: string;
  languageAuto: string;
  languageEn: string;
  languageZh: string;
  shortcutsSection: string;
  shortcutsSectionDesc: string;
  shortcutPopupLabel: string;
  shortcutPopupDesc: string;
  shortcutNotSet: string;
  customizeShortcutBtn: string;
  shortcutOmniboxLabel: string;
  shortcutOmniboxDesc: string;
  dataSection: string;
  dataSectionDesc: string;
  undoTitle: string;
  undoDesc: (count: number, time: string) => string;
  undoBtn: string;
  exportTitle: string;
  exportDesc: string;
  exportJsonBtn: string;
  exportHtmlBtn: string;
  restoreTitle: string;
  restoreDesc: string;
  restoreBtn: string;
  restoreConfirmTitle: (filename: string, count: number) => string;
  restoreConfirmBody: string;
  confirmRestore: string;
  dangerTitle: string;
  dangerDesc: string;
  clearBtn: string;
  clearConfirmTitle: (count: number) => string;
  clearConfirmBody: string;
  confirmClear: string;
  cancel: string;
  activitySection: string;
  activitySectionDesc: string;
  clearLogsBtn: string;
  activityEmpty: string;
  actionNames: Record<SyncActionType, string>;
  sourceNames: Record<'manual' | 'auto' | 'startup' | 'popup', string>;
  privacySection: string;
  privacyItems: string[];
  unsavedChanges: string;
  discard: string;
  save: string;
  saving: string;
  savedToast: string;
  savedAndSyncedToast: string;
  syncedNowToast: string;
  alreadyUpToDateToast: string;
  mergedToast: (total: number, added: number, removed: number) => string;
  downloadedToast: (count: number) => string;
  uploadedToast: (count: number) => string;
  themeSavedToast: string;
  languageSavedToast: string;
  copiedGistToast: string;
  exportedToast: (count: number, fmt: string) => string;
  restoredToast: (count: number) => string;
  undoneToast: (count: number) => string;
  clearedToast: string;
  invalidBackupToast: (reason: string) => string;
}

export const OPTIONS_COPY: Record<Locale, OptionsCopy> = {
  en: {
    pageTitle: 'Re:Mark Settings',
    pageSubtitle: 'Native bookmark sync powered by your private GitHub Gist.',
    badgeConnected: 'Connected',
    badgeSyncing: 'Syncing...',
    badgeAuthError: 'Token Action Required',
    badgeGistNotFound: 'Gist Not Found',
    badgeError: 'Sync Failed',
    badgeConflict: 'Conflict',
    badgeShrinkage: 'Sync Paused',
    badgeRemoteAhead: 'Remote Updated',
    badgeUnconfigured: 'Not Configured',
    sidebarLocalCount: count => `Local ${count}`,
    sidebarRemoteCount: count => `Remote ${count}`,
    sidebarLastSync: time => `Synced · ${time}`,
    sidebarSyncNow: 'Sync Now',
    sidebarSyncing: 'Syncing...',
    sidebarResolveConflict: 'Merge & Sync',
    sidebarPullRemote: 'Pull Remote',
    navSync: 'Sync & GitHub',
    navPreferences: 'Appearance & Keys',
    navData: 'Backup & Data',
    navActivity: 'Activity & Privacy',
    alertAuthTitle: 'GitHub Token needs attention',
    alertGistNotFoundTitle: 'Configured Gist was not found',
    alertErrorTitle: 'Latest sync encountered an error',
    alertRetryScheduled: countdown => `Auto-retry ${countdown}`,
    alertConflictTitle: 'Local and remote bookmarks both changed',
    alertConflictBody: (local, remote, updated) =>
      `Local has ${local} bookmarks and remote Gist has ${remote} bookmarks (updated ${updated}).`,
    alertShrinkageTitle: 'Auto-sync paused by shrinkage safety guard',
    alertShrinkageBody: (prev, current) =>
      `Local bookmarks dropped from ${prev} to ${current}. Confirm whether to restore from remote or overwrite Gist.`,
    alertRemoteAheadTitle: 'Newer bookmarks are available on GitHub Gist',
    alertRemoteAheadBody: (remote, updated) =>
      `Remote Gist has ${remote} bookmarks (updated ${updated}).`,
    alertLastAt: time => `Occurred ${time}`,
    unknownTime: 'unknown time',
    actionRetry: 'Retry Sync',
    actionMerge: 'Smart 3-Way Merge',
    actionUseRemote: 'Use Remote',
    actionUseLocal: 'Use Local',
    actionPullLatest: 'Pull Latest',
    actionRestoreRemote: 'Restore Remote',
    actionUploadAnyway: 'Upload Anyway',
    githubSection: 'GitHub Gist Connection',
    githubSectionDesc: 'Bookmarks stay inside a private Gist owned by your GitHub account.',
    githubToken: 'Personal Access Token',
    githubTokenPlaceholder: 'ghp_... or github_pat_...',
    createTokenLink: 'Generate a token',
    createTokenSuffix: 'with the gist scope (or Fine-grained token with Gists Read & Write).',
    showToken: 'Show token',
    hideToken: 'Hide token',
    gistId: 'Gist ID (optional)',
    gistIdPlaceholder: 'Leave empty to auto-create on first sync',
    gistIdHint: 'Leave blank for first-time setup, or click "Find Existing Gists" to bind a Gist from another browser.',
    copyGistId: 'Copy Gist ID',
    openGistExternal: 'Open Gist on GitHub',
    discoverGists: 'Find Existing Gists',
    discoveringGists: 'Searching...',
    discoveredEmpty: 'No Gists containing bookmarks.json were found in this account.',
    discoveredTitle: count => `Found ${count} Re:Mark Gist${count > 1 ? 's' : ''}`,
    discoveredPrivate: 'Secret',
    discoveredPublic: 'Public',
    useThisGist: 'Select',
    selectedGistTag: 'Selected',
    testConnection: 'Test Connection',
    testingConnection: 'Testing...',
    saveAndSyncNow: 'Save & Sync Now',
    testOkWithGist: (user, count, ms) => `Connected as @${user} · Gist readable (${count} bookmarks) · ${ms}ms`,
    testOkNoGist: (user, ms) => `Connected as @${user} · A private Gist will be created on first sync · ${ms}ms`,
    testFineGrainedHint: 'Fine-grained token detected — verify Gists Read & Write permission is enabled.',
    syncPolicySection: 'Auto-Sync & Auto-Refresh',
    syncPolicySectionDesc: 'Uses GitHub ETag conditional checks (304 responses cost zero API quota).',
    enableAutoSync: 'Auto-upload local bookmark edits',
    enableAutoSyncDesc: 'Debounces edits and pauses automatically on token errors, conflicts, or sudden bookmark loss.',
    syncDelay: 'Upload delay after editing',
    syncDelayCustom: 'Custom (min)',
    syncDelayUnit: 'min',
    syncDelayHint: `Range: ${MIN_SYNC_DELAY_MINUTES}–${MAX_SYNC_DELAY_MINUTES} minutes after the last local edit.`,
    enableAutoPull: 'Auto-pull remote updates when local is clean',
    enableAutoPullDesc: 'Silently applies newer remote changes incrementally (with a one-click Undo snapshot). Turn off to get badge alerts instead.',
    remoteCheckInterval: 'Background remote check interval',
    remoteCheckHint: 'Checks remote Gist periodically and when opening Popup (60s TTL). Uses 304 Not Modified when unchanged.',
    intervalOff: 'Off',
    intervalMinutes: m => `${m}m`,
    appearanceSection: 'Appearance & Language',
    appearanceSectionDesc: 'Changes apply immediately across Popup and Settings.',
    themeLabel: 'Color Theme',
    themeSystem: 'System',
    themeLight: 'Light',
    themeDark: 'Dark',
    languageLabel: 'Interface Language',
    languageAuto: 'Auto (Browser)',
    languageEn: 'English',
    languageZh: '简体中文',
    shortcutsSection: 'Quick Access & Omnibox',
    shortcutsSectionDesc: 'Jump to any bookmark in milliseconds from anywhere in your browser.',
    shortcutPopupLabel: 'Open Re:Mark Popup',
    shortcutPopupDesc: 'Customizable in your browser extension shortcuts settings.',
    shortcutNotSet: 'Not assigned',
    customizeShortcutBtn: 'Customize',
    shortcutOmniboxLabel: 'Address Bar Quick Search',
    shortcutOmniboxDesc: 'Type rm followed by Space or Tab in the address bar to search bookmarks directly.',
    dataSection: 'Backups, Restore & Safety',
    dataSectionDesc: 'Portable JSON and standard browser HTML exports, plus automatic pre-sync rollback.',
    undoTitle: 'Undo Last Local Change',
    undoDesc: (count, time) => `Saved ${count} bookmarks before last update (${time}).`,
    undoBtn: 'Restore Previous State',
    exportTitle: 'Export Local Bookmarks',
    exportDesc: 'Save a full snapshot in Re:Mark JSON or universal browser HTML format.',
    exportJsonBtn: 'Export JSON',
    exportHtmlBtn: 'Export HTML',
    restoreTitle: 'Import / Restore Backup',
    restoreDesc: 'Supports Re:Mark .json snapshots and standard Netscape .html bookmark files.',
    restoreBtn: 'Choose File (.json / .html)',
    restoreConfirmTitle: (filename, count) => `Validated "${filename}" (${count} bookmarks)`,
    restoreConfirmBody: 'Restoring updates local bookmarks incrementally and saves an Undo snapshot. Remote Gist stays untouched until you sync.',
    confirmRestore: 'Restore Local Bookmarks',
    dangerTitle: 'Clear Local Bookmarks',
    dangerDesc: 'Clears bookmarks in this browser only. Saves an Undo snapshot and never auto-overwrites your Gist.',
    clearBtn: 'Clear Local Bookmarks',
    clearConfirmTitle: count => `Remove all ${count} local bookmarks?`,
    clearConfirmBody: 'Remote Gist is untouched, and shrinkage protection prevents accidental empty uploads.',
    confirmClear: 'Confirm Clear',
    cancel: 'Cancel',
    activitySection: 'Sync Activity Log',
    activitySectionDesc: 'Recent 25 sync operations recorded locally for transparency and troubleshooting.',
    clearLogsBtn: 'Clear Log',
    activityEmpty: 'No sync activity recorded yet.',
    actionNames: {
      sync: 'Smart Sync',
      upload: 'Upload',
      download: 'Pull',
      merge: '3-Way Merge',
      refresh: 'Check Remote',
      'auto-upload': 'Auto Upload',
      'auto-pull': 'Auto Pull',
      clear: 'Clear Local',
      restore: 'Restore',
      undo: 'Undo'
    },
    sourceNames: {
      manual: 'Manual',
      auto: 'Background',
      startup: 'Startup',
      popup: 'Popup'
    },
    privacySection: 'Privacy & Minimal Permissions',
    privacyItems: [
      'Your GitHub Token stays in browser local storage (storage.local) and is only sent to api.github.com.',
      'Zero analytics, zero third-party backends, and zero broad website host permissions (no https://*/*).',
      'Chrome uses the offline built-in favicon cache API; Firefox renders local domain badges with zero network requests.'
    ],
    unsavedChanges: 'Unsaved changes',
    discard: 'Discard',
    save: 'Save Changes',
    saving: 'Saving...',
    savedToast: 'Settings saved.',
    savedAndSyncedToast: 'Settings saved and synced.',
    syncedNowToast: 'Bookmarks synced.',
    alreadyUpToDateToast: 'Already up to date.',
    mergedToast: (total, added, removed) =>
      removed > 0
        ? `Merged ${total} bookmarks (+${added}, -${removed}).`
        : `Merged ${total} bookmarks (+${added} from remote).`,
    downloadedToast: count => `Updated ${count} local bookmarks from Gist.`,
    uploadedToast: count => `Synced ${count} bookmarks to Gist.`,
    themeSavedToast: 'Theme updated.',
    languageSavedToast: 'Language updated.',
    copiedGistToast: 'Gist ID copied.',
    exportedToast: (count, fmt) => `Exported ${count} bookmarks (${fmt}).`,
    restoredToast: count => `Restored ${count} bookmarks.`,
    undoneToast: count => `Restored previous ${count} bookmarks.`,
    clearedToast: 'Local bookmarks cleared (Undo snapshot saved).',
    invalidBackupToast: reason => `Invalid backup file: ${reason}`
  },
  zh: {
    pageTitle: 'Re:Mark 设置',
    pageSubtitle: '纯粹的浏览器原生书签同步工具，数据完全保存在你的私有 GitHub Gist。',
    badgeConnected: '已配置',
    badgeSyncing: '同步中...',
    badgeAuthError: 'Token 异常',
    badgeGistNotFound: '找不到 Gist',
    badgeError: '同步失败',
    badgeConflict: '双端冲突',
    badgeShrinkage: '保护暂停',
    badgeRemoteAhead: '远端有更新',
    badgeUnconfigured: '未配置',
    sidebarLocalCount: count => `本地 ${count}`,
    sidebarRemoteCount: count => `远端 ${count}`,
    sidebarLastSync: time => `上次同步 · ${time}`,
    sidebarSyncNow: '立即同步',
    sidebarSyncing: '同步中...',
    sidebarResolveConflict: '合并并同步',
    sidebarPullRemote: '拉取远端更新',
    navSync: '同步与 GitHub',
    navPreferences: '外观与快捷方式',
    navData: '备份与数据安全',
    navActivity: '同步日志与隐私',
    alertAuthTitle: 'GitHub Token 需要处理',
    alertGistNotFoundTitle: '找不到已配置的 Gist',
    alertErrorTitle: '最近一次同步失败',
    alertRetryScheduled: countdown => `${countdown}自动重试`,
    alertConflictTitle: '检测到本地与远端书签均有变更',
    alertConflictBody: (local, remote, updated) =>
      `本地共 ${local} 条书签，远端 Gist 共 ${remote} 条（更新于 ${updated}），请选择合并方式。`,
    alertShrinkageTitle: '已触发防误覆盖保护（自动同步暂停）',
    alertShrinkageBody: (prev, current) =>
      `本地书签数量从 ${prev} 骤降至 ${current} 条，请确认是从远端恢复还是强制上传覆盖。`,
    alertRemoteAheadTitle: '检测到远端 GitHub Gist 有更新',
    alertRemoteAheadBody: (remote, updated) => `远端共 ${remote} 条书签（更新于 ${updated}）。`,
    alertLastAt: time => `发生于 ${time}`,
    unknownTime: '未知时间',
    actionRetry: '重试同步',
    actionMerge: '智能三路合并（推荐）',
    actionUseRemote: '以远端为准',
    actionUseLocal: '以本地为准',
    actionPullLatest: '拉取最新',
    actionRestoreRemote: '从远端恢复',
    actionUploadAnyway: '仍要上传覆盖',
    githubSection: 'GitHub Gist 连接配置',
    githubSectionDesc: '书签仅存储在你自己账号下的私有 Gist 中。',
    githubToken: 'GitHub Token',
    githubTokenPlaceholder: 'ghp_... 或 github_pat_...',
    createTokenLink: '前往生成 Token',
    createTokenSuffix: '（Classic 勾选 gist 权限，或 Fine-grained 授予 Gists 读写权限）。',
    showToken: '显示 Token',
    hideToken: '隐藏 Token',
    gistId: 'Gist ID（可选）',
    gistIdPlaceholder: '留空将在首次同步时自动创建',
    gistIdHint: '首次使用可直接留空；跨浏览器换机可点击「查找已有 Gist」一键绑定，无需手抄。',
    copyGistId: '复制 Gist ID',
    openGistExternal: '在 GitHub 打开 Gist',
    discoverGists: '查找已有 Gist',
    discoveringGists: '查找中...',
    discoveredEmpty: '该账号下未找到包含 bookmarks.json 的 Gist。',
    discoveredTitle: count => `找到 ${count} 个 Re:Mark 书签 Gist`,
    discoveredPrivate: '私有',
    discoveredPublic: '公开',
    useThisGist: '选用',
    selectedGistTag: '已选中',
    testConnection: '测试连接',
    testingConnection: '测试中...',
    saveAndSyncNow: '保存并立即同步',
    testOkWithGist: (user, count, ms) => `连接正常 · @${user} · 已读取目标 Gist（${count} 条书签）· ${ms}ms`,
    testOkNoGist: (user, ms) => `连接正常 · @${user} · 首次同步将自动创建私有 Gist · ${ms}ms`,
    testFineGrainedHint: '检测到 Fine-grained Token，请确认已在 GitHub 勾选 Gists 读写权限。',
    syncPolicySection: '自动同步与自动刷新策略',
    syncPolicySectionDesc: '基于 GitHub ETag 条件校验，远端无变更时返回 304，不消耗 API 速率配额。',
    enableAutoSync: '本地书签改动后自动上传',
    enableAutoSyncDesc: '防抖延迟推送；遇到 Token 失效、双端冲突或书签骤减保护时自动暂停并提醒。',
    syncDelay: '编辑后延迟上传时间',
    syncDelayCustom: '自定义（分钟）',
    syncDelayUnit: '分钟',
    syncDelayHint: `最后一次编辑书签后等待 ${MIN_SYNC_DELAY_MINUTES}–${MAX_SYNC_DELAY_MINUTES} 分钟自动推送。`,
    enableAutoPull: '检测到远端更新时自动静默拉取',
    enableAutoPullDesc: '当本地无未推送改动且远端较新时，自动增量更新本地（并保存一键撤销快照）；关闭则仅亮徽标提醒。',
    remoteCheckInterval: '后台定时检查远端频率',
    remoteCheckHint: '后台定时检查 + 启动检查 + 打开弹窗静默校验（60 秒 TTL 缓存），无变更零流量。',
    intervalOff: '关闭',
    intervalMinutes: m => `${m} 分钟`,
    appearanceSection: '外观与语言',
    appearanceSectionDesc: '切换后立即同步生效到弹窗与设置页。',
    themeLabel: '颜色主题',
    themeSystem: '跟随系统',
    themeLight: '浅色',
    themeDark: '深色',
    languageLabel: '界面语言',
    languageAuto: '跟随浏览器',
    languageEn: 'English',
    languageZh: '简体中文',
    shortcutsSection: '快捷唤起与地址栏搜索',
    shortcutsSectionDesc: '在任意网页毫秒级直达你的书签，无需手动点击工具栏图标。',
    shortcutPopupLabel: '全局快捷键打开 Re:Mark',
    shortcutPopupDesc: '可在浏览器「扩展程序快捷键」页面中自由修改绑定按键。',
    shortcutNotSet: '未设置',
    customizeShortcutBtn: '修改快捷键',
    shortcutOmniboxLabel: '地址栏 Omnibox 搜索',
    shortcutOmniboxDesc: '在浏览器地址栏输入 rm 后按空格或 Tab，即可直接搜索并回车打开本地书签。',
    dataSection: '备份、恢复与防误删保护',
    dataSectionDesc: '支持 Re:Mark JSON 与通用浏览器 HTML 格式导入导出，破坏性操作前自动保存回滚快照。',
    undoTitle: '撤销上一次本地覆盖',
    undoDesc: (count, time) => `已自动备份操作前的 ${count} 个书签（${time}）。`,
    undoBtn: '一键撤销恢复',
    exportTitle: '导出本地书签',
    exportDesc: '支持导出 Re:Mark JSON 快照或 Chrome / Firefox / Safari 通用 HTML 书签文件。',
    exportJsonBtn: '导出 JSON',
    exportHtmlBtn: '导出 HTML',
    restoreTitle: '从备份文件导入 / 恢复',
    restoreDesc: '自动识别 Re:Mark .json 与标准浏览器导出的 .html 书签文件，增量写入本地。',
    restoreBtn: '选择文件（.json / .html）',
    restoreConfirmTitle: (filename, count) => `已校验「${filename}」（共 ${count} 条书签）`,
    restoreConfirmBody: '恢复将以增量方式更新本地书签，并提前保留一键撤销快照；远端 Gist 不会自动修改。',
    confirmRestore: '确认恢复到本地',
    dangerTitle: '清空本地书签',
    dangerDesc: '仅清空当前浏览器内的本地书签；自动保留撤销快照，且受防误覆盖保护不会推送空树到远端。',
    clearBtn: '清空本地书签',
    clearConfirmTitle: count => `确认清空当前浏览器的全部 ${count} 个本地书签？`,
    clearConfirmBody: '远端 Gist 不受影响，且防缩水保护机制会拦截后续误覆盖远端。',
    confirmClear: '确认清空',
    cancel: '取消',
    activitySection: '最近同步活动日志',
    activitySectionDesc: '本机滚动记录最近 25 次同步事件，便于追踪自动拉取、推送耗时与错误原因。',
    clearLogsBtn: '清空日志',
    activityEmpty: '暂无同步记录。',
    actionNames: {
      sync: '智能同步',
      upload: '手动上传',
      download: '手动拉取',
      merge: '三路合并',
      refresh: '远端校验',
      'auto-upload': '自动上传',
      'auto-pull': '自动拉取',
      clear: '清空本地',
      restore: '备份恢复',
      undo: '撤销恢复'
    },
    sourceNames: {
      manual: '手动',
      auto: '后台定时',
      startup: '启动',
      popup: '弹窗'
    },
    privacySection: '隐私与最小权限说明',
    privacyItems: [
      'GitHub Token 仅保存在本机 storage.local，除 GitHub 官方 API（api.github.com）外不会发送至任何服务器。',
      '零统计埋点、零第三方后端、零 AI 调用，且不申请任意网页读取权限（无 https://*/*）。',
      'Chrome 使用浏览器离线内置 favicon 缓存；Firefox 使用纯本地域名色块徽章，绝不向第三方暴露访问记录。'
    ],
    unsavedChanges: '当前有未保存的配置更改',
    discard: '放弃修改',
    save: '保存设置',
    saving: '保存中...',
    savedToast: '设置已保存。',
    savedAndSyncedToast: '设置已保存并完成同步。',
    syncedNowToast: '书签同步完成。',
    alreadyUpToDateToast: '本地与远端已一致。',
    mergedToast: (total, added, removed) =>
      removed > 0
        ? `三路合并完成，共 ${total} 条（+${added} / -${removed}）。`
        : `合并完成，共 ${total} 条（新增远端 ${added} 条）。`,
    downloadedToast: count => `已从远端拉取并更新 ${count} 条书签。`,
    uploadedToast: count => `已推送 ${count} 条书签到远端 Gist。`,
    themeSavedToast: '主题已切换。',
    languageSavedToast: '语言已切换。',
    copiedGistToast: '已复制 Gist ID。',
    exportedToast: (count, fmt) => `已导出 ${count} 个书签（${fmt}）。`,
    restoredToast: count => `已恢复 ${count} 个书签。`,
    undoneToast: count => `已撤销并恢复之前的 ${count} 个书签。`,
    clearedToast: '本地书签已清空（已保留撤销快照）。',
    invalidBackupToast: reason => `备份文件无效：${reason}`
  }
};
