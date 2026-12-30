<div align="center">

<img alt="Re:Mark logo" src="./extension/public/icon/128.png" width="80">

# Re:Mark

**Cross-browser native bookmark sync and instant search backed by your private GitHub Gist.**

[![Release](https://img.shields.io/github/v/release/Mgrsc/Re-Mark?style=flat-square)](https://github.com/Mgrsc/Re-Mark/releases)
[![Build](https://img.shields.io/github/actions/workflow/status/Mgrsc/Re-Mark/build-extension.yml?style=flat-square&label=build)](https://github.com/Mgrsc/Re-Mark/actions/workflows/build-extension.yml)
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/pddjamjepimjeemnpmbhgcfkbkplnfkk?style=flat-square&label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/remark/pddjamjepimjeemnpmbhgcfkbkplnfkk)

**English** · [简体中文](./README.zh-CN.md)

</div>

**Re:Mark** syncs and searches native browser bookmarks across Chrome, Edge, and Firefox using your own private GitHub Gist—with no third-party servers, no vendor lock-in, and no broad website permissions.

## Features

- **Native Bookmarks First:** Operates directly on Chrome, Edge, and Firefox bookmark trees with cross-browser root mapping and incremental updates that preserve node IDs and timestamps.
- **ETag-Aware Private Gist Sync:** Checks remote changes on startup, popup open (60s TTL), and configurable intervals via HTTP `If-None-Match` (`304 Not Modified`), with silent auto-pull, existing Gist discovery, and bounded retries.
- **True 3-Way Merge & Safety Guards:** Tracks the last synced base snapshot to honor deletions on either side, previews diffs before merging, blocks accidental large shrinkage (≥30% drop or full wipe), and saves a one-click **Undo** snapshot before destructive actions.
- **Actionable Error & Token Alerts:** Classifies `401` expired tokens, `403` missing scopes, `404` missing Gists, rate limits, and network errors with toolbar badges (`×`, `!`, `↻`, `↓`), a 25-entry activity log, and direct notifications to Settings.
- **Instant Popup & Omnibox Search:** Fixed popup with auto-focused multi-keyword search, Recent & folder filter chips, offline favicons (Chrome/Edge) or domain monograms (Firefox), keyboard navigation (`Alt+Shift+B`), and address-bar `rm <query>` search.
- **Portable Backups:** Export and restore Re:Mark JSON snapshots or standard Netscape HTML bookmark files with pre-restore validation.
- **Adaptive UI & Localization:** Instant-apply **System / Light / Dark** themes and **Auto / English / 简体中文** language switching.

## Quick Start

### Install

- **Chrome / Edge:** Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/remark/pddjamjepimjeemnpmbhgcfkbkplnfkk), or download `remark-chrome.zip` from [GitHub Releases](https://github.com/Mgrsc/Re-Mark/releases/latest).
- **Firefox (`>= 109.0`):** Download `remark-firefox.zip` from [GitHub Releases](https://github.com/Mgrsc/Re-Mark/releases/latest).

<details>
<summary>Manual load steps for release archives</summary>

1. Unzip the downloaded archive (`remark-chrome.zip` or `remark-firefox.zip`).
2. **Chrome / Edge:** Open `chrome://extensions/` (or `edge://extensions/`), enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.
3. **Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json` inside the unzipped folder.

</details>

### Connect GitHub Gist

1. Press `Alt+Shift+B` to open Re:Mark and click the gear icon to open **Settings**.
2. Create a GitHub Personal Access Token with the `gist` scope (or a Fine-grained token with **Gists: Read and write**) and paste it into **GitHub Token**.
3. Leave **Gist ID** empty to create a private Gist automatically on first upload, or click **Find Existing Gists** on a second browser to select an existing one.
4. Click **Test Connection**, then **Save & Sync Now**.

## Usage

- **Quick search popup:** Press `Alt+Shift+B`, type keywords, filter by **Recent** or folder chips, and navigate with `↑` / `↓`, `Enter` (open), or `Cmd/Ctrl+Enter` (open in background).
- **Address-bar search:** Type `rm <query>` in the browser Omnibox to jump straight to matching local bookmarks.
- **Manual sync & recovery:** Trigger one-click **Sync** from the popup, resolve 3-way conflicts with inline diff previews, or use **Undo** after any pull, merge, restore, or clear.
- **Backup & migration:** Export or import JSON snapshots and Netscape HTML bookmark files from **Settings**.

## Configuration

All settings are stored locally in `browser.storage.local`.

| Setting | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `githubToken` | Yes | `""` | GitHub token with `gist` access (sent only to GitHub APIs) |
| `gistId` | No | `""` | Target Gist ID; auto-created as a private Gist on first upload if empty |
| `autoSync` | No | `false` | Automatically uploads after debounced local bookmark changes |
| `syncDelay` | No | `5` | Debounce delay in minutes (`1`–`60`) before auto-uploading |
| `autoPull` | No | `true` | Incrementally pulls newer remote changes when there are no local edits; disable for badge alerts only |
| `remoteCheckInterval` | No | `15` | Periodic ETag check interval in minutes (`0` to disable, or `5`–`180`) |
| `theme` | No | `"system"` | UI theme: `system`, `light`, or `dark` |
| `language` | No | `"auto"` | UI language: `auto` (browser locale), `en`, or `zh` |

## Privacy & Permissions

Re:Mark stores settings, tokens, snapshots, and sync logs strictly in `browser.storage.local` and communicates only with `https://api.github.com/*` and `https://gist.githubusercontent.com/*`. It requests only `bookmarks`, `storage`, `unlimitedStorage`, `alarms`, `notifications`, `omnibox` (`rm`), and `favicon` (Chrome/Edge offline cache only).

Read the full privacy policy in [extension/PRIVACY.md](./extension/PRIVACY.md).

## Development

Requires Node.js `>= 22.12.0` and [Bun](https://bun.sh) `>= 1.1`.

```bash
git clone https://github.com/Mgrsc/Re-Mark.git
cd Re-Mark/extension
bun install
bun test
bunx tsc --noEmit
bun run build          # Chrome / Edge -> extension/.output/chrome-mv3
bun run build:firefox  # Firefox       -> extension/.output/firefox-mv2
```

For architecture details, module contracts, error taxonomy, and contributor references, see [AGENT-README.md](./AGENT-README.md).
