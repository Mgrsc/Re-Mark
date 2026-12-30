import { browser } from 'wxt/browser';

const MONOGRAM_PALETTE = [
  '#2563eb',
  '#7c3aed',
  '#0891b2',
  '#059669',
  '#d97706',
  '#dc2626',
  '#db2777',
  '#4f46e5'
];

const FAVICON_PROBE_SAMPLE_SIZE = 16;
const SENTINEL_FAVICON_PAGE_URL = 'https://remark-default-favicon-sentinel.invalid/';
export const MAX_FAVICON_CACHE_ENTRIES = 512;

export type FaviconResolutionState = 'valid' | 'default';

let cachedFaviconSupport: boolean | null = null;
let sentinelSignaturePromise: Promise<string | null> | null = null;
let probeCanvas: HTMLCanvasElement | null = null;
const faviconResolutionCache = new Map<string, FaviconResolutionState>();

export function supportsChromeFaviconApi(): boolean {
  if (cachedFaviconSupport !== null) return cachedFaviconSupport;
  try {
    const manifest = browser.runtime.getManifest();
    const permissions = manifest.permissions ?? [];
    cachedFaviconSupport = permissions.includes('favicon');
  } catch {
    cachedFaviconSupport = false;
  }
  return cachedFaviconSupport;
}

export function getFaviconUrl(pageUrl: string, size = 32): string | null {
  if (!supportsChromeFaviconApi()) return null;
  if (!/^https?:\/\//i.test(pageUrl)) return null;
  try {
    const url = new URL('/_favicon/', browser.runtime.getURL('/'));
    url.searchParams.set('pageUrl', pageUrl);
    url.searchParams.set('size', String(size));
    return url.toString();
  } catch {
    return null;
  }
}

export function computeRgbaSignature(pixels: ArrayLike<number>): string {
  let hash = 0x811c9dc5;
  let nonZeroAlpha = 0;
  for (let i = 0; i < pixels.length; i += 1) {
    const value = pixels[i] ?? 0;
    if ((i & 3) === 3 && value > 0) {
      nonZeroAlpha += 1;
    }
    hash ^= value;
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16)}:${nonZeroAlpha}`;
}

export function extractImageSignature(image: CanvasImageSource): string | null {
  if (typeof document === 'undefined') return null;
  try {
    if (!probeCanvas) {
      probeCanvas = document.createElement('canvas');
      probeCanvas.width = FAVICON_PROBE_SAMPLE_SIZE;
      probeCanvas.height = FAVICON_PROBE_SAMPLE_SIZE;
    }
    const ctx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, FAVICON_PROBE_SAMPLE_SIZE, FAVICON_PROBE_SAMPLE_SIZE);
    ctx.drawImage(image, 0, 0, FAVICON_PROBE_SAMPLE_SIZE, FAVICON_PROBE_SAMPLE_SIZE);
    const { data } = ctx.getImageData(0, 0, FAVICON_PROBE_SAMPLE_SIZE, FAVICON_PROBE_SAMPLE_SIZE);
    return computeRgbaSignature(data);
  } catch {
    return null;
  }
}

function getDefaultFaviconSignature(size = 32): Promise<string | null> {
  if (sentinelSignaturePromise) return sentinelSignaturePromise;
  const sentinelUrl = getFaviconUrl(SENTINEL_FAVICON_PAGE_URL, size);
  if (!sentinelUrl || typeof Image === 'undefined') {
    sentinelSignaturePromise = Promise.resolve(null);
    return sentinelSignaturePromise;
  }
  sentinelSignaturePromise = new Promise<string | null>(resolve => {
    const probe = new Image();
    probe.decoding = 'async';
    probe.onload = () => {
      resolve(extractImageSignature(probe));
    };
    probe.onerror = () => {
      sentinelSignaturePromise = null;
      resolve(null);
    };
    probe.src = sentinelUrl;
  });
  return sentinelSignaturePromise;
}

export function prewarmDefaultFaviconSignature(size = 32): void {
  if (!supportsChromeFaviconApi()) return;
  void getDefaultFaviconSignature(size);
}

export function peekCachedFaviconResolution(cacheKey: string): FaviconResolutionState | undefined {
  if (!cacheKey) return undefined;
  return faviconResolutionCache.get(cacheKey);
}

export function getCachedFaviconResolution(cacheKey: string): FaviconResolutionState | undefined {
  if (!cacheKey) return undefined;
  const existing = faviconResolutionCache.get(cacheKey);
  if (!existing) return undefined;
  faviconResolutionCache.delete(cacheKey);
  faviconResolutionCache.set(cacheKey, existing);
  return existing;
}

export function setCachedFaviconResolution(
  cacheKey: string,
  state: FaviconResolutionState,
  maxEntries = MAX_FAVICON_CACHE_ENTRIES
): void {
  if (!cacheKey || maxEntries <= 0) return;
  if (faviconResolutionCache.has(cacheKey)) {
    faviconResolutionCache.delete(cacheKey);
  }
  while (faviconResolutionCache.size >= maxEntries) {
    const oldestKey = faviconResolutionCache.keys().next().value;
    if (oldestKey === undefined) break;
    faviconResolutionCache.delete(oldestKey);
  }
  faviconResolutionCache.set(cacheKey, state);
}

export function getFaviconCacheSize(): number {
  return faviconResolutionCache.size;
}

export function resetFaviconCacheForTest(): void {
  faviconResolutionCache.clear();
  sentinelSignaturePromise = null;
}

export async function isDefaultChromeFavicon(
  image: HTMLImageElement,
  size = 32
): Promise<boolean> {
  if (image.naturalWidth === 0 || image.naturalHeight === 0) return true;
  const imageSignature = extractImageSignature(image);
  if (!imageSignature) return false;
  const sentinelSignature = await getDefaultFaviconSignature(size);
  if (!sentinelSignature) return false;
  return imageSignature === sentinelSignature;
}

export function getDomainMonogram(host: string, title: string): { letter: string; color: string } {
  const seed = (host || title || '?').toLowerCase();
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const color = MONOGRAM_PALETTE[Math.abs(hash) % MONOGRAM_PALETTE.length] ?? '#2563eb';
  const source = host || title || '?';
  const firstChar = Array.from(source.trim())[0];
  const letter = firstChar ? firstChar.toUpperCase() : '?';
  return { letter, color };
}
