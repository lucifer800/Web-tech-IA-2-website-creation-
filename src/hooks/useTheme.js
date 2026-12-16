import { useCallback, useEffect, useState } from 'react';

export const THEME_KEY = 'energy-cup-theme';

/**
 * Reads the theme the page is already showing.
 *
 * The inline script in index.html sets data-theme before React mounts, so the
 * attribute is the source of truth here. Reading it back (rather than
 * recomputing from storage) keeps the hook and that script from disagreeing on
 * the first render, which is what causes a flash of the wrong theme.
 */
function currentTheme() {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.getAttribute('data-theme') === 'light'
    ? 'light'
    : 'dark';
}

function storedPreference() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    // Safari in private mode throws on localStorage. Fall back to the OS.
    return null;
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(currentTheme);

  // Apply the theme and remember the choice.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Not being able to persist is not worth breaking the toggle over.
    }
  }, [theme]);

  // Follow the OS only while the visitor has not picked a theme themselves.
  useEffect(() => {
    if (storedPreference()) return undefined;

    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = e => setTheme(e.matches ? 'light' : 'dark');

    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const toggle = useCallback(() => {
    setTheme(prev => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  return { theme, toggle };
}
