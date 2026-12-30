import type { EffectiveTheme, ThemeName } from '../types';

export interface ThemeOption {
  value: ThemeName;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { value: 'system' },
  { value: 'light' },
  { value: 'dark' }
];

const THEME_CACHE_KEY = 'remark:theme';
const LEGACY_DARK_THEMES = new Set(['terminal']);
const LEGACY_LIGHT_THEMES = new Set(['brutalist', 'editorial', 'minimal', 'glass']);

export function normalizeTheme(value: unknown): ThemeName {
  if (value === 'system' || value === 'light' || value === 'dark') {
    return value;
  }
  if (typeof value === 'string') {
    if (LEGACY_DARK_THEMES.has(value)) return 'dark';
    if (LEGACY_LIGHT_THEMES.has(value)) return 'light';
  }
  return 'system';
}

export function resolveEffectiveTheme(theme: ThemeName, prefersDark: boolean): EffectiveTheme {
  if (theme === 'system') return prefersDark ? 'dark' : 'light';
  return theme;
}

export function applyThemeToDocument(theme: ThemeName): EffectiveTheme {
  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const effective = resolveEffectiveTheme(theme, !!prefersDark);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = effective;
    document.documentElement.dataset.themeMode = theme;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_CACHE_KEY, theme);
    }
  } catch {}
  return effective;
}

export function hydrateThemeFromCache(): ThemeName {
  let cached: ThemeName = 'system';
  try {
    if (typeof localStorage !== 'undefined') {
      cached = normalizeTheme(localStorage.getItem(THEME_CACHE_KEY));
    }
  } catch {}
  applyThemeToDocument(cached);
  return cached;
}
