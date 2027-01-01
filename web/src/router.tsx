import { createBrowserRouter, Navigate, Outlet, redirect, ScrollRestoration, useLocation, useNavigation, type LoaderFunctionArgs } from 'react-router';
import { api, ApiError, Offline } from './api';
import { eraseDrafts, eraseOldAnswer } from './drafts';
import { here, newHere } from './leave';
import { followAccount } from './lang';
import { say, unsaved } from './ui/ask';
import { Over } from './ui/parts';
import { NotFound, Problem, useSession, type Session } from './ui/page';
import { uploads } from './uploads';
import { noteWaiting, wasWaiting } from './waiting';
import { errorText } from './words';

/** Whose data the pages below keep. */
let whose: string | undefined;

/** The front page was opened without asking who is here. */
let unasked = false;

async function session(_: unknown, url: URL): Promise<Session> {
  // Nobody has signed in on this browser, so the front page doesn't wait for the server, or need it.
  unasked = url.pathname === '/' && newHere();
  if (unasked) return { me: null, closed: wasWaiting() } as Session;
  const [meta, me] = await Promise.all([
    api.meta(),
    api.me().catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }),
  ]);
  // Somebody else signed in from another tab. What is on this screen isn't theirs.
  if (me && whose && whose !== me.id) {
    uploads.stop();
    unsaved.here = false;
    location.reload();
    return new Promise<never>(() => {}); // Nothing more happens on this page.
  }
  if (me) {
    whose = me.id;
    here(me.id);
    eraseDrafts(me.id);
    void uploads.resume(me.id);
    followAccount(me, api.setLanguage);
    noteWaiting(!!me.player_account);
  }
  if (!me) eraseOldAnswer();
  return { meta, me, closed: !me && wasWaiting() };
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

const secondStepFor = (path: string) => `/second-step?next=${encodeURIComponent(path)}`;
const signInFor = (path: string) => `/login?next=${encodeURIComponent(path)}`;

/** Everything behind the sign-in. The server checks every request by itself; this only leads the way. */
function SignedIn() {
  const { me } = useSession(),
    { pathname, search } = useLocation();
  if (!me) return <Navigate to={signInFor(pathname + search)} replace />;
  // A player whose account isn't open can only see where it stands, and report a problem.
  if (me.player_account && me.player_account !== 'open' && !['/waiting', '/report', '/reports'].includes(pathname)) return <Navigate to="/waiting" replace />;
  // New terms come before the rest. The ways out stay open.
  if (
    me.terms_needed &&
    me.player_account !== 'closed' &&
    !['/accept-terms', '/report', '/reports', '/waiting', '/account', '/second-step', '/passkeys'].includes(pathname)
  )
    return <Navigate to={termsFor(pathname + search)} replace />;
  return <Outlet />;
}

function Reviewers() {
  const { me } = useSession(),
    { pathname } = useLocation();
  return me?.is_reviewer && me.reviewer_step !== 'done' ? <Navigate to={secondStepFor(pathname)} replace /> : <Outlet />;
}

const termsFor = (path: string) => `/accept-terms?next=${encodeURIComponent(path)}`;

type Id = { id: string };
/**
 * A loader that leads to the sign-in page when the session has ended. Loading
 * the same page again without a connection, or while the server is unwell, keeps
 * what it shows, so a weak line never takes away a half-filled form.
 */
function load<T>(get: (params: Id, url: URL) => Promise<T>, sameEverywhere = false) {
  let last: { url: string; data: T; whose?: string } | undefined,
    told = 0;
  return async ({ params, request: { url } }: LoaderFunctionArgs) => {
    try {
      const data = await get(params as Id, new URL(url));
      last = { url, data, whose };
      told = 0;
      return data;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'signed_out') {
        last = undefined;
        const { pathname, search } = new URL(url);
        throw redirect(signInFor(pathname + search));
      }
      if (error instanceof ApiError && error.code === 'second_step_needed') {
        last = undefined;
        throw redirect(secondStepFor(new URL(url).pathname));
      }
      if (error instanceof ApiError && ['guardian_approval_needed', 'account_closed'].includes(error.code)) {
        last = undefined;
        throw redirect('/waiting');
      }
      if (error instanceof ApiError && error.code === 'terms_needed') {
        last = undefined;
        const { pathname, search } = new URL(url);
        throw redirect(termsFor(pathname + search));
      }
      const passing = error instanceof Offline || (error instanceof ApiError && error.status >= 500);
      // A page may have loaded a moment before the answer about who is here.
      if (
        passing &&
        last &&
        (last.whose ?? whose) === whose &&
        (sameEverywhere ? new URL(url).pathname === location.pathname : last.url === url && url === location.href.split('#')[0])
      ) {
        // A page that asks again by itself doesn't repeat this every time.
        if (Date.now() - told > 300_000) {
          say(errorText(error));
          told = Date.now();
        }
        return last.data;
      }
      throw error;
    }
  };
}

