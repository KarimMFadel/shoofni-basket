/**
 * What Youssef asked to see after trying the prototype (2 January 2027). Karim wanted it
 * shown here first. The real site stays as it is until each point is settled: the lawyer has to read
 * 1 and 5, and 3 and 6 need the backend. Each edit changes a page of src/ while the prototype is built, and
 * the build stops when a page no longer holds the words that an edit looks for.
 *
 * 1. A shorter text at sign-up. 2. The site's own number in the danger box. 3. Coaches open an account.
 * 4. No cost in an invitation. 5. No buttons that withdraw a yes. 6. A coach says they are interested.
 */
import type { Plugin } from 'vite';

type Edit = [from: string | RegExp, to: string];

const join = (names: string): Edit => [/^/, `import { ${names} } from '../../prototype/join';\n`];

const edits: Record<string, Edit[]> = {
  'words.ts': [
    [
      /t\(`الموافقة سارية \$\{digits\(n\)\} يوم، وتقدر تسحبها في أي وقت\.`, `[^`]*`\)/,
      't(`الموافقة سارية ${digits(n)} يوم.`, `Your consent lasts ${n} days.`)', // 5
    ],
  ],
  'pages/approve.tsx': [
    [/<li>\s*<Icon name="lock" \/>\s*\{t\('محدش غير المراجع هيشوف[\s\S]*?<\/li>/, ''], // 1
    [/<li>\s*<Icon name="undo" \/>\s*\{t\('تقدر تسحب موافقتك[\s\S]*?<\/li>/, ''], // 5
  ],
  'pages/reports.tsx': [
    join('SiteLine'), // 2
    [/(<Note tone="bad" title=\{[^\n]*\n)\s*<p>/, '$1<SiteLine /><p>'],
    ["t('ما تستناش ردنا. كلّم النجدة، شغالة ٢٤ ساعة.', \"Don't wait for us. Call the police, open 24 hours.\")", "t('ولو ما ردّيناش على طول، ما تستناش. كلّم النجدة، شغالة ٢٤ ساعة.', \"If we don't answer at once, don't wait. Call the police, open 24 hours.\")"],
    ["t('ما تستناش ردنا. كلّم خط نجدة الطفل، شغال ٢٤ ساعة.', \"Don't wait for us. Call the child helpline, open 24 hours.\")", "t('ولو ما ردّيناش على طول، ما تستناش. كلّم خط نجدة الطفل، شغال ٢٤ ساعة.', \"If we don't answer at once, don't wait. Call the child helpline, open 24 hours.\")"],
  ],
  'pages/account.tsx': [
    join('interestTitle, noAccount'),
    // 3
    [/await api\.login\(sentTo!, code, request\);\s*\} catch \(error\) \{/, '$& if (noAccount(error)) { keepDraft("login", nothingSent, nothingSent); location.replace(`/join?phone=${encodeURIComponent(sentTo!)}`); return; }'],
    [/<Go to="\/signup">\{t\('لاعب ومعندكش حساب[^\n]*<\/Go>/, "<Go to=\"/join\">{t('معندكش حساب؟ افتح واحد', 'No account? Open one')}</Go>"],
    [/'ولي الأمر حسابه بيتفتح لما[^\n]*\n[^\n]*/, "'ولي الأمر حسابه بيتفتح لما يوافق على حساب اللاعب.', \"A guardian's account opens when they approve a player's.\","],
    ["title={notices[n.kind] ??", 'title={interestTitle(n) ?? notices[n.kind] ??'], // 6
  ],
  'pages/home.tsx': [
    [/\['undo', t\('تقدر تسحب موافقتك'[^\n]*/, "['undo', t('تقدر تمسح حسابك', 'You can delete your account'), t('ومعاه الكارت والصورة والفيديوهات.', 'The card, the photo and the videos go with it.')],"], // 5
    [/<Go to="\/signup" look="small main join">/, '<Go to="/join" look="small main join">'], // 3
    [/<Go to="\/login\?next=\/cards">(\s*<Icon name="find" \/>)/, '<Go to="/join/coach">$1'],
    [/'لو اللاعب صغير، حسابه بيفتح[^\n]*\n[^\n]*/, "'لو اللاعب صغير، حسابه بيفتح بعد موافقة ولي أمره. وحساب المدرب بيفتح بعد ما نراجعه.', \"A young player's account opens after their guardian agrees. A coach's opens after we check it.\","],
    [/\[t\('تكلفة التمرينة', 'Cost'\), t\('مفيش', 'None'\)\],/, ''], // 4
  ],
  'pages/invitations.tsx': [
    // 4. The backend still wants the words, so it gets the ones that are always true now.
    [/<Field\s+label=\{adult \? t\('أي تكلفة على اللاعب'[\s\S]*?\{\.\.\.at\('cost_note'\)\}\s*\/>/, ''],
    [/`\$\{t\('تكلفة التمرينة', 'Cost'\)\}: \$\{line\(i\.details\.cost_note\)\}`,/, ''],
    [/\[t\('تكلفة التمرينة', 'Cost'\), d\.cost_note\],/, ''],
  ],
  'pages/legal.tsx': [
    // 4
    ['ومين هيستلم اللاعب والتكلفة، ورد', 'ومين هيستلم اللاعب، ورد'],
    ['who meets the player, the cost, and each', 'who meets the player, and each'],
    [' لو التمرينة ليها تكلفة، اكتبها في الدعوة.', ''],
    [' If a tryout costs something, write it in the invitation.', ''],
    // 3
    ['حسابات المدربين وإداريين الأندية إحنا بنضيفها، وما بتشتغلش', 'المدرب بيفتح حسابه بنفسه، وإداريين الأندية إحنا بنضيفهم. والحسابات دي ما بتشتغلش'],
    ['We add the accounts of coaches and club officers, and they work', 'Coaches open their own account, and we add the club officers. These accounts work'],
  ],
  'pages/guardian.tsx': [
    // 5
    ['ادخل عليه في أي وقت برقمك، وتقدر تسحب موافقتك من هنا.', 'ادخل عليه في أي وقت برقمك.'],
    [' You can withdraw your agreement here.', ''],
    [/\{mine \? null : yes \? \(\s*<Act look="text bad" does=\{\(\) => withdraw\(kind\)\}>[\s\S]*?<\/Act>\s*\) : \(/, '{mine || yes ? null : ('],
    [/\{player\.adult\s*\? t\('يوم، وتقدر تسحبها[\s\S]*?player's card\."\)\}/, "{t('يوم.', 'days.')}"],
  ],
  'pages/player-account.tsx': [
    // 5. Deleting the account stays, under its own name.
    ['t(`تسحب موافقتك على حساب ${a!.first_name}؟`, `Withdraw your agreement to ${a!.first_name}\'s account?`)', 't(`تمسح حساب ${a!.first_name}؟`, `Delete ${a!.first_name}\'s account?`)'],
    ["t('اسحب وامسح كل حاجة', 'Withdraw and delete everything')", "t('امسح كل حاجة', 'Delete everything')"],
    ["t('اسحب موافقتي وامسح الحساب', 'Withdraw my agreement and delete the account')", "t('امسح الحساب', 'Delete the account')"],
  ],
  'pages/cards.tsx': [
    join('Interested'), // 6
    [/coach && !c\.mine \? \(\s*(<Go to=\{`\/cards\/\$\{c\.id\}\/invite`\}[\s\S]*?<\/Go>)/, 'coach && !c.mine ? (<>$1<Interested of={c} /></>'],
  ],
};

const done = new Set<string>();
export const youssef: Plugin = {
  name: 'youssef',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0]!.split('/web/src/')[1] ?? '';
    const wanted = edits[file];
    if (!wanted) return;
    for (const [from, to] of wanted) {
      const many = typeof from === 'string' ? code.split(from).length - 1 : (code.match(new RegExp(from.source, `${from.flags}g`))?.length ?? 0);
      if (many !== 1) throw new Error(`${file} reads differently now (${many} places): ${from}`);
      code = typeof from === 'string' ? code.replace(from, () => to) : code.replace(from, to);
    }
    done.add(file);
    return { code, map: null };
  },
  buildEnd(error) {
    const left = Object.keys(edits).filter((f) => !done.has(f));
    if (!error && left.length) throw new Error(`not in the site any more: ${left}`);
  },
};

/** 1 and 5 in the consents themselves: how things are kept and erased, and the right to withdraw. Each ends where these words start. */
const ends = [' البطاقة والصورة والفيديوهات بتتحفظ عندكم', ' You keep the card, photo and videos', ' أقدر أسحب الموافقة', ' I can withdraw this'];
export function shorter<T extends { kind: string; body: string; body_en: string }>(text: T): T {
  const cut = (body: string) => body.slice(0, Math.min(...ends.map((e) => body.indexOf(e)).filter((n) => n > 0)));
  if (text.kind === 'ask_previous_club') return text;
  const made = { ...text, body: cut(text.body), body_en: cut(text.body_en) };
  if (made.body === text.body || made.body_en === text.body_en || !made.body || !made.body_en) throw new Error(`nothing to cut in ${text.kind}`);
  return made;
}
