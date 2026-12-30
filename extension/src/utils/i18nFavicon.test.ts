import { beforeEach, describe, expect, it } from 'bun:test';
import {
  computeRgbaSignature,
  getCachedFaviconResolution,
  getDomainMonogram,
  getFaviconCacheSize,
  isDefaultChromeFavicon,
  MAX_FAVICON_CACHE_ENTRIES,
  resetFaviconCacheForTest,
  setCachedFaviconResolution
} from './favicon';
import { formatCountdown, formatRelativeTime } from './i18n';

describe('i18n and favicon edge cases', () => {
  beforeEach(() => {
    resetFaviconCacheForTest();
  });

  it('supports custom empty fallback for non-sync relative timestamps and minute-safe countdowns', () => {
    expect(formatRelativeTime(0, 'en')).toBe('Never synced');
    expect(formatRelativeTime(0, 'zh')).toBe('从未同步');
    expect(formatRelativeTime(0, 'en', 10_000, 'unknown time')).toBe('unknown time');
    expect(formatRelativeTime(0, 'zh', 10_000, '未知时间')).toBe('未知时间');

    expect(formatCountdown(35_000, 'en', 10_000)).toBe('<1m');
    expect(formatCountdown(35_000, 'zh', 10_000)).toBe('1 分钟内');
    expect(formatCountdown(130_000, 'en', 10_000)).toBe('in 2m');
    expect(formatCountdown(130_000, 'zh', 10_000)).toBe('2 分钟后');
  });

  it('extracts full Unicode code points for emoji monogram fallback instead of broken surrogates', () => {
    const result = getDomainMonogram('', '🚀 Launchpad');
    expect(result.letter).toBe('🚀');
  });

  it('produces deterministic RGBA signatures and distinguishes pixel changes', () => {
    const emptySig = computeRgbaSignature([]);
    expect(emptySig.endsWith(':0')).toBe(true);

    const a = new Uint8ClampedArray([120, 120, 120, 255, 0, 0, 0, 0]);
    const b = new Uint8ClampedArray([120, 120, 120, 255, 0, 0, 0, 0]);
    const c = new Uint8ClampedArray([121, 120, 120, 255, 0, 0, 0, 0]);

    expect(computeRgbaSignature(a)).toBe(computeRgbaSignature(b));
    expect(computeRgbaSignature(a).endsWith(':1')).toBe(true);
    expect(computeRgbaSignature(a)).not.toBe(computeRgbaSignature(c));
  });

  it('enforces bounded LRU eviction across 0, 1, N-1, N, and N+1 cache entries', () => {
    const limit = MAX_FAVICON_CACHE_ENTRIES;
    expect(getFaviconCacheSize()).toBe(0);
    setCachedFaviconResolution('', 'valid');
    expect(getFaviconCacheSize()).toBe(0);

    setCachedFaviconResolution('key-0', 'valid');
    expect(getFaviconCacheSize()).toBe(1);
    expect(getCachedFaviconResolution('key-0')).toBe('valid');

    for (let i = 1; i < limit - 1; i += 1) {
      setCachedFaviconResolution(`key-${i}`, i % 2 === 0 ? 'valid' : 'default');
    }
    expect(getFaviconCacheSize()).toBe(limit - 1);

    setCachedFaviconResolution(`key-${limit - 1}`, 'valid');
    expect(getFaviconCacheSize()).toBe(limit);

    expect(getCachedFaviconResolution('key-0')).toBe('valid');

    setCachedFaviconResolution(`key-${limit}`, 'default');
    expect(getFaviconCacheSize()).toBe(limit);
    expect(getCachedFaviconResolution('key-1')).toBeUndefined();
    expect(getCachedFaviconResolution('key-0')).toBe('valid');
    expect(getCachedFaviconResolution(`key-${limit}`)).toBe('default');

    setCachedFaviconResolution(`key-${limit}`, 'valid');
    expect(getFaviconCacheSize()).toBe(limit);
    expect(getCachedFaviconResolution(`key-${limit}`)).toBe('valid');
  });

  it('treats zero-dimension images as invalid default favicons', async () => {
    const broken = { naturalWidth: 0, naturalHeight: 0 } as HTMLImageElement;
    expect(await isDefaultChromeFavicon(broken)).toBe(true);
  });
});
