import { browser } from 'wxt/browser';
import type { BookmarkItem, BookmarkRootRole, SearchableBookmarkItem } from '../types';

export type BookmarkTreeNode = chrome.bookmarks.BookmarkTreeNode;

type ExtendedBookmarkTreeNode = BookmarkTreeNode & {
  type?: 'bookmark' | 'folder' | 'separator';
  unmodifiable?: string;
  folderType?: 'bookmarks-bar' | 'other' | 'mobile' | 'managed';
  syncing?: boolean;
};

function isSeparatorBookmarkNode(node: BookmarkTreeNode): boolean {
  return (node as ExtendedBookmarkTreeNode).type === 'separator';
}

function isManagedBookmarkNode(node: BookmarkTreeNode): boolean {
  const extended = node as ExtendedBookmarkTreeNode;
  return extended.unmodifiable === 'managed' || extended.folderType === 'managed';
}

export interface SkippedBookmarkRecord {
  role: BookmarkRootRole;
  folderPath: string[];
  title: string;
  url: string;
  createdAt: number;
}

export interface TreeSyncSummary {
  created: number;
  updated: number;
  moved: number;
  removed: number;
  skipped: number;
  skippedItems: SkippedBookmarkRecord[];
}

interface TargetNode {
  title: string;
  url?: string;
  createdAt: number;
  children: TargetNode[];
}

export interface FolderFacet {
  path: string;
  label: string;
  count: number;
}

const ROOT_ROLE_BY_ID = new Map<string, BookmarkRootRole>([
  ['1', 'bar'],
  ['2', 'other'],
  ['3', 'mobile'],
  ['toolbar_____', 'bar'],
  ['unfiled_____', 'other'],
  ['menu________', 'menu'],
  ['mobile______', 'mobile']
]);

const ROOT_ROLE_BY_TITLE = new Map<string, BookmarkRootRole>([
  ['bookmarks bar', 'bar'],
  ['bookmark bar', 'bar'],
  ['bookmarks toolbar', 'bar'],
  ['bookmark toolbar', 'bar'],
  ['favorites bar', 'bar'],
  ['favourites bar', 'bar'],
  ['书签栏', 'bar'],
  ['收藏夹栏', 'bar'],
  ['书签工具栏', 'bar'],
  ['other bookmarks', 'other'],
  ['other favorites', 'other'],
  ['other favourites', 'other'],
  ['unfiled bookmarks', 'other'],
  ['其他书签', 'other'],
  ['其他收藏夹', 'other'],
  ['bookmarks menu', 'menu'],
  ['bookmark menu', 'menu'],
  ['书签菜单', 'menu'],
  ['mobile bookmarks', 'mobile'],
  ['mobile favorites', 'mobile'],
  ['mobile favourites', 'mobile'],
  ['移动书签', 'mobile'],
  ['移动设备书签', 'mobile']
]);

export const DEFAULT_ROOT_TITLES: Record<BookmarkRootRole, string> = {
  bar: 'Bookmarks Bar',
  other: 'Other Bookmarks',
  mobile: 'Mobile Bookmarks',
  menu: 'Bookmarks Menu'
};

export const ROOT_ROLE_ORDER: BookmarkRootRole[] = ['bar', 'other', 'mobile', 'menu'];

const REMOVE_BATCH_SIZE = 20;
const SUBFOLDER_RECONCILE_CONCURRENCY = 4;
const CHAR_SPACE = 32;
const CHAR_HASH = 35;
const CHAR_PERCENT = 37;
const CHAR_SLASH = 47;
const CHAR_DIGIT_0 = 48;
const CHAR_DIGIT_9 = 57;
const CHAR_QUESTION = 63;
const CHAR_AT = 64;
const CHAR_LBRACKET = 91;
const CHAR_BACKSLASH = 92;

interface NodePool {
  items: BookmarkTreeNode[];
  cursor: number;
}

