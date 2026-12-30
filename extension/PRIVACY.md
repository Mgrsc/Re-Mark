# Re:Mark – Privacy Policy

_Last updated: 2026-12-30_

This policy describes how the Re:Mark browser extension handles your data. Re:Mark is designed to keep your bookmarks and credentials strictly under your control.

## What the extension accesses
- **Bookmarks content and structure**: Read and incrementally update your browser bookmark tree to support smart sync, upload, pull, 3-way conflict merge, local Popup & Omnibox search, JSON/HTML backup & restore, one-click Undo, clear, and optional auto-sync/auto-pull.
- **Local settings, snapshots, and activity history**: GitHub Token, optional Gist ID, auto-sync/auto-pull toggles and intervals, theme & language preferences, bookmark counts, ETag metadata, base/undo bookmark snapshots, and the most recent 25 sync activity entries.

## Where data is stored
- **Locally only**: Settings, credentials, sync state, activity logs, and base/undo snapshots are stored strictly in `browser.storage.local`. They are never sent to the developer.
- **Your own GitHub Gist**: Bookmarks are uploaded to or downloaded from your own private GitHub Gist (`bookmarks.json`) only when you trigger sync or enable auto-sync / remote refresh.

## Data sharing and third parties
- Re:Mark does **not** send any data to the developer, analytics providers, ad networks, or AI services.
- Network requests go exclusively to GitHub (`https://api.github.com/*` and `https://gist.githubusercontent.com/*`) using the token you provide.
- Bookmark icons on Chrome/Edge use the browser's built-in offline favicon cache (`/_favicon/`); Re:Mark never fetches favicons from external domains. Firefox uses locally rendered domain monograms.

## Permissions and necessity
- **bookmarks**: Read and incrementally update your native bookmark tree for sync, merge, search, backup, undo, and clear.
- **storage**: Store your settings, GitHub token, snapshots, sync logs, and sync status locally.
- **alarms**: Schedule delayed auto-sync uploads, periodic ETag remote checks, and bounded retries after transient network/rate-limit errors.
- **notifications**: Alert you about sync failures, remote conflicts, shrinkage safety guards, and expired/invalid GitHub tokens.
- **favicon** _(Chrome / Edge only)_: Display cached site icons in the popup strictly from the browser's local offline cache without making any network requests.
- **omnibox (`rm`)**: Search your local bookmarks directly from the browser address bar without leaving your device.
- **Host permissions**: Strictly limited to `https://api.github.com/*` and `https://gist.githubusercontent.com/*`. Re:Mark does not request broad website permissions (`https://*/*`).

## Your choices and controls
- You choose whether to configure a GitHub Token, enable auto-sync or auto-pull, adjust remote refresh intervals (or turn them off), export JSON/HTML backups, undo recent changes, clear local bookmarks, or uninstall the extension at any time.
- Revoking your GitHub Token or deleting the Gist immediately stops remote access. Uninstalling the extension deletes all local storage.

## Changes to this policy
Updates will be published in this file. Continued use after changes constitutes acceptance.

## Contact
For privacy questions, please open an issue in the project repository.
