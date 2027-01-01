import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { digits, wireDay } from '../format';
import { t } from '../lang';
import { siteName } from '../name';
import { gaps, keeps, operator } from '../operator';
import { api } from '../api';
import { erased, leave } from '../leave';
import { Erase } from '../ui/erase';
import { Icon } from '../ui/icon';
import { Brand, Open, useSession } from '../ui/page';
import { Act, Box, Note } from '../ui/parts';

/**
 * The privacy policy, the terms and the page for deleting an account. Every sentence says what
 * the code does today: change them together. Times come from operator.ts, which a test compares
 * with the backend. What nobody has settled is a marked gap, never a guess.
 */

/** What Karim and the lawyer settled, or a mark that it is still missing. */
const Known = ({ of }: { of: keyof typeof operator }) =>
  operator[of] ? <bdi>{operator[of]}</bdi> : <mark>{t(`لسه هيتحدد: ${gaps[of]}`, `To be settled: ${gaps[of]}`)}</mark>;
const days = (n: number) => t(`${digits(n)} ${n >= 3 && n <= 10 ? 'أيام' : 'يوم'}`, `${n} days`);

type Part = [id: string, title: string, body: ReactNode];
const List = ({ of }: { of: ReactNode[] }) => (
  <ul>
    {of.map((item, n) => (
      <li key={n}>{item}</li>
    ))}
  </ul>
);

const Contact = () => (
  <List
    of={[
      <>
        {t('المسؤول: ', 'Responsible: ')}
        <Known of="name" />
      </>,
      <>
        {t('العنوان: ', 'Address: ')}
        <Known of="address" />
      </>,
      <>
        {t('إيميل: ', 'Email: ')}
        <Known of="email" />
      </>,
      <>
        {t('تليفون: ', 'Phone: ')}
        <Known of="phone" />
      </>,
    ]}
  />
);