export function isSafeNavigationUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function resolveExactRootRoleByTitle(title: string): BookmarkRootRole | null {
  const normalizedTitle = title.trim().toLowerCase();
  if (!normalizedTitle) return null;
  return ROOT_ROLE_BY_TITLE.get(normalizedTitle) ?? null;
}

const FOLDER_TYPE_TO_ROLE = new Map<string, BookmarkRootRole>([
  ['bookmarks-bar', 'bar'],
  ['other', 'other'],
  ['mobile', 'mobile']
]);

export function resolveRootRole(input: {
  id?: string;
  title?: string;
  rootRole?: BookmarkRootRole;
  folderType?: string;
}): BookmarkRootRole {
  if (
    input.rootRole === 'bar' ||
    input.rootRole === 'other' ||
    input.rootRole === 'mobile' ||
    input.rootRole === 'menu'
  ) {
    return input.rootRole;
  }

  const byFolderType = input.folderType ? FOLDER_TYPE_TO_ROLE.get(input.folderType) : undefined;
  if (byFolderType) {
    return byFolderType;
  }

  const byId = input.id ? ROOT_ROLE_BY_ID.get(input.id) : undefined;
  if (byId) {
    return byId;
  }

  const byTitle = input.title ? resolveExactRootRoleByTitle(input.title) : null;
  if (byTitle) {
    return byTitle;
  }

  return 'other';
}

function scorePrimaryRootCandidate(root: BookmarkTreeNode): number {
  const extended = root as ExtendedBookmarkTreeNode;
  let score = 0;
  if (extended.syncing === true) score += 4;
  if (root.id && ROOT_ROLE_BY_ID.has(root.id)) score += 2;
  if ((root.children?.length ?? 0) > 0) score += 1;
  return score;
}

function resolveNativeRootIdsByRole(tree: BookmarkTreeNode[]): Partial<Record<BookmarkRootRole, string>> {
  const roots = (tree[0]?.children ?? []).filter(
    root => !isManagedBookmarkNode(root) && !isSeparatorBookmarkNode(root)
  );
  const resolved: Partial<Record<BookmarkRootRole, string>> = {};
  const bestScores: Partial<Record<BookmarkRootRole, number>> = {};

  for (const root of roots) {
    if (!root.id) continue;
    const extended = root as ExtendedBookmarkTreeNode;
    const role = resolveRootRole({
      id: root.id,
      title: root.title,
      folderType: extended.folderType
    });
    const score = scorePrimaryRootCandidate(root);
    const currentBest = bestScores[role];

    if (currentBest === undefined || score > currentBest) {
      resolved[role] = root.id;
      bestScores[role] = score;
    }
  }

  return resolved;
}

export function getNativeBrowserRootRoles(tree: BookmarkTreeNode[]): Set<BookmarkRootRole> {
  const resolved = resolveNativeRootIdsByRole(tree);
  return new Set(Object.keys(resolved) as BookmarkRootRole[]);
}

export function resolveBrowserRootIds(tree: BookmarkTreeNode[]): Record<BookmarkRootRole, string> {
  const roots = (tree[0]?.children ?? []).filter(
    root => !isManagedBookmarkNode(root) && !isSeparatorBookmarkNode(root)
  );
  const resolved = resolveNativeRootIdsByRole(tree);

  const fallbackId = resolved.other ?? resolved.bar ?? resolved.menu ?? resolved.mobile ?? roots[0]?.id ?? '';
  return {
    bar: resolved.bar ?? fallbackId,
    other: resolved.other ?? fallbackId,
    mobile: resolved.mobile ?? resolved.other ?? fallbackId,
    menu: resolved.menu ?? resolved.other ?? fallbackId
  };
}

function getManagedTopLevelRoots(tree: BookmarkTreeNode[]): BookmarkTreeNode[] {
  const roots = (tree[0]?.children ?? []).filter(
    root => !isManagedBookmarkNode(root) && !isSeparatorBookmarkNode(root)
  );
  if (roots.length === 0) return [];

  const primaryIds = new Set(Object.values(resolveNativeRootIdsByRole(tree)).filter(Boolean));
  if (primaryIds.size === 0) return roots;
  return roots.filter(root => root.id && primaryIds.has(root.id));
}

