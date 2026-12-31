import './lang';
import './leave';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { api } from './api';
import { router } from './router';
import './theme.css';
import './style.css';
import './mode';

// After an update of the site, a page that was open asks for files that are
// gone. Loading it again gets the new ones. Once a minute, so it can't loop, and
// only when the server answers: without a connection the browser would replace
// the site with its own error page.
window.addEventListener('vite:preloadError', () => {
  let last: number;
  try {
    last = Number(sessionStorage.getItem('reloaded'));
  } catch {
    return; // Nothing would remember it, so it could go on for ever.
  }
  if (Date.now() - last < 60_000) return;
  api.meta().then(
    () => {
      sessionStorage.setItem('reloaded', String(Date.now()));
      location.reload();
    },
    () => {},
  );
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
