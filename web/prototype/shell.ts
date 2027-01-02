/**
 * The bar above the site: whose eyes the visitor looks through, a tour of the main
 * steps, and the messages that would reach somebody's phone.
 */
import mariam from '../src/art/example-1.webp';
import seif from '../src/art/example-2.webp';
import habiba from '../src/art/example-3.webp';
import ziad from './art/man-19.webp';
import omar from './art/boy-17.webp';
import nour from './art/girl-16.webp';
import adam from './art/boy-13.webp';
import fares from './art/boy-15.webp';
import laila from './art/woman-20.webp';
import jana from './art/girl-13.webp';
import clip from './clip.mp4';
import { Backend, seeded, type Message } from './backend';
import { inEnglish } from './people';
import { revalidate, run, type Phone } from './run';
import './shell.css';

/** Changes when what is kept changes its shape, so an old visit starts again. */
const version = '5';

interface Kept {
  version: string;
  data: string;
  phones: Record<string, Phone>;
  now: string;
  common: Record<string, string>;
  step?: number;
  message?: Message;
}
function read(): Kept | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem('prototype') ?? 'null') as Kept | null;
    return kept?.version === version ? kept : undefined;
  } catch {
    return undefined;
  }
}
const before = read();
const clips = new Map<string, Blob>();
const backend = new Backend(before?.data ?? null, { mariam, seif, habiba, ziad, omar, nour, adam, fares, laila, jana }, clip, arrived, (video) => Promise.resolve(clips.get(video)));
let phones = before?.phones ?? {};
let now = before?.now ?? 'visitor';
/** Youssef's design is the dark one, so that is what shows first. */
const common = before?.common ?? { mode: 'dark' };
let step = before?.step;
let message = before?.message;

const t = (ar: string, en: string) => (common.lang === 'en' ? en : ar);
const digits = (n: number) => t(String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]!), String(n));

function save() {
  try {
    const kept: Kept = { version, data: JSON.stringify(backend.data), phones, now, common, step, message };
    sessionStorage.setItem('prototype', JSON.stringify(kept));
  } catch {
    // Without it, loading the page again starts from the beginning.
  }
}

/** Everybody the visitor can be from the start. */
const people: Record<string, { user?: string; name: () => string; text: () => string; home: () => string }> = {
  visitor: { name: () => t('زائر', 'Visitor'), text: () => t('لسه من غير حساب. يقدر يفتح حساب لاعب أو مدرب', 'No account yet. Can open an account as a player or a coach'), home: () => '/' },
  player: { user: seeded.player, name: () => t('مريم، لاعبة ١٤ سنة', 'Mariam, a player of 14'), text: () => t('كارتها وفيديوهاتها، والدعوة اللي جات لها', 'Her card and videos, and the invitation she got'), home: () => '/players' },
  guardian: { user: seeded.guardian, name: () => t('ولي أمر مريم', "Mariam's guardian"), text: () => t('بيوافق على الكارت، وبيرد على الدعوات', 'Agrees to the card and answers invitations'), home: () => '/players' },
  adult: { user: seeded.adult, name: () => t('سيف، لاعب ٢١ سنة', 'Seif, a player of 21'), text: () => t('بيقرر لنفسه من غير ولي أمر', 'Decides alone, without a guardian'), home: () => '/players' },
  coach: { user: seeded.coach, name: () => t('مدرب', 'Coach'), text: () => t('بيدوّر على لاعيبة وبيدعيهم لتمرينة', 'Looks for players and invites them to a tryout'), home: () => '/cards' },
};

const named = (name: string) => (common.lang === 'en' ? inEnglish(name) : name);
/** What a person is called who came after the start. */
function nameOf(key: string) {
  const known = people[key];
  if (known) return known.name();
  if (key === 'parent') return t('ولي أمر اللاعب الجديد', "The new player's guardian");
  const u = backend.user(key.slice(2));
  if (!u) return t('زائر', 'Visitor');
  if (u.player || u.adult) return t(`${u.name}، حساب لاعب جديد`, `${named(u.name)}, a new player account`);
  if (u.coach || u.due) return t(`${u.name}، حساب مدرب جديد`, `${named(u.name)}, a new coach account`);
  const child = backend.data.players.find((p) => p.owner === u.id)?.first_name ?? backend.data.users.find((x) => x.player?.guardian === u.id)?.name;
  return child ? t(`ولي أمر ${child}`, `${named(child)}'s guardian`) : t('ولي أمر', 'Guardian');
}

