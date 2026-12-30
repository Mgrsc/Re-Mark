import { Activity, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { browser } from 'wxt/browser';
import type { Browser } from 'wxt/browser';
import { Icons } from '../../components/Icons';
import type {
  BackgroundRequest,
  DiscoveredGist,
  GitHubConnectionResult,
  LanguagePreference,
  Settings,
  SyncLogEntry,
  SyncStatusRecord,
  ThemeName,
  UndoSnapshotMeta
} from '../../types';
import {
  buildBackupPayload,
  MAX_BACKUP_IMPORT_BYTES,
  parseAnyBackupFile,
  triggerHtmlFileDownload,
  triggerJsonFileDownload
} from '../../utils/backup';
import {
  countBookmarks,
  countBookmarkTree,
  flattenBookmarkTree,
  getBookmarkTree
} from '../../utils/bookmarks';
import {
  discoverRemarkGists,
  getGistHtmlUrl,
  GistError,
  isAuthFailureCode,
  testGitHubConnection
} from '../../utils/gist';
import { formatCountdown, formatRelativeTime, getSyncErrorMessage, resolveLocale } from '../../utils/i18n';
import { sendBackgroundMessage } from '../../utils/messaging';
import {
  clearSyncLogs,
  DEFAULT_SETTINGS,
  getOptionsBootstrapState,
  MAX_SYNC_DELAY_MINUTES,
  MIN_SYNC_DELAY_MINUTES,
  normalizeLanguage,
  normalizeRemoteCheckInterval,
  normalizeSyncDelay,
  saveSettings,
  SYNC_LOGS_KEY,
  SYNC_STATUS_KEY,
  UNDO_SNAPSHOT_META_KEY
} from '../../utils/storage';
import { applyThemeToDocument, normalizeTheme, THEME_OPTIONS } from '../../utils/themes';
import { SyncActivitySection } from './components/SyncActivitySection';
import { OPTIONS_COPY } from './copy';
import '../../styles/tokens.css';
import './style.css';

type NavTab = 'sync' | 'preferences' | 'data' | 'activity';

interface PendingRestoreState {
  filename: string;
  content: string;
  bookmarkCount: number;
}

interface ToastState {
  tone: 'success' | 'error' | 'info';
  message: string;
}

const GITHUB_TOKEN_CREATE_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Re:Mark';
const CHROME_SHORTCUTS_URL = 'chrome://extensions/shortcuts';
const DELAY_PRESETS = [1, 3, 5, 15, 30] as const;
const REMOTE_CHECK_PRESETS = [0, 15, 30, 60] as const;
const LANGUAGE_OPTIONS: LanguagePreference[] = ['auto', 'en', 'zh'];
const VALID_TABS: readonly NavTab[] = ['sync', 'preferences', 'data', 'activity'];
const TIME_TICK_INTERVAL_MS = 30_000;

function readInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'sync';
  const hash = window.location.hash.replace(/^#/, '') as NavTab;
  return VALID_TABS.includes(hash) ? hash : 'sync';
}

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>(readInitialTab);
  const [savedSettings, setSavedSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [draft, setDraft] = useState<Settings>(DEFAULT_SETTINGS);
  const [syncDelayText, setSyncDelayText] = useState(String(DEFAULT_SETTINGS.syncDelay));
  const [syncStatus, setSyncStatus] = useState<SyncStatusRecord>({ state: 'idle' });
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [undoMeta, setUndoMeta] = useState<UndoSnapshotMeta | null>(null);
  const [localCount, setLocalCount] = useState(0);
  const [remoteCount, setRemoteCount] = useState(0);
  const [popupShortcut, setPopupShortcut] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [testing, setTesting] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discoveredGists, setDiscoveredGists] = useState<DiscoveredGist[] | null>(null);
  const [testResult, setTestResult] = useState<GitHubConnectionResult | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreState | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmForceUpload, setConfirmForceUpload] = useState<'shrinkage' | 'conflict' | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const liveLocalCountLoadedRef = useRef(false);
  const testRequestIdRef = useRef(0);
  const discoverRequestIdRef = useRef(0);
  const fileReadSeqRef = useRef(0);

  const locale = useMemo(() => resolveLocale(draft.language), [draft.language]);
  const t = OPTIONS_COPY[locale];
  const canOpenChromiumShortcuts =
    typeof navigator !== 'undefined' && !/firefox/i.test(navigator.userAgent);

  const isDirty = useMemo(() => {
    const trimmedDelay = syncDelayText.trim();
    const effectiveDelay =
      trimmedDelay === '' ? savedSettings.syncDelay : normalizeSyncDelay(trimmedDelay);
    const normalizedInterval = normalizeRemoteCheckInterval(draft.remoteCheckInterval);
    return (
      draft.githubToken.trim() !== savedSettings.githubToken ||
      draft.gistId.trim() !== savedSettings.gistId ||
      draft.autoSync !== savedSettings.autoSync ||
      effectiveDelay !== savedSettings.syncDelay ||
      draft.autoPull !== savedSettings.autoPull ||
      normalizedInterval !== savedSettings.remoteCheckInterval
    );
  }, [draft, savedSettings, syncDelayText]);

  function cancelPendingChecks() {
    testRequestIdRef.current += 1;
    discoverRequestIdRef.current += 1;
    setTesting(false);
    setDiscovering(false);
  }

  function pushToast(tone: ToastState['tone'], message: string) {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ tone, message });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }

  async function refreshLocalCount() {
    try {
      const tree = await getBookmarkTree();
      liveLocalCountLoadedRef.current = true;
      setLocalCount(countBookmarkTree(tree));
    } catch {}
  }

  useEffect(() => {
    document.title = t.pageTitle;
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale, t.pageTitle]);

  useEffect(() => {
    let active = true;

    getOptionsBootstrapState()
      .then(bootstrap => {
        if (!active) return;
        setSavedSettings(bootstrap.settings);
        setDraft(bootstrap.settings);
        setSyncDelayText(String(bootstrap.settings.syncDelay));
        setSyncStatus(bootstrap.syncStatus);
        setSyncLogs(bootstrap.syncLogs);
        setUndoMeta(bootstrap.undoMeta);
        setLocalCount(prev => (liveLocalCountLoadedRef.current ? prev : bootstrap.localCount));
        setRemoteCount(bootstrap.remoteCount);
        applyThemeToDocument(bootstrap.settings.theme);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHydrated(true);
      });

    browser.commands
      ?.getAll?.()
      .then(commands => {
        if (!active) return;
        const popupCmd = commands.find(
          cmd => cmd.name === '_execute_action' || cmd.name === '_execute_browser_action'
        );
        setPopupShortcut(popupCmd?.shortcut ?? '');
      })
      .catch(() => {});

    refreshLocalCount();
    const interval = window.setInterval(() => {
      if (!document.hidden) setNowTick(Date.now());
    }, TIME_TICK_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(interval);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    applyThemeToDocument(draft.theme);
    if (draft.theme !== 'system') return undefined;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemThemeChange = () => applyThemeToDocument('system');
    media.addEventListener('change', onSystemThemeChange);
    return () => media.removeEventListener('change', onSystemThemeChange);
  }, [draft.theme]);

  useEffect(() => {
    if (syncStatus.state !== 'shrinkage' && syncStatus.state !== 'conflict') {
      setConfirmForceUpload(null);
    }
  }, [syncStatus.state]);

  useEffect(() => {
    const onStorageChange = (changes: Record<string, Browser.storage.StorageChange>, areaName: string) => {
      if (areaName !== 'local') return;
      if (changes[SYNC_STATUS_KEY]) {
        const nextStatus = changes[SYNC_STATUS_KEY].newValue as SyncStatusRecord | undefined;
        setSyncStatus(nextStatus ?? { state: 'idle' });
      }
      if (changes[SYNC_LOGS_KEY]) {
        const nextLogs = changes[SYNC_LOGS_KEY].newValue as SyncLogEntry[] | undefined;
        setSyncLogs(nextLogs ?? []);
      }
      if (changes[UNDO_SNAPSHOT_META_KEY]) {
        const nextUndo = changes[UNDO_SNAPSHOT_META_KEY].newValue as UndoSnapshotMeta | undefined;
        setUndoMeta(nextUndo ?? null);
      }
      const nextCount = changes.localCount?.newValue;
      if (typeof nextCount === 'number') {
        setLocalCount(nextCount);
      }
      if (changes.remoteCount) {
        const nextRemoteCount = changes.remoteCount.newValue;
        setRemoteCount(typeof nextRemoteCount === 'number' ? nextRemoteCount : 0);
      }
      const nextGistId = changes.gistId?.newValue;
      if (typeof nextGistId === 'string') {
        setSavedSettings(prev => ({ ...prev, gistId: nextGistId }));
        setDraft(prev => (prev.gistId ? prev : { ...prev, gistId: nextGistId }));
      }
      if (changes.theme?.newValue !== undefined) {
        const nextTheme = normalizeTheme(changes.theme.newValue);
        setSavedSettings(prev => ({ ...prev, theme: nextTheme }));
        setDraft(prev => ({ ...prev, theme: nextTheme }));
        applyThemeToDocument(nextTheme);
      }
      if (changes.language?.newValue !== undefined) {
        const nextLanguage = normalizeLanguage(changes.language.newValue);
        setSavedSettings(prev => ({ ...prev, language: nextLanguage }));
        setDraft(prev => ({ ...prev, language: nextLanguage }));
      }
    };

    browser.storage.onChanged.addListener(onStorageChange);
    return () => browser.storage.onChanged.removeListener(onStorageChange);
  }, []);

  const handleWindowKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (isDirty && !saving) {
        handleSave(false);
      }
    }
  });

  const handleBeforeUnload = useEffectEvent((event: BeforeUnloadEvent) => {
    if (!isDirty) return;
    event.preventDefault();
    event.returnValue = '';
  });

  useEffect(() => {
    window.addEventListener('keydown', handleWindowKeyDown);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  async function handleSave(triggerSyncAfter = false) {
    if (saving || (triggerSyncAfter && isSyncBusy)) return;
    setSaving(true);
    try {
      const trimmedDelay = syncDelayText.trim();
      const normalizedDelay =
        trimmedDelay === '' ? savedSettings.syncDelay : normalizeSyncDelay(trimmedDelay);
      const nextPayload: Partial<Settings> = {
        githubToken: draft.githubToken.trim(),
        gistId: draft.gistId.trim(),
        autoSync: draft.autoSync,
        syncDelay: normalizedDelay,
        autoPull: draft.autoPull,
        remoteCheckInterval: normalizeRemoteCheckInterval(draft.remoteCheckInterval)
      };

      cancelPendingChecks();
      setTestResult(null);
      setDiscoveredGists(null);
      setShowToken(false);

      if (triggerSyncAfter && nextPayload.githubToken) {
        const res = await sendBackgroundMessage({
          action: 'saveSettingsAndSync',
          settings: nextPayload
        });
        const persisted = res?.data?.settings as Settings | undefined;
        if (persisted) {
          setSavedSettings(persisted);
          setDraft(prev => ({
            ...persisted,
            theme: prev.theme,
            language: prev.language
          }));
          setSyncDelayText(String(persisted.syncDelay));
        } else if (res?.success) {
          const fallbackSaved: Settings = { ...savedSettings, ...nextPayload };
          setSavedSettings(fallbackSaved);
          setDraft(prev => ({
            ...fallbackSaved,
            theme: prev.theme,
            language: prev.language
          }));
          setSyncDelayText(String(fallbackSaved.syncDelay));
        }

        if (res?.success) {
          await refreshLocalCount();
          pushToast('success', t.savedAndSyncedToast);
        } else {
          pushToast('error', res?.error || getSyncErrorMessage(res?.code, locale));
        }
      } else {
        const next = await saveSettings(nextPayload);
        setSavedSettings(next);
        setDraft(prev => ({
          ...next,
          theme: prev.theme,
          language: prev.language
        }));
        setSyncDelayText(String(next.syncDelay));
        pushToast('success', t.savedToast);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  function handleDiscard() {
    cancelPendingChecks();
    setShowToken(false);
    setDraft(prev => ({
      ...savedSettings,
      theme: prev.theme,
      language: prev.language
    }));
    setSyncDelayText(String(savedSettings.syncDelay));
    setTestResult(null);
    setDiscoveredGists(null);
  }

  async function handleThemeChange(nextTheme: ThemeName) {
    const previousTheme = savedSettings.theme;
    setDraft(prev => ({ ...prev, theme: nextTheme }));
    applyThemeToDocument(nextTheme);
    try {
      const updated = await saveSettings({ theme: nextTheme });
      setSavedSettings(prev => ({ ...prev, theme: updated.theme }));
      pushToast('info', t.themeSavedToast);
    } catch (err) {
      setDraft(prev => ({ ...prev, theme: previousTheme }));
      applyThemeToDocument(previousTheme);
      pushToast('error', err instanceof Error ? err.message : 'Save failed');
    }
  }

  async function handleLanguageChange(nextLanguage: LanguagePreference) {
    const previousLanguage = savedSettings.language;
    setDraft(prev => ({ ...prev, language: nextLanguage }));
    try {
      const updated = await saveSettings({ language: nextLanguage });
      setSavedSettings(prev => ({ ...prev, language: updated.language }));
      const nextLocale = resolveLocale(updated.language);
      pushToast('info', OPTIONS_COPY[nextLocale].languageSavedToast);
    } catch (err) {
      setDraft(prev => ({ ...prev, language: previousLanguage }));
      pushToast('error', err instanceof Error ? err.message : 'Save failed');
    }
  }

  async function handleTestConnection() {
    if (testing) return;
    const requestId = ++testRequestIdRef.current;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testGitHubConnection(draft.githubToken, draft.gistId);
      if (testRequestIdRef.current === requestId) {
        setTestResult(result);
      }
    } catch (err) {
      if (testRequestIdRef.current === requestId) {
        pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
      }
    } finally {
      if (testRequestIdRef.current === requestId) {
        setTesting(false);
      }
    }
  }

  async function handleDiscoverGists() {
    if (discovering || !draft.githubToken.trim()) return;
    const requestId = ++discoverRequestIdRef.current;
    setDiscovering(true);
    try {
      const list = await discoverRemarkGists(draft.githubToken);
      if (discoverRequestIdRef.current === requestId) {
        setDiscoveredGists(list);
      }
    } catch (err) {
      if (discoverRequestIdRef.current === requestId) {
        const code = err instanceof GistError ? err.code : 'UNKNOWN';
        const detail = err instanceof GistError ? err.detail : String(err);
        pushToast('error', getSyncErrorMessage(code, locale, { fallback: detail }));
      }
    } finally {
      if (discoverRequestIdRef.current === requestId) {
        setDiscovering(false);
      }
    }
  }

  async function handleCopyGistId() {
    const id = draft.gistId.trim();
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      pushToast('info', t.copiedGistToast);
    } catch {}
  }

  async function handleExport(format: 'json' | 'html') {
    try {
      const tree = await getBookmarkTree();
      const items = flattenBookmarkTree(tree);
      const count = countBookmarks(items);
      if (format === 'json') {
        triggerJsonFileDownload(buildBackupPayload(items));
      } else {
        triggerHtmlFileDownload(items);
      }
      pushToast('success', t.exportedToast(count, format.toUpperCase()));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Export failed');
    }
  }

  async function handleBackupFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (file.size > MAX_BACKUP_IMPORT_BYTES) {
      setPendingRestore(null);
      pushToast('error', t.invalidBackupToast('File exceeds maximum allowed size (16 MB)'));
      return;
    }

    const seq = ++fileReadSeqRef.current;
    try {
      const content = await file.text();
      if (seq !== fileReadSeqRef.current) return;
      const parsed = parseAnyBackupFile(content, file.name);
      setPendingRestore({
        filename: file.name,
        content,
        bookmarkCount: countBookmarks(parsed.items)
      });
    } catch (err) {
      if (seq !== fileReadSeqRef.current) return;
      setPendingRestore(null);
      pushToast('error', t.invalidBackupToast(err instanceof Error ? err.message : String(err)));
    }
  }

  async function handleConfirmRestore() {
    if (!pendingRestore || restoring) return;
    setRestoring(true);
    try {
      const response = await sendBackgroundMessage({
        action: 'restoreBackup',
        content: pendingRestore.content,
        filename: pendingRestore.filename
      });

      if (!response?.success) {
        pushToast('error', response?.error || 'Restore failed');
        return;
      }

      setPendingRestore(null);
      await refreshLocalCount();
      pushToast('success', t.restoredToast(Number(response.data?.count ?? 0)));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
    } finally {
      setRestoring(false);
    }
  }

  async function handleUndo() {
    if (undoing) return;
    setUndoing(true);
    try {
      const response = await sendBackgroundMessage({ action: 'undo' });
      if (!response?.success) {
        pushToast('error', response?.error || 'Undo failed');
        return;
      }
      await refreshLocalCount();
      pushToast('success', t.undoneToast(Number(response.data?.count ?? 0)));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
    } finally {
      setUndoing(false);
    }
  }

  async function handleConfirmClear() {
    if (clearing) return;
    setClearing(true);
    try {
      const response = await sendBackgroundMessage({ action: 'clear' });
      if (!response?.success) {
        pushToast('error', response?.error || 'Clear failed');
        return;
      }
      setShowClearConfirm(false);
      await refreshLocalCount();
      pushToast('success', t.clearedToast);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
    } finally {
      setClearing(false);
    }
  }

  function handleSelectTab(tab: NavTab) {
    if (tab !== 'data') {
      setShowClearConfirm(false);
    }
    setActiveTab(tab);
    try {
      window.history.replaceState(null, '', `#${tab}`);
    } catch {}
  }

  async function handleQuickSync() {
    if (syncingNow || !savedSettings.githubToken || syncStatus.state === 'syncing') return;
    setSyncingNow(true);
    try {
      const response = await sendBackgroundMessage({ action: 'sync' });
      if (!response) return;
      if (!response.success) {
        pushToast('error', response.error || getSyncErrorMessage(response.code, locale));
        return;
      }
      if (response.data?.mode === 'noop') {
        pushToast('info', t.alreadyUpToDateToast);
      } else {
        await refreshLocalCount();
        pushToast('success', t.syncedNowToast);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
    } finally {
      setSyncingNow(false);
    }
  }

  async function handleResolveSyncAction(
    request: Extract<BackgroundRequest, { action: 'merge' | 'download' | 'upload' }>
  ) {
    if (syncingNow || !savedSettings.githubToken || syncStatus.state === 'syncing') return;
    setSyncingNow(true);
    try {
      const response = await sendBackgroundMessage(request);
      if (!response) return;
      if (!response.success) {
        pushToast('error', response.error || getSyncErrorMessage(response.code, locale));
        return;
      }
      await refreshLocalCount();
      if (request.action === 'merge') {
        pushToast(
          'success',
          t.mergedToast(
            Number(response.data?.count ?? 0),
            Number(response.data?.addedFromRemote ?? 0),
            Number(response.data?.removedByRemote ?? 0)
          )
        );
      } else if (request.action === 'download') {
        pushToast('success', t.downloadedToast(Number(response.data?.count ?? 0)));
      } else {
        pushToast('success', t.uploadedToast(Number(response.data?.count ?? localCount)));
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
    } finally {
      setSyncingNow(false);
    }
  }

  const handleClearLogs = useCallback(async () => {
    try {
      await clearSyncLogs();
      setSyncLogs([]);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
    }
  }, [locale]);

  const version = browser.runtime.getManifest().version;
  const isAuthErr =
    syncStatus.state === 'error' &&
    (isAuthFailureCode(syncStatus.errorCode) || syncStatus.errorCode === 'MISSING_TOKEN');
  const isGistNotFound =
    syncStatus.state === 'error' &&
    (syncStatus.errorCode === 'NOT_FOUND' || syncStatus.errorCode === 'MISSING_GIST');
  const isSyncBusy = syncingNow || syncStatus.state === 'syncing';
  const retryCountdown = formatCountdown(syncStatus.retryScheduledAt, locale, nowTick);
  const headerStatus = isSyncBusy
    ? { tone: 'syncing', label: t.badgeSyncing }
    : isAuthErr
      ? { tone: 'danger', label: t.badgeAuthError }
      : isGistNotFound
        ? { tone: 'danger', label: t.badgeGistNotFound }
        : syncStatus.state === 'error'
          ? { tone: 'danger', label: t.badgeError }
          : syncStatus.state === 'shrinkage'
            ? { tone: 'danger', label: t.badgeShrinkage }
            : syncStatus.state === 'conflict'
              ? { tone: 'warning', label: t.badgeConflict }
              : syncStatus.state === 'remote_ahead'
                ? { tone: 'info', label: t.badgeRemoteAhead }
                : savedSettings.githubToken
                  ? { tone: 'success', label: t.badgeConnected }
                  : { tone: 'neutral', label: t.badgeUnconfigured };

  const sidebarSyncLabel = isSyncBusy
    ? t.sidebarSyncing
    : syncStatus.state === 'conflict'
      ? t.sidebarResolveConflict
      : syncStatus.state === 'remote_ahead'
        ? t.sidebarPullRemote
        : t.sidebarSyncNow;

  return (
    <div className="options-page">
      <div className="options-layout">
        <aside className="sidebar">
          <div className="sidebar-brand">
            <img src="/icon/48.png" alt="Re:Mark" className="sidebar-logo" />
            <div className="sidebar-brand-copy">
              <div className="sidebar-title-row">
                <h1>Re:Mark</h1>
                <span className="sidebar-version">v{version}</span>
              </div>
              {hydrated && (
                <span className={`sidebar-status ${headerStatus.tone}`}>
                  <span className="status-dot" />
                  <span>{headerStatus.label}</span>
                </span>
              )}
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Settings sections">
            <button
              type="button"
              aria-current={activeTab === 'sync' ? 'page' : undefined}
              className={`nav-item ${activeTab === 'sync' ? 'active' : ''}`}
              onClick={() => handleSelectTab('sync')}
            >
              <Icons.Github size={16} />
              <span>{t.navSync}</span>
            </button>
            <button
              type="button"
              aria-current={activeTab === 'preferences' ? 'page' : undefined}
              className={`nav-item ${activeTab === 'preferences' ? 'active' : ''}`}
              onClick={() => handleSelectTab('preferences')}
            >
              <Icons.Palette size={16} />
              <span>{t.navPreferences}</span>
            </button>
            <button
              type="button"
              aria-current={activeTab === 'data' ? 'page' : undefined}
              className={`nav-item ${activeTab === 'data' ? 'active' : ''}`}
              onClick={() => handleSelectTab('data')}
            >
              <Icons.Database size={16} />
              <span>{t.navData}</span>
            </button>
            <button
              type="button"
              aria-current={activeTab === 'activity' ? 'page' : undefined}
              className={`nav-item ${activeTab === 'activity' ? 'active' : ''}`}
              onClick={() => handleSelectTab('activity')}
            >
              <Icons.Activity size={16} />
              <span>{t.navActivity}</span>
            </button>
          </nav>

          {hydrated && savedSettings.githubToken && (
            <div className="sidebar-summary">
              <div className="sidebar-summary-counts">
                <span>{t.sidebarLocalCount(localCount)}</span>
                <span className="sidebar-summary-sep">·</span>
                <span>{t.sidebarRemoteCount(remoteCount)}</span>
              </div>
              {syncStatus.lastSyncedAt && (
                <div className="sidebar-summary-time">
                  {t.sidebarLastSync(formatRelativeTime(syncStatus.lastSyncedAt, locale, nowTick))}
                </div>
              )}
              <button
                type="button"
                className="btn secondary sm sidebar-sync-btn"
                onClick={() => {
                  if (syncStatus.state === 'conflict') {
                    handleResolveSyncAction({ action: 'merge' });
                  } else if (syncStatus.state === 'remote_ahead') {
                    handleResolveSyncAction({ action: 'download' });
                  } else {
                    handleQuickSync();
                  }
                }}
                disabled={isSyncBusy || isDirty || syncStatus.state === 'shrinkage'}
              >
                {isSyncBusy ? <Icons.Spinner size={13} /> : <Icons.Refresh size={13} />}
                <span>{sidebarSyncLabel}</span>
              </button>
            </div>
          )}
        </aside>

        <main className="content-area">
          {syncStatus.state === 'error' && (
            <div className="diagnostic-banner danger" role="alert">
              <span className="diagnostic-icon">
                <Icons.Alert size={18} />
              </span>
              <div className="diagnostic-body">
                <strong>
                  {isAuthErr
                    ? t.alertAuthTitle
                    : isGistNotFound
                      ? t.alertGistNotFoundTitle
                      : t.alertErrorTitle}
                </strong>
                <p>
                  {getSyncErrorMessage(syncStatus.errorCode, locale, {
                    retryAfterMinutes: syncStatus.retryAfterMinutes,
                    fallback: syncStatus.errorMessage
                  })}
                </p>
                <div className="diagnostic-meta">
                  {retryCountdown && <span>{t.alertRetryScheduled(retryCountdown)}</span>}
                  {syncStatus.errorAt && (
                    <span>
                      {t.alertLastAt(
                        formatRelativeTime(syncStatus.errorAt, locale, nowTick, t.unknownTime)
                      )}
                    </span>
                  )}
                  {syncStatus.errorDetail && <span className="mono">{syncStatus.errorDetail}</span>}
                </div>
                {savedSettings.githubToken && !isDirty && (
                  <div className="diagnostic-actions">
                    <button
                      type="button"
                      className="btn secondary sm"
                      onClick={handleQuickSync}
                      disabled={isSyncBusy}
                    >
                      {isSyncBusy ? <Icons.Spinner size={13} /> : <Icons.Refresh size={13} />}
                      <span>{t.actionRetry}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {syncStatus.state === 'shrinkage' && syncStatus.shrinkage && (
            <div className="diagnostic-banner danger" role="alert">
              <span className="diagnostic-icon">
                <Icons.Alert size={18} />
              </span>
              <div className="diagnostic-body">
                <strong>{t.alertShrinkageTitle}</strong>
                <p>
                  {t.alertShrinkageBody(
                    syncStatus.shrinkage.previousCount,
                    syncStatus.shrinkage.localCount
                  )}
                </p>
                <div className="diagnostic-actions">
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => {
                      setConfirmForceUpload(null);
                      handleResolveSyncAction({ action: 'download' });
                    }}
                    disabled={isSyncBusy || isDirty}
                  >
                    {t.actionRestoreRemote}
                  </button>
                  {confirmForceUpload === 'shrinkage' ? (
                    <>
                      <button
                        type="button"
                        className="btn danger sm"
                        onClick={() => {
                          setConfirmForceUpload(null);
                          handleResolveSyncAction({ action: 'upload', force: true });
                        }}
                        disabled={isSyncBusy || isDirty}
                      >
                        {t.actionUploadAnyway}
                      </button>
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => setConfirmForceUpload(null)}
                        disabled={isSyncBusy}
                      >
                        {t.cancel}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn secondary sm"
                      onClick={() => setConfirmForceUpload('shrinkage')}
                      disabled={isSyncBusy || isDirty}
                    >
                      {t.actionUploadAnyway}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {syncStatus.state === 'conflict' && syncStatus.conflict && (
            <div className="diagnostic-banner warning" role="alert">
              <span className="diagnostic-icon">
                <Icons.Alert size={18} />
              </span>
              <div className="diagnostic-body">
                <strong>{t.alertConflictTitle}</strong>
                <p>
                  {t.alertConflictBody(
                    syncStatus.conflict.localCount,
                    syncStatus.conflict.remoteCount,
                    formatRelativeTime(syncStatus.conflict.remoteUpdatedAt, locale, nowTick, t.unknownTime)
                  )}
                </p>
                <div className="diagnostic-actions">
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => {
                      setConfirmForceUpload(null);
                      handleResolveSyncAction({ action: 'merge' });
                    }}
                    disabled={isSyncBusy || isDirty}
                  >
                    {t.actionMerge}
                  </button>
                  <button
                    type="button"
                    className="btn secondary sm"
                    onClick={() => {
                      setConfirmForceUpload(null);
                      handleResolveSyncAction({ action: 'download' });
                    }}
                    disabled={isSyncBusy || isDirty}
                  >
                    {t.actionUseRemote}
                  </button>
                  {confirmForceUpload === 'conflict' ? (
                    <>
                      <button
                        type="button"
                        className="btn danger sm"
                        onClick={() => {
                          setConfirmForceUpload(null);
                          handleResolveSyncAction({ action: 'upload', force: true });
                        }}
                        disabled={isSyncBusy || isDirty}
                      >
                        {t.actionUseLocal}
                      </button>
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => setConfirmForceUpload(null)}
                        disabled={isSyncBusy}
                      >
                        {t.cancel}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn secondary sm"
                      onClick={() => setConfirmForceUpload('conflict')}
                      disabled={isSyncBusy || isDirty}
                    >
                      {t.actionUseLocal}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {syncStatus.state === 'remote_ahead' && syncStatus.conflict && (
            <div className="diagnostic-banner info" role="status">
              <span className="diagnostic-icon">
                <Icons.Download size={18} />
              </span>
              <div className="diagnostic-body">
                <strong>{t.alertRemoteAheadTitle}</strong>
                <p>
                  {t.alertRemoteAheadBody(
                    syncStatus.conflict.remoteCount,
                    formatRelativeTime(syncStatus.conflict.remoteUpdatedAt, locale, nowTick, t.unknownTime)
                  )}
                </p>
                <div className="diagnostic-actions">
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => handleResolveSyncAction({ action: 'download' })}
                    disabled={isSyncBusy || isDirty}
                  >
                    {t.actionPullLatest}
                  </button>
                </div>
              </div>
            </div>
          )}

          <Activity mode={activeTab === 'sync' ? 'visible' : 'hidden'}>
            <div className="sections-stack">
              <section className="card">
                <div className="card-header">
                  <span className="card-icon">
                    <Icons.Github size={17} />
                  </span>
                  <div className="card-header-copy">
                    <h2>{t.githubSection}</h2>
                    <p>{t.githubSectionDesc}</p>
                  </div>
                </div>

                <div className="card-body">
                  <div className="field">
                    <label htmlFor="githubToken">{t.githubToken}</label>
                    <div className="input-with-action">
                      <input
                        id="githubToken"
                        type={showToken ? 'text' : 'password'}
                        className="input-control mono"
                        value={draft.githubToken}
                        onChange={event => {
                          testRequestIdRef.current += 1;
                          discoverRequestIdRef.current += 1;
                          setTesting(false);
                          setDiscovering(false);
                          setDraft(prev => ({ ...prev, githubToken: event.target.value }));
                          setTestResult(null);
                          setDiscoveredGists(null);
                        }}
                        placeholder={t.githubTokenPlaceholder}
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <button
                        type="button"
                        className="input-inline-btn"
                        onClick={() => setShowToken(prev => !prev)}
                        title={showToken ? t.hideToken : t.showToken}
                        aria-label={showToken ? t.hideToken : t.showToken}
                      >
                        {showToken ? <Icons.EyeOff size={16} /> : <Icons.Eye size={16} />}
                      </button>
                    </div>
                    <p className="field-hint">
                      <a href={GITHUB_TOKEN_CREATE_URL} target="_blank" rel="noreferrer">
                        {t.createTokenLink}
                      </a>{' '}
                      {t.createTokenSuffix}
                    </p>
                  </div>

                  <div className="field">
                    <div className="field-label-row">
                      <label htmlFor="gistId">{t.gistId}</label>
                      <button
                        type="button"
                        className="text-action-btn"
                        onClick={handleDiscoverGists}
                        disabled={discovering || !draft.githubToken.trim()}
                      >
                        {discovering ? <Icons.Spinner size={12} /> : <Icons.Search size={12} />}
                        <span>{discovering ? t.discoveringGists : t.discoverGists}</span>
                      </button>
                    </div>

                    <div className="input-with-actions">
                      <input
                        id="gistId"
                        type="text"
                        className="input-control mono"
                        value={draft.gistId}
                        onChange={event => {
                          testRequestIdRef.current += 1;
                          setTesting(false);
                          setDraft(prev => ({ ...prev, gistId: event.target.value }));
                          setTestResult(null);
                        }}
                        placeholder={t.gistIdPlaceholder}
                        autoComplete="off"
                        spellCheck={false}
                      />
                      {draft.gistId.trim() && (
                        <div className="input-action-group">
                          <button
                            type="button"
                            className="input-inline-btn"
                            onClick={handleCopyGistId}
                            title={t.copyGistId}
                            aria-label={t.copyGistId}
                          >
                            <Icons.Copy size={14} />
                          </button>
                          <a
                            href={getGistHtmlUrl(draft.gistId)}
                            target="_blank"
                            rel="noreferrer"
                            className="input-inline-btn"
                            title={t.openGistExternal}
                            aria-label={t.openGistExternal}
                          >
                            <Icons.External size={14} />
                          </a>
                        </div>
                      )}
                    </div>
                    <p className="field-hint">{t.gistIdHint}</p>

                    {discoveredGists && (
                      <div className="discovered-panel">
                        <div className="discovered-header">
                          <span>
                            {discoveredGists.length > 0
                              ? t.discoveredTitle(discoveredGists.length)
                              : t.discoveredEmpty}
                          </span>
                          <button
                            type="button"
                            className="icon-close-btn"
                            onClick={() => setDiscoveredGists(null)}
                            aria-label={t.cancel}
                          >
                            <Icons.Close size={13} />
                          </button>
                        </div>

                        {discoveredGists.length > 0 && (
                          <div className="discovered-list">
                            {discoveredGists.map(gist => {
                              const isSelected = draft.gistId.trim() === gist.id;
                              return (
                                <div key={gist.id} className={`discovered-row ${isSelected ? 'selected' : ''}`}>
                                  <div className="discovered-info">
                                    <div className="discovered-title-line">
                                      <span className="discovered-desc">{gist.description}</span>
                                      <span className="discovered-vis">
                                        {gist.isPublic ? t.discoveredPublic : t.discoveredPrivate}
                                      </span>
                                    </div>
                                    <div className="discovered-meta mono">
                                      <span>{gist.id}</span>
                                      <span>·</span>
                                      <span>
                                        {formatRelativeTime(gist.updatedAt, locale, nowTick, t.unknownTime)}
                                      </span>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className={`btn sm ${isSelected ? 'subtle' : 'secondary'}`}
                                    onClick={() => {
                                      testRequestIdRef.current += 1;
                                      setTesting(false);
                                      setDraft(prev => ({ ...prev, gistId: gist.id }));
                                      setTestResult(null);
                                    }}
                                  >
                                    {isSelected ? t.selectedGistTag : t.useThisGist}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="action-bar">
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={handleTestConnection}
                      disabled={testing || !draft.githubToken.trim()}
                    >
                      {testing ? <Icons.Spinner size={14} /> : <Icons.Check size={14} />}
                      <span>{testing ? t.testingConnection : t.testConnection}</span>
                    </button>

                    {testResult?.ok && (
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => handleSave(true)}
                        disabled={saving || isSyncBusy}
                      >
                        {saving ? <Icons.Spinner size={14} /> : <Icons.Refresh size={14} />}
                        <span>{t.saveAndSyncNow}</span>
                      </button>
                    )}
                  </div>

                  {testResult && (
                    <div className={`test-result ${testResult.ok ? 'success' : 'danger'}`} role="status">
                      {testResult.ok ? (
                        <>
                          <p className="test-result-main">
                            {testResult.gistAccessible
                              ? t.testOkWithGist(
                                  testResult.username || 'github',
                                  testResult.gistBookmarkCount ?? 0,
                                  testResult.latencyMs
                                )
                              : t.testOkNoGist(testResult.username || 'github', testResult.latencyMs)}
                          </p>
                          {testResult.hasGistScope === null && (
                            <p className="test-result-sub">{t.testFineGrainedHint}</p>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="test-result-main">
                            {getSyncErrorMessage(testResult.errorCode, locale, {
                              retryAfterMinutes: testResult.retryAfterMinutes,
                              fallback: testResult.errorDetail
                            })}
                          </p>
                          {testResult.errorDetail && (
                            <p className="test-result-sub mono">{testResult.errorDetail}</p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <section className="card">
                <div className="card-header">
                  <span className="card-icon">
                    <Icons.Refresh size={17} />
                  </span>
                  <div className="card-header-copy">
                    <h2>{t.syncPolicySection}</h2>
                    <p>{t.syncPolicySectionDesc}</p>
                  </div>
                </div>

                <div className="card-body">
                  <div className="toggle-row">
                    <div className="toggle-copy">
                      <span className="toggle-title">{t.enableAutoSync}</span>
                      <span className="toggle-desc">{t.enableAutoSyncDesc}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label={t.enableAutoSync}
                      aria-checked={draft.autoSync}
                      className={`switch ${draft.autoSync ? 'checked' : ''}`}
                      onClick={() => setDraft(prev => ({ ...prev, autoSync: !prev.autoSync }))}
                    >
                      <span className="switch-thumb" />
                    </button>
                  </div>

                  {draft.autoSync && (
                    <div className="sub-panel">
                      <label className="sub-label">{t.syncDelay}</label>
                      <div className="preset-row">
                        {DELAY_PRESETS.map(minutes => {
                          const active = normalizeSyncDelay(syncDelayText) === minutes;
                          return (
                            <button
                              key={minutes}
                              type="button"
                              className={`preset-chip ${active ? 'active' : ''}`}
                              onClick={() => {
                                setSyncDelayText(String(minutes));
                                setDraft(prev => ({ ...prev, syncDelay: minutes }));
                              }}
                            >
                              {t.intervalMinutes(minutes)}
                            </button>
                          );
                        })}
                        <div className="custom-delay-wrap">
                          <input
                            type="number"
                            min={MIN_SYNC_DELAY_MINUTES}
                            max={MAX_SYNC_DELAY_MINUTES}
                            aria-label={t.syncDelayCustom}
                            className="input-control compact mono"
                            value={syncDelayText}
                            onChange={event => {
                              const nextText = event.target.value;
                              setSyncDelayText(nextText);
                              if (nextText.trim() !== '') {
                                setDraft(prev => ({ ...prev, syncDelay: normalizeSyncDelay(nextText) }));
                              }
                            }}
                            onBlur={() => {
                              const normalized = normalizeSyncDelay(syncDelayText);
                              setSyncDelayText(String(normalized));
                              setDraft(prev => ({ ...prev, syncDelay: normalized }));
                            }}
                          />
                          <span className="custom-delay-unit">{t.syncDelayUnit}</span>
                        </div>
                      </div>
                      <p className="field-hint">{t.syncDelayHint}</p>
                    </div>
                  )}

                  <div className="divider" />

                  <div className="toggle-row">
                    <div className="toggle-copy">
                      <span className="toggle-title">{t.enableAutoPull}</span>
                      <span className="toggle-desc">{t.enableAutoPullDesc}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label={t.enableAutoPull}
                      aria-checked={draft.autoPull}
                      className={`switch ${draft.autoPull ? 'checked' : ''}`}
                      onClick={() => setDraft(prev => ({ ...prev, autoPull: !prev.autoPull }))}
                    >
                      <span className="switch-thumb" />
                    </button>
                  </div>

                  <div className="sub-panel">
                    <label className="sub-label">{t.remoteCheckInterval}</label>
                    <div className="preset-row">
                      {REMOTE_CHECK_PRESETS.map(minutes => {
                        const active = draft.remoteCheckInterval === minutes;
                        return (
                          <button
                            key={minutes}
                            type="button"
                            className={`preset-chip ${active ? 'active' : ''}`}
                            onClick={() => setDraft(prev => ({ ...prev, remoteCheckInterval: minutes }))}
                          >
                            {minutes === 0 ? t.intervalOff : t.intervalMinutes(minutes)}
                          </button>
                        );
                      })}
                    </div>
                    <p className="field-hint">{t.remoteCheckHint}</p>
                  </div>
                </div>
              </section>
            </div>
          </Activity>

          <Activity mode={activeTab === 'preferences' ? 'visible' : 'hidden'}>
            <div className="sections-stack">
              <section className="card">
                <div className="card-header">
                  <span className="card-icon">
                    <Icons.Palette size={17} />
                  </span>
                  <div className="card-header-copy">
                    <h2>{t.appearanceSection}</h2>
                    <p>{t.appearanceSectionDesc}</p>
                  </div>
                </div>

                <div className="card-body">
                  <div className="field">
                    <label>{t.themeLabel}</label>
                    <div className="segmented-3" role="radiogroup" aria-label={t.themeLabel}>
                      {THEME_OPTIONS.map(option => {
                        const selected = draft.theme === option.value;
                        const label =
                          option.value === 'system'
                            ? t.themeSystem
                            : option.value === 'light'
                              ? t.themeLight
                              : t.themeDark;
                        const icon =
                          option.value === 'system' ? (
                            <Icons.Monitor size={15} />
                          ) : option.value === 'light' ? (
                            <Icons.Sun size={15} />
                          ) : (
                            <Icons.Moon size={15} />
                          );
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={`seg-btn ${selected ? 'active' : ''}`}
                            onClick={() => handleThemeChange(option.value)}
                          >
                            {icon}
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="field">
                    <label>{t.languageLabel}</label>
                    <div className="segmented-3" role="radiogroup" aria-label={t.languageLabel}>
                      {LANGUAGE_OPTIONS.map(option => {
                        const selected = draft.language === option;
                        const label =
                          option === 'auto'
                            ? t.languageAuto
                            : option === 'en'
                              ? t.languageEn
                              : t.languageZh;
                        return (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={`seg-btn ${selected ? 'active' : ''}`}
                            onClick={() => handleLanguageChange(option)}
                          >
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              <section className="card">
                <div className="card-header">
                  <span className="card-icon">
                    <Icons.Sparkle size={17} />
                  </span>
                  <div className="card-header-copy">
                    <h2>{t.shortcutsSection}</h2>
                    <p>{t.shortcutsSectionDesc}</p>
                  </div>
                </div>

                <div className="card-body data-stack">
                  <div className="shortcut-row">
                    <div className="data-copy">
                      <span className="data-title">{t.shortcutPopupLabel}</span>
                      <span className="data-desc">{t.shortcutPopupDesc}</span>
                    </div>
                    <div className="shortcut-right">
                      <kbd className="kbd-badge">
                        {popupShortcut === null
                          ? 'Alt + Shift + B'
                          : popupShortcut || t.shortcutNotSet}
                      </kbd>
                      {canOpenChromiumShortcuts && (
                        <button
                          type="button"
                          className="btn ghost sm"
                          onClick={() => {
                            browser.tabs.create({ url: CHROME_SHORTCUTS_URL }).catch(() => {});
                          }}
                        >
                          {t.customizeShortcutBtn}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="divider" />

                  <div className="shortcut-row">
                    <div className="data-copy">
                      <span className="data-title">{t.shortcutOmniboxLabel}</span>
                      <span className="data-desc">{t.shortcutOmniboxDesc}</span>
                    </div>
                    <kbd className="kbd-badge">rm + Space</kbd>
                  </div>
                </div>
              </section>
            </div>
          </Activity>

          <Activity mode={activeTab === 'data' ? 'visible' : 'hidden'}>
            <div className="sections-stack">
              {undoMeta && (
                <section className="card highlight-card">
                  <div className="card-body">
                    <div className="data-row">
                      <div className="data-copy">
                        <span className="data-title">{t.undoTitle}</span>
                        <span className="data-desc">
                          {t.undoDesc(
                            undoMeta.bookmarkCount,
                            formatRelativeTime(undoMeta.createdAt, locale, nowTick, t.unknownTime)
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={handleUndo}
                        disabled={undoing || isSyncBusy}
                      >
                        {undoing ? <Icons.Spinner size={14} /> : <Icons.Undo size={14} />}
                        <span>{t.undoBtn}</span>
                      </button>
                    </div>
                  </div>
                </section>
              )}

              <section className="card">
                <div className="card-header">
                  <span className="card-icon">
                    <Icons.Database size={17} />
                  </span>
                  <div className="card-header-copy">
                    <h2>{t.dataSection}</h2>
                    <p>{t.dataSectionDesc}</p>
                  </div>
                </div>

                <div className="card-body data-stack">
                  <div className="data-row">
                    <div className="data-copy">
                      <span className="data-title">{t.exportTitle}</span>
                      <span className="data-desc">{t.exportDesc}</span>
                    </div>
                    <div className="btn-pair">
                      <button type="button" className="btn secondary" onClick={() => handleExport('json')}>
                        <Icons.Download size={14} />
                        <span>{t.exportJsonBtn}</span>
                      </button>
                      <button type="button" className="btn secondary" onClick={() => handleExport('html')}>
                        <Icons.External size={14} />
                        <span>{t.exportHtmlBtn}</span>
                      </button>
                    </div>
                  </div>

                  <div className="divider" />

                  <div className="data-row">
                    <div className="data-copy">
                      <span className="data-title">{t.restoreTitle}</span>
                      <span className="data-desc">{t.restoreDesc}</span>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json,text/html,.html,.htm"
                      className="hidden-input"
                      onChange={handleBackupFileSelected}
                    />
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={restoring || isSyncBusy}
                    >
                      <Icons.Upload size={14} />
                      <span>{t.restoreBtn}</span>
                    </button>
                  </div>

                  {pendingRestore && (
                    <div className="inline-confirm warning">
                      <div className="inline-confirm-copy">
                        <strong>
                          {t.restoreConfirmTitle(pendingRestore.filename, pendingRestore.bookmarkCount)}
                        </strong>
                        <p>{t.restoreConfirmBody}</p>
                      </div>
                      <div className="inline-confirm-actions">
                        <button
                          type="button"
                          className="btn primary"
                          onClick={handleConfirmRestore}
                          disabled={restoring || isSyncBusy}
                        >
                          {restoring ? <Icons.Spinner size={14} /> : null}
                          <span>{t.confirmRestore}</span>
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => setPendingRestore(null)}
                          disabled={restoring || isSyncBusy}
                        >
                          {t.cancel}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="divider" />

                  <div className="danger-box">
                    <div className="data-row">
                      <div className="data-copy">
                        <span className="data-title danger-text">{t.dangerTitle}</span>
                        <span className="data-desc">{t.dangerDesc}</span>
                      </div>
                      {!showClearConfirm && (
                        <button
                          type="button"
                          className="btn danger-outline"
                          onClick={() => setShowClearConfirm(true)}
                          disabled={localCount === 0 || clearing || isSyncBusy}
                        >
                          <Icons.Trash size={14} />
                          <span>{t.clearBtn}</span>
                        </button>
                      )}
                    </div>

                    {showClearConfirm && (
                      <div className="inline-confirm danger">
                        <div className="inline-confirm-copy">
                          <strong>{t.clearConfirmTitle(localCount)}</strong>
                          <p>{t.clearConfirmBody}</p>
                        </div>
                        <div className="inline-confirm-actions">
                          <button
                            type="button"
                            className="btn danger"
                            onClick={handleConfirmClear}
                            disabled={clearing || isSyncBusy}
                          >
                            {clearing ? <Icons.Spinner size={14} /> : <Icons.Trash size={14} />}
                            <span>{t.confirmClear}</span>
                          </button>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => setShowClearConfirm(false)}
                            disabled={clearing || isSyncBusy}
                          >
                            {t.cancel}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          </Activity>

          <Activity mode={activeTab === 'activity' ? 'visible' : 'hidden'}>
            <div className="sections-stack">
              <SyncActivitySection
                logs={syncLogs}
                locale={locale}
                nowTick={nowTick}
                t={t}
                onClearLogs={handleClearLogs}
              />

              <section className="card">
                <div className="card-header">
                  <span className="card-icon">
                    <Icons.Shield size={17} />
                  </span>
                  <div className="card-header-copy">
                    <h2>{t.privacySection}</h2>
                  </div>
                </div>
                <div className="card-body">
                  <ul className="privacy-list">
                    {t.privacyItems.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </section>
            </div>
          </Activity>
        </main>
      </div>

      {toast && (
        <div className="options-toast-host" aria-live="polite">
          <div className={`options-toast ${toast.tone}`} role="status">
            {toast.message}
          </div>
        </div>
      )}

      {isDirty && (
        <div className="save-dock" role="region" aria-label={t.unsavedChanges} aria-live="polite">
          <div className="save-dock-inner">
            <span className="save-dock-label">{t.unsavedChanges}</span>
            <div className="save-dock-actions">
              <button type="button" className="btn ghost" onClick={handleDiscard} disabled={saving}>
                {t.discard}
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => handleSave(false)}
                disabled={saving}
              >
                {saving ? <Icons.Spinner size={14} /> : <Icons.Check size={14} />}
                <span>{saving ? t.saving : t.save}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