export async function getBookmarkTree(): Promise<BookmarkTreeNode[]> {
  return browser.bookmarks.getTree();
}

export function flattenBookmarkTree(tree: BookmarkTreeNode[]): BookmarkItem[] {
  const items: BookmarkItem[] = [];
  let order = 0;

  function traverse(nodes: BookmarkTreeNode[], parentId?: string, isTopLevel = false) {
    for (const node of nodes) {
      if (isSeparatorBookmarkNode(node) || isManagedBookmarkNode(node)) continue;
      const id = `n-${order}`;
      const extended = node as ExtendedBookmarkTreeNode;
      const rootRole = isTopLevel
        ? resolveRootRole({ id: node.id, title: node.title, folderType: extended.folderType })
        : undefined;

      items.push({
        id,
        parentId,
        rootRole,
        title: node.title,
        url: node.url,
        order: order++,
        createdAt: node.dateAdded || 0
      });

      if (node.children) {
        traverse(node.children, id, false);
      }
    }
  }

  const topRoots = getManagedTopLevelRoots(tree);
  if (topRoots.length > 0) {
    traverse(topRoots, undefined, true);
  }
  return items;
}

function parseUrlFallback(rawUrl: string): { host: string; displayUrl: string } {
  try {
    const urlParse = (URL as typeof URL & { parse?: (url: string) => URL | null }).parse;
    const parsed = urlParse ? urlParse(rawUrl) : new URL(rawUrl);
    if (!parsed) {
      return { host: '', displayUrl: rawUrl };
    }
    const host = parsed.hostname.replace(/^www\./i, '');
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return {
      host: host || parsed.protocol.replace(/:$/, ''),
      displayUrl: `${host || parsed.hostname}${path}`
    };
  } catch {
    return { host: '', displayUrl: rawUrl };
  }
}

function isAsciiDigits(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < CHAR_DIGIT_0 || code > CHAR_DIGIT_9) return false;
  }
  return true;
}

function extractUrlParts(rawUrl: string): { host: string; displayUrl: string } {
  let prefixLen = 0;
  if (rawUrl.startsWith('https://')) {
    prefixLen = 8;
  } else if (rawUrl.startsWith('http://')) {
    prefixLen = 7;
  } else {
    const lowerPrefix = rawUrl.slice(0, 8).toLowerCase();
    if (lowerPrefix === 'https://') prefixLen = 8;
    else if (lowerPrefix.startsWith('http://')) prefixLen = 7;
  }

  if (prefixLen === 0) {
    return parseUrlFallback(rawUrl);
  }

  const len = rawUrl.length;
  let authorityEnd = prefixLen;
  while (authorityEnd < len) {
    const code = rawUrl.charCodeAt(authorityEnd);
    if (code === CHAR_SLASH || code === CHAR_QUESTION || code === CHAR_HASH) break;
    if (
      code <= CHAR_SPACE ||
      code === CHAR_AT ||
      code === CHAR_LBRACKET ||
      code === CHAR_BACKSLASH ||
      code === CHAR_PERCENT
    ) {
      return parseUrlFallback(rawUrl);
    }
    authorityEnd += 1;
  }

  const authority = rawUrl.slice(prefixLen, authorityEnd);
  if (!authority) {
    return parseUrlFallback(rawUrl);
  }

  const colonIndex = authority.indexOf(':');
  let rawHost = authority;
  if (colonIndex >= 0) {
    const portPart = authority.slice(colonIndex + 1);
    if (!isAsciiDigits(portPart)) {
      return parseUrlFallback(rawUrl);
    }
    rawHost = authority.slice(0, colonIndex);
  }

  if (!rawHost) {
    return parseUrlFallback(rawUrl);
  }

  const lowerHost = rawHost.toLowerCase();
  const host = lowerHost.startsWith('www.') ? lowerHost.slice(4) : lowerHost;
  if (!host) {
    return parseUrlFallback(rawUrl);
  }

  let path = '';
  if (authorityEnd < len && rawUrl.charCodeAt(authorityEnd) === CHAR_SLASH) {
    let pathEnd = authorityEnd;
    while (pathEnd < len) {
      const code = rawUrl.charCodeAt(pathEnd);
      if (code === CHAR_QUESTION || code === CHAR_HASH) break;
      if (code === CHAR_BACKSLASH || code <= CHAR_SPACE) {
        return parseUrlFallback(rawUrl);
      }
      pathEnd += 1;
    }
    const rawPath = rawUrl.slice(authorityEnd, pathEnd);
    if (
      rawPath.includes('/./') ||
      rawPath.includes('/../') ||
      rawPath.endsWith('/.') ||
      rawPath.endsWith('/..')
    ) {
      return parseUrlFallback(rawUrl);
    }
    path = rawPath === '/' ? '' : rawPath;
  }

  return {
    host,
    displayUrl: `${host}${path}`
  };
}

