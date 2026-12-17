import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const { render, routeMeta, PRERENDER_ROUTES, SITE_URL } = await import(
  resolve(root, 'dist-ssr/entry-server.js')
);

const template = readFileSync(resolve(root, 'dist/index.html'), 'utf8');

/** Escape for use inside a double-quoted HTML attribute. */
const attr = s =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Replace a tag in the template rather than appending a second one. Appending
 * would leave two <title> or two canonical tags per page, and crawlers treat
 * duplicates as a defect. Throwing on a missed match is deliberate: a silent
 * no-op here would ship pages that all claim the home page's metadata, which
 * is exactly the bug this script exists to fix.
 */
function replaceTag(html, pattern, replacement) {
  if (!pattern.test(html)) {
    throw new Error(`prerender: expected tag not found: ${pattern}`);
  }
  return html.replace(pattern, replacement);
}

function pageHtml(route, meta, appHtml) {
  const url = `${SITE_URL}${route === '/' ? '/' : route}`;
  let html = template;

  html = replaceTag(html, /<title>[\s\S]*?<\/title>/, `<title>${attr(meta.title)}</title>`);
  html = replaceTag(
    html,
    /<meta\s+name="description"[\s\S]*?\/>/,
    `<meta name="description" content="${attr(meta.description)}" />`
  );
  html = replaceTag(
    html,
    /<meta property="og:title"[^>]*\/>/,
    `<meta property="og:title" content="${attr(meta.title)}" />`
  );
  html = replaceTag(
    html,
    /<meta\s+property="og:description"[\s\S]*?\/>/,
    `<meta property="og:description" content="${attr(meta.description)}" />`
  );
  html = replaceTag(
    html,
    /<meta property="og:url"[^>]*\/>/,
    `<meta property="og:url" content="${attr(url)}" />`
  );
  html = replaceTag(
    html,
    /<link rel="canonical"[^>]*\/>/,
    `<link rel="canonical" href="${attr(url)}" />`
  );
  html = replaceTag(html, /<div id="root"><\/div>/, `<div id="root">${appHtml}</div>`);

  return html;
}

/**
 * React 19 emits <link rel="preload" as="image"> for every image it renders.
 * That is the wrong trade here: all fourteen sport photos sit in a carousel
 * below the fold, so preloading them pulls about a megabyte at high priority
 * and competes with the hero and the stylesheet. Dropping the hints lets the
 * images load normally, lazily where the markup says so.
 *
 * Revisit if a real above-the-fold hero image is ever added: preloading that
 * one would help.
 */
const stripImagePreloads = html =>
  html.replace(/<link\b(?=[^>]*\brel="preload")(?=[^>]*\bas="image")[^>]*>/g, '');

let count = 0;
for (const route of PRERENDER_ROUTES) {
  const appHtml = stripImagePreloads(render(route));

  const outDir = route === '/' ? resolve(root, 'dist') : resolve(root, 'dist', route.slice(1));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, 'index.html'), pageHtml(route, routeMeta[route], appHtml), 'utf8');

  console.log(`  prerendered ${route.padEnd(14)} ${String(Math.round(appHtml.length / 1024)).padStart(4)} kB of markup`);
  count += 1;
}

console.log(`✓ prerendered ${count} route${count === 1 ? '' : 's'}`);
