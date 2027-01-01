import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate, useRouteError, useRouteLoaderData } from 'react-router';
import { api, type Me, type Meta } from '../api';
import { chooseBeforeSignIn, lang, t } from '../lang';
import { mayLeave } from './ask';
import { dark, setMode } from '../mode';
import arDark from '../logo/ar-on-dark.svg';
import arLight from '../logo/ar-on-light.svg';
import enDark from '../logo/en-on-dark.svg';
import enLight from '../logo/en-on-light.svg';
import markDark from '../logo/mark-on-dark.svg';
import markLight from '../logo/mark-on-light.svg';
import { siteName } from '../name';
import { errorText } from '../words';
import { Icon, type IconName } from './icon';
import { Empty } from './parts';

const logos = { ar: { dark: arDark, light: arLight }, en: { dark: enDark, light: enLight } },
  marks = { dark: markDark, light: markLight };

export interface Session {
  meta: Meta;
  me: Me | null;
  /** A player's request was waiting here, and is gone. */
  closed: boolean;
}
export const useSession = () => useRouteLoaderData('root') as Session;

/** Sections follow what the person may do. One person can be a coach and a parent. */
export function sectionsOf(me: Me): [path: string, name: string, icon: IconName][] {
  if (me.player_account && me.player_account !== 'open') return [['/waiting', t('طلبي', 'My request'), 'clock']];
  const coach = me.mandates?.some((m) => m.kind === 'coach');
  const all: [boolean | undefined, string, string, IconName][] = [
    [me.is_reviewer, '/review', t('المراجعة', 'Review'), 'shield'],
    [me.is_reviewer, '/people', t('الحسابات', 'People'), 'id'],
    [me.is_reviewer, '/clubs', t('الأندية', 'Clubs'), 'club'],
    [coach, '/needs', t('احتياجاتي', 'My needs'), 'list'],
    [!me.mandates?.length && !me.is_reviewer, '/players', me.player_account || me.adult_player ? t('كارتي', 'My card') : t('لاعيبتي', 'My players'), 'id'],
    [!me.is_reviewer || !!me.mandates?.length, '/invitations', t('الدعوات', 'Invitations'), 'cal'],
    [!me.is_reviewer, '/cards', t('اكتشف', 'Discover'), 'find'],
    [true, '/account', t('حسابي', 'Account'), 'user'],
  ];
  return all.filter(([may]) => may).map(([, path, name, icon]) => [path, name, icon]);
}

/** A new page starts at its top for the keyboard and for screen readers too. */
function useMain() {
  const { key } = useLocation(),
    main = useRef<HTMLElement>(null),
    first = useRef(true);
  useEffect(() => {
    if (key !== 'default' && first.current) main.current?.focus({ preventScroll: true });
    first.current = false;
  }, [key]);
  return main;
}

/** On every page a visitor sees, so that nobody gives us anything before they can read these. */
export const LegalLinks = ({ erase = true }: { erase?: boolean }) => (
  <nav className="legal-links" aria-label={t('الخصوصية والشروط', 'Privacy and terms')}>
    <Link to="/privacy">{t('سياسة الخصوصية', 'Privacy policy')}</Link>
    <Link to="/terms">{t('شروط الاستخدام', 'Terms of use')}</Link>
    {erase && <Link to="/delete-account">{t('مسح الحساب', 'Delete an account')}</Link>}
  </nav>
);

/** A page for visitors, laid out by itself. */
export function Open({
  title,
  look,
  start,
  end,
  foot,
  /** False where deleting could be taken for an answer to the question on the page. */
  erase,
  children,
}: {
  title: string;
  look?: string;
  start: ReactNode;
  end?: ReactNode;
  foot?: ReactNode;
  erase?: boolean;
  children: ReactNode;
}) {
  const main = useMain();
  return (
    <div className={look}>
      <title>{title}</title>
      <header className="top">
        <div className="in">
          {start}
          <div className="ends">
            <button
              type="button"
              className="square tongue"
              title={t('English', 'العربية')}
              lang={t('en', 'ar')}
              onClick={async () => (await mayLeave()) && chooseBeforeSignIn(t('en', 'ar'))}
            >
              {t('EN', 'ع')}
            </button>
            <Look />
            {end}
          </div>
        </div>
      </header>
      <main ref={main} tabIndex={-1}>
        {children}
      </main>
      {foot ?? (
        <footer>
          <div className="in">
            <LegalLinks erase={erase} />
          </div>
        </footer>
      )}
    </div>
  );
}

