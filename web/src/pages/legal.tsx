import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { digits, wireDay } from '../format';
import { t } from '../lang';
import { siteName } from '../name';
import { gaps, keeps, operator, termsVersion } from '../operator';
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

function Legal({ title, lead, contents, version, children }: { title: string; lead: ReactNode; contents?: Part[]; version?: number; children?: ReactNode }) {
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
          {version && <p className="quiet version">{t(`النسخة ${digits(version)}`, `Version ${version}`)}</p>}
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
          'اللاعب: رقم موبايله، واسمه الأول، وتاريخ ميلاده. ولو تحت ١٨، رقم ولي أمره كمان. قبل ما يكتب الكود اللي وصله بنحفظ رقمه بس، حوالي يوم، وبصمة مشفّرة منه ٧ أيام.',
          "The player: their mobile number, first name and date of birth, and if they are under 18 also their guardian's number. Before they enter the code we sent, we keep only their number, for about a day, and a scrambled fingerprint of it, for 7 days.",
        ),
        t(
          'ولي الأمر: اسمه، ورقم موبايله، وصلته باللاعب. ولو المراجع كلّمه، بنسجّل ده.',
          'The guardian: their name, mobile number and relation to the player. Also that a reviewer called them, if one did.',
        ),
        t(
          'الموافقات، من ولي الأمر أو من اللاعب اللي عنده ١٨ سنة أو أكتر: على أنهي نص، وبأنهي لغة، وإمتى، ولحد إمتى. وكمان أنهي نسخة من الشروط اتقبلت، وبأنهي لغة، وإمتى. ولو حد طلب نوقّف التسويق، بنسجّل ده.',
          'Consents, from the guardian or from a player of 18 or over: to which text, in which language, when, and until when. Also which version of the terms was accepted, in which language and when. If someone asks us to stop marketing, we record that.',
        ),
        t(
          'كارت اللاعب: الاسم الأول، وتاريخ الميلاد، وولد ولا بنت، والمركز، والطول، والوزن، والإيد الأساسية، ولعب فين، والأندية اللي لعب فيها بسنينها وفرقها وإنجازاتها، والقيد، والمحافظة، ويقدر يسافر لحد فين، والأيام المناسبة، ونقط القوة واللي بيشتغل عليه، والإحصائيات. الأندية والوزن اختياريين، وكمان حسابات السوشيال ميديا لو كتبتها.',
          "The player's card: first name, date of birth, boy or girl, position, height, weight, main hand, where they played, the clubs they played for with years, teams and achievements, registration, governorate, how far they can travel, suitable days, strengths and what they work on, and statistics. The clubs and the weight are optional, and so are social media accounts if you enter them.",
        ),
        t(
          'الصورة، وهي اختيارية: صورة واحدة للاعب، بعد ما الحساب يفتح. بنعمل منها نسختين أصغر من غير مكان التصوير ووقته، ومش بنحفظ الملف الأصلي.',
          "The photo, which is optional: one of the player, once the account is open. We make two smaller copies without the place and time it was taken, and don't store the original file.",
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
          'لحماية الحسابات: عنوان الإنترنت (IP) اللي اتطلب منه الكود، وسجل بمين غيّر إيه وإمتى من غير المحتوى نفسه، ومين فتح أنهي كارت، ومين اتفتح له أنهي صورة أو فيديو.',
          'To protect accounts: the internet (IP) address a code was asked from, a history of who changed what and when without the content itself, who opened which card, and who was given access to which photo or video.',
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
          'مش بنطلب اسم العيلة ولا عنوان البيت ولا اسم المدرسة ولا صورة البطاقة الشخصية للاعب. من فضلك ما تكتبهمش في أي خانة.',
          "We don't ask for the player's family name, home address, school or identity card. Please don't write them in any field.",
        ),
        t('مش بنبيع البيانات، ومش بنعرض إعلانات حد، ومفيش برامج بتتبّعك.', "We don't sell data, show other people's ads or use trackers."),
        t('الكارت مش بيظهر لزوار مالهمش حساب، ولا في محركات البحث.', "Visitors without an account don't see the card, and it is not in search engines."),
        t('مش بندّي اللاعب درجات ولا تقييم.', "We don't give players scores or ratings."),
        t(
          'لحد النهارده مش بنستخدم صورة أو فيديو أو كارت لاعب في التسويق. الشروط فيها بند عن ده، ومش هنبدأ من غير موافقة على نص بيقول التسويق بوضوح.',
          "So far we use no player's photo, video or card in marketing. The terms have a point about it, and we won't start without a yes to a text that clearly names marketing.",
        ),
      ]}
    />,
  ],
  [
    'why',
    t('بنستخدمها في إيه، وعلى أساس إيه', 'What we use it for, and on what basis'),
    <>
      <p>
        {t(
          'عشان المدربين يلاقوا لاعيبة ويبعتوا لهم دعوات تمرين، واللاعيبة يشوفوا بعض، واللاعب أو ولي أمره يقرر. وعشان نراجع الكروت والصور والفيديوهات، ونتابع الدعوات، ونتصل لو احتجنا نتأكد، ونحقق في البلاغات، ونمنع سوء الاستخدام. ولما نبدأ التسويق للموقع، هنستخدم فيه الصور والفيديوهات وبيانات الكارت زي ما مكتوب في الشروط.',
          'So that coaches can find players and invite them to tryouts, players can see each other, and the player or guardian can decide. Also to review cards, photos and videos, to follow the invitations, to call if we need to check something, to look into reports and to prevent misuse. Once we start marketing the site, we use photos, videos and card details for it, as the terms say.',
        )}
      </p>
      <p>
        {t(
          'الأساس هو الموافقة: من ولي الأمر للي تحت ١٨ سنة، ومن اللاعب نفسه من ١٨ سنة. فيه موافقة على فتح حساب اللاعب، وموافقة تانية منفصلة على ظهور الكارت والصورة والفيديوهات لكل اللي عندهم حساب مفتوح، والنص الجديد منها فيه التسويق كمان، وموافقة اختيارية إن المدرب يسأل عنه في ناديه السابق. كل موافقة ليها مدة مكتوبة قدامك وانت بتوافق. قبل رد ولي الأمر بنحفظ بيانات الطلب بس، عشان نقدر نسأله.',
          "The basis is consent: the guardian's for a player under 18, and the player's own from 18. There is one to open the player's account, a separate one to show the card, photo and videos to everyone with an open account, whose new text also covers marketing, and an optional one for a coach to ask about the player at their previous club. Each lasts for the time shown when you agree. Before the guardian answers, we keep only the details of the request, so that we can ask them.",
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
          'اللاعب وولي أمره بيشوفوا كل حاجة في الكارت والصورة والفيديوهات. ومن ١٨ سنة، اللاعب بس.',
          'The player and guardian see everything in the card, photo and videos. From 18, only the player does.',
        ),
        t(
          'كل اللي عنده حساب مفتوح، يعني المدربين واللاعيبة التانيين وأولياء الأمور وإداريين الأندية: الاسم الأول، والسن، وولد ولا بنت، والمركز، والطول، والوزن، والإيد الأساسية، والقيد، والمحافظة، ونقط القوة، ولعب فين، والأندية، والصورة، والفيديوهات. وده بس بعد مراجعتنا، وبعد الموافقة على ظهور الكارت.',
          'Everyone with an open account, which means coaches, other players, guardians and club officers: the first name, age, boy or girl, position, height, weight, main hand, registration, governorate, strengths, where they played, clubs, photo and videos. Only after our review, and after consent to show the card.',
        ),
        t(
          'حسابات السوشيال ميديا، لو كتبتها، بتظهر للي يقدروا يشوفوا الكارت، وبس بعد الموافقة على نص بيقول ده. بيقدروا يوصلوا للاعب منها بره الموقع. إحنا مش بنستخدمها، ولا في التسويق.',
          'Social media accounts, if you enter them, are shown to those who may see the card, and only after a yes to a text that says so. They can reach the player there, outside the site. We don’t use them, not in marketing either.',
        ),
        t(
          'خد بالك: لو كتبت النادي الحالي، كل دول هيعرفوا اللاعب بيتمرن فين. تقدر تسيبه فاضي.',
          'Please note: if you enter the current club, all of them learn where the player trains. You can leave it out.',
        ),
        t(
          'أي حد عنده ١٨ سنة أو أكتر ومش مدرب ولا إداري نادي راجعنا صفته، مش بيشوف كروت غيره قبل ما مراجع يوافق.',
          "Anyone of 18 or over who isn't a coach or club officer whose role we checked sees no other family's cards until a reviewer agrees.",
        ),
        t(
          'ولا واحد فيهم بيشوف من الكارت رقم تليفون ولا تاريخ الميلاد ولا اسم ولي الأمر.',
          "On the card none of them sees a phone number, the date of birth or the guardian's name.",
        ),
        t(
          'مدرب راجعنا هويته وصفته في النادي، واحتياجه مناسب للاعب: كمان الأيام المناسبة، ويقدر يسافر لحد فين، واللي بيشتغل عليه، والإحصائيات.',
          'A coach whose identity and club role we checked, and whose need fits the player: also the suitable days, how far they can travel, what they work on and the statistics.',
        ),
        t(
          'لو الموافقة قديمة، على نص بيقول المدربين بس: الكارت بيفضل للمدربين اللي احتياجهم مناسب، من غير الصورة والأندية، لحد ما توافق على النص الجديد.',
          'If the consent is an older one, to a text that says coaches only: the card stays with coaches whose need fits, without the photo and clubs, until you agree to the new text.',
        ),
        t(
          'إداري النادي، لو فيه دعوة لناديه: تفاصيل الدعوة، واسم اللاعب الأول وولد ولا بنت وسنه ومركزه وطوله وقيده ومحافظته. ورقم ولي الأمر، أو رقم اللاعب من ١٨ سنة، بس لو صاحب الرقم وافق يشاركه، وبيختفي بعد ميعاد التمرينة بيوم. لو النادي مالوش إداري هنا يقدر يشوف الرقم، المدرب اللي بعت الدعوة هو اللي بيشوفه.',
          "A club officer, if their club has an invitation: its details, and the player's first name, boy or girl, age, position, height, registration and governorate. The number of the guardian, or of a player of 18 or over, only if its owner agrees to share it, and it goes a day after the tryout. If the club has no officer here who can see the number, the coach who sent the invitation sees it instead.",
        ),
        t(
          'المراجع عندنا: كل اللي فوق، وأرقام الموبايلات، وتاريخ الميلاد، والبلاغات، وبيوصله إشعار بكل دعوة وتفاصيلها. ولازم يدخل بخطوة تأمين تانية غير الكود.',
          'Our reviewers: all of the above, mobile numbers, dates of birth and reports, and a notice of every invitation with its details. They need a second security step besides the code.',
        ),
        t(
          'اللاعب وولي أمره، لو فيه دعوة: اسم المدرب والنادي والميعاد والمكان. ومش بيشوفوا رقم المدرب، ورقم النادي الرسمي بيظهر لولي الأمر، أو للاعب من ١٨ سنة.',
          "The player and guardian, if there is an invitation: the coach's name, the club, the time and the place. Not the coach's number. The club's official number is shown to the guardian, or to a player of 18 or over.",
        ),
        t(
          'لو كتبت سبب رفض الدعوة أو إلغائها، المدرب وإداري النادي والمراجع بيشوفوه.',
          'If you write a reason for declining or cancelling an invitation, the coach, the club officer and our reviewers see it.',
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
            {t('الموقع والصور والفيديوهات محفوظين عند: ', 'The site, photos and videos are stored with: ')}
            <Known of="hosting" />
          </>,
          <>
            {t('الأكواد والرسايل بتتبعت عن طريق: ', 'Codes and messages are sent through: ')}
            <Known of="messages" />
            {t(
              '. بيوصلها رقم الموبايل ونص الرسالة، وفيه أحيانًا اسم اللاعب الأول. رسالة الدعوة فيها لينك بس، من غير اسم ولا ميعاد ولا مكان.',
              ". They get the mobile number and the message, which sometimes has the player's first name. A message about an invitation has only a link, and no name, time or place.",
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
          'الحساب والكارت والصورة والفيديوهات: لحد ما تمسحهم. والصورة أو الفيديو اللي المراجع يرفضه أو رفعه ما كملش بيتمسح، والصورة القديمة بتتمسح لما الجديدة تتقبل.',
          'The account, card, photo and videos: until you delete them. A photo or video that the reviewer refuses, or whose upload never finished, is erased, and so is an old photo once a new one is approved.',
        ),
        t(
          'لو اتسحبت الموافقة على حساب اللاعب، كله بيتمسح. ولو اتسحبت الموافقة على ظهور الكارت بس، الصورة والفيديوهات بيتمسحوا، ودعوات التمرين المفتوحة بتتلغي، والكارت بيختفي من عند الناس، بس الكارت نفسه، ومعاه الوزن والأندية، بيفضل محفوظ لحد ما تمسحه.',
          "If consent to the player's account is withdrawn, all of it is erased. If only the consent to show the card is withdrawn, the photo and videos are erased, open invitations are cancelled and nobody else sees the card, but the card itself, with the weight and clubs, stays stored until you delete it.",
        ),
        t(
          `طلب اللاعب اللي ولي أمره ما ردش عليه: ${days(keeps.guardianWait)} وبيتمسح. ولو رفض، بيتمسح على طول. ولو الطلب مستني مراجع يبص عليه: ${days(keeps.held)} بالكتير.`,
          `A player's request without an answer from the guardian: erased after ${days(keeps.guardianWait)}. If they decline, at once. If the request waits for a reviewer to look at it: at most ${days(keeps.held)}.`,
        ),
        t(
          `حساب اللاعب اللي مدة الموافقة عليه خلصت: بيتقفل، ولو ما اتجددتش بيتمسح بعد ${days(keeps.ended)}. لو اللاعب الكبير ولي أمر لاعب تحت ١٨، حسابه بيفضل طول ما حساب اللاعب ده موجود.`,
          `A player's account whose consent ran out: it closes, and is erased after ${days(keeps.ended)} unless renewed. The account of an adult player who is the guardian of a player under 18 stays as long as that player's account does.`,
        ),
        t(
          `لما اللاعب يتم ١٨ سنة، موافقة ولي أمره بتنتهي، ودعوات التمرين المفتوحة بتتلغي، والكارت بيختفي لحد ما اللاعب يوافق بنفسه. لو ما وافقش على الحساب في ${days(keeps.ended)}، كله بيتمسح.`,
          `When a player turns 18, the guardian's consent ends, open invitations are cancelled and the card is hidden until the player agrees for themselves. Without their yes to the account in ${days(keeps.ended)}, all of it is erased.`,
        ),
        t(
          `الكارت اللي ولي الأمر عمله من غير حساب للاعب بيختفي لما اللاعب يتم ١٨، وبيتمسح بعدها بـ ${days(keeps.ended)}.`,
          `A card that a guardian made, without an account for the player, is hidden when the player turns 18 and erased ${days(keeps.ended)} later.`,
        ),
        t(
          `اللي سجّل إن سنه ١٨ وطلع أصغر، أو اللي وافق عليه مش ولي أمره: المراجع بيرجّع الحساب لانتظار ولي الأمر. الكارت بيختفي، والموافقات والدعوات بتتلغي، والصورة والفيديوهات بيفضلوا محفوظين من غير ما حد غير المراجع يشوفهم. ولو ولي أمره ما وافقش في ${days(keeps.held)}، كله بيتمسح.`,
          `Somebody who signed up as 18 but is younger, or who was approved by someone who isn’t their guardian: a reviewer sends the account back to wait for the guardian. The card is hidden, the consents and invitations end, and the photo and videos stay stored, seen only by our reviewers. Without the guardian’s yes in ${days(keeps.held)}, all of it is erased.`,
        ),
        t(
          'لو مدة الموافقة على ظهور الكارت خلصت، الكارت بيختفي من عند الناس ودعوات التمرين المفتوحة بتتلغي، بس هو والصورة والفيديوهات بيفضلوا محفوظين لحد ما تمسحهم.',
          'When the consent to show the card runs out, nobody else sees it and open invitations are cancelled, but the card, photo and videos stay stored until you delete them.',
        ),
        t(
          `بصمة مشفّرة بنعملها من رقم الموبايل، عشان ما نزعجش حد رفض، ونعرف لو رقم كتب سن تحت ١٨ وبعدها كتب ١٨ أو أكتر، حتى لو ما كمّلش التسجيل، ونمنع سوء الاستخدام زي إن حساب وقفناه يتفتح من تاني: لحد ${days(keeps.declined)}. الرقم نفسه مش مكتوب فيها. ولو الحساب اللي اتمسح كنا قافلين عنه الكروت أو أسرة حظرته أو حظرت ناديه، أي حساب جديد على نفس الرقم في المدة دي مش بيشوف كروت غيره قبل ما مراجع يوافق.`,
          `A scrambled fingerprint made from the mobile number, so that we don't bother someone who said no, to notice a number that gave an age under 18 and then 18 or over, even if they never finished signing up, and to prevent misuse, such as a stopped account being opened again: up to ${days(keeps.declined)}. The number itself is not in it. If we had shut the erased account out of the cards, or a family had blocked it or its club, a new account on the same number in that time sees no other family's cards until a reviewer agrees.`,
        ),
        t(
          `مين فتح أنهي كارت، ومين اتفتح له أنهي صورة أو فيديو: ${days(keeps.links)}.`,
          `Who opened which card, and who was given access to which photo or video: ${days(keeps.links)}.`,
        ),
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
            'يعرف إيه المحفوظ عنه، ومين فتح صفحة كارته أو اتفتح له صورته وفيديوهاته في آخر سنة، وياخد نسخة.',
            'know what is kept about them, and who opened their card page or was given their photo and videos in the last year, and get a copy;',
          ),
          t('يصلّح أي معلومة غلط.', 'correct anything wrong;'),
          t(
            'يسحب الموافقة في أي وقت، من صفحة كارت اللاعب أو صفحة حسابه. تحت ١٨ سنة، ولي الأمر هو اللي بيعمل ده.',
            "withdraw consent at any time, on the page of the player's card or account. Under 18, the guardian does this;",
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
          'مفيش حساب لاعب تحت ١٨ سنة بيفتح ولا كارت بيظهر لأي حد من غير موافقة ولي الأمر.',
          "No account of a player under 18 opens, and no card is shown to anyone, without the guardian's consent.",
        ),
        t(
          'من ١٨ سنة اللاعب بيوافق ويقرر لنفسه، وولي أمره مش بيشوف حاجة من حسابه.',
          'From 18 the player agrees and decides for themselves, and the guardian sees nothing of their account.',
        ),
        t(
          'لو اللي شاف كارت حس إن صاحبه أصغر من ١٨، يقدر يبلّغ والمراجع يبص عليه.',
          'Anyone who sees a card and thinks its owner is under 18 can report it, and a reviewer looks at it.',
        ),
        t(
          'تحت ١٨، موافقات التمرينات ومشاركة الرقم والحظر في إيد ولي الأمر بس.',
          'Under 18, agreeing to tryouts, sharing the number and blocking are for the guardian only.',
        ),
        t(
          'مفيش شات جوه الموقع بين المدربين واللاعيبة. بس حسابات السوشيال ميديا، لو اتكتبت، بتخلّي الناس تكلّم اللاعب مباشرة بره الموقع.',
          'There is no chat on the site between coaches and players. But social media accounts, if entered, let people write to the player directly, outside the site.',
        ),
      ]}
    />,
  ],
  [
    'safe',
    t('بنحميها إزاي', 'How we protect it'),
    <>
      <p>
        {t(
          'الدخول بكود على الموبايل، وكل صورة أو فيديو بيفتح بلينك مؤقت مدته ٥ دقايق. وبنسجّل مين فتح صفحة كارت غيره، ومين اتفتح له صورة أو فيديو. الكارت اللي بيظهر في نتايج البحث أو في قايمة المدرب من غير صورة مش بيتسجل. وكل حساب ليه حد لعدد الكروت اللي يفتحها في اليوم. وصلاحية المدرب بتقف فورًا لو صفته في النادي انتهت.',
          "Sign-in is by a code to the phone. Each photo or video opens through a temporary link that lasts 5 minutes. We record who opened another family's card page, and who was given a photo or video. A card that only appears in search results or a coach's list, without a photo, is not recorded. An account can open only so many cards in a day. A coach's access stops at once when their club role ends.",
        )}
      </p>
      <p>
        {t(
          'بس مفيش حماية كاملة: اللي مسموح له يشوف الكارت يقدر يصوّر شاشته. ده ممنوع في الشروط، ولو عرفت إنه حصل، بلّغنا.',
          'No protection is complete: someone allowed to see a card can record their screen. The terms forbid it. If you learn that it happened, report it.',
        )}
      </p>
    </>,
  ],
  [
    'device',
    t('اللي بيتحفظ على جهازك', 'What stays on your device'),
    <p>
      {t(
        `علامة إنك داخل على حسابك، واختيار اللغة والشكل، والكلام اللي لسه ما بعتوش، والفيديو لحد ما يترفع. وعلامتين بيفضلوا بعد الخروج: إن لاعب دخل من الجهاز ده، عشان المراجع يعرف لو الموافقة جت من نفس الجهاز، وإن حد كتب هنا سن تحت ١٨، لمدة ${days(keeps.declined)}. مفيش ملفات تتبّع.`,
        `A mark that you are signed in, your choice of language and look, words you haven't sent yet, and a video until it is uploaded. Two marks stay after signing out: that a player signed in on this device, so that the reviewer knows if an approval came from the same one, and that somebody here gave an age under 18, for ${days(keeps.declined)}. There are no tracking files.`,
      )}
    </p>,
  ],
  [
    'changes',
    t('لو السياسة اتغيّرت', 'If this policy changes'),
    <p>
      {t(
        'هنكتب هنا تاريخ النسخة الجديدة. ولو التغيير بيمس حاجة وافقت عليها، هنطلب موافقتك من جديد.',
        'We put the new date here. If the change touches what you agreed to, we ask for your consent again.',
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
          'بنعرّف مدربين الأندية ولاعيبة السلة ببعض، وبنوصّل دعوة التمرينة. إحنا مش نادي ولا وكيل لاعيبة، ومش بنختار مين يتقبل.',
          "We bring club coaches and basketball players together and carry the invitation to a tryout. We are not a club or a players' agent, and we don't choose who is accepted.",
        )}
      </p>
      <p>
        {t(
          'وجود كارت مش معناه إن مدرب هيشوفه أو إن فيه دعوة أو مكان في فريق. ومعلومات الكارت من كلام اللاعب وأهله، وإحنا ما اتأكدناش من الطول ولا الوزن ولا الأندية ولا الإحصائيات.',
          "Having a card doesn't mean a coach will see it, or that there will be an invitation or a place in a team. What the card says comes from the player and family, and we have not verified the height, weight, clubs or statistics.",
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
          'أي لاعب تحت ١٨ سنة يقدر يسجل بنفسه، وحسابه مش بيشتغل غير لما ولي أمره يوافق. ومن ١٨ سنة بيفتح حسابه لوحده.',
          'Any player under 18 can sign up, and the account works only once their guardian agrees. From 18 a player opens an account alone.',
        ),
        t(
          'اكتب تاريخ ميلادك الحقيقي. لو شكّينا إن صاحب الحساب أصغر من ١٨، الحساب ممكن يقف لحد ما ولي أمره يوافق.',
          'Give your real date of birth. If we think the owner of an account is under 18, it may stop until their guardian agrees.',
        ),
        t('لما تتم ١٨ سنة، لازم توافق بنفسك عشان حسابك وكارتك يكمّلوا.', 'When you turn 18, you have to agree for yourself for your account and card to go on.'),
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
    t('الكارت والصورة والفيديو', 'The card, photo and video'),
    <List
      of={[
        t(
          'اكتب معلومات صح، وارفع صورة وفيديو للاعب نفسه وبس. الفيديو يكون سلة، والصورة من غير حد تاني فيها.',
          'Write what is true, and upload only a photo and videos of the player themselves. The videos show basketball, and the photo shows nobody else.',
        ),
        t('لو فيه أطفال تانيين باينين في الفيديو، لازم أهلهم يكونوا موافقين.', 'If other children can be recognised in the video, their parents must agree.'),
        t(
          'ما تحطش في الكارت أو الصورة أو الفيديو رقم تليفون أو عنوان أو اسم مدرسة. وحسابات السوشيال ميديا تتكتب في خاناتها بس.',
          'Put no phone number, address or school name in the card, photo or video. Social media accounts go only in their own fields.',
        ),
        t(
          'البيانات اللي بتضيفها بتشاركها على مسؤوليتك الشخصية. ولو اللاعب تحت ١٨، المسؤولية دي على ولي أمره. فكّر قبل ما تكتب أي حاجة الناس هتشوفها.',
          'The details you add, you share on your own responsibility. If the player is under 18, that responsibility is their guardian’s. Think before you write anything that people will see.',
        ),
        t(
          'حسابات السوشيال ميديا اختيارية. لو كتبتها، اللي بيشوف الكارت يقدر يوصل للاعب منها بره الموقع، وإحنا مش بنشوف الكلام ده ولا بنراجعه. الموقع نفسه مش هيستخدم الحسابات دي.',
          'Social media accounts are optional. If you enter them, whoever sees the card can reach the player there, outside the site, and we neither see nor check what is said. The site itself does not use these accounts.',
        ),
        t('ممنوع أي محتوى جنسي أو عنيف أو مهين، أو حاجة مش من حقك تنشرها.', 'No sexual, violent or degrading content, and nothing you have no right to share.'),
        t(
          'الصور والفيديوهات بتفضل بتاعتك. بتسمح لنا نحفظها ونجهّزها ونعرضها في الموقع لكل اللي عندهم حساب مفتوح، لحد ما تمسحها أو الموافقة تتسحب.',
          'Your photos and videos stay yours. You let us store them, prepare them and show them on the site to everyone with an open account, until you delete them or consent is withdrawn.',
        ),
        t(
          'حد مننا بيراجع كل كارت وصورة وفيديو قبل ما يظهر لأي حد تاني، وممكن نرفضه أو نوقفه.',
          'One of us reviews every card, photo and video before anyone else sees it, and we may refuse or stop it.',
        ),
      ]}
    />,
  ],
  [
    'marketing',
    t('استخدامنا للصور والفيديوهات في التسويق', 'Our use of photos and videos in marketing'),
    <List
      of={[
        t(
          'لسه ما بدأناش نستخدم حاجة في التسويق. ولما نبدأ، هنستخدم بس اللي صاحبه، أو ولي أمره لو تحت ١٨، قبل الشروط دي ووافق على نص موافقة بيقول التسويق بوضوح.',
          "We haven't started using anything in marketing. When we do, we use only what comes from a player who accepted these terms, or whose guardian did if the player is under 18, and who agreed the same way to a consent text that clearly names marketing.",
        ),
        t(
          'الموقع خدمة مجانية، وفي المقابل بتسمح لنا نستخدم الصور والفيديوهات وبيانات الكارت اللي بترفعها في التسويق للموقع، زي صفحاتنا على السوشيال ميديا وإعلاناتنا، ومن غير مقابل مادي. مش هنبيعها ولا نديها لحد يسوّق بيها لنفسه.',
          "The site is a free service. In return you let us use the photos, videos and card details you upload to market the site, such as on our social media pages and in our advertisements, without payment. We don't sell them or give them to others for their own marketing.",
        ),
        t(
          'من ١٨ سنة، اللي بيرفع هو اللي بيدّي الإذن، وبيأكد إن ده من حقه. ولو فيه حد تاني باين، لازم يكون موافق هو كمان.',
          'From 18, whoever uploads gives the permission, and confirms that it is theirs to give. Anyone else who can be recognised must have agreed too.',
        ),
        t(
          'لو اللاعب تحت ١٨ سنة، الإذن بييجي من ولي أمره لما يقبل الشروط، حتى لو اللاعب هو اللي رفع. والإذن جزء من الشروط للكل، مش اختيار لوحده.',
          'If the player is under 18, the permission comes from their guardian, who accepts these terms, also when the player did the uploading. It is part of the terms for everyone, not a separate choice.',
        ),
        t(
          'مش هننشر في التسويق رقم تليفون ولا تاريخ الميلاد ولا حسابات السوشيال ميديا، ولا النادي الحالي للاعب تحت ١٨.',
          'In marketing we never publish a phone number, the date of birth, social media accounts, or the current club of a player under 18.',
        ),
        t(
          'لو الموافقة اتسحبت أو مدتها خلصت، أو اللاعب تم ١٨ سنة ولسه ما وافقش بنفسه، أو الحساب اتمسح، بنوقّف الاستخدام ونشيل اللي على صفحاتنا. اللي ناس تانية نسخته قبلها مش هنقدر نرجّعه. وتقدر كمان تطلب مننا نوقّف التسويق لوحده، والكارت يفضل زي ما هو.',
          "If consent is withdrawn or runs out, if the player turns 18 and hasn't agreed for themselves yet, or if the account is deleted, we stop using them and take them off our own pages. We can't take back what others copied before that. You can also ask us to stop marketing alone, and the card stays as it is.",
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
          'اللي بتشوفه هنا لاختيار لاعب لناديك وبس. ممنوع تبعته لأي حد بره المسؤولين عن الاختيار في النادي.',
          "What you see here is only for choosing players for your club. Don't send it to anyone outside those who choose players at the club.",
        ),
        t(
          'ممنوع تطلب من اللاعب أو أهله فلوس أو هدايا مقابل تمرينة أو مكان في الفريق. لو التمرينة ليها تكلفة، اكتبها في الدعوة.',
          'Never ask a player or family for money or gifts in return for a tryout or a place in the team. If a tryout costs something, write it in the invitation.',
        ),
        t(
          'ممنوع تتواصل مع لاعب تحت ١٨ من ورا ولي أمره، ولا حتى على السوشيال ميديا.',
          "Never contact a player under 18 behind their guardian's back, not on social media either.",
        ),
        t(
          'دعوة التمرينة بتوصل للاعب على طول، وتحت ١٨ ولي الأمر هو اللي بيرد. التمرينة في الميعاد والمكان المكتوبين، وأي تغيير محتاج موافقة جديدة. وإداري النادي والمراجع عندنا بيوصلهم إشعار ويقدروا يلغوها.',
          'An invitation to a tryout goes to the player at once, and under 18 the guardian answers. The tryout is at the time and place written, and any change needs a new yes. The club officer and our reviewers are told, and can call it off.',
        ),
        t(
          'لو اللاعب تحت ١٨، النادي مسؤول عن سلامته من ساعة ما يستلمه لحد ما يسلّمه.',
          'For a player under 18, the club is responsible for their safety from the moment it receives them until it hands them back.',
        ),
      ]}
    />,
  ],
  [
    'viewers',
    t('كل اللي بيشوف الكروت', 'Everyone who sees the cards'),
    <List
      of={[
        t(
          'ممنوع تصوّر كارت أو صورة أو فيديو لحد تاني، أو تنزّله، أو تنشره بره الموقع.',
          "Don't record, download or publish another person's card, photo or video outside the site.",
        ),
        t(
          'ممنوع تستخدم اللي شفته عشان تضايق لاعب، أو توصل له بطريقة مش مكتوبة في كارته. المدرب اللي عايز لاعب يبعت دعوة من هنا.',
          "Don't use what you saw to bother a player, or to reach them in a way that is not on their card. A coach who wants a player sends an invitation here.",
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
          'القرار ليك لحد ما اللاعب يتم ١٨ سنة: توافق أو ترفض أو تسحب موافقتك في أي وقت، ومن غير ما تقول السبب. من ١٨ سنة القرار للاعب نفسه.',
          'The decision is yours until the player turns 18: agree, decline or withdraw at any time, without giving a reason. From 18 it is the player’s own.',
        ),
        t(
          'إحنا مش بنراجع مكان التمرينة قبل ما الدعوة توصلك، ولا النادي بيأكدها عندنا. فقبل أي تمرينة، كلّم النادي على رقمه الرسمي اللي في الدعوة واتأكد.',
          "We don't check the place of a tryout before the invitation reaches you, and the club doesn't confirm it with us. So before any tryout, call the club on its official number in the invitation and check.",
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
          'أي حد داخل بحسابه يقدر يبلّغ. ولي الأمر، أو اللاعب من ١٨ سنة، يقدر كمان يحظر مدرب أو نادي. وممكن نخفي كارت أو نوقف حساب على طول لو فيه خطر على طفل أو مخالفة للشروط.',
          'Anyone signed in can send a report. A guardian, or a player of 18 or over, can also block a coach or a club. We may hide a card or stop an account at once if a child is at risk or these terms are broken.',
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
    version={termsVersion}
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
          'أنهي نسخة من الشروط اتقبلت، وبأنهي لغة وإمتى، برقم داخلي بدل اسمك.',
          'Which version of the terms was accepted, in which language and when, with an internal number in place of your name.',
        ),
        t(
          `سجل بمين فتح كل كارت، ومين قدر يشوف كل صورة وفيديو، بأرقام داخلية: ${days(keeps.links)}.`,
          `A record of who opened which card and who could see which photo and video, by internal numbers: ${days(keeps.links)}.`,
        ),
        t(
          `بصمة مشفّرة معمولة من رقم الموبايل، في حالات زي رفض ولي الأمر أو سن تحت ١٨ أو حساب كنا وقفناه أو قفلنا عنه الكروت أو أسرة حظرته أو حظرت ناديه: لحد ${days(keeps.declined)}.`,
          `A scrambled fingerprint made from the mobile number, in cases such as a guardian's no, an age under 18, or an account that we had stopped or shut out of the cards or that a family had blocked, itself or its club: up to ${days(keeps.declined)}.`,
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
                'خرّجناك من كل الأجهزة. ملفات الصور والفيديو بتتمسح في الخلفية، وده بياخد دقايق في العادي.',
                'You are signed out everywhere. Photo and video files are erased in the background, which usually takes minutes.',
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
              'حساب اللاعب: اسمه ورقمه وكارته وصورته وفيديوهاته وموافقاته ودعواته. ولو تحت ١٨ وولي أمره كان وافق، بيوصله إن الحساب اتمسح. ولو اللاعب نفسه ولي أمر لاعيبة تحت ١٨، حساباتهم وكروتهم وصورهم وفيديوهاتهم بتتمسح كمان.',
              "A player's account: name, number, card, photo, videos, consents and invitations. If they are under 18 and the guardian had approved it, the guardian is told. If the player is a guardian of players under 18, those accounts, cards, photos and videos are erased too.",
            ),
            t(
              'حساب ولي الأمر: اسمه ورقمه، وحسابات اللاعيبة تحت ١٨ اللي هو ولي أمرهم، والكروت اللي عملها، بصورهم وفيديوهاتهم. لو المراجع لسه بيراجع موافقته على حساب، الحساب ده مش بيتمسح، وبيرجع يستنى ولي أمر.',
              "A guardian's account: name and number, the accounts of players under 18 they answer for, and the cards they made, with their photos and videos. An account whose approval a reviewer is still checking isn't erased. It goes back to waiting for a guardian.",
            ),
            t(
              'حساب المدرب أو إداري النادي: اسمه ورقمه، وصفته في النادي بتقف، ودعوات المدرب اللي لسه ما خلصتش بتتلغي.',
              "A coach's or club officer's account: name and number. Their club role ends, and a coach's open invitations are cancelled.",
            ),
          ]}
        />
        <p>
          {t('المسح بيحصل على طول، وملفات الصور والفيديو بتاخد دقايق في العادي.', 'Deletion happens at once. Photo and video files usually take some minutes.')}
        </p>
      </section>
      <Stays />
      <section className="stack tight">
        <h2>{t('عايز تمسح حاجة واحدة بس؟', 'Want to delete only one thing?')}</h2>
        <List
          of={[
            t('الصورة أو فيديو واحد: من كارت اللاعب.', "The photo or one video: on the player's page."),
            t(
              'كارت لاعب واحد: ولي الأمر يمسحه من صفحة اللاعب، وحسابه هو بيفضل. لو اللاعب ليه حساب، حسابه بيتمسح مع الكارت.',
              "One player's card: the guardian deletes it on the player's page and keeps their own account. If the player has an account, it goes with the card.",
            ),
            t(
              'ظهور الكارت للناس: ولي الأمر، أو اللاعب من ١٨ سنة، يسحب الموافقة، فالكارت يختفي من عندهم، والدعوات المفتوحة تتلغي، والصورة والفيديوهات يتمسحوا، بس الكارت نفسه بيفضل محفوظ.',
              'Showing the card to others: the guardian, or a player of 18 or over, withdraws consent, so the card is hidden, open invitations are cancelled, and the photo and videos are erased, but the card itself stays stored.',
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
