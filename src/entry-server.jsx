import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import AppRoutes from './AppRoutes';

// Re-exported so prerender.js can read them from this one SSR bundle. The SSR
// build has a single entry, so a second import path would not resolve.
export { routeMeta, PRERENDER_ROUTES, SITE_URL } from './data/routeMeta';

/**
 * Build-time render of a single route to an HTML string.
 *
 * Only ever called by scripts/prerender.js; it is never shipped to the
 * browser. StaticRouter is the server counterpart of the BrowserRouter in
 * App.jsx, so both mount the identical route table from AppRoutes.
 *
 * Effects do not run during renderToString, which is what makes this safe
 * here: the theme hook, the countdown interval and every fetch live in
 * useEffect, so none of them touch window or localStorage at build time.
 */
export function render(url) {
  return renderToString(
    <StrictMode>
      <StaticRouter location={url}>
        <AppRoutes />
      </StaticRouter>
    </StrictMode>
  );
}