const phone = (key: string) => (phones[key] ??= { key, path: '/', local: {}, session: {} });
const keyOf = (user: string) => Object.keys(people).find((k) => people[k]!.user === user) ?? `u:${user}`;

/** Whoever signs in on a phone owns it from then on, and the next newcomer gets another. */
function changed() {
  const here = phones[now];
  if (message?.kind === 'coach_opened' && !backend.user(message.to.user)) message = undefined;
  if (here?.user && backend.user(here.user) && keyOf(here.user) !== now) {
    delete phones[now];
    now = here.key = keyOf(here.user);
    phones[now] = here;
  }
  save();
  draw();
}

const hooks = {
  backend,
  clips,
  common,
  changed,
  back(who: string, path: string) {
    be(who, path, false);
  },
  share() {
    const u = backend.user(phones[now]?.user);
    if (u?.player) arrived({ to: { token: u.player.token }, kind: 'guardian_asked', name: u.name, path: `/approve#${u.player.token}` });
  },
};
function start(turned = false) {
  save();
  run(phone(now), hooks, turned);
  draw();
}

/** Puts somebody else's phone in the visitor's hand. */
function be(key: string, path?: string, turned = true) {
  const known = people[key];
  if (known?.user) backend.restore(known.user);
  if (key === 'visitor' || (key === 'parent' && path)) delete phones[key];
  const p = phone(key);
  // Their phone may have been signed out, or the account erased.
  if (key !== 'visitor' && key !== 'parent') p.user = known ? known.user : key.slice(2);
  p.path = path ?? known?.home() ?? p.path;
  now = key;
  message = undefined;
  start(turned);
}

// --- The tour

const tour: { who: string; path: () => string; title: () => string; text: () => string }[] = [
  {
    who: 'visitor',
    path: () => '/',
    title: () => t('الصفحة الرئيسية', 'The home page'),
    text: () => t('دي اللي أي حد بيشوفها أول ما يفتح اللينك. انزل لآخرها.', 'This is what anybody sees first. Scroll to the end.'),
  },
  {
    who: 'visitor',
    path: () => '/signup',
    title: () => t('لاعب بيفتح حساب', 'A player opens an account'),
    text: () => t('اكتب اسم ورقم من خيالك، زي ٠١٠١٢٣٤٥٦٧٨. الكود هيظهر لك في الصفحة.', 'Make up a name and a number, such as 01012345678. The code shows on the page.'),
  },
  {
    who: 'parent',
    path: () => `/approve#${backend.askAgain()}`,
    title: () => t('ولي الأمر بيوافق', 'The guardian agrees'),
    text: () => t('دي الصفحة اللي بتفتح من رسالة الواتساب، لو اللاعب تحت ١٨.', 'This opens from the WhatsApp message when the player is under 18.'),
  },
  {
    who: 'player',
    path: () => '/players',
    title: () => t('كارت اللاعب', "The player's card"),
    text: () => t('اللاعبة شايفة كارتها، وتقدر تضيف صورة وفيديو وتعدّل بياناتها.', 'The player sees her card, and can add a photo and videos and edit her details.'),
  },
  {
    who: 'visitor',
    path: () => '/join/coach',
    title: () => t('مدرب بيفتح حساب', 'A coach opens an account'),
    text: () => t('اكتب اسم ونادي ورقم من خيالك. بعد الكود، الحساب بيستنى المراجع: هنا ٥ ثواني بس.', 'Make up a name, a club and a number. After the code the account waits for the reviewer, which takes 5 seconds here.'),
  },
  {
    who: 'coach',
    path: () => '/cards',
    title: () => t('المدرب بيدوّر', 'The coach searches'),
    text: () => t('جرّب تختار مركز أو سن أو طول، وافتح كارت لاعب.', 'Choose a position, an age or a height, and open a card.'),
  },
  {
    who: 'coach',
    path: () => '/cards/p-seif',
    title: () => t('صفحة اللاعب', "A player's page"),
    text: () => t('الفيديو والسيرة الذاتية والمهارات. دوس «مهتم»، أو «ادعيه لتمرينة» وابعت دعوة.', 'The video, the CV and the skills. Press "Interested", or "Invite to a tryout" and send an invitation.'),
  },
  {
    who: 'guardian',
    path: () => `/invitations/${seeded.invitation}`,
    title: () => t('الأهل بيردوا على الدعوة', 'The family answers'),
    text: () => t('دعوة لمريم من المدرب. وافق أو ارفض، والمدرب هيعرف على طول.', 'The coach invited Mariam. Say yes or no, and the coach knows at once.'),
  },
];
function go(n: number) {
  step = n;
  const { who, path } = tour[n]!;
  backend.restore(seeded.adult);
  backend.restore(seeded.guardian, who === 'guardian');
  be(who, path());
}

