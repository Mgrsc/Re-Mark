import type { BookmarkItem, BookmarkRootRole, SyncData } from '../types';
import {
  buildChildrenMap,
  DEFAULT_ROOT_TITLES,
  resolveExactRootRoleByTitle,
  resolveRootRole,
  ROOT_ROLE_ORDER
} from './bookmarks';
import { SYNC_DATA_VERSION } from './gist';

export const MAX_BACKUP_IMPORT_BYTES = 16 * 1024 * 1024;
export const MAX_BACKUP_TREE_DEPTH = 128;

function assertSafeTreeDepth(items: BookmarkItem[]): void {
  const parentById = new Map<string, string | undefined>();
  for (const item of items) {
    parentById.set(item.id, item.parentId);
  }
  const depthCache = new Map<string, number>();

  for (const item of items) {
    if (depthCache.has(item.id)) continue;
    const chain: string[] = [];
    const seen = new Set<string>();
    let current: string | undefined = item.id;
    let baseDepth = 0;

    while (current !== undefined) {
      const cached = depthCache.get(current);
      if (cached !== undefined) {
        baseDepth = cached;
        break;
      }
      if (seen.has(current)) {
        break;
      }
      seen.add(current);
      chain.push(current);
      if (chain.length > MAX_BACKUP_TREE_DEPTH) {
        throw new Error(`Backup folder nesting exceeds maximum depth (${MAX_BACKUP_TREE_DEPTH})`);
      }
      current = parentById.get(current);
    }

    for (let index = chain.length - 1; index >= 0; index -= 1) {
      baseDepth += 1;
      if (baseDepth > MAX_BACKUP_TREE_DEPTH) {
        throw new Error(`Backup folder nesting exceeds maximum depth (${MAX_BACKUP_TREE_DEPTH})`);
      }
      depthCache.set(chain[index]!, baseDepth);
    }
  }
}

