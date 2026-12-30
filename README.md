<!-- AI AGENTS: When modifying this project, keep AGENT-README.md in sync. -->

<div id="readme-top"></div>

# Re:Mark

[English](./README.md) | [简体中文](./README.zh-CN.md)

> **Pure native browser bookmark sync and instant search backed by your private GitHub Gist.** Sync bookmarks across Chrome, Edge, and Firefox without vendor lock-in, third-party servers, or broad website permissions.

---

## Table of Contents

- [Features](#features)
- [Quickstart](#quickstart)
- [Usage](#usage)
- [Configuration](#configuration)
- [Privacy & Permissions](#privacy--permissions)
- [License](#license)
- [For AI Agents](#for-ai-agents)

## Features

- **Native Bookmarks First**: Operates directly on your browser's native bookmark tree across Chrome, Edge, and Firefox with dynamic cross-browser root mapping and incremental tree updates that preserve existing node IDs and timestamps.
- **Smart Private Gist Sync & Auto-Refresh**: Uses HTTP `If-None-Match` (`304 Not Modified`) ETag checks on startup, popup open (60s TTL), and configurable intervals (`15`/`30`/`60` min) without burning GitHub rate limits. Silently auto-pulls newer remote changes by default (toggleable in Settings) and supports one-click **Sync**, **Find Existing Gists** discovery, and exponential-backoff retries on transient network/rate-limit errors.
- **True 3-Way Merge & Safety Guards**: Tracks the last synced base snapshot so deletions on either side are honored instead of resurrected, previews added/removed/changed items inline before merging, pauses destructive uploads on sudden large shrinkage (≥30% drop or full wipe), and saves a one-click **Undo** snapshot before every pull, merge, restore, or clear.
- **Reliable Error & Token Alerts**: Classifies `401` expired tokens, `403` missing scopes, `404` missing Gists, rate limits, shrinkage guards, and network failures—keeping toolbar status badges accurate (`×`, `!`, `↻`, `↓`), logging the last 25 sync events, and notifying you with a direct link to Settings.
- **Fast Search Everywhere (Popup + Omnibox)**: Fixed App Shell popup with auto-focused multi-keyword search, Recent & folder filter chips, offline favicons (Chrome/Edge) or deterministic domain monograms (Firefox), hover Copy/Open actions, keyboard navigation (`↑`/`↓`, `Enter`, `Cmd/Ctrl+Enter`), global shortcut (`Alt+Shift+B`), and address-bar `rm <query>` Omnibox search.
- **Portable JSON & Netscape HTML Backups**: Export and import both Re:Mark JSON snapshots and standard browser Netscape HTML bookmark files with strict pre-restore validation.
- **Adaptive UI & Language**: High-contrast minimalist interface with instant-apply **System / Light / Dark** themes and **Auto / English / 简体中文** language switching.

## Quickstart

### Prerequisites

- Node.js `>=22.12.0 <23`
- [Bun](https://bun.sh) `>=1.1`

### Installation

#### Option 1: Chrome Web Store

Install directly from [Chrome Web Store - Re:Mark](https://chromewebstore.google.com/detail/remark/pddjamjepimjeemnpmbhgcfkbkplnfkk).

#### Option 2: Build from Source

```bash
git clone https://github.com/mgrsc/Re-Mark.git
cd Re-Mark/extension
bun install
bun run build          # Chrome / Edge -> extension/.output/chrome-mv3
bun run build:firefox  # Firefox       -> extension/.output/firefox-mv2
```

- **Chrome / Edge**: Open `chrome://extensions/` (or `edge://extensions/`), enable **Developer mode**, click **Load unpacked**, and select `extension/.output/chrome-mv3`.
- **Firefox**: Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `extension/.output/firefox-mv2/manifest.json`.

### Verify Build & Tests

```bash
cd extension
bun test
bunx tsc --noEmit
```

## Usage

1. Open **Re:Mark Settings** from the popup gear icon (or press `Alt+Shift+B` to open the popup anytime).
2. Create a GitHub Personal Access Token with the `gist` scope (or a Fine-grained token with **Gists: Read and write** permission) and paste it into **GitHub Token**.
3. Leave **Gist ID** empty to auto-create a private Gist on your first upload, click **Find Existing Gists** to pick an existing Re:Mark Gist, or paste a Gist ID manually.
4. Click **Test Connection** to verify credentials and Gist access, then click **Save Changes** (or **Save & Sync Now**).
5. Open the Re:Mark popup (`Alt+Shift+B`) to search bookmarks immediately, filter by recent items or folders, trigger one-click **Sync**, or type `rm <query>` directly in the browser address bar.

## Configuration

All settings are stored locally in `browser.storage.local`:

| Setting | Default | Description |
|---|---|---|
| `githubToken` | `""` | GitHub PAT with `gist` access (never leaves your browser except to call GitHub APIs) |
| `gistId` | `""` | Optional existing Gist ID; auto-generated on first upload when empty |
| `autoSync` | `false` | Automatically uploads after debounced local bookmark changes |
| `syncDelay` | `5` | Wait time in minutes (`1`–`60`) before auto-uploading after the last edit |
| `autoPull` | `true` | Automatically applies newer remote changes incrementally when there are no local edits; disable to show a badge alert only |
| `remoteCheckInterval` | `15` | Periodic ETag remote check interval in minutes (`0` to disable, or `5`–`180`) |
| `theme` | `"system"` | UI appearance: `system`, `light`, or `dark` (applied immediately) |
| `language` | `"auto"` | UI language: `auto` (browser locale), `en`, or `zh` (applied immediately) |

## Privacy & Permissions

See [extension/PRIVACY.md](./extension/PRIVACY.md) for the full privacy policy. Re:Mark requests only `bookmarks`, `storage`, `alarms`, `notifications`, `favicon` (Chrome/Edge local offline cache only), `omnibox` (`rm` local search), and host access to `api.github.com` and `gist.githubusercontent.com`.

## License

[MIT](LICENSE)

## For AI Agents

See [AGENT-README.md](./AGENT-README.md) for architecture, module contracts, error taxonomy, and verification commands.
