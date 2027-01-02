/**
 * Stands between the site and its router, so that the site runs inside one page
 * at one address. vite.config.ts gives it to src/router.tsx in place of react-router.
 */
import { createMemoryRouter, type RouteObject } from 'react-router';
import { Join, JoinCoach } from './join';
export * from 'react-router';

export function createBrowserRouter(routes: RouteObject[]) {
  // Beside the sign-up, under the part that knows who is signed in.
  routes.find((r) => r.id === 'root')!.children!.push({ path: 'join', Component: Join }, { path: 'join/coach', Component: JoinCoach });
  const router = createMemoryRouter(routes, { initialEntries: [site.start] });
  site.follow(router);
  return router;
}