export function flattenBookmarkTreeForSearch(tree: BookmarkTreeNode[]): SearchableBookmarkItem[] {
  const items: SearchableBookmarkItem[] = [];
  let order = 0;

  function traverse(nodes: BookmarkTreeNode[], pathSegments: string[]) {
    for (const node of nodes) {
      if (isSeparatorBookmarkNode(node) || isManagedBookmarkNode(node)) continue;
      if (node.url) {
        const title = node.title || node.url;
        const folderPath = pathSegments.join(' / ');
        const leafFolder = pathSegments.length > 0 ? pathSegments[pathSegments.length - 1] ?? '' : '';
        const { host, displayUrl } = extractUrlParts(node.url);

        items.push({
          id: node.id,
          title,
          url: node.url,
          host,
          displayUrl,
          folderPath,
          leafFolder,
          dateAdded: node.dateAdded || 0,
          order: order++,
          titleLower: title.toLowerCase(),
          urlLower: node.url.toLowerCase(),
          folderLower: folderPath.toLowerCase(),
          hostLower: host.toLowerCase()
        });
      } else if (node.children) {
        const nextSegments = node.title?.trim() ? [...pathSegments, node.title.trim()] : pathSegments;
        traverse(node.children, nextSegments);
      }
    }
  }

  const managedRoots = getManagedTopLevelRoots(tree);
  if (managedRoots.length > 0) {
    traverse(managedRoots, []);
  }
  return items;
}

function isMoreRecent(a: SearchableBookmarkItem, b: SearchableBookmarkItem): boolean {
  return a.dateAdded !== b.dateAdded ? a.dateAdded > b.dateAdded : a.order > b.order;
}

export function getRecentBookmarks(items: SearchableBookmarkItem[], limit = 12): SearchableBookmarkItem[] {
  if (limit <= 0 || items.length === 0) return [];
  if (items.length <= limit) {
    return [...items].sort((a, b) => b.dateAdded - a.dateAdded || b.order - a.order);
  }

  const top: SearchableBookmarkItem[] = [];
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]!;
    if (top.length === limit && !isMoreRecent(item, top[limit - 1]!)) {
      continue;
    }
    let insertAt = top.length;
    while (insertAt > 0 && isMoreRecent(item, top[insertAt - 1]!)) {
      insertAt -= 1;
    }
    top.splice(insertAt, 0, item);
    if (top.length > limit) {
      top.pop();
    }
  }
  return top;
}

