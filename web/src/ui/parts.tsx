import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, useLocation, useRevalidator } from 'react-router';
import { ApiError, type PlayedFor, type Player } from '../api';
import { comma, digits, height, latinDigits, weight, wireMonth } from '../format';
import { t } from '../lang';
import { by, days, errorText, governorateName, hands, positions, registrationName, sourceName, type Tone, type Words } from '../words';
import { Court } from './art';
import { question, say, toast } from './ask';
import { Icon, type IconName } from './icon';

/** Runs some work once at a time and says what went wrong. */
export function useRun() {
  const [busy, setBusy] = useState(false),
    now = useRef(false);
  const { revalidate } = useRevalidator();
  async function run(work: () => Promise<unknown>) {
    if (now.current) return;
    now.current = true;
    setBusy(true);
    try {
      await work();
    } catch (error) {
      say(errorText(error));
      // The session ended, or the reviewer's second step did: loading again finds out and leads to the sign-in page.
      if (error instanceof ApiError && ['signed_out', 'second_step_needed', 'guardian_approval_needed', 'account_closed'].includes(error.code)) await revalidate();
    } finally {
      now.current = false;
      setBusy(false);
      // The button may be gone with its work. The keyboard then starts again from the page, not from the browser.
      setTimeout(() => {
        if (document.activeElement === document.body) document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
      }, 50);
    }
  }
  return [run, busy] as const;
}

interface ActProps extends Omit<ComponentProps<'button'>, 'onClick'> {
  does: () => Promise<unknown>;
  look?: string;
}

/** A button that waits for its work and can't be pressed twice. It keeps the keyboard's place meanwhile, so it isn't `disabled`. */
export function Act({ does, look = '', disabled, children, ...rest }: ActProps) {
  const [run, busy] = useRun();
  return (
    <button type="button" className={`btn ${look}`} disabled={disabled} aria-disabled={busy || undefined} aria-busy={busy} onClick={() => run(does)} {...rest}>
      {children}
    </button>
  );
}

/** A form whose button works like Act. */
export function Form({
  does,
  children,
  ...rest
}: { does: () => Promise<unknown>; children: (busy: boolean) => ReactNode } & Omit<ComponentProps<'form'>, 'children' | 'onSubmit'>) {
  const [run, busy] = useRun();
  return (
    <form
      noValidate
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void run(does);
      }}
      {...rest}
    >
      {children(busy)}
    </form>
  );
}

export const Submit = ({ busy, children, ...rest }: { busy: boolean } & ComponentProps<'button'>) => (
  <button className="btn main wide" aria-busy={busy} aria-disabled={busy || undefined} {...rest}>
    {children}
  </button>
);

