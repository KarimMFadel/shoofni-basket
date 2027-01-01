import type { Social } from '../api';
import { t } from '../lang';
import { sites as names } from '../words';
import { Act, Box, Field } from './parts';

type Site = Social['site'];
/** The letters each site allows in a name, as the server checks them too. */
const sites: Record<Site, { letters: RegExp; at: RegExp }> = {
  instagram: { at: /(^|\.)instagram\.com$/i, letters: /^[A-Za-z0-9._]{1,30}$/ },
  facebook: { at: /(^|\.)(facebook|fb)\.com$/i, letters: /^[A-Za-z0-9.]{5,50}$/ },
  tiktok: { at: /(^|\.)tiktok\.com$/i, letters: /^[A-Za-z0-9._]{2,24}$/ },
  youtube: { at: /(^|\.)youtube\.com$/i, letters: /^[\p{L}\p{M}\p{N}._·-]{3,30}$/u },
  x: { at: /(^|\.)(x|twitter)\.com$/i, letters: /^[A-Za-z0-9_]{1,15}$/ },
};
const all = Object.keys(sites) as Site[];

export type SocialDraft = Partial<Record<Site, string>>;
export const socialDraft = (of?: Social[] | null): SocialDraft => Object.fromEntries((of ?? []).map((s) => [s.site, s.handle]));

/** First parts of an address that lead to a post or a list, not to an account. */
const notNames = new Set(['channel', 'c', 'user', 'watch', 'shorts', 'p', 'reel', 'reels', 'stories', 'share', 'groups', 'pages', 'people', 'i']);

/** People copy the address from the site's own app. The name is the part of it that we keep. */
export function nameIn(site: Site, typed: string) {
  const text = typed.trim();
  if (!text.includes('/')) return text.replace(/^@/, '');
  try {
    const url = new URL(/^https?:/i.test(text) ? text : `https://${text}`),
      first = decodeURIComponent(url.pathname.split('/').find(Boolean) ?? '');
    if (!sites[site].at.test(url.hostname) || notNames.has(first.toLowerCase())) return '';
    if (first.toLowerCase() === 'profile.php') return url.searchParams.get('id') ?? '';
    return first.replace(/^@/, '');
  } catch {
    return '';
  }
}
export const isWrong = (site: Site, typed = '') => {
  const name = nameIn(site, typed);
  return !!typed.trim() && (!sites[site].letters.test(name) || !/[^._·-]/.test(name) || /\.php$/i.test(name));
};
export const socialWrong = (of: SocialDraft) => all.some((s) => isWrong(s, of[s]));
export const socialToSend = (of: SocialDraft): Social[] => all.filter((s) => of[s]?.trim()).map((site) => ({ site, handle: nameIn(site, of[site]!) }));

export const SocialFields = ({ value, onChange, tried }: { value: SocialDraft; onChange: (v: SocialDraft) => void; tried: boolean }) => (
  <Box title={t('سوشيال ميديا (اختياري)', 'Social media (optional)')}>
    <p className="quiet">{t('اللي هتكتبه هنا هيشوفه كل اللي عنده حساب وفتح الكارت.', 'Everyone with an account who opens the card sees what you write here.')}</p>
    <div className="stack fields">
      {all.map((s) => (
        <Field
          key={s}
          label={names[s]}
          dir="ltr"
          maxLength={200}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="username"
          value={value[s] ?? ''}
          onChange={(text) => onChange({ ...value, [s]: text })}
          error={
            tried &&
            isWrong(s, value[s]) &&
            t(`اكتب اسم الحساب على ${names[s]} بس، أو الصق اللينك بتاعه`, `Write only the name of the ${names[s]} account, or paste its link`)
          }
        />
      ))}
    </div>
  </Box>
);

/** The address is the server's, so nobody can put another one behind the name. */
export const SocialLinks = ({ of, remove }: { of: Social[]; remove?: (site: Site) => Promise<unknown> }) => (
  <ul className="social">
    {of.map(({ site, handle, url }) => (
      <li key={site}>
        <a href={url} target="_blank" rel="noopener noreferrer nofollow">
          {names[site]}
        </a>
        <bdi className="quiet">{handle}</bdi>
        {remove && (
          <Act look="text bad" does={() => remove(site)}>
            {t(`شيل ${names[site]}`, `Remove ${names[site]}`)}
          </Act>
        )}
      </li>
    ))}
  </ul>
);
