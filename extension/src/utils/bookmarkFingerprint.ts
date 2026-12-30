import type { BookmarkItem, BookmarkRootRole } from '../types';
import { buildChildrenMap, resolveRootRole, ROOT_ROLE_ORDER } from './bookmarks';

interface CanonicalNode {
  t: string;
  u?: string;
  c?: CanonicalNode[];
}

function buildCanonicalSubtree(
  nodes: BookmarkItem[],
  childrenMap: Map<string, BookmarkItem[]>,
  ancestors: Set<string>
): CanonicalNode[] {
  const result: CanonicalNode[] = [];
  for (const node of nodes) {
    if (ancestors.has(node.id)) continue;
    if (node.url) {
      result.push({
        t: node.title,
        u: node.url
      });
      continue;
    }

    ancestors.add(node.id);
    const children = childrenMap.get(node.id) ?? [];
    const canonicalChildren = buildCanonicalSubtree(children, childrenMap, ancestors);
    ancestors.delete(node.id);
    result.push({
      t: node.title,
      c: canonicalChildren
    });
  }
  return result;
}

export function buildCanonicalTreePayload(items: BookmarkItem[]): string {
  const childrenMap = buildChildrenMap(items);
  const rootItems = childrenMap.get('') ?? [];

  const groupedByRole: Record<BookmarkRootRole, CanonicalNode[]> = {
    bar: [],
    other: [],
    mobile: [],
    menu: []
  };

  for (const root of rootItems) {
    const role = resolveRootRole(root);
    if (root.url) {
      groupedByRole[role].push({ t: root.title, u: root.url });
    } else {
      const children = childrenMap.get(root.id) ?? [];
      const ancestors = new Set<string>([root.id]);
      groupedByRole[role].push(...buildCanonicalSubtree(children, childrenMap, ancestors));
    }
  }

  const ordered = ROOT_ROLE_ORDER.filter(role => role !== 'menu' || groupedByRole.menu.length > 0).map(
    role => [role, groupedByRole[role]]
  );
  return JSON.stringify(ordered);
}

type Uint8ArrayWithToHex = Uint8Array & { toHex?: () => string };

const TEXT_ENCODER = new TextEncoder();
const HEX_BYTES = Array.from({ length: 256 }, (_, value) => value.toString(16).padStart(2, '0'));

function bytesToHex(bytes: Uint8ArrayWithToHex): string {
  if (typeof bytes.toHex === 'function') {
    return bytes.toHex();
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += HEX_BYTES[bytes[i]!]!;
  }
  return hex;
}

export async function buildBookmarkFingerprint(items: BookmarkItem[]): Promise<string> {
  const payload = buildCanonicalTreePayload(items);
  const data = TEXT_ENCODER.encode(payload);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(hashBuffer));
}
