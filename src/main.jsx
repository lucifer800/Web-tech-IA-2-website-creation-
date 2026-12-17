import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './styles/global.css';
import App from './App';

const container = document.getElementById('root');

// Pre-rendered routes arrive with markup already in #root, and reusing it is
// the whole point: createRoot would throw that server HTML away and repaint
// from scratch, undoing the first-paint win. Routes that were not
// pre-rendered still arrive empty and mount normally.
if (container.hasChildNodes()) {
  hydrateRoot(
    container,
    <StrictMode>
      <App />
    </StrictMode>
  );
} else {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

// Offline support. Only in a production build: a service worker in front of
// the dev server serves stale modules and makes hot reload look broken.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline support is optional; never block the page for it */
    });
  });
}

// Analytics stay dormant until VITE_GA_ID is set at build time, so there is no
// third-party script until you opt in.
const GA_ID = import.meta.env.VITE_GA_ID;
if (import.meta.env.PROD && GA_ID) {
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
  document.head.appendChild(s);

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', GA_ID, { anonymize_ip: true });
}
