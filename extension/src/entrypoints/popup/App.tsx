import {
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type WheelEvent
} from 'react';
import { browser } from 'wxt/browser';
import type { Browser } from 'wxt/browser';
import { buildHighlightPattern } from '../../components/HighlightedText';
import { Icons } from '../../components/Icons';
import type {
  BackgroundRequest,
  SearchableBookmarkItem,
  Settings,
  SyncStatusRecord,
  UndoSnapshotMeta
} from '../../types';
import {
  buildBackupPayload,
  triggerHtmlFileDownload,
  triggerJsonFileDownload
} from '../../utils/backup';
import {
  flattenBookmarkTree,
  flattenBookmarkTreeForSearch,
  getBookmarkTree,
  getFolderFacets,
  getRecentBookmarks,
  isSafeNavigationUrl,
  searchBookmarkItems
} from '../../utils/bookmarks';
import { getGistHtmlUrl, isAuthFailureCode } from '../../utils/gist';
import { prewarmDefaultFaviconSignature } from '../../utils/favicon';
import { formatCountdown, formatRelativeTime, getSyncErrorMessage, resolveLocale } from '../../utils/i18n';
import { sendBackgroundMessage } from '../../utils/messaging';
import {
  DEFAULT_SETTINGS,
  getPopupBootstrapState,
  getSettings,
  SYNC_STATUS_KEY,
  UNDO_SNAPSHOT_META_KEY
} from '../../utils/storage';
import { applyThemeToDocument } from '../../utils/themes';
import { BookmarkList } from './components/BookmarkList';
import { StatusBanners } from './components/StatusBanners';
import { POPUP_COPY } from './copy';
import '../../styles/tokens.css';
import './style.css';

type PendingAction = 'sync' | 'refresh' | 'upload' | 'download' | 'merge' | 'undo' | null;
type PopupActionRequest = Extract<
  BackgroundRequest,
  { action: 'sync' | 'upload' | 'download' | 'merge' | 'refresh' | 'undo' }
>;

interface ToastState {
  tone: 'success' | 'info' | 'error';
  message: string;
}