function Legal({ title, lead, contents, children }: { title: string; lead: ReactNode; contents?: Part[]; children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <Open
      title={`${title} • ${siteName}`}
      look="narrow"
      start={<Brand />}
      end={
        // The guardian comes here in the middle of answering. Nothing to go back to when the page was opened by its address.
        (history.state as { idx?: number } | null)?.idx ? (
          <button type="button" className="btn small" onClick={() => navigate(-1)}>
            {t('رجوع', 'Back')}
          </button>
        ) : undefined
      }
    >
      <div className="in">
        <div className="legal stack">
          <h1>{title}</h1>
          <p>{lead}</p>
          {operator.inForce ? (
            <p className="quiet">{t(`سارية من ${wireDay(operator.inForce)}.`, `In force from ${wireDay(operator.inForce)}.`)}</p>
          ) : (
            <Note title={t('دي مسودة، ولسه مش سارية.', 'This is a draft and not in force yet.')}>
              <p>
                {t(
                  'محامي لسه هيراجعها. الموقع في فترة تجربة بلاعيبة وهميين، فما تكتبش بيانات حقيقية.',
                  'A lawyer still has to review it. The site is in a trial with made-up players, so please enter no real details.',
                )}
              </p>
            </Note>
          )}
          {contents && (
            <nav className="box contents" aria-label={t('المحتويات', 'Contents')}>
              <ul>
                {contents.map(([id, name]) => (
                  <li key={id}>
                    <Link to={`#${id}`} replace onClick={() => document.getElementById(id)?.focus({ preventScroll: true })}>
                      {name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {contents?.map(([id, name, body]) => (
            <section key={id} id={id} tabIndex={-1} className="stack tight">
              <h2>{name}</h2>
              {body}
            </section>
          ))}
          {children}
        </div>
      </div>
    </Open>
  );
}

const privacy: Part[] = [
  [
    'who',
    t('مين المسؤول', 'Who is responsible'),
    <>
      <p>
        {t(
          `${siteName} اسم مؤقت. المسؤول عن بياناتك وطرق التواصل معاه:`,
          `${siteName} is a temporary name. Who is responsible for your data, and how to reach them:`,
        )}
      </p>
      <Contact />
    </>,
  ],
  [
    'what',
    t('بنحفظ إيه', 'What we keep'),
    <List
      of={[
        t(
          'اللاعب اللي بيسجل بنفسه: رقم موبايله، واسمه الأول، وتاريخ ميلاده، ورقم ولي أمره. قبل ما يكتب الكود اللي وصله بنحفظ رقمه بس، حوالي يوم.',
          "A player who signs up: their mobile number, first name and date of birth, and their guardian's number. Before they enter the code we sent, we keep only their number, for about a day.",
        ),
        t(
          'ولي الأمر: اسمه، ورقم موبايله، وصلته باللاعب، وموافقاته: على أنهي نص، وبأنهي لغة، وإمتى، ولحد إمتى. وبنسجّل لو كنا كلّمناه.',
          'The guardian: their name, mobile number and relation to the player, and their consents: to which text, in which language, when, and until when. Also that one of us called them, if we did.',
        ),
        t(
          'كارت اللاعب: الاسم الأول، وتاريخ الميلاد، وولد ولا بنت، والمركز، والطول، والإيد الأساسية، ولعب فين، والقيد، والمحافظة، ويقدر يسافر لحد فين، والأيام المناسبة، ونقط القوة واللي بيشتغل عليه، والإحصائيات.',
          "The player's card: first name, date of birth, boy or girl, position, height, main hand, where they played, registration, governorate, how far they can travel, suitable days, strengths and what they work on, and statistics.",
        ),
        t(
          'الفيديو: بنعمل منه نسخ أصغر من غير مكان التصوير وبيانات الموبايل، وبعدها بنمسح الملف الأصلي. وبنحفظ معاه الصوت، ورقم القميص ولونه، واتصوّر إمتى، وماتش ولا تمرين، واللحظات اللي علّمت عليها.',
          'Video: we make smaller copies without the place of filming or data about the phone, and then erase the original file. With it we keep the sound, the shirt number and colour, when it was filmed, game or practice, and the moments you marked.',
        ),
        t(
          'المدرب وإداري النادي: الاسم، ورقم الموبايل، والنادي والصفة ومدتها، وإننا راجعنا هويته. وكمان الاحتياجات والردود والملاحظات والدعوات اللي بيكتبوها.',
          'Coaches and club officers: name, mobile number, club, role and how long it lasts, and that one of us checked their identity. Also the needs, answers, notes and invitations they write.',
        ),
        t(
          'الدعوات: الميعاد والمكان ومين هيستلم اللاعب والتكلفة، ورد كل طرف.',
          "Invitations: the time, the place, who meets the player, the cost, and each side's answer.",
        ),
        t('البلاغات والحظر: كتبت إيه، وعن مين، واتعمل فيها إيه.', 'Reports and blocks: what you wrote, about whom, and what was done.'),
        t(
          'لحماية الحسابات: عنوان الإنترنت (IP) اللي اتطلب منه الكود، وسجل بمين غيّر إيه وإمتى من غير المحتوى نفسه، ومين اتفتح له أنهي فيديو.',
          'To protect accounts: the internet (IP) address a code was asked from, a history of who changed what and when without the content itself, and who was given access to which video.',
        ),
      ]}
    />,
  ],
  [
    'not',
    t('إيه اللي مش بنعمله', "What we don't do"),
    <List
      of={[
        t(
          'مش بنطلب اسم العيلة ولا عنوان البيت ولا اسم المدرسة ولا صورة بطاقة للاعب. من فضلك ما تكتبهمش في أي خانة.',
          "We don't ask for the player's family name, home address, school or identity card. Please don't write them in any field.",
        ),
        t('مش بنبيع البيانات، ومفيش إعلانات، ومفيش برامج بتتبّعك.', "We don't sell data, show ads or use trackers."),
        t('الكارت مش بيظهر للناس ولا في محركات البحث.', 'The card is not public and not in search engines.'),
      ]}
    />,
  ],
  [
    'why',
    t('بنستخدمها في إيه، وعلى أساس إيه', 'What we use it for, and on what basis'),
    <>
      <p>
        {t(
          'عشان مدرب محتاج لاعب يلاقيه، والنادي يأكد التمرينة، وولي الأمر يقرر. وعشان نراجع الكروت والفيديوهات، ونتصل بولي الأمر لما نحتاج نتأكد، ونحقق في البلاغات، ونمنع سوء الاستخدام.',
          'So that a coach who needs a player can find one, the club can confirm the tryout and the guardian can decide. Also to review cards and videos, to call a guardian when we need to check, to look into reports and to prevent misuse.',
        )}
      </p>
      <p>
        {t(
          'الأساس هو موافقة ولي الأمر. فيه موافقة على فتح حساب اللاعب اللي سجّل بنفسه، وموافقة تانية منفصلة على إن المدربين يشوفوا الكارت، وموافقة اختيارية إن المدرب يسأل عنه في ناديه السابق. كل موافقة ليها مدة مكتوبة قدامك وانت بتوافق. قبل رد ولي الأمر بنحفظ بيانات الطلب بس، عشان نقدر نسأله.',
          "The basis is the guardian's consent. There is one to open the account of a player who signed up alone, a separate one for coaches to see the card, and an optional one for a coach to ask about the player at their previous club. Each lasts for the time shown when you agree. Before the guardian answers, we keep only the details of the request, so that we can ask them.",
        )}
      </p>
    </>,
  ],
  [
    'sees',
    t('مين بيشوف إيه', 'Who sees what'),
    <List
      of={[
        t(
          'اللي معاه لينك الموافقة: اسم اللاعب الأول وسنه بس، ويقدر يرفض الطلب. الموافقة نفسها محتاجة كود على موبايل ولي الأمر.',
          "Anyone with the approval link: only the player's first name and age, and they can decline. Agreeing needs a code sent to the guardian's phone.",
        ),
        t(
          'المدرب: الكارت والفيديوهات، والسن من غير تاريخ الميلاد، ومن غير أي رقم تليفون. وده بس لو راجعنا هويته وصفته في النادي، واحتياجه مناسب للاعب، وولي الأمر موافق.',
          'A coach: the card and videos, the age but not the date of birth, and no phone number. Only if we checked their identity and club role, their need fits the player, and the guardian agreed.',
        ),
        t(
          'إداري النادي: اسم اللاعب الأول وولد ولا بنت وسنه ومركزه وطوله وقيده ومحافظته، لو فيه دعوة لناديه. ورقم ولي الأمر بس لو ولي الأمر وافق يشاركه، وبيختفي بعد ميعاد التمرينة بيوم.',
          "A club officer: the player's first name, boy or girl, age, position, height, registration and governorate, if their club has an invitation. The guardian's number only if the guardian agrees to share it, and it goes a day after the tryout.",
        ),
        t(
          'المراجع عندنا: كل اللي فوق، وأرقام الموبايلات، وتاريخ الميلاد، والبلاغات. ولازم يدخل بخطوة تأمين تانية غير الكود.',
          'Our reviewers: all of the above, mobile numbers, dates of birth and reports. They need a second security step besides the code.',
        ),
        t(
          'اللاعب وولي أمره، لو فيه دعوة: اسم المدرب والنادي، واسم الإداري اللي أكد الدعوة ووظيفته في النادي. ومش بيشوفوا رقم المدرب ولا الإداري، ورقم النادي الرسمي بيظهر لولي الأمر بس.',
          "The player and guardian, if there is an invitation: the coach's name, the club, and the name and role of the officer who confirmed. Not their numbers. Only the guardian sees the club's official number.",
        ),
        t('اللي بلّغت عنه مش بنقول له مين بلّغ.', "We don't tell the person you report who reported them."),
      ]}
    />,
  ],
  [
    'others',
    t('شركات بتساعدنا، وبياناتك فين', 'Companies that help us, and where your data is'),
    <>
      <List
        of={[
          <>
            {t('الموقع والفيديوهات محفوظين عند: ', 'The site and videos are stored with: ')}
            <Known of="hosting" />
          </>,
          <>
            {t('الأكواد والرسايل بتتبعت عن طريق: ', 'Codes and messages are sent through: ')}
            <Known of="messages" />
            {t(
              '. بيوصلها رقم الموبايل ونص الرسالة، وفيه أحيانًا اسم اللاعب الأول.',
              ". They get the mobile number and the message, which sometimes has the player's first name.",
            )}
          </>,
        ]}
      />
      <p>
        {t('حماية البيانات عند الشركات دي: ', 'How these companies protect the data: ')}
        <Known of="protection" />
      </p>
      <p>
        {t(
          'لو اللاعب بعت اللينك لولي أمره من واتساب أو أي تطبيق تاني، التطبيق ده بيتعامل مع الرسالة بسياسته هو.',
          'If the player sends their guardian the link through WhatsApp or another app, that app handles the message under its own policy.',
        )}
      </p>
      <p>{t('ممكن نقدّم بيانات لجهة رسمية لو القانون ألزمنا.', 'We may give data to an authority if the law requires it.')}</p>
    </>,
  ],
  [
    'keep',
    t('بنحتفظ بيها قد إيه', 'How long we keep it'),
    <List
      of={[
        t(
          'الحساب والكارت والفيديوهات: لحد ما تمسحهم. والفيديو اللي المراجع يرفضه أو رفعه ما كملش بيتمسح. لو ولي الأمر سحب موافقته على حساب اللاعب، كله بيتمسح. ولو سحب موافقته على ظهور الكارت بس، الفيديوهات بتتمسح والكارت بيختفي من عند المدربين، بس بيفضل محفوظ لحد ما تمسحه.',
          "The account, card and videos: until you delete them. A video that the reviewer refuses, or whose upload never finished, is erased. If the guardian withdraws consent to the player's account, all of it is erased. If they withdraw only the consent to show the card, the videos are erased and coaches stop seeing the card, but it stays stored until you delete it.",
        ),
        t(
          `طلب اللاعب اللي ولي أمره ما ردش عليه: ${days(keeps.guardianWait)} وبيتمسح. ولو رفض، بيتمسح على طول. ولو الموافقة مستنية مكالمة مننا: ${days(keeps.held)} بالكتير.`,
          `A player's request without an answer from the guardian: erased after ${days(keeps.guardianWait)}. If they decline, at once. If the approval waits for a call from us: at most ${days(keeps.held)}.`,
        ),
        t(
          `حساب اللاعب اللي مدة موافقة ولي أمره خلصت: بيتقفل، ولو ما اتجددتش بيتمسح بعد ${days(keeps.ended)}.`,
          `A player's account whose guardian's consent ran out: it closes, and is erased after ${days(keeps.ended)} unless renewed.`,
        ),
        t(
          'لو مدة الموافقة على ظهور الكارت خلصت، الكارت بيختفي من عند المدربين، بس هو والفيديوهات بيفضلوا محفوظين لحد ما تمسحهم.',
          'When the consent to show the card runs out, coaches stop seeing it, but the card and videos stay stored until you delete them.',
        ),
        t(
          `كود سري بنعمله من رقم الموبايل، عشان ما نزعجش حد رفض، ونمنع سوء الاستخدام زي إن حساب وقفناه يتفتح من تاني: لحد ${days(keeps.declined)}. الرقم نفسه مش مكتوب فيه.`,
          `A secret code made from the mobile number, so that we don't bother someone who said no and to prevent misuse, such as a stopped account being opened again: up to ${days(keeps.declined)}. The number itself is not in it.`,
        ),
        t(`مين اتفتح له أنهي فيديو: ${days(keeps.links)}.`, `Who was given access to which video: ${days(keeps.links)}.`),
        t('أكواد الدخول وعنوان الإنترنت اللي طلبها: حوالي يوم.', 'Login codes and the internet address that asked for them: about a day.'),
        <>
          {t('النسخ الاحتياطية: ', 'Backups: ')}
          <Known of="backups" />
        </>,
        <>
          {t('البلاغات وسجل التغييرات وكلام المدربين: ', 'Reports, the history and what coaches wrote: ')}
          <Known of="records" />
        </>,
        <>
          {t('اللي بيفضل بعد مسح الحساب مكتوب في ', 'What stays after an account is deleted is listed under ')}
          <Link to="/delete-account">{t('صفحة مسح الحساب', 'deleting an account')}</Link>.
        </>,
      ]}
    />,
  ],
  [
    'rights',
    t('حقوقك', 'Your rights'),
    <>
      <p>{t('اللاعب وولي أمره، وأي حد عندنا بياناته، يقدر:', 'The player, their guardian and anyone whose data we hold can:')}</p>
      <List
        of={[
          t(
            'يعرف إيه المحفوظ عنه ومين اتفتح له فيديوهاته في آخر سنة، وياخد نسخة.',
            'know what is kept about them and who was given access to their videos in the last year, and get a copy;',
          ),
          t('يصلّح أي معلومة غلط.', 'correct anything wrong;'),
          t(
            'يسحب الموافقة في أي وقت. ولي الأمر بيعمل ده من صفحة كارت اللاعب أو صفحة حسابه.',
            "withdraw consent at any time. The guardian does this on the page of the player's card or account;",
          ),
          <>
            {t('يمسح بياناته، من ', 'erase their data, from ')}
            <Link to="/delete-account">{t('صفحة مسح الحساب', 'the deletion page')}</Link>.
          </>,
          t('يعترض على استخدام معيّن أو يطلب نوقّفه.', 'object to a use of their data, or ask us to limit it;'),
          t('يعرف لو حصل اختراق يخص بياناته.', 'be told if a breach affects their data.'),
        ]}
      />
      <p>
        {t(
          'اللي مش موجود له زرار في الموقع، اطلبه مننا بوسيلة التواصل المكتوبة في أول الصفحة. القانون بيدّينا ٦ أيام عمل للرد. وتقدر تشتكي لمركز حماية البيانات الشخصية.',
          'For anything without a button on the site, ask through the contact at the top of this page. The law gives us 6 working days to answer. You can also complain to the Personal Data Protection Centre.',
        )}
      </p>
    </>,
  ],
  [
    'children',
    t('اللاعيبة تحت ١٨ سنة', 'Players under 18'),
    <List
      of={[
        t(
          'كل اللاعيبة هنا تحت ١٨ سنة، فمفيش حساب لاعب بيفتح ولا كارت بيظهر لمدرب من غير موافقة ولي الأمر.',
          "Every player here is under 18, so no player's account opens and no card is shown to a coach without the guardian's consent.",
        ),
        t('موافقات التمرينات ومشاركة الرقم والحظر في إيد ولي الأمر بس.', 'Agreeing to tryouts, sharing the number and blocking are for the guardian only.'),
        t('مفيش شات بين المدربين واللاعيبة.', 'There is no chat between coaches and players.'),
      ]}
    />,
  ],
  [
    'safe',
    t('بنحميها إزاي', 'How we protect it'),
    <>
      <p>
        {t(
          'الدخول بكود على الموبايل، وكل فيديو بيفتح بلينك مؤقت مدته ٥ دقايق، وكل مرة بيتفتح فيها لينك بتتسجل. وصلاحية المدرب بتقف فورًا لو صفته في النادي انتهت.',
          "Sign-in is by a code to the phone. Each video opens through a temporary link that lasts 5 minutes, and every link is recorded. A coach's access stops at once when their club role ends.",
        )}
      </p>
      <p>
        {t(
          'بس مفيش حماية كاملة: اللي مسموح له يشوف الفيديو يقدر يصوّر شاشته. ده ممنوع في الشروط، ولو عرفت إنه حصل، بلّغنا.',
          'No protection is complete: someone allowed to watch a video can record their screen. The terms forbid it. If you learn that it happened, report it.',
        )}
      </p>
    </>,
  ],
  [
    'device',
    t('اللي بيتحفظ على جهازك', 'What stays on your device'),
    <p>
      {t(
        'علامة إنك داخل على حسابك، واختيار اللغة والشكل، والكلام اللي لسه ما بعتوش، والفيديو لحد ما يترفع. وعلامة إن لاعب دخل من الجهاز ده، وبتفضل بعد الخروج، عشان محدش يوافق بدل ولي أمره. مفيش ملفات تتبّع.',
        "A mark that you are signed in, your choice of language and look, words you haven't sent yet, and a video until it is uploaded. Also a mark that a player signed in on this device, which stays after signing out, so that nobody approves in place of their guardian. There are no tracking files.",
      )}
    </p>,
  ],
  [
    'changes',
    t('لو السياسة اتغيّرت', 'If this policy changes'),
    <p>
      {t(
        'هنكتب هنا تاريخ النسخة الجديدة. ولو التغيير بيمس اللي ولي الأمر وافق عليه، هنطلب موافقته من جديد.',
        'We put the new date here. If the change touches what a guardian agreed to, we ask for their consent again.',
      )}
    </p>,
  ],
];

export const Privacy = () => (
  <Legal
    title={t('سياسة الخصوصية', 'Privacy policy')}
    lead={t(`بنحفظ إيه في موقع وتطبيق ${siteName}، ومين بيشوفه، وإزاي تمسحه.`, `What the ${siteName} website and app keep, who sees it, and how to erase it.`)}
    contents={privacy}
  />
);

const terms: Part[] = [
  [
    'what',
    t('إحنا بنعمل إيه', 'What we do'),
    <>
      <p>
        {t(
          'بنعرّف مدربين الأندية على لاعيبة سلة تحت ١٨ سنة، وبنوصّل دعوة التمرينة. إحنا مش نادي ولا وكيل لاعيبة، ومش بنختار مين يتقبل.',
          "We introduce club coaches to basketball players under 18 and carry the invitation to a tryout. We are not a club or a players' agent, and we don't choose who is accepted.",
        )}
      </p>
      <p>
        {t(
          'وجود كارت مش معناه إن مدرب هيشوفه أو إن فيه دعوة أو مكان في فريق. ومعلومات الكارت من كلام اللاعب وأهله، وإحنا ما اتأكدناش من الطول ولا الإحصائيات.',
          "Having a card doesn't mean a coach will see it, or that there will be an invitation or a place in a team. What the card says comes from the player and family, and we have not verified the height or statistics.",
        )}
      </p>
      <p>{t('الموقع مجاني في فترة التجربة.', 'The site is free during the trial.')}</p>
    </>,
  ],
  [
    'accounts',
    t('الحسابات', 'Accounts'),
    <List
      of={[
        t(
          'اللاعب من ١٣ لـ١٧ سنة يقدر يفتح حساب بنفسه، ومش بيشتغل غير لما ولي أمره يوافق. الأصغر من كده ولي أمره هو اللي بيعمل الكارت، بعد ما نضيف حسابه.',
          'A player aged 13 to 17 can open an account, which works only once their guardian agrees. For a younger player, the guardian makes the card, after we add their account.',
        ),
        t('اللي بيوافق لازم يكون ولي أمر اللاعب فعلًا.', "Whoever agrees must really be the player's guardian."),
        t(
          'حسابات المدربين وإداريين الأندية إحنا بنضيفها، وما بتشتغلش قبل ما نراجع الهوية والصفة في النادي.',
          'We add the accounts of coaches and club officers, and they work only after we check their identity and club role.',
        ),
        t(
          'الحساب لصاحبه بس. ما تديش الكود لأي حد، حتى لو قال إنه مننا.',
          'An account is for its owner only. Never give the code to anyone, even if they say they are from us.',
        ),
      ]}
    />,
  ],
  [
    'content',
    t('الكارت والفيديو', 'The card and the video'),
    <List
      of={[
        t('اكتب معلومات صح، وارفع فيديو للاعب نفسه في السلة وبس.', 'Write what is true, and upload only basketball videos of the player themselves.'),
        t('لو فيه أطفال تانيين باينين في الفيديو، لازم أهلهم يكونوا موافقين.', 'If other children can be recognised in the video, their parents must agree.'),
        t(
          'ما تحطش في الكارت أو الفيديو رقم تليفون أو عنوان أو اسم مدرسة أو حساب سوشيال ميديا.',
          'Put no phone number, address, school name or social media account in the card or video.',
        ),
        t('ممنوع أي محتوى جنسي أو عنيف أو مهين، أو حاجة مش من حقك تنشرها.', 'No sexual, violent or degrading content, and nothing you have no right to share.'),
        t(
          'الفيديو بيفضل بتاعك. بتسمح لنا بس نحفظه ونجهّزه ونعرضه للمدربين المسموح لهم، لحد ما تمسحه أو ولي الأمر يسحب الموافقة. مش هنستخدمه في إعلان.',
          'The video stays yours. You only let us store it, prepare it and show it to the coaches allowed to see it, until you delete it or the guardian withdraws consent. We will not use it in advertising.',
        ),
        t(
          'حد مننا بيراجع كل كارت وفيديو قبل ما يظهر لأي مدرب، وممكن نرفضه أو نوقفه.',
          'One of us reviews every card and video before any coach sees it, and we may refuse or stop it.',
        ),
      ]}
    />,
  ],
  [
    'coaches',
    t('المدربين والأندية', 'Coaches and clubs'),
    <List
      of={[
        t(
          'اللي بتشوفه هنا لاختيار لاعب لناديك وبس. ممنوع تصوّره أو تنزّله أو تبعته لأي حد بره المسؤولين عن الاختيار في النادي.',
          "What you see here is only for choosing players for your club. Don't record, download or send it to anyone outside those who choose players at the club.",
        ),
        t(
          'ممنوع تطلب من اللاعب أو أهله فلوس أو هدايا مقابل تمرينة أو مكان في الفريق. لو التمرينة ليها تكلفة، اكتبها في الدعوة.',
          'Never ask a player or family for money or gifts in return for a tryout or a place in the team. If a tryout costs something, write it in the invitation.',
        ),
        t('ممنوع تتواصل مع لاعب من ورا ولي أمره.', "Never contact a player behind their guardian's back."),
        t(
          'أي تمرينة لازم يأكدها النادي هنا، وفي الميعاد والمكان المكتوبين. أي تغيير محتاج موافقة جديدة.',
          'The club must confirm every tryout here, at the time and place written. Any change needs a new yes.',
        ),
        t(
          'النادي مسؤول عن سلامة اللاعب من ساعة ما يستلمه لحد ما يسلّمه.',
          "The club is responsible for the player's safety from the moment it receives them until it hands them back.",
        ),
      ]}
    />,
  ],
  [
    'guardians',
    t('ولي الأمر', 'The guardian'),
    <List
      of={[
        t(
          'القرار ليك: توافق أو ترفض أو تسحب موافقتك في أي وقت، ومن غير ما تقول السبب.',
          'The decision is yours: agree, decline or withdraw at any time, without giving a reason.',
        ),
        t(
          'قبل أي تمرينة، كلّم النادي على رقمه الرسمي اللي في الدعوة واتأكد.',
          'Before any tryout, call the club on its official number in the invitation and check.',
        ),
        t(
          'لو حد طلب فلوس أو غيّر المكان بره الموقع، ما تروحش وبلّغنا.',
          "If anyone asks for money or changes the place outside the site, don't go, and report it.",
        ),
      ]}
    />,
  ],
  [
    'reports',
    t('البلاغات ووقف الحسابات', 'Reports and stopping accounts'),
    <>
      <p>
        {t(
          'أي حد داخل بحسابه يقدر يبلّغ. ولي الأمر يقدر كمان يحظر مدرب أو نادي. وممكن نخفي كارت أو نوقف حساب على طول لو فيه خطر على طفل أو مخالفة للشروط.',
          'Anyone signed in can send a report. A guardian can also block a coach or a club. We may hide a card or stop an account at once if a child is at risk or these terms are broken.',
        )}
      </p>
      <p>
        {t(
          'البلاغ هنا مش بديل عن النجدة. لو فيه خطر دلوقتي، كلّم الشرطة على ١٢٢ أو خط نجدة الطفل ١٦٠٠٠.',
          "A report here doesn't replace emergency help. If there is danger now, call the police on 122 or the child helpline on 16000.",
        )}
      </p>
    </>,
  ],
  [
    'end',
    t('لو عايز تمشي', 'Leaving'),
    <p>
      {t('تقدر تمسح حسابك في أي وقت من ', 'You can delete your account at any time from ')}
      <Link to="/delete-account">{t('صفحة مسح الحساب', 'the deletion page')}</Link>.
    </p>,
  ],
  [
    'lawyer',
    t('اللي المحامي لسه هيكتبه', 'What the lawyer still has to write'),
    <List
      of={[
        <mark key="1">{t('لسه هيتحدد: حدود مسؤوليتنا ومسؤولية النادي', "To be settled: the limits of our responsibility and the club's")}</mark>,
        <mark key="2">{t('لسه هيتحدد: القانون والمحكمة المختصة لو حصل خلاف', 'To be settled: the law and the court for a dispute')}</mark>,
        <mark key="3">{t('لسه هيتحدد: بيحصل إيه لحساب اللاعب لما يتم ١٨ سنة', "To be settled: what happens to a player's account at 18")}</mark>,
      ]}
    />,
  ],
  [
    'contact',
    t('تكلّمنا إزاي', 'How to reach us'),
    <>
      <Contact />
      <p>
        {t('بياناتك بنتعامل معاها حسب ', 'We handle your data under the ')}
        <Link to="/privacy">{t('سياسة الخصوصية', 'privacy policy')}</Link>.
      </p>
    </>,
  ],
];

export const Terms = () => (
  <Legal
    title={t('شروط الاستخدام', 'Terms of use')}
    lead={t(
      `قواعد استخدام موقع وتطبيق ${siteName} للاعيبة وأولياء الأمور والمدربين والأندية.`,
      `The rules of the ${siteName} website and app, for players, guardians, coaches and clubs.`,
    )}
    contents={terms}
  />
);

/** Nobody but this tab, where an account was erased, says that one was. */
function wasErased() {
  try {
    return sessionStorage.getItem(erased) === '1';
  } catch {
    return false;
  }
}

const Stays = () => (
  <section className="stack tight" id="stays">
    <h2>{t('إيه اللي بيفضل', 'What stays')}</h2>
    <List
      of={[
        t(
          'البلاغ اللي بعته: كلامك بيفضل لحد ما المراجع يقفل البلاغ، وبعدها بيتمسح. نوع البلاغ ونتيجته بيفضلوا من غير اسمك، إلا لو كان عن دعوة إنت المدرب أو الإداري فيها.',
          'A report you sent: your words stay until a reviewer closes it, and are then erased. Its kind and outcome stay without your name, unless it was about an invitation in which you were the coach or officer.',
        ),
        t(
          'لو حد بلّغ عنك، أو عن دعوة إنت المدرب أو الإداري فيها: اسمك وتفاصيل الدعوة بيفضلوا في البلاغ، عشان حماية الأطفال.',
          "If someone reported you, or an invitation in which you were the coach or officer: your name and the invitation's details stay in that report, to protect children.",
        ),
        t(
          'كلام حد تاني عنك في بلاغ بعته: لحد ما صاحبه يمسح حسابه. وملاحظة المراجع على البلاغ بتفضل.',
          "What someone else wrote about you in a report they sent: until they delete their own account. The reviewer's note on the report stays.",
        ),
        t(
          'لو اللاعب هو اللي مسح حسابه، حساب ولي أمره بيفضل لحد ما ولي الأمر يمسحه بنفسه.',
          "If the player deletes their account, the guardian's own account stays until the guardian deletes it.",
        ),
        t('الإشعارات اللي وصلتك، برقم داخلي بدل اسمك.', 'The notices you received, under an internal number in place of your name.'),
        t(
          'الاحتياجات والملاحظات والدعوات اللي كتبها المدرب، وصفة المدرب أو الإداري في النادي ومدتها، من غير اسم صاحب الحساب ورقمه. ولو فيه اسم مكتوب جوه الكلام نفسه، بيفضل.',
          "The needs, notes and invitations a coach wrote, and a coach's or officer's club role and its dates, without the account's name and number. A name written inside the text itself stays.",
        ),
        t(
          'سجل بالتغييرات وتاريخها، من غير المحتوى. فيه رقم داخلي بدل اسمك وموبايلك.',
          'A history of changes and their dates, without the content. It has an internal number in place of your name and mobile number.',
        ),
        t(
          `سجل بمين قدر يفتح كل فيديو، بأرقام داخلية: ${days(keeps.links)}.`,
          `A record of who could open which video, by internal numbers: ${days(keeps.links)}.`,
        ),
        t(
          `كود سري معمول من رقم الموبايل، في حالات زي رفض ولي الأمر أو حساب كنا وقفناه: لحد ${days(keeps.declined)}.`,
          `A secret code made from the mobile number, in cases such as a guardian's no or an account we had stopped: up to ${days(keeps.declined)}.`,
        ),
        <>
          {t('النسخ الاحتياطية: ', 'Backups: ')}
          <Known of="backups" />
        </>,
        <>
          {t('مدة البلاغات وسجل التغييرات وكلام المدربين: ', 'How long reports, the history and what coaches wrote stay: ')}
          <Known of="records" />
        </>,
      ]}
    />
  </section>
);

/** The stores ask for an address where anyone can delete an account without the app. */
export function DeleteAccount() {
  const { me } = useSession(),
    done = useSearchParams()[0].has('done') && !me && wasErased();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), [done]);
  if (done)
    return (
      <Open title={`${t('حسابك اتمسح', 'Your account is deleted')} • ${siteName}`} look="narrow" start={<Brand />}>
        <div className="in">
          <div className="legal stack">
            <h1 ref={title} tabIndex={-1}>
              {t('حسابك اتمسح', 'Your account is deleted')}
            </h1>
            <p>
              {t(
                'خرّجناك من كل الأجهزة. ملفات الفيديو بتتمسح في الخلفية، وده بياخد دقايق في العادي.',
                'You are signed out everywhere. Video files are erased in the background, which usually takes minutes.',
              )}
            </p>
            <Stays />
          </div>
        </div>
      </Open>
    );
  return (
    <Legal
      title={t('مسح الحساب', 'Delete an account')}
      lead={
        <>
          {t(
            `من هنا تمسح حسابك في ${siteName}، من غير ما تحتاج التطبيق. المسح مفيش رجوع فيه، وفيه `,
            `Delete your ${siteName} account here, without the app. It can't be undone, and `,
          )}
          <Link to="#stays" replace>
            {t('حاجات قليلة بتفضل', 'a few things stay')}
          </Link>
          .
        </>
      }
    >
      {me ? (
        <Box title={t('امسح حسابك', 'Delete your account')}>
          <p>
            {t('إنت داخل باسم ', 'You are signed in as ')}
            <b>{me.name}</b>
            {t('. هنسألك مرة أخيرة قبل المسح.', ". We'll ask once more before deleting.")}
          </p>
          <Erase look="bad" to="/delete-account?done=1" />
          <Act look="text" does={() => leave(() => api.logout(false), false, '/login?next=/delete-account')}>
            {t('مش إنت؟ اخرج وادخل برقمك', 'Not you? Sign out and use your own number')}
          </Act>
        </Box>
      ) : (
        <Box title={t('امسح حسابك', 'Delete your account')}>
          <p>
            {t(
              'ادخل برقم موبايلك الأول، عشان نتأكد إن الحساب بتاعك. وبعدها هترجع هنا وتدوس «امسح حسابي».',
              'Sign in with your mobile number first, so we know that the account is yours. Then you come back here and press "Delete my account".',
            )}
          </p>
          {/* Replaces this page, or "back" would lead to the same one after signing in. */}
          <Link to="/login?next=/delete-account" replace className="btn main">
            {t('ادخل عشان تمسح', 'Sign in to delete')}
            <Icon name="go" />
          </Link>
        </Box>
      )}
      <section className="stack tight">
        <h2>{t('من التطبيق', 'From the app')}</h2>
        <p>
          {t(
            'افتح «حسابي»، وانزل لآخر الصفحة، ودوس «امسح حسابي». لو طلبك لسه مستني الموافقة، دوس «الغي الطلب».',
            'Open "Account", go to the end of the page and press "Delete my account". If your request is still waiting for approval, press "Cancel the request".',
          )}
        </p>
      </section>
      <section className="stack tight">
        <h2>{t('إيه اللي بيتمسح', 'What is deleted')}</h2>
        <List
          of={[
            t(
              'حساب اللاعب: اسمه ورقمه وكارته وفيديوهاته وموافقاته ودعواته. ولو ولي أمره كان وافق، بيوصله إن الحساب اتمسح.',
              "A player's account: name, number, card, videos, consents and invitations. If the guardian had approved it, they are told.",
            ),
            t(
              'حساب ولي الأمر: اسمه ورقمه، ومعاه كروت وحسابات كل اللاعيبة اللي تحته وفيديوهاتهم.',
              "A guardian's account: name and number, with the cards, accounts and videos of every player under it.",
            ),
            t(
              'حساب المدرب أو إداري النادي: اسمه ورقمه، وصفته في النادي بتقف، ودعوات المدرب اللي لسه ما خلصتش بتتلغي.',
              "A coach's or club officer's account: name and number. Their club role ends, and a coach's open invitations are cancelled.",
            ),
          ]}
        />
        <p>{t('المسح بيحصل على طول، وملفات الفيديو بتاخد دقايق في العادي.', 'Deletion happens at once. Video files usually take some minutes.')}</p>
      </section>
      <Stays />
      <section className="stack tight">
        <h2>{t('عايز تمسح حاجة واحدة بس؟', 'Want to delete only one thing?')}</h2>
        <List
          of={[
            t('فيديو واحد: من كارت اللاعب.', "One video: on the player's page."),
            t(
              'كارت لاعب واحد: ولي الأمر يمسحه من صفحة اللاعب، وحسابه هو بيفضل. لو اللاعب مسجّل بنفسه، حساب اللاعب بيتمسح مع الكارت.',
              "One player's card: the guardian deletes it on the player's page and keeps their own account. If the player signed up themselves, their account goes with the card.",
            ),
            t(
              'ظهور الكارت للمدربين: ولي الأمر يسحب الموافقة، فالكارت يختفي من عندهم والفيديوهات تتمسح، بس الكارت نفسه بيفضل محفوظ.',
              'Showing the card to coaches: the guardian withdraws consent, so the card is hidden and the videos are erased, but the card itself stays stored.',
            ),
          ]}
        />
      </section>
      <section className="stack tight">
        <h2>{t('مش عارف تدخل؟', "Can't sign in?")}</h2>
        <p>
          {t(
            'لو رقمك اتغيّر أو حسابك موقوف، كلّمنا وإحنا نمسحه بعد ما نتأكد إنه بتاعك:',
            'If your number changed or your account is stopped, contact us and we delete it once we know that it is yours:',
          )}
        </p>
        <Contact />
      </section>
    </Legal>
  );
}
