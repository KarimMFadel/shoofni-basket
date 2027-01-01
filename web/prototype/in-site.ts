/**
 * Stands between the site and its router, so that the site runs inside one page
 * at one address. vite.config.ts gives it to src/router.tsx in place of react-router.
 */
import { createMemoryRouter, type RouteObject } from 'react-router';
export * from 'react-router';

export function createBrowserRouter(routes: RouteObject[]) {
  const router = createMemoryRouter(routes, { initialEntries: [site.start] });
  site.follow(router);
  return router;
}
