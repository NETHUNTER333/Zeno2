import { initFrontendSentry } from './lib/sentry';

// Initialize Sentry SDK loaded as early as possible
initFrontendSentry();

import './lib/apiBase';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const last = Number(sessionStorage.getItem('kinich_preload_reload_at') || '0');
      if (Date.now() - last > 10_000) {
        sessionStorage.setItem('kinich_preload_reload_at', String(Date.now()));
        event.preventDefault();
        window.location.reload();
      }
    } catch {}
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
    <Analytics />
  </ErrorBoundary>
);
