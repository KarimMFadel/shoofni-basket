import { readdirSync, readFileSync } from 'node:fs';
import { shorter } from './youssef.ts';

const folder = new URL('../../backend/internal/db/migrations/', import.meta.url);

interface Text {
  kind: string;
  version: number;
  body: string;
  body_en: string;
  valid_days: number;
}

/** Migration 23 builds its texts in SQL, from those before it. The same replacements, read from the same file. */
function nameSocial(newest: Map<string, Text>) {
  const sql = readFileSync(new URL('00023_positions_and_social.sql', folder), 'utf8').split('-- +goose Down')[0]!,
    made = sql.slice(sql.indexOf('INSERT INTO consent_texts'), sql.indexOf('ON CONFLICT')),
    string = "'((?:[^']|'')*)'",
    pairs = [...made.split('JOIN')[0]!.matchAll(new RegExp(`${string},\\s*${string}(?: \\|\\| more\\.(ar|en) \\|\\| ${string})?\\)`, 'g'))],
    more = [...made.matchAll(new RegExp(`\\('(show_\\w+)', ${string},\\s*${string}\\)`, 'g'))];
  if (pairs.length !== 6 || more.length !== 2) throw new Error('migration 23 reads differently now');
  for (const [, kind, ar, en] of more) {
    const text = newest.get(kind!);
    if (text?.version !== 4) continue;
    const before = [text.body, text.body_en];
    for (const [, from, to, lang, rest] of pairs)
      for (const body of ['body', 'body_en'] as const)
        if (text[body].includes(say(from!))) text[body] = text[body].replace(say(from!), () => say(to!) + (lang ? say(lang === 'ar' ? ar! : en!) + say(rest!) : ''));
    if (!text.body.includes(say(ar!)) || !text.body_en.includes(say(en!)) || before.includes(text.body)) throw new Error(`no social media names in ${kind}`);
    text.version = 5;
  }
}
const say = (s: string) => s.replaceAll("''", "'");

/** The newest text of each consent, read from the migrations, so the prototype never shows an old one. Cut as Youssef asked. */
export function consentTexts(): Text[] {
  const newest = new Map<string, Text>();
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.sql')).sort()) {
    const up = readFileSync(new URL(file, folder), 'utf8').split('-- +goose Down')[0]!;
    for (const [, inserted] of up.matchAll(/INSERT INTO consent_texts \(kind, version, body_ar, body_en, valid_days[^)]*\) VALUES([\s\S]*?\n?[^;]*?\d+(?:, (?:true|false))?\))(?:;|\s*ON CONFLICT)/g))
      for (const [, kind, version, ar, en, days] of inserted!.matchAll(/\('(\w+)', (\d+),\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)', (\d+)/g)) {
        const text = { kind: kind!, version: Number(version), body: say(ar!), body_en: say(en!), valid_days: Number(days) };
        if ((newest.get(text.kind)?.version ?? 0) < text.version) newest.set(text.kind, text);
      }
  }
  nameSocial(newest);
  newest.set('ask_previous_club', {
    kind: 'ask_previous_club',
    version: 1,
    body: 'مسودة للتجربة: موافق إن المدرب يسأل عن اللاعب في ناديه السابق.',
    body_en: 'Draft for the trial: I agree that the coach may ask about the player at their previous club.',
    valid_days: 180,
  });
  for (const kind of ['open_account', 'open_own_account', 'show_profile', 'show_own_profile'])
    if (!newest.has(kind)) throw new Error(`no text for ${kind} in the migrations`);
  return [...newest.values()].map(shorter);
}