const guardian = () => import('./pages/guardian');
const cards = () => import('./pages/cards');
const coach = () => import('./pages/coach');
const review = () => import('./pages/review');
const invitations = () => import('./pages/invitations');
const reports = () => import('./pages/reports');
const passkeys = () => import('./pages/passkeys');
const account = () => import('./pages/account');
const legal = () => import('./pages/legal');
const signUp = () => import('./pages/signup');

const page = <M,>(from: () => Promise<M>, name: keyof M) => ({
  Component: async () => {
    try {
      return (await from())[name] as React.ComponentType;
    } catch {
      throw new Offline(); // A part of the site that could not be fetched. main.tsx deals with an old version.
    }
  },
});

export const router = createBrowserRouter([
  {
    // These ask the server nothing, so they open also while it is unwell.
    Component: Root,
    HydrateFallback: () => <div className="loading" />,
    ErrorBoundary: Problem,
    children: [
      { path: 'privacy', lazy: page(legal, 'Privacy') },
      { path: 'terms', lazy: page(legal, 'Terms') },
    ],
  },
  {
    id: 'root',
    loader: load(session, true),
    Component: Root,
    // The sign-in page must know if there is a session, not what was true before.
    shouldRevalidate: ({ nextUrl, defaultShouldRevalidate }) =>
      defaultShouldRevalidate || unasked || ['/login', '/second-step', '/accept-terms'].includes(nextUrl.pathname),
    HydrateFallback: () => <div className="loading" />,
    ErrorBoundary: Problem,
    children: [
      { index: true, lazy: page(() => import('./pages/home'), 'Home') },
      { path: 'login', lazy: page(account, 'Login') },
      { path: 'signup', loader: load(api.consentTexts), lazy: page(signUp, 'SignUp') },
      { path: 'approve', lazy: page(() => import('./pages/approve'), 'Approve') },
      // The stores hold links to this address and the two above, so they stay as they are.
      { path: 'delete-account', lazy: page(legal, 'DeleteAccount') },
      {
        Component: SignedIn,
        ErrorBoundary: Problem,
        children: [
          {
            path: 'waiting',
            loader: load(async () => {
              const s = await api.mySignUp();
              return { s, texts: s?.own_yes_needed ? await api.consentTexts() : [] };
            }),
            lazy: page(signUp, 'Waiting'),
          },
          {
            path: 'accept-terms',
            loader: load(async () => {
              const [players, accounts, invitations] = await Promise.all([api.players(), api.playerAccounts(), api.invitations()]);
              return { players, accounts, invitations };
            }),
            lazy: page(() => import('./pages/accept-terms'), 'AcceptTerms'),
          },
          { path: 'account', lazy: page(account, 'Account') },
          { path: 'notices', loader: load(api.notices), lazy: page(account, 'Notices') },

          { path: 'second-step', lazy: page(passkeys, 'SecondStep') },
          { path: 'passkeys', loader: load(api.passkeys), lazy: page(passkeys, 'Passkeys') },
          { path: 'report', lazy: page(reports, 'ReportAnything') },
          {
            path: 'reports',
            loader: load(async () => {
              const [reports, blocks] = await Promise.all([
                api.reports(),
                api.blocks().catch((error: unknown) => {
                  // A player doesn't block, and may not ask before the account is open.
                  if (error instanceof ApiError && error.status === 403) return [];
                  throw error;
                }),
              ]);
              return { reports, blocks };
            }),
            lazy: page(reports, 'MyReports'),
          },

          {
            path: 'players',
            loader: load(async () => {
              const [players, invitations, accounts] = await Promise.all([api.players(), api.invitations(), api.playerAccounts()]);
              return { players, invitations, accounts };
            }),
            lazy: page(guardian, 'Players'),
          },
          { path: 'players/new', loader: load(api.mySignUp), lazy: page(guardian, 'NewPlayer') },
          {
            path: 'players/accounts/:id',
            loader: load(async () => {
              const [accounts, texts] = await Promise.all([api.playerAccounts(), api.consentTexts()]);
              return { accounts, texts };
            }),
            lazy: page(() => import('./pages/player-account'), 'PlayerAccountPage'),
          },
          {
            path: 'players/:id',
            loader: load(async ({ id }) => {
              const player = await api.player(id),
                accounts = player.own_account ? await api.playerAccounts() : [];
              return { player, account: accounts.find((a) => a.player_id === id) };
            }),
            lazy: page(guardian, 'PlayerPage'),
          },
          { path: 'players/:id/edit', loader: load(({ id }) => api.player(id)), lazy: page(guardian, 'EditPlayer') },
          { path: 'players/:id/clip', loader: load(({ id }) => api.player(id)), lazy: page(() => import('./pages/clip'), 'NewClip') },
          {
            path: 'players/:id/consent/:kind',
            loader: load(async ({ id }) => ({ player: await api.player(id), texts: await api.consentTexts() })),
            lazy: page(guardian, 'ConsentPage'),
          },

          { path: 'cards', loader: load(async (_, url) => api.cards((await cards()).searchFrom(url.searchParams))), lazy: page(cards, 'Cards') },
          { path: 'cards/:id', loader: load(({ id }) => api.card(id)), lazy: page(cards, 'CardDetails') },
          {
            path: 'cards/:id/invite',
            loader: load(async ({ id }) => {
              const [c, needs, invitations] = await Promise.all([api.card(id), api.needs(), api.invitations()]);
              return { c, needs, invitations };
            }),
            lazy: page(cards, 'InviteFromCard'),
          },
          { path: 'cards/:id/report', loader: load(({ id }) => api.card(id).catch(() => null)), lazy: page(reports, 'ReportSeenCard') },

          { path: 'needs', loader: load(api.needs), lazy: page(coach, 'Needs') },
          { path: 'needs/new', lazy: page(coach, 'NewNeed') },
          ...(
            [
              ['needs/:id', 'Candidates'],
              ['needs/:id/players/:player', 'CandidatePage'],
              ['needs/:id/players/:player/invite', 'Invite'],
              ['needs/:id/players/:player/report', 'ReportCard'],
            ] as const
          ).map(([path, name]) => ({
            path,
            loader: load(async ({ id }) => {
              const [needs, candidates] = await Promise.all([api.needs(), api.candidates(id)]);
              return { need: needs.find((n) => n.id === id)!, candidates };
            }),
            lazy: name === 'ReportCard' ? page(reports, name) : page(coach, name),
          })),

          { path: 'invitations', loader: load(api.invitations), lazy: page(invitations, 'Invitations') },
          { path: 'invitations/:id', loader: load(({ id }) => api.invitation(id)), lazy: page(invitations, 'InvitationPage') },
          { path: 'invitations/:id/change', loader: load(({ id }) => api.invitation(id)), lazy: page(invitations, 'ChangeInvitation') },
          { path: 'invitations/:id/report', loader: load(({ id }) => api.invitation(id)), lazy: page(reports, 'ReportInvitation') },
          { path: 'invitations/:id/block', loader: load(({ id }) => api.invitation(id)), lazy: page(reports, 'BlockFromInvitation') },

          {
            Component: Reviewers,
            children: [
              { path: 'review', loader: load(api.queue), lazy: page(review, 'Queue') },
              { path: 'review/approvals', loader: load(api.heldApprovals), lazy: page(review, 'Approvals') },
              { path: 'review/reports', loader: load(api.reportsToReview), lazy: page(review, 'Reports') },
              { path: 'review/invitations', loader: load(api.invitationsToFollow), lazy: page(review, 'FollowInvitations') },
              {
                path: 'review/invitations/:id',
                loader: load(async ({ id }) => ({
                  i: await api.followInvitation(id),
                  mine: await api.invitation(id).then(
                    () => true,
                    () => false,
                  ),
                })),
                lazy: page(review, 'FollowInvitation'),
              },
              { path: 'review/trial', loader: load(api.trial), lazy: page(review, 'Trial') },
              { path: 'people', loader: load(api.people), lazy: page(review, 'People') },
              { path: 'people/new', lazy: page(review, 'NewPerson') },
              {
                path: 'people/:id',
                loader: load(async ({ id }) => ({ person: await api.person(id), clubs: await api.clubs() })),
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
