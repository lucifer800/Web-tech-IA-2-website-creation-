import { useEffect } from 'react';

const SITE_URL = 'https://abcdefghijklmnop-beige.vercel.app';

/**
 * Per-route title, description and canonical URL.
 *
 * Every route is served the same index.html, so without this each page claims
 * the home page's title and description. That is the single biggest on-page
 * SEO gap in a Vite SPA.
 *
 * Caveat worth knowing: this runs client-side, so it reaches crawlers that
 * execute JavaScript (Google does) but not those that do not. The static tags
 * in index.html remain the fallback for everyone else. Pre-rendering each
 * route at build time is the fix that covers both, and is a larger change.
 */
function setMeta(attr, key, value) {
  if (!value) return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', value);
}

export function useDocumentMeta({ title, description, path = '/' }) {
  useEffect(() => {
    const url = `${SITE_URL}${path}`;

    document.title = title;

    setMeta('name', 'description', description);
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:url', url);
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', description);

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', url);
  }, [title, description, path]);
}