// --- Messages

const inWords: Record<Message['kind'], (name: string, adult?: boolean, m?: Message) => [title: string, text: string, press?: string]> = {
  guardian_asked: (n) => [t('رسالة واتساب لولي الأمر (تمثيل)', 'A WhatsApp message to the guardian (pretend)'), t(`مطلوب موافقتك على حساب ${n}. هنا مفيش رسالة اتبعتت لحد.`, `${n} needs your approval for an account. Nothing was sent to anybody.`), t('افتحها كولي الأمر', 'Open it as the guardian')],
  account_opened: (n) => [t('حساب اللاعب اتفتح', "The player's account is open"), t(`دلوقتي دور كارت ${n}.`, `${n} can make a card now.`), t('كمّل كلاعب', 'Go on as the player')],
  card_to_decide: (n) => [t('إشعار لولي الأمر', 'The guardian is notified'), t(`كارت ${n} جاهز، ومحتاج موافقتك قبل ما يظهر.`, `${n} made a card. It needs your yes before it shows.`), t('شوفه كولي الأمر', 'See it as the guardian')],
  published: (n) => [t('المراجع وافق على الكارت', 'The reviewer approved the card'), t(`كارت ${n} بقى ظاهر للمدربين. هنا ده بيحصل لوحده، وفي الموقع حد بيراجعه.`, `Coaches can see ${n}'s card now. Here this happens by itself. On the site a person checks it.`), t('شوفه كمدرب', 'See it as the coach')],
  photo: () => [t('المراجع وافق على الصورة', 'The reviewer approved the photo'), t('هنا ده بيحصل لوحده، وفي الموقع حد بيراجعها.', 'Here this happens by itself. On the site a person checks it.')],
  video: () => [t('المراجع وافق على الفيديو', 'The reviewer approved the video'), t('هنا ده بيحصل لوحده، وفي الموقع حد بيراجعه.', 'Here this happens by itself. On the site a person checks it.')],
  invited: (n, adult) => [t('الدعوة وصلت', 'The invitation arrived'), t(`دعوة لتمرينة، عن ${n}.`, `An invitation to a tryout, for ${n}.`), adult ? t('شوفها من عند اللاعب', 'See it as the player') : t('شوفها من عند الأهل', 'See it as the family')],
  changed: (n, adult) => [t('تغيير الميعاد وصل', 'They know of the change'), t(`محتاجين موافقة جديدة عشان ${n}.`, `A new yes is needed for ${n}.`), adult ? t('شوفها من عند اللاعب', 'See it as the player') : t('شوفها من عند الأهل', 'See it as the family')],
  accepted: (n) => [t('الموافقة وصلت للمدرب', 'The coach knows it is a yes'), t(`تمرينة ${n} اتأكدت.`, `${n}'s tryout is confirmed.`), t('شوفها كمدرب', 'See it as the coach')],
  declined: (n) => [t('الاعتذار وصل للمدرب', 'The coach knows it is a no'), t(`دعوة ${n} اتقفلت.`, `${n}'s invitation is closed.`), t('شوفها كمدرب', 'See it as the coach')],
  cancelled: (n) => [t('الإلغاء وصل للطرف التاني', 'The other side knows it is cancelled'), t(`دعوة ${n} اتلغت.`, `${n}'s invitation is cancelled.`), t('شوفها من عنده', 'See it from their side')],
  coach_opened: (n) => [t('المراجع وافق على حساب المدرب', "The reviewer approved the coach's account"), t(`${n} يقدر يشوف اللاعيبة ويدعيهم دلوقتي. هنا ده بيحصل لوحده، وفي الموقع حد بيتأكد من النادي.`, `${n} can see the players and invite them now. Here this happens by itself. On the site a person checks with the club.`), t('كمّل كمدرب', 'Go on as the coach')],
  interested: (n, adult, m) => [t('الإشعار وصل', 'They were notified'), adult ? t(`${n} ${m?.girl ? 'وصلها' : 'وصله'} إن المدرب مهتم.`, `${n} knows that the coach is interested.`) : m?.both ? t(`${n} تحت ١٨، فالإشعار وصل لولي الأمر كمان.`, `${n} is under 18, so the guardian is notified too.`) : t(`${n} تحت ١٨، فالإشعار وصل لولي الأمر.`, `${n} is under 18, so the guardian is notified.`), adult ? t('شوفه من عند اللاعب', 'See it as the player') : t('شوفه كولي الأمر', 'See it as the guardian')],
  refused: (n) => [t('ولي الأمر رفض', 'The guardian declined'), t(`حساب ${n} ما اتفتحش، والبيانات اتمسحت.`, `${n}'s account did not open, and the details are erased.`)],
};
function arrived(m: Message) {
  message = m;
  save();
  draw();
}
const later = () => ((message = undefined), save(), draw());
function openMessage(m: Message) {
  if (m.to.token) return backend.asks(m.to.token) ? be('parent', m.path) : later();
  if (m.kind === 'published') return be('coach', m.path.replace('/players/', '/cards/'));
  be(keyOf(m.to.user!), m.path);
}