const INITIAL_RESULT_LIMIT = 30;
const LOAD_MORE_STEP = 60;
const TOAST_DURATION_MS = 2800;
const COPIED_FEEDBACK_MS = 1400;
const BOOKMARK_REINDEX_DEBOUNCE_MS = 350;
const POPUP_REFRESH_DELAY_MS = 150;
const TIME_TICK_INTERVAL_MS = 30_000;
const BOOKMARK_LISTBOX_ID = 'remark-bookmark-listbox';

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [indexLoaded, setIndexLoaded] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [counts, setCounts] = useState({ local: 0, remote: 0 });
  const [syncStatus, setSyncStatus] = useState<SyncStatusRecord>({ state: 'idle' });
  const [undoMeta, setUndoMeta] = useState<UndoSnapshotMeta | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [exporting, setExporting] = useState(false);
  const [showDownloadConfirm, setShowDownloadConfirm] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [copiedBookmarkId, setCopiedBookmarkId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [searchIndex, setSearchIndex] = useState<SearchableBookmarkItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [resultLimit, setResultLimit] = useState(INITIAL_RESULT_LIMIT);
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardNavActive, setKeyboardNavActive] = useState(false);
  const [folderStripOverflow, setFolderStripOverflow] = useState({ left: false, right: false });
  const [listHasBottomFade, setListHasBottomFade] = useState(false);

  const deferredQuery = useDeferredValue(searchQuery);
  const locale = useMemo(() => resolveLocale(settings.language), [settings.language]);
  const t = POPUP_COPY[locale];

  const searchInputRef = useRef<HTMLInputElement>(null);
  const resultListRef = useRef<HTMLDivElement>(null);
  const folderStripRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const reindexTimerRef = useRef<number | null>(null);
  const refreshDelayTimerRef = useRef<number | null>(null);
  const liveLocalCountLoadedRef = useRef(false);
  const mountedRef = useRef(true);
  const indexRequestSeqRef = useRef(0);
  const settingsRequestSeqRef = useRef(0);
  const selectionSourceRef = useRef<'keyboard' | 'pointer'>('keyboard');

  const isConfigured = Boolean(settings.githubToken);
  const isBusy = pendingAction !== null || syncStatus.state === 'syncing';

  const highlightPattern = useMemo(() => buildHighlightPattern(deferredQuery), [deferredQuery]);

  const folderFacets = useMemo(() => getFolderFacets(searchIndex, 7), [searchIndex]);

  const allRecentBookmarks = useMemo(
    () => getRecentBookmarks(searchIndex, searchIndex.length),
    [searchIndex]
  );

  const recentBookmarks = useMemo(
    () => allRecentBookmarks.slice(0, resultLimit),
    [allRecentBookmarks, resultLimit]
  );

  const isFiltering = deferredQuery.trim().length > 0 || Boolean(selectedFolder);

  const fullSearchResult = useMemo(
    () =>
      isFiltering
        ? searchBookmarkItems(
            searchIndex,
            deferredQuery,
            Number.MAX_SAFE_INTEGER,
            selectedFolder || undefined
          )
        : { matches: [] as SearchableBookmarkItem[], total: 0 },
    [isFiltering, searchIndex, deferredQuery, selectedFolder]
  );

  const searchResult = useMemo(
    () => ({
      matches: fullSearchResult.matches.slice(0, resultLimit),
      total: fullSearchResult.total
    }),
    [fullSearchResult, resultLimit]
  );

  const visibleItems = isFiltering ? searchResult.matches : recentBookmarks;
  const remainingCount = isFiltering
    ? Math.max(0, searchResult.total - searchResult.matches.length)
    : Math.max(0, allRecentBookmarks.length - recentBookmarks.length);
  const safeActiveIndex = visibleItems.length > 0 ? Math.min(activeIndex, visibleItems.length - 1) : -1;

  const pushToast = useCallback((tone: ToastState['tone'], message: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ tone, message });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  const loadSearchIndex = useCallback(async () => {
    if (reindexTimerRef.current) {
      window.clearTimeout(reindexTimerRef.current);
      reindexTimerRef.current = null;
    }
    const seq = ++indexRequestSeqRef.current;
    try {
      const tree = await getBookmarkTree();
      if (!mountedRef.current || seq !== indexRequestSeqRef.current) return;
      const flattened = flattenBookmarkTreeForSearch(tree);
      liveLocalCountLoadedRef.current = true;
      setSearchIndex(flattened);
      setCounts(prev => ({ ...prev, local: flattened.length }));
    } catch {
    } finally {
      if (mountedRef.current && seq === indexRequestSeqRef.current) {
        setIndexLoaded(true);
      }
    }
  }, []);

  const scheduleReindex = useCallback(() => {
    if (reindexTimerRef.current) window.clearTimeout(reindexTimerRef.current);
    reindexTimerRef.current = window.setTimeout(() => {
      reindexTimerRef.current = null;
      loadSearchIndex();
    }, BOOKMARK_REINDEX_DEBOUNCE_MS);
  }, [loadSearchIndex]);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      try {
        const bootstrap = await getPopupBootstrapState();
        if (!active) return;

        setSettings(bootstrap.settings);
        setSyncStatus(bootstrap.syncStatus);
        setUndoMeta(bootstrap.undoMeta);
        setCounts(prev => ({
          local: liveLocalCountLoadedRef.current ? prev.local : bootstrap.counts.local,
          remote: bootstrap.counts.remote
        }));
        applyThemeToDocument(bootstrap.settings.theme);

        if (bootstrap.settings.githubToken && bootstrap.settings.gistId) {
          refreshDelayTimerRef.current = window.setTimeout(() => {
            refreshDelayTimerRef.current = null;
            sendBackgroundMessage({ action: 'refresh', source: 'popup' }).catch(() => {});
          }, POPUP_REFRESH_DELAY_MS);
        }
      } catch {
      } finally {
        if (active) setHydrated(true);
      }
    }

    mountedRef.current = true;
    hydrate();
    loadSearchIndex();
    prewarmDefaultFaviconSignature();
    searchInputRef.current?.focus();

    const interval = window.setInterval(() => setNowTick(Date.now()), TIME_TICK_INTERVAL_MS);

    return () => {
      active = false;
      mountedRef.current = false;
      window.clearInterval(interval);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
      if (reindexTimerRef.current) window.clearTimeout(reindexTimerRef.current);
      if (refreshDelayTimerRef.current) window.clearTimeout(refreshDelayTimerRef.current);
    };
  }, [loadSearchIndex]);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale]);

  useEffect(() => {
    applyThemeToDocument(settings.theme);
    if (settings.theme !== 'system') return undefined;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onThemeChange = () => applyThemeToDocument('system');
    media.addEventListener('change', onThemeChange);
    return () => media.removeEventListener('change', onThemeChange);
  }, [settings.theme]);

  useEffect(() => {
    const onStorageChange = (changes: Record<string, Browser.storage.StorageChange>, areaName: string) => {
      if (areaName !== 'local') return;

      const nextLocalCount = changes.localCount?.newValue;
      if (typeof nextLocalCount === 'number') {
        setCounts(prev => ({ ...prev, local: nextLocalCount }));
      }
      if (changes.remoteCount) {
        const nextRemoteCount = changes.remoteCount.newValue;
        setCounts(prev => ({
          ...prev,
          remote: typeof nextRemoteCount === 'number' ? nextRemoteCount : 0
        }));
      }
      if (changes[SYNC_STATUS_KEY]) {
        const nextStatus = changes[SYNC_STATUS_KEY].newValue as SyncStatusRecord | undefined;
        setSyncStatus(nextStatus ?? { state: 'idle' });
      }
      if (changes[UNDO_SNAPSHOT_META_KEY]) {
        const nextMeta = changes[UNDO_SNAPSHOT_META_KEY].newValue as UndoSnapshotMeta | undefined;
        setUndoMeta(nextMeta ?? null);
      }
      if (
        changes.githubToken ||
        changes.gistId ||
        changes.autoSync ||
        changes.syncDelay ||
        changes.autoPull ||
        changes.remoteCheckInterval ||
        changes.theme ||
        changes.language
      ) {
        const seq = ++settingsRequestSeqRef.current;
        getSettings()
          .then(next => {
            if (!mountedRef.current || seq !== settingsRequestSeqRef.current) return;
            setSettings(next);
            applyThemeToDocument(next.theme);
          })
          .catch(() => {});
      }
    };

    browser.storage.onChanged.addListener(onStorageChange);
    browser.bookmarks.onCreated.addListener(scheduleReindex);
    browser.bookmarks.onRemoved.addListener(scheduleReindex);
    browser.bookmarks.onChanged.addListener(scheduleReindex);
    browser.bookmarks.onMoved.addListener(scheduleReindex);
    browser.bookmarks.onChildrenReordered?.addListener(scheduleReindex);

    return () => {
      browser.storage.onChanged.removeListener(onStorageChange);
      browser.bookmarks.onCreated.removeListener(scheduleReindex);
      browser.bookmarks.onRemoved.removeListener(scheduleReindex);
      browser.bookmarks.onChanged.removeListener(scheduleReindex);
      browser.bookmarks.onMoved.removeListener(scheduleReindex);
      browser.bookmarks.onChildrenReordered?.removeListener(scheduleReindex);
    };
  }, [scheduleReindex]);

  useEffect(() => {
    if (!showMoreMenu) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [showMoreMenu]);

  useEffect(() => {
    selectionSourceRef.current = 'keyboard';
    setActiveIndex(0);
    setKeyboardNavActive(false);
    setResultLimit(INITIAL_RESULT_LIMIT);
  }, [deferredQuery, selectedFolder]);

  useEffect(() => {
    if (!indexLoaded || !selectedFolder) return;
    if (!searchIndex.some(item => item.folderPath === selectedFolder)) {
      setSelectedFolder('');
    }
  }, [indexLoaded, searchIndex, selectedFolder]);

  useEffect(() => {
    if (visibleItems.length > 0 && activeIndex >= visibleItems.length) {
      setActiveIndex(visibleItems.length - 1);
    }
  }, [activeIndex, visibleItems.length]);

  useEffect(() => {
    const strip = folderStripRef.current;
    if (!strip) {
      setFolderStripOverflow({ left: false, right: false });
      return;
    }
    const updateOverflow = () => {
      const left = strip.scrollLeft > 4;
      const right = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 4;
      setFolderStripOverflow(prev =>
        prev.left === left && prev.right === right ? prev : { left, right }
      );
    };
    updateOverflow();
    strip.addEventListener('scroll', updateOverflow, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateOverflow) : null;
    observer?.observe(strip);
    return () => {
      strip.removeEventListener('scroll', updateOverflow);
      observer?.disconnect();
    };
  }, [folderFacets, locale]);

  useEffect(() => {
    const listEl = resultListRef.current;
    if (!listEl) {
      setListHasBottomFade(false);
      return;
    }
    const updateBottomFade = () => {
      const next = listEl.scrollHeight - listEl.clientHeight - listEl.scrollTop > 6;
      setListHasBottomFade(prev => (prev === next ? prev : next));
    };
    updateBottomFade();
    listEl.addEventListener('scroll', updateBottomFade, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateBottomFade) : null;
    observer?.observe(listEl);
    return () => {
      listEl.removeEventListener('scroll', updateBottomFade);
      observer?.disconnect();
    };
  }, [visibleItems.length, remainingCount, isConfigured, syncStatus.state, showDownloadConfirm, indexLoaded]);

  useEffect(() => {
    if (safeActiveIndex < 0 || selectionSourceRef.current !== 'keyboard') return;
    const activeNode = resultListRef.current?.querySelector<HTMLElement>(
      `[data-result-index="${safeActiveIndex}"]`
    );
    activeNode?.scrollIntoView({ block: 'nearest' });
  }, [safeActiveIndex]);

  const sendAction = useCallback(
    async (request: PopupActionRequest) => {
      if (isBusy) return;
      if (refreshDelayTimerRef.current) {
        window.clearTimeout(refreshDelayTimerRef.current);
        refreshDelayTimerRef.current = null;
      }
      const { action } = request;
      setPendingAction(action);
      setShowDownloadConfirm(false);
      setShowMoreMenu(false);

      try {
        const response = await sendBackgroundMessage(request);

        if (!response) return;

        if (!response.success) {
          if (response.code !== 'REMOTE_CONFLICT' && response.code !== 'SHRINKAGE_GUARD') {
            pushToast('error', response.error || getSyncErrorMessage(response.code, locale));
          }
          return;
        }

        const mode = response.data?.mode;

        if (action === 'sync') {
          if (mode === 'noop') {
            pushToast('info', t.toastNoChanges);
          } else if (mode === 'pulled') {
            await loadSearchIndex();
            pushToast('success', t.toastDownloaded(Number(response.data?.count ?? 0)));
          } else if (mode === 'uploaded') {
            pushToast('success', t.toastUploaded(Number(response.data?.count ?? counts.local)));
          }
        } else if (action === 'upload') {
          if (response.data?.skipped) {
            pushToast('info', t.toastNoChanges);
          } else {
            pushToast('success', t.toastUploaded(Number(response.data?.count ?? counts.local)));
          }
        } else if (action === 'download') {
          await loadSearchIndex();
          pushToast('success', t.toastDownloaded(Number(response.data?.count ?? 0)));
        } else if (action === 'merge') {
          await loadSearchIndex();
          pushToast(
            'success',
            t.toastMerged(
              Number(response.data?.count ?? 0),
              Number(response.data?.addedFromRemote ?? 0),
              Number(response.data?.removedByRemote ?? 0)
            )
          );
        } else if (action === 'undo') {
          await loadSearchIndex();
          pushToast('success', t.toastUndone(Number(response.data?.count ?? 0)));
        } else if (action === 'refresh') {
          if (mode === 'pulled') {
            await loadSearchIndex();
            pushToast('success', t.toastDownloaded(Number(response.data?.count ?? 0)));
          } else if (!response.data?.hasConflict && !response.data?.remoteAhead) {
            pushToast('info', t.toastRefreshed);
          }
        }
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
      } finally {
        setPendingAction(null);
      }
    },
    [counts.local, isBusy, loadSearchIndex, locale, pushToast, t]
  );

  const handleExport = useCallback(
    async (format: 'json' | 'html') => {
      if (exporting) return;
      setExporting(true);
      setShowMoreMenu(false);
      try {
        const tree = await getBookmarkTree();
        const items = flattenBookmarkTree(tree);
        const total = items.filter(item => Boolean(item.url)).length;
        if (format === 'json') {
          triggerJsonFileDownload(buildBackupPayload(items));
        } else {
          triggerHtmlFileDownload(items);
        }
        pushToast('success', t.toastBackupExported(total, format.toUpperCase()));
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Export failed');
      } finally {
        setExporting(false);
      }
    },
    [exporting, pushToast, t]
  );

  const handleOpenBookmark = useCallback(
    async (item: SearchableBookmarkItem, openInBackground: boolean) => {
      if (!isSafeNavigationUrl(item.url)) {
        pushToast('error', getSyncErrorMessage('INVALID_DATA', locale));
        return;
      }
      try {
        await browser.tabs.create({ url: item.url, active: !openInBackground });
        if (!openInBackground) {
          window.close();
        }
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
      }
    },
    [locale, pushToast]
  );

  const handlePointerActivate = useCallback((index: number) => {
    selectionSourceRef.current = 'pointer';
    setKeyboardNavActive(false);
    setActiveIndex(index);
  }, []);

  const handleCopyUrl = useCallback(
    async (id: string, url: string) => {
      try {
        await navigator.clipboard.writeText(url);
        if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
        setCopiedBookmarkId(id);
        copiedTimerRef.current = window.setTimeout(() => {
          setCopiedBookmarkId(null);
          copiedTimerRef.current = null;
        }, COPIED_FEEDBACK_MS);
        pushToast('info', t.toastUrlCopied);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale));
      }
    },
    [locale, pushToast, t.toastUrlCopied]
  );

  const handleLoadMore = useCallback(() => {
    setResultLimit(prev => prev + LOAD_MORE_STEP);
  }, []);

  const handleSelectFolder = useCallback((folderPath: string) => {
    setSelectedFolder(folderPath);
    searchInputRef.current?.focus();
  }, []);

  const handleFolderStripWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  }, []);

  const handleOpenSettings = useCallback(() => {
    browser.runtime.openOptionsPage();
  }, []);

  const handleCancelDownloadConfirm = useCallback(() => {
    setShowDownloadConfirm(false);
  }, []);

  useEffect(() => {
    if (!showMoreMenu) return;
    const firstEnabled = moreMenuRef.current?.querySelector<HTMLButtonElement>(
      '.popover-item:not(:disabled)'
    );
    firstEnabled?.focus();
  }, [showMoreMenu]);

  const handleGlobalKeyDown = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return;

    if (event.key === 'Escape') {
      if (showMoreMenu) {
        event.preventDefault();
        setShowMoreMenu(false);
        moreBtnRef.current?.focus();
        return;
      }
      if (showDownloadConfirm) {
        event.preventDefault();
        setShowDownloadConfirm(false);
        return;
      }
      if (searchQuery) {
        event.preventDefault();
        setSearchQuery('');
        searchInputRef.current?.focus();
        return;
      }
      if (selectedFolder) {
        event.preventDefault();
        setSelectedFolder('');
        searchInputRef.current?.focus();
      }
      return;
    }

    if (showMoreMenu) {
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const items = Array.from(
          moreMenuRef.current?.querySelectorAll<HTMLButtonElement>('.popover-item:not(:disabled)') ?? []
        );
        if (items.length === 0) return;
        event.preventDefault();
        const activeEl = document.activeElement as HTMLButtonElement | null;
        const currentIdx = activeEl ? items.indexOf(activeEl) : -1;
        let nextIdx = 0;
        if (event.key === 'ArrowDown') {
          nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
        } else if (event.key === 'ArrowUp') {
          nextIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
        } else if (event.key === 'End') {
          nextIdx = items.length - 1;
        }
        items[nextIdx]?.focus();
      }
      return;
    }

    const target = event.target as HTMLElement | null;
    const isSearchFocused = target === searchInputRef.current;

    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'c' &&
      safeActiveIndex >= 0
    ) {
      const hasInputSelection =
        isSearchFocused &&
        searchInputRef.current &&
        searchInputRef.current.selectionStart !== searchInputRef.current.selectionEnd;
      const hasPageSelection = Boolean(window.getSelection()?.toString());
      if (!hasInputSelection && !hasPageSelection) {
        const activeItem = visibleItems[safeActiveIndex];
        if (activeItem) {
          event.preventDefault();
          void handleCopyUrl(activeItem.id, activeItem.url);
          return;
        }
      }
    }

    if (event.key === '/' && !isSearchFocused && target?.tagName !== 'INPUT' && target?.tagName !== 'TEXTAREA') {
      event.preventDefault();
      searchInputRef.current?.focus();
      return;
    }

    if (visibleItems.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      selectionSourceRef.current = 'keyboard';
      setKeyboardNavActive(true);
      setActiveIndex(prev => (prev + 1) % visibleItems.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      selectionSourceRef.current = 'keyboard';
      setKeyboardNavActive(true);
      setActiveIndex(prev => (prev - 1 + visibleItems.length) % visibleItems.length);
    } else if (event.key === 'Enter' && isSearchFocused) {
      event.preventDefault();
      const selected = safeActiveIndex >= 0 ? visibleItems[safeActiveIndex] : undefined;
      if (selected) {
        handleOpenBookmark(selected, event.metaKey || event.ctrlKey);
      }
    }
  });

  useEffect(() => {
    document.addEventListener('keydown', handleGlobalKeyDown);
    return () => document.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  function getStatusPill(): {
    tone: 'neutral' | 'syncing' | 'info' | 'success' | 'warning' | 'danger';
    label: string;
    onClick?: () => void;
  } {
    if (!hydrated) return { tone: 'neutral', label: '' };
    if (!isConfigured) {
      return { tone: 'neutral', label: t.statusUnconfigured, onClick: handleOpenSettings };
    }
    if (isBusy) return { tone: 'syncing', label: t.statusSyncing };
    if (syncStatus.state === 'error') {
      const authFailure =
        isAuthFailureCode(syncStatus.errorCode) || syncStatus.errorCode === 'MISSING_TOKEN';
      const gistMissing =
        syncStatus.errorCode === 'NOT_FOUND' || syncStatus.errorCode === 'MISSING_GIST';
      return {
        tone: 'danger',
        label: authFailure
          ? t.statusAuthError
          : gistMissing
            ? t.statusGistNotFound
            : t.statusError,
        onClick: authFailure || gistMissing ? handleOpenSettings : () => sendAction({ action: 'sync' })
      };
    }
    if (syncStatus.state === 'shrinkage') return { tone: 'danger', label: t.statusShrinkage };
    if (syncStatus.state === 'conflict') return { tone: 'warning', label: t.statusConflict };
    if (syncStatus.state === 'remote_ahead') {
      return {
        tone: 'info',
        label: t.statusRemoteAhead,
        onClick: () => sendAction({ action: 'download' })
      };
    }
    if (syncStatus.state === 'dirty') {
      return {
        tone: 'warning',
        label: t.statusDirty,
        onClick: () => sendAction({ action: 'sync' })
      };
    }
    if (syncStatus.lastSyncedAt) {
      return {
        tone: 'success',
        label: t.statusSynced(formatRelativeTime(syncStatus.lastSyncedAt, locale, nowTick))
      };
    }
    return { tone: 'neutral', label: t.statusReady };
  }

  const statusPill = getStatusPill();
  const scheduledCountdown = formatCountdown(syncStatus.autoSyncScheduledAt, locale, nowTick);

  const primaryActionLabel = !isConfigured
    ? t.setupSyncCta
    : isBusy
      ? t.syncingLabel
      : syncStatus.state === 'shrinkage'
        ? t.statusShrinkage
        : syncStatus.state === 'conflict'
          ? t.syncResolve
          : syncStatus.state === 'remote_ahead'
            ? t.syncPullRemote
            : syncStatus.state === 'dirty'
              ? t.syncPushChanges
              : t.syncNow;

  const listHeading = deferredQuery.trim()
    ? searchResult.total > 0
      ? t.searchMatched(searchResult.matches.length, searchResult.total)
      : t.searchEmpty
    : selectedFolder
      ? t.folderHeading(
          folderFacets.find(f => f.path === selectedFolder)?.label ?? selectedFolder,
          searchResult.matches.length,
          searchResult.total
        )
      : t.recentHeading(recentBookmarks.length, allRecentBookmarks.length);

  const folderStripOverflowClass =
    folderStripOverflow.left && folderStripOverflow.right
      ? 'has-overflow-both'
      : folderStripOverflow.right
        ? 'has-overflow-right'
        : folderStripOverflow.left
          ? 'has-overflow-left'
          : '';

  const emptyText = isFiltering ? t.searchEmpty : t.emptyLibrary;

  return (
    <div className="popup-shell">
      <header className="popup-header">
        <div className="brand-group">
          <img src="/icon/32.png" alt="Re:Mark" className="brand-icon" />
          <h1>Re:Mark</h1>
          {hydrated &&
            (statusPill.onClick ? (
              <button
                type="button"
                className={`status-pill clickable ${statusPill.tone}`}
                title={statusPill.label}
                onClick={statusPill.onClick}
              >
                <span className={`status-dot ${statusPill.tone === 'syncing' ? 'pulse-dot' : ''}`} />
                <span className="status-label">{statusPill.label}</span>
              </button>
            ) : (
              <span className={`status-pill ${statusPill.tone}`} title={statusPill.label}>
                <span className={`status-dot ${statusPill.tone === 'syncing' ? 'pulse-dot' : ''}`} />
                <span className="status-label">{statusPill.label}</span>
              </span>
            ))}
        </div>

        <div className="header-actions">
          {hydrated && isConfigured && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => sendAction({ action: 'refresh', force: true })}
              disabled={!settings.gistId || isBusy}
              title={t.refreshTitle}
              aria-label={t.refreshTitle}
            >
              <Icons.Refresh size={15} spinning={pendingAction === 'refresh'} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={handleOpenSettings}
            title={t.settingsTitle}
            aria-label={t.settingsTitle}
          >
            <Icons.Settings size={15} />
          </button>
        </div>
      </header>

      <section className="search-bar-wrap">
        <div className="search-field">
          <span className="search-icon">
            <Icons.Search size={15} />
          </span>
          <input
            ref={searchInputRef}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-controls={visibleItems.length > 0 ? BOOKMARK_LISTBOX_ID : undefined}
            aria-activedescendant={safeActiveIndex >= 0 ? `bm-opt-${safeActiveIndex}` : undefined}
            aria-expanded={visibleItems.length > 0}
            aria-label={t.searchPlaceholder}
            value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)}
            placeholder={t.searchPlaceholder}
            autoComplete="off"
            spellCheck={false}
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label={t.clearSearch}
            >
              <Icons.Close size={13} />
            </button>
          )}
        </div>

        {folderFacets.length > 0 && (
          <div
            ref={folderStripRef}
            className={`folder-strip ${folderStripOverflowClass}`}
            role="group"
            aria-label={t.tabRecent}
            onWheel={handleFolderStripWheel}
          >
            <button
              type="button"
              aria-pressed={!selectedFolder}
              className={`folder-chip ${!selectedFolder ? 'active' : ''}`}
              onClick={() => handleSelectFolder('')}
            >
              <Icons.Clock size={12} />
              <span>{t.tabRecent}</span>
            </button>
            {folderFacets.map(facet => {
              const active = selectedFolder === facet.path;
              return (
                <button
                  key={facet.path}
                  type="button"
                  aria-pressed={active}
                  className={`folder-chip ${active ? 'active' : ''}`}
                  title={facet.path}
                  onClick={() => handleSelectFolder(active ? '' : facet.path)}
                >
                  <Icons.Folder size={12} />
                  <span className="folder-chip-label">{facet.label}</span>
                  <span className="folder-chip-count">{facet.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {hydrated && (
        <StatusBanners
          locale={locale}
          t={t}
          nowTick={nowTick}
          isConfigured={isConfigured}
          isBusy={isBusy}
          pendingAction={pendingAction}
          syncStatus={syncStatus}
          counts={counts}
          showDownloadConfirm={showDownloadConfirm}
          onOpenSettings={handleOpenSettings}
          onSyncAction={sendAction}
          onCancelDownloadConfirm={handleCancelDownloadConfirm}
        />
      )}

      <BookmarkList
        listId={BOOKMARK_LISTBOX_ID}
        items={visibleItems}
        heading={listHeading}
        emptyText={emptyText}
        isLoaded={indexLoaded}
        remainingCount={remainingCount}
        activeIndex={safeActiveIndex}
        isKeyboardNav={keyboardNavActive}
        hasBottomFade={listHasBottomFade}
        copiedId={copiedBookmarkId}
        highlightPattern={highlightPattern}
        listRef={resultListRef}
        t={t}
        onActivate={handlePointerActivate}
        onOpen={handleOpenBookmark}
        onCopyUrl={handleCopyUrl}
        onLoadMore={handleLoadMore}
      />

      <footer className="sync-dock">
        <div className="dock-meta-row">
          <div className="dock-counts">
            {isConfigured ? (
              <>
                <span>{t.localCountShort(counts.local)}</span>
                <span className="dock-sep">·</span>
                <span>{t.remoteCountShort(counts.remote)}</span>
              </>
            ) : (
              <span>{t.localCountOnly(counts.local)}</span>
            )}
          </div>

          <div className="dock-meta-right">
            {undoMeta && (
              <button
                type="button"
                className="dock-undo-btn"
                onClick={() => sendAction({ action: 'undo' })}
                disabled={isBusy}
              >
                <Icons.Undo size={12} />
                <span>{t.undoLabel}</span>
              </button>
            )}
            <button type="button" className="dock-auto-pill" onClick={handleOpenSettings}>
              <span className={`footer-dot ${settings.autoSync && isConfigured ? 'active' : ''}`} />
              <span>
                {!isConfigured
                  ? t.unconfiguredHint
                  : settings.autoSync
                    ? scheduledCountdown
                      ? t.autoSyncScheduled(scheduledCountdown)
                      : t.autoSyncOn(settings.syncDelay)
                    : t.autoSyncOff}
              </span>
            </button>
          </div>
        </div>

        <div className="dock-actions">
          <button
            type="button"
            className="primary-sync-btn"
            onClick={() => {
              if (!isConfigured) {
                handleOpenSettings();
              } else if (syncStatus.state === 'conflict') {
                sendAction({ action: 'merge' });
              } else if (syncStatus.state === 'remote_ahead') {
                sendAction({ action: 'download' });
              } else {
                sendAction({ action: 'sync' });
              }
            }}
            disabled={!hydrated || (isConfigured && (isBusy || syncStatus.state === 'shrinkage'))}
          >
            {!isConfigured ? (
              <Icons.Github size={14} />
            ) : isBusy ? (
              <Icons.Spinner size={14} />
            ) : (
              <Icons.Refresh size={14} />
            )}
            <span>{primaryActionLabel}</span>
          </button>

          <div className="more-menu-wrap" ref={moreMenuRef}>
            <button
              ref={moreBtnRef}
              type="button"
              className="more-btn"
              onClick={() => setShowMoreMenu(prev => !prev)}
              aria-label={t.moreActions}
              aria-haspopup="menu"
              aria-expanded={showMoreMenu}
              title={t.moreActions}
            >
              <Icons.More size={16} />
            </button>

            {showMoreMenu && (
              <div className="popover-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={
                    !hydrated ||
                    !isConfigured ||
                    isBusy ||
                    syncStatus.state === 'conflict' ||
                    syncStatus.state === 'shrinkage'
                  }
                  onClick={() => sendAction({ action: 'upload' })}
                >
                  <Icons.Upload size={14} />
                  <span>{t.menuForceUpload}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={!isConfigured || !settings.gistId || isBusy}
                  onClick={() => {
                    setShowMoreMenu(false);
                    if (counts.local > 0) setShowDownloadConfirm(true);
                    else sendAction({ action: 'download' });
                  }}
                >
                  <Icons.Download size={14} />
                  <span>{t.menuDownload}</span>
                </button>
                <div className="popover-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={exporting}
                  onClick={() => handleExport('json')}
                >
                  <Icons.Database size={14} />
                  <span>{t.menuExportJson}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={exporting}
                  onClick={() => handleExport('html')}
                >
                  <Icons.External size={14} />
                  <span>{t.menuExportHtml}</span>
                </button>
                {settings.gistId && (
                  <>
                    <div className="popover-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        browser.tabs.create({ url: getGistHtmlUrl(settings.gistId) }).catch(err => {
                          pushToast(
                            'error',
                            err instanceof Error ? err.message : getSyncErrorMessage('UNKNOWN', locale)
                          );
                        });
                      }}
                    >
                      <Icons.Github size={14} />
                      <span>{t.menuOpenGist}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </footer>

      {toast && (
        <div className="floating-toast-host" aria-live="polite">
          <div className={`floating-toast ${toast.tone}`} role="status">
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}
