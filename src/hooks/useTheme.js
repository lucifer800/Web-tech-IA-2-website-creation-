import { useCallback, useEffect, useState } from 'react';

export const THEME_KEY = 'energy-cup-theme';

/** Browser-chrome colour per theme, kept in step with the <meta> in index.html. */
const THEME_COLOR = { light: '#f6f4ee', dark: '#06122a' };

/**
 * Reads the theme the page is already showing.
 *
 * The inline script in index.html sets data-theme before React mounts, so the
 * attribute is the source of truth here. Reading it back (rather than
 * recomputing from storage) keeps the hook and that script from disagreeing on
 * the first render, which is what causes a flash of the wrong theme.
 *
 * Light is the default, so anything other than an explicit "dark" is light.
 */
function currentTheme() {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark'
    ? 'dark'
    : 'light';
}

export function useTheme() {
  const [theme, setTheme] = useState(currentTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLOR[theme]);

    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Not being able to persist is not worth breaking the toggle over.
    }
  }, [theme]);

  const toggle = useCallback(() => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, toggle };
}
