import { createBrowserRouter, Navigate, Outlet, redirect, ScrollRestoration, useLocation, useNavigation, type LoaderFunctionArgs } from 'react-router';
import { api, ApiError, Offline } from './api';
import { say } from './ui/ask';
import { Over } from './ui/parts';
import { NotFound, Problem, useSession, type Session } from './ui/page';
import { uploads } from './uploads';
import { errorText } from './words';

async function session(): Promise<Session> {
  const [meta, me] = await Promise.all([
    api.meta(),
    api.me().catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }),
  ]);
  if (me) void uploads.resume(me.id);
  return { meta, me };
}

function Root() {
  const moving = useNavigation().state !== 'idle';
  return (
    <>
      {moving && <div className="loading" />}
      <Outlet />
      <Over />
      <ScrollRestoration />
    </>
  );
}

const signInFor = (path: string) => `/login?next=${encodeURIComponent(path)}`;

/** Everything behind the sign-in. The server checks every request by itself; this only leads the way. */
function SignedIn() {
  const { me } = useSession(), { pathname } = useLocation();
  return me ? <Outlet /> : <Navigate to={signInFor(pathname)} replace />;
}

type Id = { id: string };
/**
 * A loader that leads to the sign-in page when the session has ended. Loading
 * the same page again without a connection keeps what it shows, so a weak line
 * never takes away a half-filled form.
 */
function load<T>(get: (params: Id) => Promise<T>, sameEverywhere = false) {
  let last: { url: string; data: T } | undefined;
  return async ({ params, request: { url } }: LoaderFunctionArgs) => {
    try {
      const data = await get(params as Id);
      last = { url, data };
      return data;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'signed_out') {
        last = undefined;
        throw redirect(signInFor(new URL(url).pathname));
      }
      if (error instanceof Offline && last && (sameEverywhere || last.url === url) && url === location.href) {
        say(errorText(error));
        return last.data;
      }
      throw error;
    }
  };
}

const guardian = () => import('./pages/guardian');
const coach = () => import('./pages/coach');
const review = () => import('./pages/review');
const invitations = () => import('./pages/invitations');
const account = () => import('./pages/account');

const page = <M,>(from: () => Promise<M>, name: keyof M) => ({ Component: async () => (await from())[name] as React.ComponentType });

export const router = createBrowserRouter([
  {
    id: 'root',
    loader: load(session, true),
    Component: Root,
    // The sign-in page must know if there is a session, not what was true before.
    shouldRevalidate: ({ nextUrl, defaultShouldRevalidate }) => defaultShouldRevalidate || nextUrl.pathname === '/login',
    HydrateFallback: () => <div className="loading" />,
    ErrorBoundary: Problem,
    children: [
      { index: true, lazy: page(account, 'Home') },
      { path: 'login', lazy: page(account, 'Login') },
      {
        Component: SignedIn,
        ErrorBoundary: Problem,
        children: [
          { path: 'account', lazy: page(account, 'Account') },
          { path: 'notices', loader: load(api.notices), lazy: page(account, 'Notices') },

          { path: 'players', loader: load(api.players), lazy: page(guardian, 'Players') },
          { path: 'players/new', lazy: page(guardian, 'NewPlayer') },
          { path: 'players/:id', loader: load(({ id }) => api.player(id)), lazy: page(guardian, 'PlayerPage') },
          { path: 'players/:id/edit', loader: load(({ id }) => api.player(id)), lazy: page(guardian, 'EditPlayer') },
          { path: 'players/:id/clip', loader: load(({ id }) => api.player(id)), lazy: page(() => import('./pages/clip'), 'NewClip') },
          {
            path: 'players/:id/consent/:kind',
            loader: load(async ({ id }) => ({ player: await api.player(id), texts: await api.consentTexts() })),
            lazy: page(guardian, 'ConsentPage'),
          },

          { path: 'needs', loader: load(api.needs), lazy: page(coach, 'Needs') },
          { path: 'needs/new', lazy: page(coach, 'NewNeed') },
          ...(
            [
              ['needs/:id', 'Candidates'],
              ['needs/:id/players/:player', 'CandidatePage'],
              ['needs/:id/players/:player/invite', 'Invite'],
            ] as const
          ).map(([path, name]) => ({
            path,
            loader: load(async ({ id }) => {
              const [needs, candidates] = await Promise.all([api.needs(), api.candidates(id)]);
              return { need: needs.find((n) => n.id === id)!, candidates };
            }),
            lazy: page(coach, name),
          })),

          { path: 'invitations', loader: load(api.invitations), lazy: page(invitations, 'Invitations') },
          { path: 'invitations/:id', loader: load(({ id }) => api.invitation(id)), lazy: page(invitations, 'InvitationPage') },
          { path: 'invitations/:id/change', loader: load(({ id }) => api.invitation(id)), lazy: page(invitations, 'ChangeInvitation') },

          { path: 'review', loader: load(api.queue), lazy: page(review, 'Queue') },
          { path: 'people', loader: load(api.people), lazy: page(review, 'People') },
          { path: 'people/new', lazy: page(review, 'NewPerson') },
          {
            path: 'people/:id',
            loader: load(async () => ({ people: await api.people(), clubs: await api.clubs() })),
            lazy: page(review, 'PersonPage'),
          },
          { path: 'clubs', loader: load(api.clubs), lazy: page(review, 'Clubs') },
          {
            path: 'history/:id',
            loader: load(async ({ id }) => ({ entries: await api.history(id), people: await api.people() })),
            lazy: page(review, 'History'),
          },
        ],
      },
      { path: '*', Component: NotFound },
    ],
  },
]);

// Somebody else may have answered while the page was in the background.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (Date.now() - hiddenAt > 60_000) void router.revalidate();
});