// --- Drawing. Names typed here are text, never markup.

type Child = Node | string | false | undefined;
function el(tag: string, props: Record<string, unknown> = {}, ...children: Child[]) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter((c): c is Node | string => !!c));
  return e;
}
const button = (text: string, onclick: () => void, className = '') => el('button', { type: 'button', onclick, className }, text);

const bar = document.getElementById('bar')!;
const panel = document.createElement('dialog');
panel.className = 'who';
panel.addEventListener('click', (e) => e.target === panel && panel.close());
document.body.append(panel);
panel.setAttribute('aria-labelledby', 'who-title');
bar.setAttribute('role', 'region');
/** What the site's own bar has to stay under. On a phone the tour scrolls away with the page. */
const measure = () => document.documentElement.style.setProperty('--bar', getComputedStyle(bar).position === 'sticky' ? `${bar.offsetHeight}px` : '0px');
new ResizeObserver(measure).observe(bar);

let drawn = '';
function draw() {
  const at = step === undefined ? undefined : tour[step]!;
  const here = phone(now),
    out = now !== 'visitor' && now !== 'parent' && !here.user,
    hint = at || message ? '' : hintFor(here.path);
  const seen = JSON.stringify([now, nameOf(now), step, message, common.lang, out, hint]);
  if (seen === drawn) return; // Keeps the keyboard where it is.
  drawn = seen;
  const hadFocus = bar.contains(document.activeElement);
  bar.classList.toggle('touring', !!at && !message);
  bar.setAttribute('aria-label', t('النموذج', 'The prototype'));
  Object.assign(bar, { lang: t('ar-EG', 'en'), dir: t('rtl', 'ltr') });
  const words = message && inWords[message.kind](named(message.name), message.adult, message);
  bar.replaceChildren(
    el(
      'div',
      { className: 'line' },
      el('b', {}, t('نموذج', 'Prototype')),
      el('span', { className: 'me' }, out ? t('خرجت من حساب: ', 'Signed out: ') : t('إنت دلوقتي: ', 'You are: '), el('strong', {}, nameOf(now))),
      button(t('غيّر', 'Change'), () => open(), 'change'),
    ),
    // One thing at a time: on a phone the bar must leave room for the site.
    ...(at && !message
      ? [
          el(
            'div',
            { className: 'tour' },
            el('p', {}, el('strong', {}, t(`${digits(step! + 1)} من ${digits(tour.length)}، `, `${step! + 1} of ${tour.length}, `), at.title(), ': '), at.who === now ? at.text() : t('كمّل براحتك، ولما تخلص دوس «التالي».', 'Go on as you like, then press "Next".')),
            el(
              'div',
              { className: 'steps-do' },
              step! > 0 && button(t('السابق', 'Back'), () => go(step! - 1)),
              step! < tour.length - 1 && button(t('التالي', 'Next'), () => go(step! + 1), 'main'),
              button(step! < tour.length - 1 ? t('اخرج من الجولة', 'Leave the tour') : t('خلصنا', 'Done'), () => ((step = undefined), save(), draw()), step! < tour.length - 1 ? '' : 'main'),
            ),
          ),
        ]
      : []),
    el(
      'div',
      { role: 'status' },
      !!hint && el('p', { className: 'hint' }, hint),
      message &&
        words &&
        el(
          'div',
          { className: 'message' },
          el('p', {}, el('strong', {}, words[0]), el('br'), words[1]),
          el('div', { className: 'steps-do' }, !!words[2] && button(words[2], () => openMessage(message!), 'main'), button(t('بعدين', 'Later'), later)),
        ),
    ),
  );
  measure();
  // The pressed button is gone, so the keyboard goes on from the one that took its place.
  if (hadFocus) bar.querySelector<HTMLElement>('button.main, button.change')?.focus({ preventScroll: true });
}