export function buildBackupPayload(items: BookmarkItem[], browserInfo?: string): SyncData {
  return {
    version: SYNC_DATA_VERSION,
    updatedAt: Date.now(),
    browser: browserInfo ?? (typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown'),
    items: items.map(sanitizeBookmarkItem)
  };
}

export function sanitizeBookmarkItem(raw: BookmarkItem): BookmarkItem {
  return {
    id: String(raw.id),
    parentId: typeof raw.parentId === 'string' && raw.parentId ? raw.parentId : undefined,
    rootRole:
      raw.rootRole === 'bar' ||
      raw.rootRole === 'other' ||
      raw.rootRole === 'mobile' ||
      raw.rootRole === 'menu'
        ? raw.rootRole
        : undefined,
    title: typeof raw.title === 'string' ? raw.title : '',
    url: typeof raw.url === 'string' && raw.url ? raw.url : undefined,
    order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 0,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0
  };
}

export function parseBackupPayload(rawJson: string): SyncData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Invalid JSON file');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as SyncData).items)) {
    throw new Error('Backup file is missing bookmark items');
  }

  const rawData = parsed as { version?: unknown; updatedAt?: unknown; browser?: unknown; items: unknown[] };
  const sanitizedItems: BookmarkItem[] = [];

  for (let index = 0; index < rawData.items.length; index += 1) {
    const entry = rawData.items[index];
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Invalid bookmark entry at index ${index}`);
    }
    const candidate = entry as Partial<BookmarkItem>;
    if (typeof candidate.id !== 'string' || !candidate.id.trim()) {
      throw new Error(`Bookmark entry at index ${index} is missing an id`);
    }
    sanitizedItems.push(
      sanitizeBookmarkItem({
        id: candidate.id,
        parentId: candidate.parentId,
        rootRole: candidate.rootRole,
        title: typeof candidate.title === 'string' ? candidate.title : '',
        url: candidate.url,
        order: typeof candidate.order === 'number' ? candidate.order : index,
        createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : 0
      })
    );
  }

  if (sanitizedItems.length === 0) {
    throw new Error('Backup file contains no bookmarks');
  }

  assertSafeTreeDepth(sanitizedItems);

  return {
    version: typeof rawData.version === 'string' ? rawData.version : SYNC_DATA_VERSION,
    updatedAt:
      typeof rawData.updatedAt === 'number' && Number.isFinite(rawData.updatedAt)
        ? rawData.updatedAt
        : Date.now(),
    browser: typeof rawData.browser === 'string' ? rawData.browser : '',
    items: sanitizedItems
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
};

function unescapeHtml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_HTML_ENTITIES) {
      return NAMED_HTML_ENTITIES[lower]!;
    }
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return match;
    }
    return match;
  });
}

function toEpochSeconds(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return Math.floor(Date.now() / 1000);
  return Math.floor(ms / 1000);
}

export function buildNetscapeHtmlBackup(items: BookmarkItem[]): string {
  const childrenMap = buildChildrenMap(items);
  const topLevel = childrenMap.get('') ?? [];

  const grouped: Record<BookmarkRootRole, BookmarkItem[]> = {
    bar: [],
    other: [],
    mobile: [],
    menu: []
  };
  const rootTitles: Partial<Record<BookmarkRootRole, string>> = {};

  for (const root of topLevel) {
    const role = resolveRootRole(root);
    if (!root.url && root.title.trim() && !rootTitles[role]) {
      rootTitles[role] = root.title;
    }
    if (root.url) {
      grouped[role].push(root);
    } else {
      grouped[role].push(...(childrenMap.get(root.id) ?? []));
    }
  }

  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>'
  ];

  function renderNodes(nodes: BookmarkItem[], indent: string, ancestors: Set<string>): void {
    for (const node of nodes) {
      if (ancestors.has(node.id)) continue;
      if (node.url) {
        const addDate = toEpochSeconds(node.createdAt);
        lines.push(
          `${indent}<DT><A HREF="${escapeHtml(node.url)}" ADD_DATE="${addDate}">${escapeHtml(node.title)}</A>`
        );
      } else {
        const addDate = toEpochSeconds(node.createdAt);
        lines.push(`${indent}<DT><H3 ADD_DATE="${addDate}">${escapeHtml(node.title)}</H3>`);
        lines.push(`${indent}<DL><p>`);
        ancestors.add(node.id);
        renderNodes(childrenMap.get(node.id) ?? [], `${indent}    `, ancestors);
        ancestors.delete(node.id);
        lines.push(`${indent}</DL><p>`);
      }
    }
  }

  for (const role of ROOT_ROLE_ORDER) {
    const nodes = grouped[role];
    if (nodes.length === 0) continue;
    const title = rootTitles[role] || DEFAULT_ROOT_TITLES[role];
    const standardAttr =
      role === 'bar'
        ? ' PERSONAL_TOOLBAR_FOLDER="true"'
        : role === 'other'
          ? ' UNFILED_BOOKMARKS_FOLDER="true"'
          : role === 'mobile'
            ? ' MOBILE_BOOKMARKS_FOLDER="true"'
            : '';
    const roleAttr = ` DATA-REMARK-ROLE="${role}"`;
    lines.push(`    <DT><H3${standardAttr}${roleAttr}>${escapeHtml(title)}</H3>`);
    lines.push('    <DL><p>');
    renderNodes(nodes, '        ', new Set<string>());
    lines.push('    </DL><p>');
  }

  lines.push('</DL><p>');
  return `${lines.join('\n')}\n`;
}

function resolveHtmlRootRole(attrs: string, title: string): BookmarkRootRole | null {
  const explicitRole = attrs.match(/DATA-REMARK-ROLE\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const roleVal = (explicitRole?.[1] ?? explicitRole?.[2] ?? explicitRole?.[3] ?? '').toLowerCase();
  if (roleVal === 'bar' || roleVal === 'other' || roleVal === 'mobile' || roleVal === 'menu') {
    return roleVal;
  }
  if (/PERSONAL_TOOLBAR_FOLDER\s*=\s*["']?true["']?/i.test(attrs)) return 'bar';
  if (/UNFILED_BOOKMARKS_FOLDER\s*=\s*["']?true["']?/i.test(attrs)) return 'other';
  if (/MOBILE_BOOKMARKS_FOLDER\s*=\s*["']?true["']?/i.test(attrs)) return 'mobile';
  return resolveExactRootRoleByTitle(title);
}

export function parseNetscapeHtmlBackup(rawHtml: string): SyncData {
  const normalizedHtml = rawHtml.replace(/^\uFEFF/, '');
  if (!/<dl\b/i.test(normalizedHtml) || !/<a\b[^>]+href=/i.test(normalizedHtml)) {
    throw new Error('Invalid Netscape bookmark HTML file');
  }

  const items: BookmarkItem[] = [];
  let order = 0;

  const rootIds: Record<BookmarkRootRole, string> = {
    bar: `n-${order++}`,
    other: `n-${order++}`,
    mobile: `n-${order++}`,
    menu: `n-${order++}`
  };

  items.push(
    { id: rootIds.bar, rootRole: 'bar', title: DEFAULT_ROOT_TITLES.bar, order: 0, createdAt: 0 },
    { id: rootIds.other, rootRole: 'other', title: DEFAULT_ROOT_TITLES.other, order: 1, createdAt: 0 },
    { id: rootIds.mobile, rootRole: 'mobile', title: DEFAULT_ROOT_TITLES.mobile, order: 2, createdAt: 0 },
    { id: rootIds.menu, rootRole: 'menu', title: DEFAULT_ROOT_TITLES.menu, order: 3, createdAt: 0 }
  );

  const h1Match = normalizedHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const h1Title = h1Match?.[1] ? unescapeHtml(h1Match[1].replace(/<[^>]+>/g, '').trim()) : '';
  const defaultTopRootId =
    resolveExactRootRoleByTitle(h1Title) === 'menu' ? rootIds.menu : rootIds.other;

  const tokenRegex =
    /<(dl)\b[^>]*>|<(\/dl)>|<h3\b([^>]*)>([\s\S]*?)<\/h3>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

  const folderStack: string[] = [];
  let pendingFolderId: string | null = null;
  let bookmarkCount = 0;

  for (const match of normalizedHtml.matchAll(tokenRegex)) {
    const [, openDl, closeDl, h3Attrs, h3Text, aAttrs, aText] = match;

    if (openDl) {
      if (folderStack.length >= MAX_BACKUP_TREE_DEPTH) {
        throw new Error(`Backup folder nesting exceeds maximum depth (${MAX_BACKUP_TREE_DEPTH})`);
      }
      if (pendingFolderId) {
        folderStack.push(pendingFolderId);
        pendingFolderId = null;
      } else if (folderStack.length === 0) {
        folderStack.push(defaultTopRootId);
      } else {
        folderStack.push(folderStack[folderStack.length - 1] ?? defaultTopRootId);
      }
      continue;
    }

    if (closeDl) {
      pendingFolderId = null;
      if (folderStack.length > 0) {
        folderStack.pop();
      }
      continue;
    }

    if (h3Attrs !== undefined && h3Text !== undefined) {
      const title = unescapeHtml(h3Text.replace(/<[^>]+>/g, '').trim());
      const isTopLevel = folderStack.length <= 1;

      if (isTopLevel) {
        const matchedRole = resolveHtmlRootRole(h3Attrs, title);
        if (matchedRole) {
          pendingFolderId = rootIds[matchedRole];
          continue;
        }
      }

      const parentId = folderStack[folderStack.length - 1] ?? defaultTopRootId;
      const addDateMatch = h3Attrs.match(/ADD_DATE\s*=\s*["']?(\d+)["']?/i);
      const parsedCreatedAt = addDateMatch ? Number(addDateMatch[1]) * 1000 : 0;
      const createdAt = Number.isFinite(parsedCreatedAt) ? parsedCreatedAt : 0;
      const id = `n-${order}`;
      items.push({
        id,
        parentId,
        title: title || 'Folder',
        order: order++,
        createdAt
      });
      pendingFolderId = id;
      continue;
    }

    if (aAttrs !== undefined && aText !== undefined) {
      pendingFolderId = null;
      const hrefMatch = aAttrs.match(/HREF\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawUrl = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
      const url = unescapeHtml(rawUrl).trim();
      if (!url) continue;

      const addDateMatch = aAttrs.match(/ADD_DATE\s*=\s*["']?(\d+)["']?/i);
      const parsedCreatedAt = addDateMatch ? Number(addDateMatch[1]) * 1000 : 0;
      const createdAt = Number.isFinite(parsedCreatedAt) ? parsedCreatedAt : 0;
      const title = unescapeHtml(aText.replace(/<[^>]+>/g, '').trim());
      const parentId = folderStack[folderStack.length - 1] ?? defaultTopRootId;

      items.push({
        id: `n-${order}`,
        parentId,
        title,
        url,
        order: order++,
        createdAt
      });
      bookmarkCount += 1;
    }
  }

  if (bookmarkCount === 0) {
    throw new Error('HTML bookmark file contains no bookmarks');
  }

  return {
    version: SYNC_DATA_VERSION,
    updatedAt: Date.now(),
    browser: 'netscape-html-import',
    items
  };
}

export function parseAnyBackupFile(rawContent: string, filename = ''): SyncData {
  const normalized = rawContent.replace(/^\uFEFF/, '');
  const trimmed = normalized.trimStart();

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseBackupPayload(normalized);
  }

  const looksLikeHtml =
    /\.html?$/i.test(filename) ||
    trimmed.startsWith('<') ||
    /<dl\b/i.test(trimmed.slice(0, 512));

  if (looksLikeHtml) {
    return parseNetscapeHtmlBackup(normalized);
  }
  return parseBackupPayload(normalized);
}

export function formatBackupFilename(extension: 'json' | 'html' = 'json', date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes())
  ].join('');
  return `remark-bookmarks-${stamp}.${extension}`;
}

const BLOB_URL_REVOKE_DELAY_MS = 60_000;

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), BLOB_URL_REVOKE_DELAY_MS);
}

export function triggerJsonFileDownload(payload: SyncData, filename = formatBackupFilename('json')): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerBlobDownload(blob, filename);
}

export function triggerHtmlFileDownload(items: BookmarkItem[], filename = formatBackupFilename('html')): void {
  const html = buildNetscapeHtmlBackup(items);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}