export function getFolderFacets(items: SearchableBookmarkItem[], limit = 8): FolderFacet[] {
  const counts = new Map<string, { label: string; count: number }>();

  for (const item of items) {
    if (!item.folderPath) continue;
    const current = counts.get(item.folderPath);
    if (current) {
      current.count += 1;
    } else {
      counts.set(item.folderPath, {
        label: item.leafFolder || item.folderPath,
        count: 1
      });
    }
  }

  return Array.from(counts.entries())
    .map(([path, meta]) => ({ path, label: meta.label, count: meta.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

export function buildChildrenMap(items: BookmarkItem[]): Map<string, BookmarkItem[]> {
  const childrenMap = new Map<string, BookmarkItem[]>();
  const uniqueItems: BookmarkItem[] = [];
  const itemIds = new Set<string>();

  for (const item of items) {
    if (!item.id || itemIds.has(item.id)) continue;
    itemIds.add(item.id);
    uniqueItems.push(item);
  }

  for (const item of uniqueItems) {
    const parentKey =
      item.parentId && item.parentId !== item.id && itemIds.has(item.parentId) ? item.parentId : '';
    const siblings = childrenMap.get(parentKey);
    if (siblings) {
      siblings.push(item);
    } else {
      childrenMap.set(parentKey, [item]);
    }
  }

  for (const siblings of childrenMap.values()) {
    siblings.sort((a, b) => a.order - b.order);
  }

  return childrenMap;
}

function buildTargetNodesByRole(items: BookmarkItem[]): Record<BookmarkRootRole, TargetNode[]> {
  const childrenMap = buildChildrenMap(items);
  const rootItems = childrenMap.get('') ?? [];

  const grouped: Record<BookmarkRootRole, TargetNode[]> = {
    bar: [],
    other: [],
    mobile: [],
    menu: []
  };

  function toTargetNodes(nodes: BookmarkItem[], ancestors: Set<string>): TargetNode[] {
    const result: TargetNode[] = [];
    for (const node of nodes) {
      if (ancestors.has(node.id)) continue;
      if (node.url) {
        result.push({
          title: node.title,
          url: node.url,
          createdAt: node.createdAt || 0,
          children: []
        });
      } else {
        ancestors.add(node.id);
        const children = toTargetNodes(childrenMap.get(node.id) ?? [], ancestors);
        ancestors.delete(node.id);
        result.push({
          title: node.title,
          createdAt: node.createdAt || 0,
          children
        });
      }
    }
    return result;
  }

  for (const root of rootItems) {
    const role = resolveRootRole(root);
    if (root.url) {
      grouped[role].push({
        title: root.title,
        url: root.url,
        createdAt: root.createdAt || 0,
        children: []
      });
    } else {
      const ancestors = new Set<string>([root.id]);
      grouped[role].push(...toTargetNodes(childrenMap.get(root.id) ?? [], ancestors));
    }
  }

  return grouped;
}

async function removeNodesInBatches(nodeIds: string[]): Promise<{ removed: number; failedIds: Set<string> }> {
  let removed = 0;
  const failedIds = new Set<string>();
  for (let i = 0; i < nodeIds.length; i += REMOVE_BATCH_SIZE) {
    const batch = nodeIds.slice(i, i + REMOVE_BATCH_SIZE);
    const results = await Promise.allSettled(batch.map(id => browser.bookmarks.removeTree(id)));
    for (let j = 0; j < results.length; j += 1) {
      if (results[j]!.status === 'fulfilled') {
        removed += 1;
      } else {
        failedIds.add(batch[j]!);
      }
    }
  }
  return { removed, failedIds };
}

function recordSkippedSubtree(
  node: TargetNode,
  role: BookmarkRootRole,
  folderPath: string[],
  summary: TreeSyncSummary
): void {
  if (node.url) {
    summary.skipped += 1;
    summary.skippedItems.push({
      role,
      folderPath,
      title: node.title,
      url: node.url,
      createdAt: node.createdAt
    });
    return;
  }
  const nextPath = node.title.trim() ? [...folderPath, node.title] : folderPath;
  for (const child of node.children) {
    recordSkippedSubtree(child, role, nextPath, summary);
  }
}

async function createSubtree(
  nodes: TargetNode[],
  parentId: string,
  role: BookmarkRootRole,
  folderPath: string[],
  summary: TreeSyncSummary
): Promise<void> {
  for (const node of nodes) {
    try {
      const created = await browser.bookmarks.create({
        parentId,
        title: node.title,
        url: node.url
      });
      summary.created += 1;
      if (!node.url && created.id && node.children.length > 0) {
        const nextPath = node.title.trim() ? [...folderPath, node.title] : folderPath;
        await createSubtree(node.children, created.id, role, nextPath, summary);
      }
    } catch {
      recordSkippedSubtree(node, role, folderPath, summary);
    }
  }
}

async function runWithConcurrency(tasks: Array<() => Promise<void>>, concurrency: number): Promise<void> {
  if (tasks.length === 0) return;
  if (tasks.length === 1 || concurrency <= 1) {
    for (const task of tasks) {
      await task();
    }
    return;
  }

  let cursor = 0;
  const workerCount = Math.min(concurrency, tasks.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < tasks.length) {
      const index = cursor;
      cursor += 1;
      await tasks[index]!();
    }
  });
  await Promise.all(workers);
}

function appendToPool(map: Map<string, NodePool>, key: string, node: BookmarkTreeNode): void {
  const existing = map.get(key);
  if (existing) {
    existing.items.push(node);
  } else {
    map.set(key, { items: [node], cursor: 0 });
  }
}

async function reconcileChildren(
  parentId: string,
  existingChildren: BookmarkTreeNode[],
  desiredNodes: TargetNode[],
  role: BookmarkRootRole,
  folderPath: string[],
  summary: TreeSyncSummary
): Promise<void> {
  const exactUrlTitlePool = new Map<string, NodePool>();
  const urlOnlyPool = new Map<string, NodePool>();
  const folderPool = new Map<string, NodePool>();

  for (const node of existingChildren) {
    if (!node.id || isSeparatorBookmarkNode(node) || isManagedBookmarkNode(node)) continue;
    if (node.url) {
      appendToPool(exactUrlTitlePool, `${node.url}\0${node.title}`, node);
      appendToPool(urlOnlyPool, node.url, node);
    } else {
      appendToPool(folderPool, node.title.trim().toLowerCase(), node);
    }
  }

  const claimedIds = new Set<string>();

  function takeFirstUnclaimed(pool: NodePool | undefined): BookmarkTreeNode | null {
    if (!pool) return null;
    while (pool.cursor < pool.items.length) {
      const candidate = pool.items[pool.cursor];
      pool.cursor += 1;
      if (candidate?.id && !claimedIds.has(candidate.id)) {
        claimedIds.add(candidate.id);
        return candidate;
      }
    }
    return null;
  }

  const matchedPairs: Array<{ desired: TargetNode; existing: BookmarkTreeNode | null }> = desiredNodes.map(
    desired => {
      if (desired.url) {
        const exact = takeFirstUnclaimed(exactUrlTitlePool.get(`${desired.url}\0${desired.title}`));
        return { desired, existing: exact };
      }
      const folder = takeFirstUnclaimed(folderPool.get(desired.title.trim().toLowerCase()));
      return { desired, existing: folder };
    }
  );

  for (const pair of matchedPairs) {
    if (!pair.existing && pair.desired.url) {
      pair.existing = takeFirstUnclaimed(urlOnlyPool.get(pair.desired.url));
    }
  }

  const idsToRemove: string[] = [];
  for (const node of existingChildren) {
    if (!node.id || isSeparatorBookmarkNode(node) || isManagedBookmarkNode(node)) continue;
    if (!claimedIds.has(node.id)) {
      idsToRemove.push(node.id);
    }
  }

  const removal = idsToRemove.length > 0 ? await removeNodesInBatches(idsToRemove) : { removed: 0, failedIds: new Set<string>() };
  summary.removed += removal.removed;

  const liveOrderedIds: string[] = [];
  const liveIndexById = new Map<string, number>();
  const fixedIndicesIds = new Set<string>();

  for (let i = 0; i < existingChildren.length; i += 1) {
    const node = existingChildren[i]!;
    if (!node.id || isSeparatorBookmarkNode(node) || isManagedBookmarkNode(node)) {
      const sentinel = node.id ? `__fixed_${node.id}` : `__fixed_idx_${i}`;
      fixedIndicesIds.add(sentinel);
      liveIndexById.set(sentinel, liveOrderedIds.length);
      liveOrderedIds.push(sentinel);
      continue;
    }
    if (claimedIds.has(node.id)) {
      liveIndexById.set(node.id, liveOrderedIds.length);
      liveOrderedIds.push(node.id);
    } else if (removal.failedIds.has(node.id)) {
      fixedIndicesIds.add(node.id);
      liveIndexById.set(node.id, liveOrderedIds.length);
      liveOrderedIds.push(node.id);
    }
  }

  let effectiveIndex = 0;
  const subfolderTasks: Array<() => Promise<void>> = [];

  for (const { desired, existing } of matchedPairs) {
    while (effectiveIndex < liveOrderedIds.length && fixedIndicesIds.has(liveOrderedIds[effectiveIndex]!)) {
      effectiveIndex += 1;
    }

    if (existing && existing.id) {
      if (existing.title !== desired.title) {
        try {
          await browser.bookmarks.update(existing.id, { title: desired.title });
          summary.updated += 1;
        } catch {}
      }

      const currentPos = liveIndexById.get(existing.id) ?? -1;
      if (currentPos > effectiveIndex) {
        try {
          await browser.bookmarks.move(existing.id, { parentId, index: effectiveIndex });
          liveOrderedIds.splice(currentPos, 1);
          liveOrderedIds.splice(effectiveIndex, 0, existing.id);
          for (let i = effectiveIndex; i <= currentPos; i += 1) {
            liveIndexById.set(liveOrderedIds[i]!, i);
          }
          summary.moved += 1;
          effectiveIndex += 1;
        } catch {}
      } else if (currentPos >= 0) {
        effectiveIndex = Math.max(effectiveIndex, currentPos + 1);
      }

      if (!desired.url) {
        const folderId = existing.id;
        const folderChildren = existing.children ?? [];
        const targetChildren = desired.children;
        const nextPath = desired.title.trim() ? [...folderPath, desired.title] : folderPath;
        subfolderTasks.push(() =>
          reconcileChildren(folderId, folderChildren, targetChildren, role, nextPath, summary)
        );
      }
      continue;
    }

    try {
      const created = await browser.bookmarks.create({
        parentId,
        index: effectiveIndex,
        title: desired.title,
        url: desired.url
      });
      summary.created += 1;
      if (created.id) {
        liveOrderedIds.splice(effectiveIndex, 0, created.id);
        for (let i = effectiveIndex; i < liveOrderedIds.length; i += 1) {
          liveIndexById.set(liveOrderedIds[i]!, i);
        }
        effectiveIndex += 1;
        if (!desired.url && desired.children.length > 0) {
          const folderId = created.id;
          const targetChildren = desired.children;
          const nextPath = desired.title.trim() ? [...folderPath, desired.title] : folderPath;
          subfolderTasks.push(() => createSubtree(targetChildren, folderId, role, nextPath, summary));
        }
      }
    } catch {
      recordSkippedSubtree(desired, role, folderPath, summary);
    }
  }

  await runWithConcurrency(subfolderTasks, SUBFOLDER_RECONCILE_CONCURRENCY);
}

export async function syncLocalBookmarksIncremental(items: BookmarkItem[]): Promise<TreeSyncSummary> {
  const tree = await getBookmarkTree();
  const rootIds = resolveBrowserRootIds(tree);
  if (!rootIds.bar && !rootIds.other) {
    throw new Error('Browser bookmark root folders could not be resolved');
  }

  const summary: TreeSyncSummary = {
    created: 0,
    updated: 0,
    moved: 0,
    removed: 0,
    skipped: 0,
    skippedItems: []
  };

  const groupedByRole = buildTargetNodesByRole(items);
  const targetByRootId = new Map<string, { role: BookmarkRootRole; nodes: TargetNode[] }>();

  for (const role of ROOT_ROLE_ORDER) {
    const rootId = rootIds[role];
    if (!rootId) continue;
    const entry = targetByRootId.get(rootId);
    if (entry) {
      entry.nodes.push(...groupedByRole[role]);
    } else {
      targetByRootId.set(rootId, { role, nodes: [...groupedByRole[role]] });
    }
  }

  const existingRoots = tree[0]?.children ?? [];
  await Promise.all(
    existingRoots
      .filter(
        (root): root is BookmarkTreeNode & { id: string } =>
          Boolean(root.id) &&
          !isManagedBookmarkNode(root) &&
          !isSeparatorBookmarkNode(root) &&
          targetByRootId.has(root.id)
      )
      .map(root => {
        const target = targetByRootId.get(root.id)!;
        return reconcileChildren(root.id, root.children ?? [], target.nodes, target.role, [], summary);
      })
  );

  return summary;
}

export async function clearAllBookmarks(): Promise<void> {
  const tree = await getBookmarkTree();
  const roots = getManagedTopLevelRoots(tree);
  const allTopChildIds: string[] = [];

  for (const root of roots) {
    if (isManagedBookmarkNode(root)) continue;
    for (const node of root.children ?? []) {
      if (node.id && !isManagedBookmarkNode(node)) allTopChildIds.push(node.id);
    }
  }

  await removeNodesInBatches(allTopChildIds);
}

export function countBookmarks(items: BookmarkItem[]): number {
  let count = 0;
  for (const item of items) {
    if (item.url) count += 1;
  }
  return count;
}

export function countBookmarkTree(tree: BookmarkTreeNode[]): number {
  let count = 0;

  function traverse(nodes: BookmarkTreeNode[]) {
    for (const node of nodes) {
      if (isSeparatorBookmarkNode(node) || isManagedBookmarkNode(node)) continue;
      if (node.url) count += 1;
      if (node.children) traverse(node.children);
    }
  }

  const topRoots = getManagedTopLevelRoots(tree);
  if (topRoots.length > 0) {
    traverse(topRoots);
  }
  return count;
}

export function searchBookmarkItems(
  items: SearchableBookmarkItem[],
  query: string,
  limit = 50,
  folderFilter?: string
): { matches: SearchableBookmarkItem[]; total: number } {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const hasFolderFilter = Boolean(folderFilter);
  if (tokens.length === 0 && !hasFolderFilter) {
    return { matches: [], total: 0 };
  }

  if (tokens.length === 0) {
    const matches: SearchableBookmarkItem[] = [];
    let total = 0;
    for (const item of items) {
      if (item.folderPath !== folderFilter) continue;
      total += 1;
      if (matches.length < limit) {
        matches.push(item);
      }
    }
    return { matches, total };
  }

  const scored: { item: SearchableBookmarkItem; score: number }[] = [];

  for (const item of items) {
    if (hasFolderFilter && item.folderPath !== folderFilter) {
      continue;
    }

    let allMatch = true;
    let score = 0;

    for (const token of tokens) {
      if (item.titleLower.startsWith(token)) {
        score += 50;
      } else if (item.hostLower.startsWith(token)) {
        score += 35;
      } else if (item.titleLower.includes(token)) {
        score += 28;
      } else if (item.hostLower.includes(token)) {
        score += 20;
      } else if (item.folderLower.includes(token)) {
        score += 14;
      } else if (item.urlLower.includes(token)) {
        score += 8;
      } else {
        allMatch = false;
        break;
      }
    }

    if (allMatch) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.order - b.item.order);
  return {
    matches: scored.slice(0, limit).map(entry => entry.item),
    total: scored.length
  };
}
