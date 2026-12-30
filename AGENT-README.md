# Re:Mark Agent Notes

## Architecture

Re:Mark is a pure browser extension (`extension/`) built with WXT, React 19, and TypeScript. It syncs native browser bookmarks through a private GitHub Gist (`bookmarks.json`) with ETag-based remote refresh, configurable silent auto-pull, true 3-way conflict merge, incremental tree updates, shrinkage protection, one-click Undo, instant Popup + Omnibox search, and JSON/Netscape HTML backup/restore.

There is no Web application and no AI/Jina enrichment pipeline.

```text
Popup UI (popup/App.tsx)        Options UI (options/App.tsx)       Omnibox (`rm <query>`)
  |  App Shell search/filters      |  2-col settings & Gist picker    |  address-bar search
  |  smart sync/diff/undo          |  backup/restore & activity log   |
  v                                v                                  v
Background Service Worker (entrypoints/background.ts)
  ├─ runExclusive() serialized operation queue (sync, check, pull, upload, merge, restore, undo, clear, storage change)
  ├─ debounced bookmark change observer (500ms) + import/mutation suppression window
  ├─ alarms: auto-sync upload, periodic remote-check (ETag 304), transient retry backoff
  ├─ bookmarks.ts (cross-browser root IDs, incremental tree sync w/ bounded concurrency, fast URL parse, Top-K recents, facets)
  ├─ bookmarkFingerprint.ts (reused TextEncoder + SHA-256 hex digest over canonical root-role tree)
  ├─ bookmarkMerge.ts (true 3-way merge using baseBookmarkSnapshot + diff preview)
  ├─ gist.ts (ETag conditional fetch, single-request atomic create, parallel auth+Gist check, RFC 9110 Retry-After, per_page=100 discovery)
  ├─ messaging.ts (discriminated BackgroundRequest typed message sender)
  ├─ backup.ts (JSON + Netscape HTML export/parse/download)
  ├─ favicon.ts (WXT typed Chrome offline `/_favicon/` gated by manifest permission + deterministic monogram fallback)
  └─ storage.ts (batched bootstrap reads, atomic commitStorageBatch, normalized settings, SyncStatusRecord, base/undo snapshots, 25-entry syncLogs)
```

## File Responsibility Map

- `extension/wxt.config.ts`: Dynamic WXT manifest config (`imports: false`, Vite 8 + `@vitejs/plugin-react` 6 Oxc + LightningCSS); minimal permissions (`storage`, `bookmarks`, `notifications`, `alarms`, plus `favicon` on non-Firefox builds), GitHub-only `host_permissions`, `omnibox` (`rm`), and `commands` (`_execute_action` MV3 / `_execute_browser_action` MV2, `Alt+Shift+B`).
- `extension/src/types.ts`: Domain types (`BookmarkItem`, `SearchableBookmarkItem`, `SyncData`, `Settings`, `LanguagePreference`, `SyncStatusRecord`, `SyncDiffPreview`, `ShrinkageGuardInfo`, `SyncLogEntry`, `UndoSnapshotMeta`, `UndoSnapshotRecord`, `DiscoveredGist`, `SyncErrorCode`, `GitHubConnectionResult`, `BackgroundRequest`, `BackgroundActionResponse`).
- `extension/src/styles/tokens.css`: Shared light/dark CSS design tokens (`#4f46e5`/`#6366f1` accent, inner highlights, thin scrollbars, favicon/monogram styles) with `@media (prefers-color-scheme: dark)` pre-paint fallback.
- `extension/src/components/Icons.tsx`, `FaviconBadge.tsx`, `HighlightedText.tsx`: Shared memoized UI primitives (SVG icons, offline favicon/monogram badge, multi-token match highlighter).
- `extension/src/utils/messaging.ts`: Strongly typed `sendBackgroundMessage(request: BackgroundRequest)` wrapper around `browser.runtime.sendMessage`.
- `extension/src/utils/gist.ts`: GitHub Gist CRUD (`createGist` with atomic initial payload, `fetchGist`, `fetchGistConditional` with `If-None-Match` / `304`, `updateGist` returning ETag, `discoverRemarkGists` with `per_page=100`), parallel `testGitHubConnection`, RFC 9110 numeric + HTTP-date `Retry-After` parsing, `getGistHtmlUrl`, and `GistError` / `isTransientFailureCode`.
- `extension/src/utils/bookmarks.ts`: Cross-browser root mapping (Chrome `1/2/3` and Firefox `toolbar_____`/`unfiled_____`/`menu________`/`mobile______`), fast-path HTTP(S) URL parsing with `URL.parse` fallback, precomputed search index (sort-free folder-only fast path), bounded Top-K recents & folder facets, batched removal, and incremental tree synchronization (`syncLocalBookmarksIncremental`) with cursor pools, index-map tracking, and bounded sibling-folder concurrency.
- `extension/src/utils/bookmarkFingerprint.ts`: Canonical logical tree serialization and single-pass SHA-256 fingerprinting with reused `TextEncoder` and `Uint8Array.toHex()` / lookup-table encoding.
- `extension/src/utils/bookmarkMerge.ts`: True 3-way merge (`mergeBookmarkItems(local, remote, baseSnapshot?)`) respecting deletions on both sides without redundant recursive cloning, plus `computeSyncDiffPreview()`.
- `extension/src/utils/backup.ts`: JSON and Netscape HTML backup payload building, strict import validation (`parseAnyBackupFile`), and download helpers.
- `extension/src/utils/favicon.ts`: WXT-typed Chrome `/_favicon/` offline URL helper gated on manifest `favicon` permission plus deterministic domain monogram fallback.
- `extension/src/utils/storage.ts`: Single-IPC batched bootstrap readers (`getPopupBootstrapState`, `getOptionsBootstrapState`), atomic `commitStorageBatch()`, normalized settings read/write (`syncDelay` 1–60, `autoPull` default `true`, `remoteCheckInterval` `0` or `5–180`, `theme`, `language`), `SyncStatusRecord`, `baseBookmarkSnapshot`, `undoBookmarkSnapshot` + meta, `syncLogs` (ring buffer max 25), `resetRemoteSyncTracking()`, one-time legacy `storage.sync` migration, and legacy AI key cleanup.
- `extension/src/utils/syncState.ts`: Pure local change, upload skip (`hasGistId`-aware), remote conflict, and `shouldTriggerShrinkageGuard()` helpers.
- `extension/src/utils/themes.ts`: `system | light | dark` theme normalization and DOM application.
- `extension/src/utils/i18n.ts`: Shared locale resolution (`resolveLocale` supporting `auto | en | zh`), localized `SyncErrorCode` messages, countdown and relative time formatting.
- `extension/src/entrypoints/background.ts`: Typed `BackgroundRequest` router, serialized smart `sync` (reusing precomputed tree/fingerprint/remote fetch into upload), `checkRemote` / `upload` / `download` / `merge` / `restore` / `undo` / `clear` handlers, `bookmarks.onImportBegan`/`onImportEnded` suppression, atomic storage batch commits, `storage.onChanged` serializer (with `lastAutoCreatedGistId` guard), ETag periodic check & transient backoff retry alarms, high-contrast badge management (`action` + `browserAction` + `setBadgeTextColor`), clickable notifications with cooldown, and Omnibox `rm` listener.
- `extension/src/entrypoints/popup/`: React 19.3 `<StrictMode>` fixed `400×520` App Shell (`App.tsx`, `copy.ts`, `style.css`, `components/BookmarkList.tsx`, `components/StatusBanners.tsx`) with single-IPC hydration, auto-focused `useDeferredValue` search, `content-visibility: auto` list rows, Recent/folder filter chips, hover Copy/Open actions, memoized inline banners with stable callbacks, single primary smart Sync dock + More menu + Undo chip, and fixed floating toast.
- `extension/src/entrypoints/options/`: React 19.3 `<StrictMode>` full-tab 2-column settings workbench (`App.tsx`, `copy.ts`, `style.css`, `components/SyncActivitySection.tsx`) with single-IPC hydration, `<Activity>` tab state preservation, `useEffectEvent` keyboard/unload listeners, top diagnostic banner, existing Gist discovery, Save & Sync Now flow, preset delay/interval chips, `autoPull` switch, instant-save theme & language selectors, shortcut reference, Undo & JSON/HTML backup/restore, 25-entry Sync Activity Log, inline 2-step danger zone, and floating save dock.

