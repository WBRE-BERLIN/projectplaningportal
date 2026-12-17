import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@takto/ui/tokens.css';
import '@takto/ui/takto.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
