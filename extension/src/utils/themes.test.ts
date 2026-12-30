import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { applyThemeToDocument, hydrateThemeFromCache, normalizeTheme } from './themes';

describe('theme normalization and synchronous cache hydration', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;

  let storageMap: Map<string, string>;
  let dataset: Record<string, string>;
  let prefersDark = false;

  beforeEach(() => {
    storageMap = new Map();
    dataset = {};
    prefersDark = false;

    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { documentElement: { dataset } }
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        matchMedia: () => ({ matches: prefersDark })
      }
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storageMap.set(key, value);
        }
      }
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: originalLocalStorage
    });
  });

  it('persists explicit theme to cache and hydrates before async storage loads', () => {
    expect(applyThemeToDocument('dark')).toBe('dark');
    expect(dataset.theme).toBe('dark');
    expect(dataset.themeMode).toBe('dark');

    dataset.theme = '';
    dataset.themeMode = '';
    expect(hydrateThemeFromCache()).toBe('dark');
    expect(dataset.theme).toBe('dark');
    expect(dataset.themeMode).toBe('dark');
  });

  it('follows system preference when cached theme is system or absent', () => {
    prefersDark = true;
    expect(hydrateThemeFromCache()).toBe('system');
    expect(dataset.theme).toBe('dark');
    expect(dataset.themeMode).toBe('system');
    expect(normalizeTheme('terminal')).toBe('dark');
    expect(normalizeTheme('minimal')).toBe('light');
  });
});
