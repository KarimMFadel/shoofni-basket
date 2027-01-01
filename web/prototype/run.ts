/**
 * Runs the whole website inside this page. The built site is one function whose
 * `location`, `fetch`, storage and so on are the ones made here, so the site's own
 * code is the same as on the real site. "Loading the page again" calls it again.
 */
import type { createMemoryRouter } from 'react-router';
import type { Backend } from './backend';

type Router = ReturnType<typeof createMemoryRouter>;

/** One made-up person's phone: what its browser keeps, and who is signed in on it. */
export interface Phone {
  key: string;
  user?: string;
  path: string;
  local: Record<string, string>;
  session: Record<string, string>;
}

export interface Site {
  start: string;
  clips: Map<string, Blob>;
  follow(router: Router): void;
  stop(): void;
}

/** These are the same on every phone, so changing who you are doesn't change how the site looks. */
const shared = ['lang', 'mode'];
const pathOf = (l: { pathname: string; search: string; hash: string }) => l.pathname + l.search + l.hash;
const origin = 'https://example.com';

interface Hooks {
  backend: Backend;
  clips: Map<string, Blob>;
  common: Record<string, string>;
  /** After anything that may have changed what is kept or who is signed in. */
  changed(): void;
  /** The player wants to send the link to their guardian. */
  share(): void;
  /** The browser's back button reached a page of an earlier start, maybe of somebody else. */
  back(who: string, path: string): void;
}

declare global {
  interface Window {
    startSite(world: Record<string, unknown>): void;
  }
}

function storage(own: () => Record<string, string>, common: Record<string, string>, changed: () => void) {
  const of = (key: string) => (shared.includes(key) ? common : own());
  const store = {
    getItem: (key: string) => of(key)[key] ?? null,
    setItem(key: string, value: string) {
      of(key)[key] = String(value);
      changed();
    },
    removeItem(key: string) {
      delete of(key)[key];
      changed();
    },
  };
  // drafts.ts asks for the keys.
  return new Proxy(store, { ownKeys: () => Object.keys(own()), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
}

let running: { end(): void; router?: Router } | undefined;

export const revalidate = () => void running?.router?.revalidate();

/**
 * What the browser's own history holds for each page. Inside one run of the site the back button
 * moves the site's router. An entry from before a reload, or from somebody else's phone, starts that again.
 */
interface Entry {
  run: string;
  depth: number;
  who: string;
  path: string;
}
let at: Entry = { run: '', depth: 0, who: '', path: '/' };
function remember(how: 'pushState' | 'replaceState', entry: Entry) {
  try {
    history[how](entry, '');
    at = entry;
  } catch {
    // The back button then leaves the page, and the site's own buttons still work.
  }
}
let goBack: (who: string, path: string) => void = () => {};
addEventListener('popstate', (e) => {
  const to = e.state as Entry | null;
  if (!to?.run) return;
  const steps = to.depth - at.depth,
    same = to.run === at.run;
  at = to;
  if (same) void running?.router?.navigate(steps);
  else goBack(to.who, to.path);
});

/** `turned`: another phone, which the back button can leave again. */
export function run(phone: Phone, hooks: Hooks, turned = false) {
  running?.end();
  goBack = hooks.back;
  remember(turned ? 'pushState' : 'replaceState', { run: crypto.randomUUID(), depth: 0, who: phone.key, path: phone.path });
  let alive = true,
    router: Router | undefined,
    /** An address set by hand, until the next page. */
    typed: string | undefined,
    last = '';
  const here = () => new URL(typed ?? (router ? pathOf(router.state.location) : phone.path), origin);
  const again = (path = pathOf(here())) => {
    if (!alive) return;
    phone.path = path;
    // The caller finishes first, as it would before a browser loads a page.
    setTimeout(() => alive && run(phone, hooks));
  };
  const host = document.createElement('div');
  host.id = 'root';
  document.getElementById('root')!.replaceWith(host);

  const site: Site = {
    start: phone.path,
    clips: hooks.clips,
    stop: () => {},
    follow(made) {
      router = made;
      running!.router = made;
      last = made.state.location.key;
      made.subscribe(({ location: l, historyAction }) => {
        if (!alive || l.key === last) return;
        last = l.key;
        typed = undefined;
        phone.path = pathOf(l);
        if (historyAction === 'PUSH') remember('pushState', { ...at, depth: at.depth + 1, path: phone.path });
        if (historyAction === 'REPLACE') remember('replaceState', { ...at, path: phone.path });
        hooks.changed();
      });
    },
  };
  running = {
    end() {
      alive = false;
      site.stop();
    },
  };

  const never = new Promise<never>(() => {});
  const world = {
    site,
    location: {
      get href() {
        return here().href;
      },
      get pathname() {
        return here().pathname;
      },
      get search() {
        return here().search;
      },
      get hash() {
        return here().hash;
      },
      origin,
      reload: () => again(),
      replace: (to: string) => again(pathOf(new URL(to, origin))),
    },
    history: {
      get state() {
        return { idx: at.depth };
      },
      replaceState(_: unknown, __: string, to?: string | URL) {
        if (!to || !alive) return;
        typed = pathOf(new URL(to, origin));
        phone.path = typed;
        hooks.changed();
      },
    },
    localStorage: storage(() => phone.local, hooks.common, hooks.changed),
    sessionStorage: storage(() => phone.session, hooks.common, hooks.changed),
    navigator: {
      clipboard: navigator.clipboard,
      share: () => Promise.resolve(hooks.share()),
    },
    async fetch(to: string, { method = 'GET', body }: RequestInit = {}) {
      await new Promise((done) => setTimeout(done, 120));
      if (!alive) return never;
      const url = new URL(to, origin);
      const answer = await hooks.backend.answer(
        {
          method,
          path: url.pathname,
          query: url.searchParams,
          body: typeof body === 'string' ? JSON.parse(body) : body,
          lang: hooks.common.lang === 'en' ? 'en' : 'ar',
        },
        phone,
      );
      if (!alive) return never;
      if (method !== 'GET') hooks.changed();
      return new Response(answer.body == null ? '' : JSON.stringify(answer.body), { status: answer.status });
    },
  };
  window.startSite(world);
  scrollTo(0, 0);
}