## Commands

Requires Node.js `>=22.12.0` and Bun (`>=1.5.0`). Run from `extension/`:

```bash
bun test
bun run build          # Chrome MV3 -> .output/chrome-mv3
bun run build:firefox  # Firefox MV2 -> .output/firefox-mv2
bunx tsc --noEmit
```

`extension/tsconfig.json` extends WXT's generated `.wxt/tsconfig.json`; run a build or `bunx wxt prepare` before standalone type checking in a fresh checkout.

## Data & Persistence

- Settings, `syncStatus`, `syncLogs` (last 25 entries), `baseBookmarkSnapshot`, `undoBookmarkSnapshot` (+ `undoBookmarkSnapshotMeta`), `gistEtag`, and baseline tracking keys (`baseRemoteUpdatedAt`, `remoteUpdatedAt`, `baseLocalFingerprint`, `baseBookmarkCount`, `autoSyncRetryCount`) live exclusively in `browser.storage.local`.
- Gist file remains `bookmarks.json` (written as compact JSON with version `3.0`). Legacy `2.x` Gist files remain readable; legacy `ai`/`aiFailed` fields are ignored on restore/merge.
- Legacy `storage.sync` migration runs at most once (`legacySyncMigrated: true`) so clearing local credentials never resurrects old tokens.
- Changing `gistId` manually in Settings triggers `resetRemoteSyncTracking()` inside the background `runExclusive` queue; first-upload automatic Gist creation skips this reset via `lastAutoCreatedGistId`.

## Error Taxonomy & Recovery

`SyncErrorCode` in `src/types.ts` and `src/utils/gist.ts`:

- `AUTH_EXPIRED` (`401`), `PERMISSION_DENIED` (`403` non-rate-limit), `NOT_FOUND` (`404`): persisted to `syncStatus`, cancel pending auto-sync and retry alarms, show red `×` badge, send deduplicated clickable notification opening Options, and display inline Popup/Options error banner with direct Settings action.
- `REMOTE_CONFLICT`: persisted to `syncStatus` with `conflict` summary and `SyncDiffPreview`, show amber `↻` badge, surface inline 3-way resolution (`merge`, `download`, forced `upload`).
- `SHRINKAGE_GUARD`: triggered before automatic or normal upload when local bookmarks dropped sharply (`≥30%` with `≥10` baseline, or wiped to `0` from `≥5`); shows amber `!` badge and requires explicit user confirmation (`forceShrinkage`) or remote pull.
- `RATE_LIMITED` (`429` / `403` with `x-ratelimit-remaining: 0`), `NETWORK_ERROR` (`5xx` / timeout / offline): preserve error badge and status; schedule bounded exponential backoff retries (`retry-sync-bookmarks`) without clearing dirty state.
- Never swallow `fetchGist` errors before `updateGist` (doing so bypasses conflict detection).
- Clearing local bookmarks must never schedule an auto-sync upload that wipes the remote Gist.