const toneIcons: Record<Tone, IconName | undefined> = { good: 'ok', wait: 'clock', bad: 'warn', quiet: undefined };
/** The icon says the same as the colour, for those who can't tell the colours apart. */
export const Tag = ({ tone = 'quiet', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={`tag ${tone}`}>
    {toneIcons[tone] && <Icon name={toneIcons[tone]} />}
    {children}
  </span>
);

export const Note = ({ title, tone, icon = 'warn', children }: { title?: ReactNode; tone?: 'bad'; icon?: IconName; children?: ReactNode }) => (
  <div className={`note ${tone ?? ''}`}>
    <Icon name={icon} />
    <div>
      {title && (
        <p>
          <b>{title}</b>
        </p>
      )}
      {children}
    </div>
  </div>
);

export function Box({ title, end, children }: { title?: ReactNode; end?: ReactNode; children?: ReactNode }) {
  return (
    <section className="box">
      {title && (
        <div className="box-head">
          <h2>{title}</h2>
          {end}
        </div>
      )}
      {children}
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="box empty">
      <Court />
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** Names and values. Skips values nobody filled in. */
export function Facts({ of }: { of: [name: string, value: ReactNode][] }) {
  return (
    <dl className="facts">
      {of.map(([name, value]) =>
        value ? (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/** Phone numbers read from left to right inside Arabic text. */
export const Phone = ({ children }: { children: string }) => <bdi dir="ltr">{children}</bdi>;

type LineOf = Pick<Player, 'first_name' | 'position' | 'other_positions'>;
/** "Wing, guard", in the player's own order. */
export const positionNames = (all?: readonly (keyof typeof positions)[] | null) => all?.map((p) => positions[p]).join(t('، ', ', '));

/** A player in one glance: name, position, and a few facts. */
export function PlayerLine({ of, facts, children }: { of: LineOf; facts: string[]; children?: ReactNode }) {
  return (
    <div className="stack tight">
      <h2>{of.first_name}</h2>
      <p className="quiet">{[positionNames([of.position, ...(of.other_positions ?? [])]), ...facts].join(t('، ', ', '))}</p>
      {children && <div className="wrap">{children}</div>}
    </div>
  );
}

type CardOf = Pick<
  Player,
  | 'category'
  | 'other_positions'
  | 'height_cm'
  | 'height_measured_on'
  | 'weight_kg'
  | 'dominant_hand'
  | 'experience'
  | 'clubs'
  | 'registration'
  | 'strengths'
  | 'improving'
  | 'stats'
  | 'governorate'
  | 'travel'
  | 'training_days'
  | 'information_source'
>;

/** A club they played for, as they say it. */
const ClubLine = ({ of: c }: { of: PlayedFor }) => (
  <span className="club">
    <b>{c.name}</b>
    {comma}
    {c.to_year
      ? c.to_year === c.from_year
        ? digits(c.from_year)
        : t(`من ${digits(c.from_year)} لـ ${digits(c.to_year)}`, `${c.from_year} to ${c.to_year}`)
      : t(`من ${digits(c.from_year)} ولسه فيه`, `since ${c.from_year}`)}
    {c.team && comma + c.team}
    {c.achievements && <span className="quiet">{c.achievements}</span>}
  </span>
);

export function CardFacts({ of: c, more = [] }: { of: CardOf; more?: [string, ReactNode][] }) {
  return (
    <>
      <p className="quiet">
        {t(
          `مصدر المعلومات: ${sourceName(c)}. احنا ما راجعناش الأرقام ولا الأندية.`,
          `Source: ${sourceName(c).toLowerCase()}. We have not checked the numbers or the clubs.`,
        )}
      </p>
      <Facts
        of={[
          [t('مراكز تانية', 'Other positions'), positionNames(c.other_positions)],
          [
            t('الطول', 'Height'),
            height(c.height_cm) +
              (c.height_cm && c.height_measured_on ? t(`، اتقاس في ${wireMonth(c.height_measured_on)}`, `, measured in ${wireMonth(c.height_measured_on)}`) : ''),
          ],
          [t('الوزن', 'Weight'), c.weight_kg && weight(c.weight_kg)],
          [t('الإيد الأساسية', 'Main hand'), c.dominant_hand && hands[c.dominant_hand]],
          [t(by(c.category, 'لعب فين', 'لعبت فين'), 'Played at'), c.experience],
          [t('الأندية', 'Clubs'), !!c.clubs?.length && c.clubs.map((club, i) => <ClubLine key={i} of={club} />)],
          [t('القيد', 'Registration'), registrationName(c)],
          [t('أقوى حاجة', 'Strengths'), c.strengths?.join(t('، ', ', '))],
          [t(by(c.category, 'بيشتغل على', 'بتشتغل على'), 'Working on'), c.improving],
          [t('إحصائيات', 'Statistics'), c.stats],
          [t('المحافظة', 'Governorate'), governorateName(c.governorate)],
          [t('السفر لحد', 'Can travel to'), c.travel],
          [t('أيام مناسبة للتمرينة', 'Days that suit a tryout'), c.training_days?.map((d) => days[d]).join(t('، ', ', '))],
          ...more,
        ]}
      />
    </>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | false;
  lines?: number;
}

/** One question with a written answer. Numbers may be typed with Arabic digits. */
export function Field({ label, value, onChange, hint, error, lines, inputMode, ...rest }: FieldProps & Omit<ComponentProps<'input'>, keyof FieldProps>) {
  const id = useId();
  const numeric = inputMode === 'numeric' || inputMode === 'tel';
  const shared = {
    id,
    value,
    className: 'input',
    inputMode,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || hint ? `${id}-hint` : undefined,
    onChange: (e: { target: { value: string } }) => onChange(numeric ? latinDigits(e.target.value) : e.target.value),
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {lines ? <textarea rows={lines} {...shared} {...(rest as ComponentProps<'textarea'>)} /> : <input {...shared} {...rest} />}
      {(error || hint) && (
        <p id={`${id}-hint`} className={error ? 'problem' : 'quiet'}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

export function Select({
  label,
  value,
  onChange,
  options,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Words;
  error?: string | false;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="input"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" disabled>
          {t('اختار', 'Choose')}
        </option>
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${id}-hint`} className="problem">
          {error}
        </p>
      )}
    </div>
  );
}

interface PickProps<K extends string> {
  label: string;
  options: Partial<Readonly<Record<K, string>>>;
  value: K | undefined;
  onChange: (value: K | undefined) => void;
  error?: string | false;
  /** Pressing the chosen one again takes it off. */
  optional?: boolean;
}

/** Choices that fit on the screen, one of which can be picked. */
export function Pick<K extends string>({ label, options, value, onChange, error, optional }: PickProps<K>) {
  const id = useId();
  return (
    <fieldset className="pick" aria-describedby={error ? `${id}-hint` : undefined} aria-invalid={error ? true : undefined}>
      <legend>{optional ? t(`${label} (اختياري)`, `${label} (optional)`) : label}</legend>
      <div className="wrap">
        {(Object.entries(options) as [K, string][]).map(([key, text]) => (
          <label key={key} className="choice">
            <input type={optional ? 'checkbox' : 'radio'} name={id} checked={value === key} onChange={(e) => onChange(e.target.checked ? key : undefined)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
      {error && (
        <p id={`${id}-hint`} className="problem">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Any number of answers, in the order they were chosen. */
export const Many = <K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<K, string>;
  value: K[];
  onChange: (value: K[]) => void;
}) => (
  <fieldset className="pick">
    <legend>{label}</legend>
    <div className="wrap">
      {(Object.keys(options) as K[]).map((k) => (
        <label key={k} className="choice">
          <input type="checkbox" checked={value.includes(k)} onChange={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])} />
          <span>{options[k]}</span>
        </label>
      ))}
    </div>
  </fieldset>
);

export function Check({ checked, onChange, error, children }: { checked: boolean; onChange: (on: boolean) => void; error?: string | false; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={checked}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{children}</span>
      </label>
      {error && (
        <p id={`${id}-hint`} className="problem">
          {error}
        </p>
      )}
    </>
  );
}

/** Takes the person to the first answer that needs fixing. */
export const showFirstProblem = () =>
  requestAnimationFrame(() => {
    const bad = document.querySelector<HTMLElement>('main [aria-invalid="true"]');
    (bad?.matches('fieldset') ? bad.querySelector('input') : bad)?.focus();
  });

/** The one dialog and the one message line of the site. */
export function Over() {
  const q = question.use(),
    message = toast.use();
  const box = useRef<HTMLDialogElement>(null),
    { key } = useLocation();
  useEffect(() => () => question.get()?.answer(null), [key]); // Going back leaves the question too.
  const [text, setText] = useState('');
  useEffect(() => {
    setText(q?.text?.start ?? '');
    if (q) box.current?.showModal();
    else box.current?.close();
  }, [q]);
  const missing = q?.text?.needed && !text.trim();
  return (
    <>
      {/* The browser may tell of the close after the next question has opened. */}
      <dialog ref={box} aria-labelledby="question" onCancel={() => q?.answer(null)} onClose={() => !box.current?.open && q?.answer(null)}>
        {q && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!missing) q.answer(text.trim());
            }}
          >
            <h2 id="question">{q.title}</h2>
            {q.body && <p className="lines">{q.body}</p>}
            {q.text && (
              <textarea
                className="input"
                autoFocus
                rows={3}
                aria-labelledby="question"
                placeholder={q.text.hint}
                maxLength={q.text.max ?? 300}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
            <button className={`btn main ${q.bad ? 'bad' : ''}`} disabled={missing}>
              {q.yes}
            </button>
            <button type="button" className="btn" autoFocus={!q.text} onClick={() => q.answer(null)}>
              {t('رجوع', 'Back')}
            </button>
          </form>
        )}
      </dialog>
      <div className="toast" role="status">
        {message}
      </div>
    </>
  );
}

/** Who has said yes so far: coach, club, guardian, always in this order. */
/** `adult` answers in the guardian's place. Without `club` its step is left out. */
export function Way({ club, guardian, coach = 'good', adult }: { coach?: Tone; club?: Tone; guardian: Tone; adult?: boolean }) {
  const said: Record<Tone, string> = { good: t('تمام', 'Confirmed'), wait: t('مستنيين الرد', 'Waiting'), bad: t('لأ', 'No'), quiet: t('لسه', 'Not yet') };
  const icons: Record<Tone, IconName> = { good: 'ok', wait: 'clock', bad: 'no', quiet: 'user' };
  const steps: [string, Tone][] = [
    [t('المدرب', 'Coach'), coach],
    ...(club ? [[t('النادي', 'Club'), club] as [string, Tone]] : []),
    [adult ? t('اللاعب', 'Player') : t('ولي الأمر', 'Guardian'), guardian],
  ];
  return (
    <ol className="way">
      {steps.map(([name, tone], n) => (
        <li key={name} className={tone}>
          <i>
            <Icon name={icons[tone]} />
          </i>
          {name}
          <small>{n === 0 && tone === 'good' ? t('دعا', 'Invited') : said[tone]}</small>
        </li>
      ))}
    </ol>
  );
}

/** One line of a list, with an icon. */
export function Line({ to, icon, isNew, title, children }: { to?: string; icon: IconName; isNew?: boolean; title: ReactNode; children?: ReactNode }) {
  const inside = (
    <>
      <span className="tile">
        <Icon name={icon} />
      </span>
      <span>
        <b>{title}</b>
        <br />
        <span className="quiet">{children}</span>
      </span>
      {isNew && (
        <span className="new">
          <span className="sr">{t('جديد', 'New')}</span>
        </span>
      )}
    </>
  );
  return to ? (
    <Link to={to} className="li">
      {inside}
    </Link>
  ) : (
    <div className="li">{inside}</div>
  );
}

export const Go = ({ to, look = '', children }: { to: string; look?: string; children: ReactNode }) => (
  <Link to={to} className={`btn ${look}`}>
    {children}
  </Link>
);
