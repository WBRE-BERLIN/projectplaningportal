import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@takto/ui/tokens.css';
import '@takto/ui/takto.css';
import { offline } from './api';
import { App } from './App';
import { watchInstall } from './lib/install';

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

// The installed app: served from the root so it may control every page (see routes/web.php).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      // This page was loaded before the worker could keep its files; tell it which they are.
      .then((registration) =>
        registration.active?.postMessage({
          type: 'keep',
          urls: [...performance.getEntriesByType('resource').map((entry) => entry.name), '/app/manifest.webmanifest', '/app/icon.svg', '/app/icon-192.png'],
        }),
      )
      .catch(() => undefined);
  });
}

// Without a connection: reports wait on the device and go out as soon as the server answers again.
offline.onSent = () => void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
const ping = () => void fetch('/api/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(
  () => offline.reached(true),
  () => offline.reached(false),
);
window.addEventListener('online', ping);
window.addEventListener('offline', () => offline.reached(false));
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && (offline.getState().offline || offline.getState().pending > 0) && ping());
window.setInterval(() => (offline.getState().offline || offline.getState().pending > 0) && document.visibilityState === 'visible' && ping(), 20_000);
if (navigator.onLine === false) offline.reached(false);
watchInstall();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