interface PageProps {
  title: string;
  /** The end of the title, in the site's colours. */
  gold?: string;
  /** What a phone's narrow bar says instead of the title. */
  short?: string;
  /** One line under the title. */
  lead?: ReactNode;
  /** Where "back" leads. Pages without it are sections. */
  back?: string;
  /** Beside the title. */
  end?: ReactNode;
  /** A line across the page, under the top bar. */
  strip?: ReactNode;
  /** Shows the title in its own way, across the page. */
  own?: ReactNode;
  /** The main action. Stays in reach on a phone, and starts the second column on a computer. */
  bottom?: ReactNode;
  /** The second column. On a phone it follows the page. */
  side?: ReactNode;
  /** Uses the whole width, for cards beside each other or a form with its own columns. */
  full?: boolean;
  /** The page brings its own `dock`. */
  docked?: boolean;
  children?: ReactNode;
}

export function Page({ title, gold, short, lead, back, end, strip, own, bottom, side, full, docked, children }: PageProps) {
  const session = useSession() as Session | undefined,
    me = session?.me;
  const { key } = useLocation(),
    main = useMain();
  const looks = ['page', bottom || docked ? 'docked' : me && 'in-tabs', own && 'own'].filter(Boolean).join(' ');
  return (
    <div className={looks}>
      <title>{`${[title, gold].filter(Boolean).join(' ')} • ${siteName}`}</title>
      <header className="top">
        <div className="in">
          {/* A phone's bar has room for the title or the name of the site, not both. */}
          <div className="bar">
            {back && (
              <Link to={back} className="back" aria-label={t('رجوع', 'Back')}>
                <Icon name="back" />
              </Link>
            )}
            <h1>{short ?? [title, gold].filter(Boolean).join(' ')}</h1>
          </div>
          <Brand />
          {me && (
            <nav className="tabs" aria-label={t('الأقسام', 'Sections')}>
              {sectionsOf(me).map(([path, name, icon]) => (
                <NavLink key={path} to={path}>
                  <span>
                    <Icon name={icon} />
                  </span>
                  {name}
                </NavLink>
              ))}
            </nav>
          )}
          <div className="ends">
            <Look />
            {me && <Bell at={key} />}
          </div>
        </div>
      </header>
      {strip && (
        <section className="strip" aria-label={t('الاحتياج', 'The need')}>
          <div className="in">{strip}</div>
        </section>
      )}
      <main ref={main} tabIndex={-1}>
        <div className="in">
          <div className={lead || end ? 'head' : 'head bare'}>
            <div>
              {back && (
                <Link to={back} className="back">
                  <Icon name="back" />
                  {t('رجوع', 'Back')}
                </Link>
              )}
              <h1>
                {title} {gold && <em>{gold}</em>}
              </h1>
              {lead && <div className="quiet">{lead}</div>}
            </div>
            {end}
          </div>
          {own}
          <div className={`cols ${bottom || side ? 'two' : full ? 'full' : ''}`}>
            <div className="stack">{children}</div>
            {(bottom || side) && (
              <div className="side">
                {bottom && <div className="dock">{bottom}</div>}
                {side}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/** The ball inside the name. Where there is no room for about 120 px of it, the ball alone. */
export function Brand() {
  const look = dark.use() ? 'dark' : 'light';
  return (
    <Link to="/" className="brand" aria-label={siteName}>
      <img className="name" src={logos[lang][look]} alt="" />
      <img className="ball" src={marks[look]} alt="" loading="lazy" />
    </Link>
  );
}

/** Dark or light in one press. "حسابي" can also follow the phone's setting. */
export function Look() {
  const now = dark.use();
  return (
    <button
      type="button"
      className="square"
      aria-label={now ? t('الشكل الفاتح', 'Light look') : t('الشكل الغامق', 'Dark look')}
      onClick={() => setMode(now ? 'light' : 'dark')}
    >
      <Icon name={now ? 'sun' : 'moon'} />
    </button>
  );
}

function Bell({ at }: { at: string }) {
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    let here = true;
    // The dot is a hint; the pages themselves report problems.
    api.notices().then(
      (list) => here && setUnread(list.some((n) => !n.read)),
      () => {},
    );
    return () => void (here = false);
  }, [at]);
  return (
    <Link to="/notices" className="square" data-unread={unread || undefined}>
      <Icon name="bell" />
      <span className="sr">
        {t('الإشعارات', 'Notifications')}
        {unread && t(' (فيه جديد)', ' (something new)')}
      </span>
    </Link>
  );
}

/** What a page shows when it could not load. */
export function Problem() {
  const error = useRouteError(),
    navigate = useNavigate(),
    here = useLocation();
  return (
    <Page title={t('حصلت مشكلة', 'Something went wrong')} back="/">
      <Empty title={errorText(error)}>
        <button className="btn" onClick={() => navigate(here, { replace: true })}>
          {t('جرّب تاني', 'Try again')}
        </button>
      </Empty>
    </Page>
  );
}

export const NotFound = () => (
  <Page title={t('الصفحة مش موجودة', 'Page not found')} back="/">
    <p>{t('ممكن اللينك يكون ناقص أو قديم.', 'The link may be incomplete or old.')}</p>
  </Page>
);
