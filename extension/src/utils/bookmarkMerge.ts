import type { BookmarkItem, BookmarkRootRole, SyncDiffPreview, SyncDiffSample } from '../types';
import {
  buildChildrenMap,
  countBookmarks,
  DEFAULT_ROOT_TITLES,
  resolveRootRole,
  ROOT_ROLE_ORDER,
  type SkippedBookmarkRecord
} from './bookmarks';

interface LogicalNode {
  uid?: number;
  title: string;
  url?: string;
  createdAt: number;
  children: LogicalNode[];
}

interface BookmarkEntry {
  uid: number;
  url: string;
  title: string;
  folderPath: string;
}

export interface MergeBookmarkResult {
  items: BookmarkItem[];
  addedFromRemote: number;
  removedByRemote: number;
  updatedFromRemote: number;
  localCount: number;
  mergedCount: number;
  usedThreeWay: boolean;
}

const MAX_DIFF_SAMPLES = 5;

function normalizeFolderKey(title: string): string {
  return title.trim().toLowerCase();
}

function buildLogicalRoots(items: BookmarkItem[]): {
  roots: Record<BookmarkRootRole, LogicalNode[]>;
  rootTitles: Partial<Record<BookmarkRootRole, string>>;
} {
  const childrenMap = buildChildrenMap(items);
  const topLevel = childrenMap.get('') ?? [];
  let nextUid = 1;

  const roots: Record<BookmarkRootRole, LogicalNode[]> = {
    bar: [],
    other: [],
    mobile: [],
    menu: []
  };
  const rootTitles: Partial<Record<BookmarkRootRole, string>> = {};

  function toLogicalNodes(nodes: BookmarkItem[], ancestors: Set<string>): LogicalNode[] {
    const result: LogicalNode[] = [];
    for (const node of nodes) {
      if (ancestors.has(node.id)) continue;
      if (node.url) {
        result.push({
          uid: nextUid++,
          title: node.title,
          url: node.url,
          createdAt: node.createdAt || 0,
          children: []
        });
      } else {
        ancestors.add(node.id);
        const children = toLogicalNodes(childrenMap.get(node.id) ?? [], ancestors);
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

  for (const root of topLevel) {
    const role = resolveRootRole(root);
    if (!rootTitles[role] && !root.url && root.title.trim()) {
      rootTitles[role] = root.title;
    }

    if (root.url) {
      roots[role].push({
        uid: nextUid++,
        title: root.title,
        url: root.url,
        createdAt: root.createdAt || 0,
        children: []
      });
    } else {
      const ancestors = new Set<string>([root.id]);
      roots[role].push(...toLogicalNodes(childrenMap.get(root.id) ?? [], ancestors));
    }
  }

  return { roots, rootTitles };
}

function collectEntriesByUrl(
  roots: Record<BookmarkRootRole, LogicalNode[]>
): Map<string, BookmarkEntry[]> {
  const byUrl = new Map<string, BookmarkEntry[]>();

  function walk(nodes: LogicalNode[], pathSegments: string[]) {
    for (const node of nodes) {
      if (node.url && node.uid !== undefined) {
        const entry: BookmarkEntry = {
          uid: node.uid,
          url: node.url,
          title: node.title,
          folderPath: pathSegments.join(' / ')
        };
        const list = byUrl.get(node.url);
        if (list) {
          list.push(entry);
        } else {
          byUrl.set(node.url, [entry]);
        }
      } else if (!node.url) {
        const nextPath = node.title.trim() ? [...pathSegments, node.title.trim()] : pathSegments;
        walk(node.children, nextPath);
      }
    }
  }

  for (const role of ROOT_ROLE_ORDER) {
    walk(roots[role], [role]);
  }
  return byUrl;
}

function pairEntriesByPriority(
  sources: BookmarkEntry[],
  targets: BookmarkEntry[],
  options?: { allowGreedyFallback?: boolean }
): {
  pairs: Map<number, BookmarkEntry>;
  matchedTargetUids: Set<number>;
} {
  const pairs = new Map<number, BookmarkEntry>();
  const matchedSourceUids = new Set<number>();
  const matchedTargetUids = new Set<number>();

  const runPass = (predicate: (a: BookmarkEntry, b: BookmarkEntry) => boolean) => {
    for (const src of sources) {
      if (matchedSourceUids.has(src.uid)) continue;
      for (const dst of targets) {
        if (matchedTargetUids.has(dst.uid)) continue;
        if (predicate(src, dst)) {
          pairs.set(src.uid, dst);
          matchedSourceUids.add(src.uid);
          matchedTargetUids.add(dst.uid);
          break;
        }
      }
    }
  };

  runPass((a, b) => a.folderPath === b.folderPath && a.title === b.title);
  runPass((a, b) => a.folderPath === b.folderPath);
  runPass((a, b) => a.title === b.title);

  const unpairedSources = sources.filter(src => !matchedSourceUids.has(src.uid));
  const unpairedTargets = targets.filter(dst => !matchedTargetUids.has(dst.uid));

  if (options?.allowGreedyFallback) {
    const count = Math.min(unpairedSources.length, unpairedTargets.length);
    for (let i = 0; i < count; i += 1) {
      const src = unpairedSources[i]!;
      const dst = unpairedTargets[i]!;
      pairs.set(src.uid, dst);
      matchedTargetUids.add(dst.uid);
    }
  } else if (
    sources.length === 1 &&
    targets.length === 1 &&
    unpairedSources.length === 1 &&
    unpairedTargets.length === 1
  ) {
    pairs.set(unpairedSources[0]!.uid, unpairedTargets[0]!);
    matchedTargetUids.add(unpairedTargets[0]!.uid);
  }

  return { pairs, matchedTargetUids };
}

function pruneAndUpdateLocalNodes(
  nodes: LogicalNode[],
  deleteLocalUids: Set<number>,
  relocateLocalUids: Set<number>,
  titleUpdatesByUid: Map<number, string>
): { nodes: LogicalNode[]; removedCount: number; updatedCount: number } {
  const kept: LogicalNode[] = [];
  let removedCount = 0;
  let updatedCount = 0;

  for (const node of nodes) {
    if (node.url && node.uid !== undefined) {
      if (deleteLocalUids.has(node.uid)) {
        removedCount += 1;
        continue;
      }
      if (relocateLocalUids.has(node.uid)) {
        continue;
      }
      let nextTitle = node.title;
      if (titleUpdatesByUid.has(node.uid)) {
        nextTitle = titleUpdatesByUid.get(node.uid)!;
        updatedCount += 1;
      }
      kept.push({
        uid: node.uid,
        title: nextTitle,
        url: node.url,
        createdAt: node.createdAt,
        children: []
      });
      continue;
    }

    const wasEmpty = node.children.length === 0;
    const nested = pruneAndUpdateLocalNodes(
      node.children,
      deleteLocalUids,
      relocateLocalUids,
      titleUpdatesByUid
    );
    removedCount += nested.removedCount;
    updatedCount += nested.updatedCount;
    if (!wasEmpty && nested.nodes.length === 0) {
      continue;
    }
    kept.push({
      title: node.title,
      createdAt: node.createdAt,
      children: nested.nodes
    });
  }

  return { nodes: kept, removedCount, updatedCount };
}

function filterImportedSubtree(
  folder: LogicalNode,
  importRemoteUids: Set<number>,
  relocatedRemoteUids: Set<number>
): { node: LogicalNode | null; addedCount: number; relocatedCount: number } {
  const keptChildren: LogicalNode[] = [];
  let addedCount = 0;
  let relocatedCount = 0;

  for (const child of folder.children) {
    if (child.url && child.uid !== undefined) {
      if (importRemoteUids.has(child.uid)) {
        keptChildren.push({
          title: child.title,
          url: child.url,
          createdAt: child.createdAt,
          children: []
        });
        if (relocatedRemoteUids.has(child.uid)) {
          relocatedCount += 1;
        } else {
          addedCount += 1;
        }
      }
    } else if (!child.url) {
      const nested = filterImportedSubtree(child, importRemoteUids, relocatedRemoteUids);
      if (nested.node) {
        keptChildren.push(nested.node);
        addedCount += nested.addedCount;
        relocatedCount += nested.relocatedCount;
      }
    }
  }

  const wasEmptyFolder = folder.children.length === 0;
  if (!wasEmptyFolder && keptChildren.length === 0) {
    return { node: null, addedCount: 0, relocatedCount: 0 };
  }

  return {
    node: {
      title: folder.title,
      createdAt: folder.createdAt,
      children: keptChildren
    },
    addedCount,
    relocatedCount
  };
}

function mergeNodeLists(
  localNodes: LogicalNode[],
  remoteNodes: LogicalNode[],
  importRemoteUids: Set<number>,
  relocatedRemoteUids: Set<number>
): { nodes: LogicalNode[]; addedFromRemote: number; relocatedFromRemote: number } {
  const merged: LogicalNode[] = [...localNodes];

  const localFoldersByName = new Map<string, LogicalNode>();
  for (const node of merged) {
    if (!node.url) {
      const key = normalizeFolderKey(node.title);
      if (!localFoldersByName.has(key)) {
        localFoldersByName.set(key, node);
      }
    }
  }

  let addedFromRemote = 0;
  let relocatedFromRemote = 0;

  for (const remoteNode of remoteNodes) {
    if (remoteNode.url && remoteNode.uid !== undefined) {
      if (importRemoteUids.has(remoteNode.uid)) {
        merged.push({
          title: remoteNode.title,
          url: remoteNode.url,
          createdAt: remoteNode.createdAt,
          children: []
        });
        if (relocatedRemoteUids.has(remoteNode.uid)) {
          relocatedFromRemote += 1;
        } else {
          addedFromRemote += 1;
        }
      }
      continue;
    }

    const folderKey = normalizeFolderKey(remoteNode.title);
    const matchingFolder = localFoldersByName.get(folderKey);

    if (matchingFolder) {
      const nested = mergeNodeLists(
        matchingFolder.children,
        remoteNode.children,
        importRemoteUids,
        relocatedRemoteUids
      );
      matchingFolder.children = nested.nodes;
      addedFromRemote += nested.addedFromRemote;
      relocatedFromRemote += nested.relocatedFromRemote;
    } else {
      const importedSubtree = filterImportedSubtree(
        remoteNode,
        importRemoteUids,
        relocatedRemoteUids
      );
      if (importedSubtree.node) {
        merged.push(importedSubtree.node);
        localFoldersByName.set(folderKey, importedSubtree.node);
        addedFromRemote += importedSubtree.addedCount;
        relocatedFromRemote += importedSubtree.relocatedCount;
      }
    }
  }

  return { nodes: merged, addedFromRemote, relocatedFromRemote };
}

function stripRolePrefix(folderPath: string): string {
  const parts = folderPath.split(' / ');
  return parts.length > 1 ? parts.slice(1).join(' / ') : '';
}

function toDiffSample(entry: BookmarkEntry): SyncDiffSample {
  return {
    title: entry.title || entry.url,
    url: entry.url,
    folderPath: stripRolePrefix(entry.folderPath)
  };
}

export function computeSyncDiffPreview(
  localItems: BookmarkItem[],
  remoteItems: BookmarkItem[],
  baseItems?: BookmarkItem[] | null
): SyncDiffPreview {
  const localByUrl = collectEntriesByUrl(buildLogicalRoots(localItems).roots);
  const remoteByUrl = collectEntriesByUrl(buildLogicalRoots(remoteItems).roots);
  const baseByUrl =
    baseItems && baseItems.length > 0 ? collectEntriesByUrl(buildLogicalRoots(baseItems).roots) : null;

  const localAddedSamples: SyncDiffSample[] = [];
  const remoteAddedSamples: SyncDiffSample[] = [];
  const localRemovedSamples: SyncDiffSample[] = [];
  const remoteRemovedSamples: SyncDiffSample[] = [];
  const modifiedSamples: SyncDiffSample[] = [];

  let localAdded = 0;
  let localRemoved = 0;
  let remoteAdded = 0;
  let remoteRemoved = 0;
  let modified = 0;

  const allUrls = new Set<string>([
    ...localByUrl.keys(),
    ...remoteByUrl.keys(),
    ...(baseByUrl ? baseByUrl.keys() : [])
  ]);

  if (baseByUrl) {
    for (const url of allUrls) {
      const bList = baseByUrl.get(url) ?? [];
      const lList = localByUrl.get(url) ?? [];
      const rList = remoteByUrl.get(url) ?? [];

      const baseToLocal = pairEntriesByPriority(bList, lList);
      const baseToRemote = pairEntriesByPriority(bList, rList);

      for (const b of bList) {
        const l = baseToLocal.pairs.get(b.uid);
        const r = baseToRemote.pairs.get(b.uid);
        if (!l) {
          localRemoved += 1;
          if (localRemovedSamples.length < MAX_DIFF_SAMPLES) {
            localRemovedSamples.push(toDiffSample(b));
          }
        }
        if (!r) {
          remoteRemoved += 1;
          if (remoteRemovedSamples.length < MAX_DIFF_SAMPLES) {
            remoteRemovedSamples.push(toDiffSample(b));
          }
        }
        if (l && r) {
          const localChanged = l.title !== b.title || l.folderPath !== b.folderPath;
          const remoteChanged = r.title !== b.title || r.folderPath !== b.folderPath;
          if (localChanged || remoteChanged) {
            modified += 1;
            if (modifiedSamples.length < MAX_DIFF_SAMPLES) {
              modifiedSamples.push(toDiffSample(remoteChanged ? r : l));
            }
          }
        }
      }

      for (const l of lList) {
        if (!baseToLocal.matchedTargetUids.has(l.uid)) {
          localAdded += 1;
          if (localAddedSamples.length < MAX_DIFF_SAMPLES) {
            localAddedSamples.push(toDiffSample(l));
          }
        }
      }

      for (const r of rList) {
        if (!baseToRemote.matchedTargetUids.has(r.uid)) {
          remoteAdded += 1;
          if (remoteAddedSamples.length < MAX_DIFF_SAMPLES) {
            remoteAddedSamples.push(toDiffSample(r));
          }
        }
      }
    }
  } else {
    for (const url of allUrls) {
      const lList = localByUrl.get(url) ?? [];
      const rList = remoteByUrl.get(url) ?? [];
      const localToRemote = pairEntriesByPriority(lList, rList, { allowGreedyFallback: true });

      for (const l of lList) {
        const r = localToRemote.pairs.get(l.uid);
        if (!r) {
          localAdded += 1;
          if (localAddedSamples.length < MAX_DIFF_SAMPLES) {
            localAddedSamples.push(toDiffSample(l));
          }
        } else if (l.title !== r.title || l.folderPath !== r.folderPath) {
          modified += 1;
          if (modifiedSamples.length < MAX_DIFF_SAMPLES) {
            modifiedSamples.push(toDiffSample(r));
          }
        }
      }

      for (const r of rList) {
        if (!localToRemote.matchedTargetUids.has(r.uid)) {
          remoteAdded += 1;
          if (remoteAddedSamples.length < MAX_DIFF_SAMPLES) {
            remoteAddedSamples.push(toDiffSample(r));
          }
        }
      }
    }
  }

  return {
    localAdded,
    localRemoved,
    remoteAdded,
    remoteRemoved,
    modified,
    localAddedSamples,
    remoteAddedSamples,
    localRemovedSamples,
    remoteRemovedSamples,
    modifiedSamples
  };
}

function serializeLogicalRoots(
  roots: Record<BookmarkRootRole, LogicalNode[]>,
  localTitles: Partial<Record<BookmarkRootRole, string>>,
  remoteTitles?: Partial<Record<BookmarkRootRole, string>>
): BookmarkItem[] {
  const items: BookmarkItem[] = [];
  let order = 0;

  function appendLogicalNodes(nodes: LogicalNode[], parentId: string): void {
    for (const node of nodes) {
      const id = `n-${order}`;
      items.push({
        id,
        parentId,
        title: node.title,
        url: node.url,
        order: order++,
        createdAt: node.createdAt
      });

      if (!node.url && node.children.length > 0) {
        appendLogicalNodes(node.children, id);
      }
    }
  }

  for (const role of ROOT_ROLE_ORDER) {
    const nodes = roots[role];
    const rootTitle = localTitles[role] || remoteTitles?.[role] || DEFAULT_ROOT_TITLES[role];
    const hasContent =
      nodes.length > 0 || Boolean(localTitles[role]) || Boolean(remoteTitles?.[role]);
    if (!hasContent) continue;

    const rootId = `n-${order}`;
    items.push({
      id: rootId,
      rootRole: role,
      title: rootTitle,
      order: order++,
      createdAt: 0
    });

    appendLogicalNodes(nodes, rootId);
  }

  return items;
}

export function mergeBookmarkItems(
  localItems: BookmarkItem[],
  remoteItems: BookmarkItem[],
  baseItems?: BookmarkItem[] | null
): MergeBookmarkResult {
  const local = buildLogicalRoots(localItems);
  const remote = buildLogicalRoots(remoteItems);
  const usedThreeWay = Boolean(baseItems && baseItems.length > 0);

  const localByUrl = collectEntriesByUrl(local.roots);
  const remoteByUrl = collectEntriesByUrl(remote.roots);

  const deleteLocalUids = new Set<number>();
  const relocateLocalUids = new Set<number>();
  const titleUpdatesByUid = new Map<number, string>();
  const importRemoteUids = new Set<number>();
  const relocatedRemoteUids = new Set<number>();

  if (usedThreeWay && baseItems) {
    const baseByUrl = collectEntriesByUrl(buildLogicalRoots(baseItems).roots);
    const allUrls = new Set<string>([
      ...baseByUrl.keys(),
      ...localByUrl.keys(),
      ...remoteByUrl.keys()
    ]);

    for (const url of allUrls) {
      const bList = baseByUrl.get(url) ?? [];
      const lList = localByUrl.get(url) ?? [];
      const rList = remoteByUrl.get(url) ?? [];

      const baseToLocal = pairEntriesByPriority(bList, lList);
      const baseToRemote = pairEntriesByPriority(bList, rList);

      for (const b of bList) {
        const l = baseToLocal.pairs.get(b.uid);
        const r = baseToRemote.pairs.get(b.uid);

        if (l && !r) {
          const localEdited = l.title !== b.title || l.folderPath !== b.folderPath;
          if (!localEdited) {
            deleteLocalUids.add(l.uid);
          }
        } else if (!l && r) {
          const remoteEdited = r.title !== b.title || r.folderPath !== b.folderPath;
          if (remoteEdited) {
            importRemoteUids.add(r.uid);
          }
        } else if (l && r) {
          const localTitleEdited = l.title !== b.title;
          const remoteTitleEdited = r.title !== b.title;
          const localMoved = l.folderPath !== b.folderPath;
          const remoteMoved = r.folderPath !== b.folderPath;

          if (!localTitleEdited && !localMoved && remoteMoved) {
            relocateLocalUids.add(l.uid);
            importRemoteUids.add(r.uid);
            relocatedRemoteUids.add(r.uid);
          } else if (!localTitleEdited && remoteTitleEdited) {
            titleUpdatesByUid.set(l.uid, r.title);
          }
        }
      }

      const newLocal = lList.filter(l => !baseToLocal.matchedTargetUids.has(l.uid));
      const newRemote = rList.filter(r => !baseToRemote.matchedTargetUids.has(r.uid));
      if (newRemote.length > 0) {
        const matchedNewLocalUids = new Set<number>();
        for (const r of newRemote) {
          const sameFolderLocal = newLocal.find(
            l => !matchedNewLocalUids.has(l.uid) && l.folderPath === r.folderPath
          );
          if (sameFolderLocal) {
            matchedNewLocalUids.add(sameFolderLocal.uid);
            continue;
          }
          importRemoteUids.add(r.uid);
        }
      }
    }
  } else {
    for (const [url, rList] of remoteByUrl) {
      const lList = localByUrl.get(url) ?? [];
      const remoteToLocal = pairEntriesByPriority(rList, lList, { allowGreedyFallback: true });
      for (const r of rList) {
        if (!remoteToLocal.pairs.has(r.uid)) {
          importRemoteUids.add(r.uid);
        }
      }
    }
  }

  const prunedLocalRoots: Record<BookmarkRootRole, LogicalNode[]> = {
    bar: [],
    other: [],
    mobile: [],
    menu: []
  };
  let removedByRemote = 0;
  let updatedFromRemote = 0;

  const needsLocalTransform =
    deleteLocalUids.size > 0 || relocateLocalUids.size > 0 || titleUpdatesByUid.size > 0;

  for (const role of ROOT_ROLE_ORDER) {
    if (needsLocalTransform) {
      const transformed = pruneAndUpdateLocalNodes(
        local.roots[role],
        deleteLocalUids,
        relocateLocalUids,
        titleUpdatesByUid
      );
      prunedLocalRoots[role] = transformed.nodes;
      removedByRemote += transformed.removedCount;
      updatedFromRemote += transformed.updatedCount;
    } else {
      prunedLocalRoots[role] = local.roots[role];
    }
  }

  const mergedRoots: Record<BookmarkRootRole, LogicalNode[]> = {
    bar: [],
    other: [],
    mobile: [],
    menu: []
  };
  let addedFromRemote = 0;

  for (const role of ROOT_ROLE_ORDER) {
    const mergedRole = mergeNodeLists(
      prunedLocalRoots[role],
      remote.roots[role],
      importRemoteUids,
      relocatedRemoteUids
    );
    mergedRoots[role] = mergedRole.nodes;
    addedFromRemote += mergedRole.addedFromRemote;
    updatedFromRemote += mergedRole.relocatedFromRemote;
  }

  const mergedItems = serializeLogicalRoots(mergedRoots, local.rootTitles, remote.rootTitles);

  return {
    items: mergedItems,
    addedFromRemote,
    removedByRemote,
    updatedFromRemote,
    localCount: countBookmarks(localItems),
    mergedCount: countBookmarks(mergedItems),
    usedThreeWay
  };
}

function insertNodeAtPath(
  rootNodes: LogicalNode[],
  folderPath: string[],
  bookmark: LogicalNode
): void {
  let cursor = rootNodes;
  for (const segment of folderPath) {
    const key = normalizeFolderKey(segment);
    let existing = cursor.find(node => !node.url && normalizeFolderKey(node.title) === key);
    if (!existing) {
      existing = { title: segment, createdAt: 0, children: [] };
      cursor.push(existing);
    }
    cursor = existing.children;
  }
  cursor.push(bookmark);
}

function hasBookmarkAtPath(
  rootNodes: LogicalNode[],
  folderPath: string[],
  url: string
): boolean {
  let cursor = rootNodes;
  for (const segment of folderPath) {
    const key = normalizeFolderKey(segment);
    const existing = cursor.find(node => !node.url && normalizeFolderKey(node.title) === key);
    if (!existing) return false;
    cursor = existing.children;
  }
  return cursor.some(node => node.url === url);
}

export function projectLocalItemsWithPreservedContext(
  localItems: BookmarkItem[],
  baseItems: BookmarkItem[] | null,
  nativeRoles: Set<BookmarkRootRole>,
  skippedItems: SkippedBookmarkRecord[] = []
): BookmarkItem[] {
  const missingRoles = ROOT_ROLE_ORDER.filter(role => role !== 'other' && !nativeRoles.has(role));
  const hasMissingRoleBase = Boolean(baseItems && baseItems.length > 0 && missingRoles.length > 0);
  const localBookmarkCount = countBookmarks(localItems);
  const hasSkippedToRestore = skippedItems.length > 0 && localBookmarkCount > 0;

  if (!hasMissingRoleBase && !hasSkippedToRestore) {
    return localItems;
  }

  const local = buildLogicalRoots(localItems);
  let baseRootTitles: Partial<Record<BookmarkRootRole, string>> | undefined;
  let mutated = false;

  if (hasMissingRoleBase && baseItems) {
    const base = buildLogicalRoots(baseItems);
    baseRootTitles = base.rootTitles;

    const baseOtherCounts = new Map<string, number>();
    const baseMissingQueues = new Map<string, BookmarkRootRole[]>();

    const indexRole = (
      nodes: LogicalNode[],
      relPath: string[],
      onLeaf: (key: string) => void
    ) => {
      for (const node of nodes) {
        if (node.url) {
          const key = `${relPath.map(normalizeFolderKey).join('/')}\0${node.url}`;
          onLeaf(key);
        } else {
          const nextPath = node.title.trim() ? [...relPath, node.title.trim()] : relPath;
          indexRole(node.children, nextPath, onLeaf);
        }
      }
    };

    indexRole(base.roots.other, [], key => {
      baseOtherCounts.set(key, (baseOtherCounts.get(key) ?? 0) + 1);
    });

    for (const missingRole of missingRoles) {
      indexRole(base.roots[missingRole], [], key => {
        const list = baseMissingQueues.get(key);
        if (list) {
          list.push(missingRole);
        } else {
          baseMissingQueues.set(key, [missingRole]);
        }
      });
    }

    if (baseMissingQueues.size > 0) {
      const redistributeOther = (nodes: LogicalNode[], relPath: string[]): LogicalNode[] => {
        const kept: LogicalNode[] = [];
        for (const node of nodes) {
          if (node.url) {
            const key = `${relPath.map(normalizeFolderKey).join('/')}\0${node.url}`;
            const otherQuota = baseOtherCounts.get(key) ?? 0;
            if (otherQuota > 0) {
              baseOtherCounts.set(key, otherQuota - 1);
              kept.push(node);
              continue;
            }
            const missingQueue = baseMissingQueues.get(key);
            const targetRole = missingQueue?.shift();
            if (targetRole) {
              insertNodeAtPath(local.roots[targetRole], relPath, {
                title: node.title,
                url: node.url,
                createdAt: node.createdAt,
                children: []
              });
              mutated = true;
              continue;
            }
            kept.push(node);
          } else {
            const wasEmpty = node.children.length === 0;
            const nextPath = node.title.trim() ? [...relPath, node.title.trim()] : relPath;
            const nextChildren = redistributeOther(node.children, nextPath);
            if (!wasEmpty && nextChildren.length === 0) {
              continue;
            }
            kept.push({
              title: node.title,
              createdAt: node.createdAt,
              children: nextChildren
            });
          }
        }
        return kept;
      };

      local.roots.other = redistributeOther(local.roots.other, []);
    }
  }

  if (hasSkippedToRestore) {
    for (const skipped of skippedItems) {
      if (!hasBookmarkAtPath(local.roots[skipped.role], skipped.folderPath, skipped.url)) {
        insertNodeAtPath(local.roots[skipped.role], skipped.folderPath, {
          title: skipped.title,
          url: skipped.url,
          createdAt: skipped.createdAt,
          children: []
        });
        mutated = true;
      }
    }
  }

  if (!mutated) {
    return localItems;
  }

  return serializeLogicalRoots(local.roots, local.rootTitles, baseRootTitles);
}
