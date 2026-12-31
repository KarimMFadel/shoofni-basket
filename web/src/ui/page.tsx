import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate, useRouteError, useRouteLoaderData } from 'react-router';
import { api, type Me, type Meta } from '../api';
import { dark, setMode } from '../mode';
import { errorText, siteName } from '../words';
import { Empty } from './parts';

export interface Session {
  meta: Meta;
  me: Me | null;
}
export const useSession = () => useRouteLoaderData('root') as Session;

/** Sections follow what the person may do. One person can be a coach and a parent. */
export function sectionsOf(me: Me): [path: string, name: string][] {
  const coach = me.mandates?.some((m) => m.kind === 'coach');
  return [
    ...(me.is_reviewer ? ([['/review', 'المراجعة'], ['/people', 'الحسابات'], ['/clubs', 'الأندية']] as [string, string][]) : []),
    ...(coach ? ([['/needs', 'احتياجاتي']] as [string, string][]) : []),
    ...(!me.mandates?.length && !me.is_reviewer ? ([['/players', 'لاعيبتي']] as [string, string][]) : []),
    ...(!me.is_reviewer || me.mandates?.length ? ([['/invitations', 'الدعوات']] as [string, string][]) : []),
    ['/account', 'حسابي'],
  ];
}

interface PageProps {
  title: string;
  /** Where "back" leads. Pages without it are sections, which show the tabs on a phone. */
  back?: string;
  end?: ReactNode;
  /** Stays in reach while the page scrolls. */
  bottom?: ReactNode;
  children?: ReactNode;
}

export function Page({ title, back, end, bottom, children }: PageProps) {
  const session = useSession() as Session | undefined, me = session?.me;
  const { key } = useLocation(), main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    // A new page starts at its top for the keyboard and for screen readers too.
    if (key !== 'default' && first.current) main.current?.focus({ preventScroll: true });
    first.current = false;
  }, [key]);
  return (
    <div className={back || !me ? 'page deep' : 'page'}>
      <title>{`${title} • ${siteName}`}</title>
      <header className="top">
        <div className="top-in">
          <Link to="/" className="brand">
            {siteName}
          </Link>
          {me && (
            <>
              <nav className="tabs" aria-label="الأقسام">
                {sectionsOf(me).map(([path, name]) => (
                  <NavLink key={path} to={path}>
                    {name}
                  </NavLink>
                ))}
              </nav>
              <Bell at={key} />
            </>
          )}
          <Look />
        </div>
      </header>
      <main ref={main} tabIndex={-1}>
        <div>
          {back && (
            <Link to={back} className="back">
              <span aria-hidden="true">→&nbsp;</span>رجوع
            </Link>
          )}
          <div className="head">
            <h1>{title}</h1>
            {end}
          </div>
        </div>
        {children}
        {bottom && <div className="bottom">{bottom}</div>}
      </main>
    </div>
  );
}

/** Dark or light in one press. "حسابي" can also follow the phone's setting. */
function Look() {
  const now = dark.use();
  return (
    <button type="button" className="look" aria-label={now ? 'الشكل الفاتح' : 'الشكل الغامق'} onClick={() => setMode(now ? 'light' : 'dark')}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {now ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        ) : (
          <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
        )}
      </svg>
    </button>
  );
}

function Bell({ at }: { at: string }) {
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    let here = true;
    // The dot is a hint; the pages themselves report problems.
    api.notices().then((list) => here && setUnread(list.some((n) => !n.read)), () => {});
    return () => void (here = false);
  }, [at]);
  return (
    <Link to="/notices" className="bell" data-unread={unread || undefined}>
      الإشعارات{unread && <span className="sr"> (فيه جديد)</span>}
    </Link>
  );
}

/** What a page shows when it could not load. */
export function Problem() {
  const error = useRouteError(), navigate = useNavigate(), here = useLocation();
  return (
    <Page title="حصلت مشكلة" back="/">
      <Empty title={errorText(error)}>
        <button className="btn" onClick={() => navigate(here, { replace: true })}>
          جرّب تاني
        </button>
      </Empty>
    </Page>
  );
}

export const NotFound = () => (
  <Page title="الصفحة مش موجودة" back="/">
    <p>ممكن اللينك يكون ناقص أو قديم.</p>
  </Page>
);
