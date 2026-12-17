import { useEffect } from 'react';
import { routeMeta, SITE_URL } from '../data/routeMeta';

/**
 * Per-route title, description and canonical URL, keyed by path.
 *
 * Pre-rendered routes already ship these tags in their static HTML, so this
 * is what keeps them correct afterwards: client-side navigation never
 * reloads the document, so without it moving from / to /register would leave
 * the home page's title and canonical in place.
 *
 * Values come from routeMeta, the same source the prerender script reads, so
 * the static tags and the client-side ones cannot disagree.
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

export function useDocumentMeta(path = '/') {
  useEffect(() => {
    const meta = routeMeta[path];
    if (!meta) return;

    const { title, description } = meta;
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
  }, [path]);
}