/** Where somebody could type a real person's details, or not know how to go on. */
function hintFor(path: string) {
  if (/^\/(signup|join|approve|players\/new)/.test(path)) return t('اكتب بيانات من خيالك، مش بيانات حد حقيقي.', "Make the details up. Don't write a real person's.");
  if (path.startsWith('/login')) return t('عايز تشوف الموقع كمدرب أو لاعب جاهز؟ دوس «غيّر» فوق واختار.', 'To see the site as a coach or a player who is already there, press "Change" above and choose.');
  return '';
}

function open(first = false) {
  const close = (then: () => void) => () => (panel.close(), then());
  const person = (key: string, text?: string) =>
    el('button', { type: 'button', className: key === now && !first ? 'role on' : 'role', onclick: close(() => ((step = undefined), be(key))) }, el('strong', {}, nameOf(key)), !!text && el('span', {}, text));
  const met = Object.values(phones).filter((p) => p.key.startsWith('u:') && backend.user(p.key.slice(2)));
  Object.assign(panel, { lang: t('ar-EG', 'en'), dir: t('rtl', 'ltr') });
  panel.replaceChildren(
    el('h2', { id: 'who-title' }, first ? t('ده نموذج شغال للموقع', 'A working prototype of the site') : t('شوف الموقع من عين مين؟', 'Whose eyes do you want to see through?')),
    el(
      'p',
      {},
      t(
        'دوس على أي حاجة وجرّبها. كل اللاعيبة والأندية هنا وهميين، واللي بتكتبه بيفضل في الصفحة دي بس، ومفيش رسايل حقيقية بتتبعت. اكتب أسماء وأرقام من خيالك.',
        'Press anything and try it. Every player and club here is made up, what you write stays on this page, and no real messages are sent. Make up the names and numbers you write.',
      ),
    ),
    button(t(`ابدأ الجولة: ${digits(tour.length)} خطوات`, `Start the tour: ${tour.length} steps`), close(() => go(0)), 'main wide'),
    el('h3', {}, t('أو اختار تبقى مين', 'Or choose who to be')),
    el('div', { className: 'people' }, ...Object.keys(people).map((k) => person(k, people[k]!.text())), ...met.map((p) => person(p.key))),
    el('p', { className: 'small' }, t('الكود في أي خطوة هو ١٢٣٤٥٦.', 'The code at every step is 123456.')),
    ...(first
      ? []
      : [
      el(
        'div',
        { className: 'steps-do' },
        button(t('اقفل', 'Close'), () => panel.close()),
        button(
          t('امسح كل حاجة وابدأ من الأول', 'Erase everything and start again'),
          close(() => {
            backend.reset();
            clips.clear();
            phones = {};
            step = undefined;
            be('visitor');
          }),
        ),
      ),
        ]),
  );
  panel.showModal();
}

// The reviewer's work goes on while nobody asks for anything.
setInterval(() => {
  if (!backend.tick()) return;
  save();
  revalidate();
}, 1_500);

start();
if (!before) open(true);
