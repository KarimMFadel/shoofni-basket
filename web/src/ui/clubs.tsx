import { t } from '../lang';
import type { PlayedFor } from '../api';
import { digits } from '../format';
import { Icon } from './icon';
import { Box, Check, Field } from './parts';

/** One club as it is being written. */
export interface ClubDraft {
  name: string;
  from: string;
  to: string;
  /** Still there. */
  now: boolean;
  team: string;
  achievements: string;
}
const empty: ClubDraft = { name: '', from: '', to: '', now: false, team: '', achievements: '' };
const most = 10;

export const clubDrafts = (clubs: PlayedFor[] | null | undefined): ClubDraft[] =>
  (clubs ?? []).map((c) => ({
    name: c.name,
    from: String(c.from_year),
    to: c.to_year ? String(c.to_year) : '',
    now: !c.to_year,
    team: c.team ?? '',
    achievements: c.achievements ?? '',
  }));

export const clubsToSend = (clubs: ClubDraft[]): PlayedFor[] =>
  clubs.map((c) => ({
    name: c.name.trim(),
    from_year: Number(c.from),
    to_year: c.now ? undefined : Number(c.to),
    team: c.team.trim() || undefined,
    achievements: c.achievements.trim() || undefined,
  }));

const year = (value: string) => {
  const y = Number(value);
  return Number.isInteger(y) && y >= 1950 && y <= new Date().getFullYear() ? y : undefined;
};
export function clubProblems(c: ClubDraft) {
  const from = year(c.from),
    to = year(c.to),
    ask = t(`اكتب السنة بـ ٤ أرقام، زي ${digits(new Date().getFullYear() - 1)}`, `Write the year in 4 digits, such as ${new Date().getFullYear() - 1}`);
  return {
    name: !c.name.trim() && t('اكتب اسم النادي، أو امسحه من هنا', 'Write the name of the club, or remove it'),
    from: !from && ask,
    to: !c.now && (!to ? ask : !!from && to < from && t('سنة الخروج قبل سنة الدخول', 'The last year is before the first')),
  };
}
export const clubsWrong = (clubs: ClubDraft[]) => clubs.some((c) => Object.values(clubProblems(c)).some(Boolean));

/** The clubs they played for. All of it is optional, above all the one they are in now. */
export function Clubs({ value, onChange, tried, child }: { value: ClubDraft[]; onChange: (value: ClubDraft[]) => void; tried: boolean; child: boolean }) {
  return (
    <Box title={t('الأندية (اختياري)', 'Clubs (optional)')}>
      <p className="quiet">
        {t(
          'اسم النادي بس، من غير فرع أو عنوان أو مواعيد تمرين أو أسماء ناس. احنا مش بنراجع الكلام ده مع النادي، والكارت بيقول كده.',
          'Only the name of the club: no branch, address, training times or names of people. We do not check this with the club, and the card says so.',
        )}
      </p>
      {value.map((c, i) => {
        const wrong: Partial<ReturnType<typeof clubProblems>> = tried ? clubProblems(c) : {};
        const at = <K extends keyof ClubDraft>(key: K) => ({
          value: c[key],
          onChange: (v: ClubDraft[K]) => onChange(value.map((x, n) => (n === i ? { ...x, [key]: v } : x))),
        });
        return (
          <fieldset key={i} className="stack one">
            <legend>{t(`نادي ${digits(i + 1)}`, `Club ${i + 1}`)}</legend>
            <Field label={t('اسم النادي', 'Name of the club')} maxLength={60} error={wrong.name} {...at('name')} />
            <Check checked={c.now} onChange={at('now').onChange}>
              {t('لسه في النادي ده', 'Still at this club')}
            </Check>
            {c.now && child && (
              <p className="quiet">
                {t('ناديك الحالي هيظهر لكل اللي عندهم حساب. تقدر تسيبه فاضي.', 'Your current club will be shown to everyone with an account. You can leave it out.')}
              </p>
            )}
            <div className="stack fields">
              <Field label={t('من سنة', 'From year')} inputMode="numeric" maxLength={4} error={wrong.from} {...at('from')} />
              {!c.now && <Field label={t('لسنة', 'To year')} inputMode="numeric" maxLength={4} error={wrong.to} {...at('to')} />}
            </div>
            <Field label={t('الفريق أو المرحلة السنية (اختياري)', 'Team or age group (optional)')} maxLength={60} {...at('team')} />
            <Field label={t('حقق إيه (اختياري)', 'Achievements (optional)')} maxLength={200} {...at('achievements')} />
            <button type="button" className="btn text bad" onClick={() => onChange(value.filter((_, n) => n !== i))}>
              {t('شيل النادي ده', 'Remove this club')}
              <span className="sr"> {c.name || digits(i + 1)}</span>
            </button>
          </fieldset>
        );
      })}
      {value.length < most && (
        <button type="button" className="btn small" onClick={() => onChange([...value, empty])}>
          <Icon name="plus" />
          {t('ضيف نادي', 'Add a club')}
        </button>
      )}
    </Box>
  );
}
