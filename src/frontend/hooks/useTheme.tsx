import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';

export type Theme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'theme';

function readInitialTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;

    // Back-compat: earlier builds only stored the theme nested inside
    // 'userSettings' (written by Settings.tsx's Preferences tab) and only
    // applied it when the user clicked Save - never on boot, so refreshing
    // silently reset everyone to light. Migrate that value once so an
    // existing choice isn't lost, then always use the flat `theme` key
    // from here on.
    const legacy = localStorage.getItem('userSettings');
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (parsed?.theme === 'dark' || parsed?.theme === 'light') return parsed.theme;
    }
  } catch {
    // ignore malformed/unavailable localStorage
  }
  // Fall back to the OS/browser preference so a first-time visitor gets
  // a sensible default instead of always-light.
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

/**
 * Centralizes dark/light mode so the choice actually sticks: applies the
 * `dark` class on <html> (tailwind.config.js: darkMode:'class') on every
 * change AND re-applies it on mount, persisting to localStorage under a
 * single `theme` key. Paired with the inline bootstrap script in
 * index.html, which applies the same class before React even paints, so
 * there's no flash-of-wrong-theme and no reset-to-light on reload.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readInitialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextType {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
