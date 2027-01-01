import { Link, Navigate } from 'react-router';
import { t } from '../lang';
import example1 from '../art/example-1.webp';
import example2 from '../art/example-2.webp';
import example3 from '../art/example-3.webp';
import heroDark from '../art/hero-dark.webp';
import heroLight from '../art/hero-light.webp';
import { dark } from '../mode';
import { siteName } from '../name';
import { Icon, type IconName } from '../ui/icon';
import { Brand, LegalLinks, Open, sectionsOf, useSession } from '../ui/page';
import { Facts, Go, Tag, Way } from '../ui/parts';
import { RequestClosed } from './signup';

const steps: [IconName, string, string][] = [
  ['id', t('الكارت والفيديو', 'Card and video'), t('المركز والطول والسن، وفيديو لحد دقيقتين.', 'Position, height and age, and up to two minutes of video.')],
  [
    'msg',
    t('المدرب يلاقيك', 'A coach finds you'),
    t('بيدوّر بالمركز والسن والطول. لو عايزك، يدعيك لتمرينة.', 'They search by position, age and height. If they want you, they invite you to a tryout.'),
  ],
  [
    'cal',
    t('الدعوة توصلك', 'The invitation reaches you'),
    t('فيها اسم المدرب والنادي والمكان والميعاد، من غير انتظار.', 'It has the coach, the club, the place and the time, with no waiting.'),
  ],
  ['ok', t('إنت تقرر', 'You decide'), t('توافق أو ترفض. ولو اللاعب صغير، القرار لولي أمره.', 'Say yes or no. For a young player, the guardian decides.')],
];
const strip: [string, string][] = [
  [t('كل الأعمار', 'Every age'), t('بنين وبنات', 'Boys and girls')],
  [t('دقيقتين', '2 minutes'), t('فيديو في كارت كل لاعب', "of video on each player's card")],
  [t('الدعوة', 'Invitations'), t('من المدرب للاعب على طول', 'go straight from coach to player')],
  [t('الأهل', 'The family'), t('قرارهم لأي لاعب صغير', 'decides for a young player')],
];
const platform: [IconName, string, string][] = [
  ['shield', t('مدربين راجعناهم', 'Checked coaches'), t('بنراجع شغل المدرب في النادي قبل ما يدعي أي لاعب.', "We check a coach's role at the club before they can invite anyone.")],
  ['vid', t('اللحظة على طول', 'Straight to the moment'), t('دوس على «تسديد» أو «من غير كورة» والفيديو يروح لها.', 'Press "Shooting" or "Off the ball" and the video jumps there.')],
  ['list', t('احتياجك محفوظ', 'Your need is saved'), t('اكتب المركز والسن والطول مرة، وارجع للمناسبين في أي وقت.', 'Write the position, age and height once, and come back to who fits any time.')],
  ['cal', t('ادعي اللاعب على طول', 'Invite straight away'), t('اكتب المكان والميعاد، واللاعب أو ولي أمره يقرر.', 'Write the place and time, and the player or their guardian decides.')],
  ['eyeoff', t('رقمك مش ظاهر', 'Your number stays hidden'), t('ما يوصلش للنادي غير لو وافقت تشاركه.', 'The club gets it only if you agree to share it.')],
  ['flag', t('بلّغ أو احظر', 'Report or block'), t('أي مشكلة ليها زرار، وحد من فريقنا بيراجعها.', 'Every problem has a button, and someone on our team looks at it.')],
];
const safety: [IconName, string, string][] = [
  ['user', t('موافقة ولي الأمر الأول', 'The guardian agrees first'), t('حساب اللاعب الصغير ما بيفتحش من غيرها.', "A young player's account doesn't open without it.")],
  ['lock', t('الكارت مش مفتوح للزوار', 'Visitors see no cards'), t('بيشوفه اللي عنده حساب مفتوح في الموقع بس.', 'Only people with an open account on the site see them.')],
  ['undo', t('تقدر تسحب موافقتك', 'You can withdraw consent'), t('الكارت يختفي من الموقع، والفيديو يتمسح من عندنا.', 'The card leaves the site, and we delete the video.')],
];
/** Drawings, not people. Real cards never show here. */
const examples: [image: string, name: string, city: string, age: string, height: string, position: string, clip: string][] = [
  [example1, t('مريم', 'Mariam'), t('المنصورة', 'Mansoura'), t('١٤', '14'), t('١٦٣', '163'), t('صانع ألعاب', 'Point guard'), t('١:٢٠', '1:20')],
  [example2, t('سيف', 'Seif'), t('طنطا', 'Tanta'), t('٢١', '21'), t('١٨٦', '186'), t('جناح قوي', 'Power forward'), t('١:٥٠', '1:50')],
  [example3, t('حبيبة', 'Habiba'), t('الجيزة', 'Giza'), t('١٢', '12'), t('١٥٨', '158'), t('مدافع مسدد', 'Shooting guard'), t('٠:٥٥', '0:55')],
];

export function Home() {
  const { me } = useSession(),
    night = dark.use();
  if (me) return <Navigate to={sectionsOf(me)[0]![0]} replace />;
  const [sample] = examples;
  return (
    <Open
      title={t(`${siteName}: ورّي لعبك، وخلّي الناس تشوفك`, `${siteName}: show your game, get discovered`)}
      look="front"
      start={
        <>
          <Brand />
          <nav className="links-in" aria-label={t('في الصفحة دي', 'On this page')}>
            <Link to="#discover">{t('اكتشف', 'Discover')}</Link>
            <Link to="#coaches">{t('المدربين', 'Coaches')}</Link>
            <Link to="#how">{t('إزاي بتشتغل', 'How it works')}</Link>
            <Link to="#safety">{t('أولياء الأمور', 'Parents')}</Link>
          </nav>
        </>
      }
      end={
        <>
          <Go to="/login" look="small plain">
            {t('دخول', 'Sign in')}
          </Go>
          <Go to="/signup" look="small main join">
            {t('اشترك', 'Join')}
          </Go>
        </>
      }
      foot={
        <footer>
          <div className="in">
            <Brand />
            <p className="quiet">{t('إحنا لسه في فترة تجربة. تطبيق الموبايل جاي بعد الموقع.', 'We are still in a pilot. The mobile app comes after the website.')}</p>
            <LegalLinks />
          </div>
        </footer>
      }
    >
      <section className="hero">
        <div className="in">
          <div className="art">
            <img src={night ? heroDark : heroLight} alt="" />
          </div>
          <div className="words">
            <RequestClosed />
            <span className="pill">{t('سلة لكل الأعمار في مصر', 'Basketball for every age in Egypt')}</span>
            <h1>
              {t('ورّي لعبك.', 'Show your game.')} <br />
              {t('خلّي الناس', 'Get')} <em>{t('تشوفك.', 'discovered.')}</em>
            </h1>
            <p>
              {t(
                'اعمل كارت لاعب معاه فيديو قصير، وخلّي المدربين والأندية يلاقوك. لو فيه دعوة لتمرينة، هتوصلك على طول والقرار ليك.',
                'Make a player card with a short video, and let coaches and clubs find you. If you are invited to a tryout, it reaches you straight away and the choice is yours.',
              )}
            </p>
            <div className="cta">
              <Go to="/signup" look="main">
                {t('أنا لاعب: افتح حساب', "I'm a player: open an account")}
                <Icon name="go" />
              </Go>
              <Go to="/login?next=/cards">
                <Icon name="find" />
                {t('أنا مدرب: دوّر على لاعيبة', "I'm a coach: find players")}
              </Go>
            </div>
            <p className="small invited">
              <Link to="#safety">{t('ولي أمر؟ شوف دورك إيه', 'A parent? See your part')}</Link>
              <br />
              {t(
                'لو اللاعب صغير، حسابه بيفتح بعد موافقة ولي أمره. المدربين بالدعوة بس دلوقتي.',
                "A young player's account opens after their guardian agrees. Coaches join by invitation only for now.",
              )}
            </p>
          </div>
          <ul className="strip-facts" aria-label={t('باختصار', 'In short')}>
            {strip.map(([big, small]) => (
              <li key={big}>
                <b className="num">{big}</b>
                <span className="quiet">{small}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="sec" id="discover">
        <div className="in">
          <div className="intro">
            <span className="eye">{t('اكتشف', 'Discover')}</span>
            <h2>
              {t('كل لاعب', 'Every player')} <em>{t('ليه كارت', 'has a card')}</em>
            </h2>
            <p className="quiet">
              {t(
                'دي أمثلة مرسومة، مش لاعيبة حقيقيين. الكروت الحقيقية بتظهر بعد ما تدخل بحسابك.',
                'These are drawn examples, not real players. Real cards appear once you sign in.',
              )}
            </p>
          </div>
          <div className="samples">
            {examples.map(([image, name, city, age, tall, position, clip]) => (
              <article key={name} className="pc">
                <div className="im">
                  <div className="face">
                    <img src={image} alt="" loading="lazy" />
                  </div>
                  <span className="pos">{position}</span>
                  <span className="clip">
                    <Icon name="play" />
                    {clip}
                  </span>
                  <div className="name">
                    <h3>
                      {name} <small>{t('مثال', 'Example')}</small>
                    </h3>
                    <span className="city">
                      <Icon name="pin" />
                      {city}
                    </span>
                  </div>
                </div>
                <dl>
                  <div>
                    <dt>{t('السن', 'Age')}</dt>
                    <dd>{age}</dd>
                  </div>
                  <div>
                    <dt>{t('الطول', 'Height')}</dt>
                    <dd>
                      {tall} {t('سم', 'cm')}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="sec band" id="coaches">
        <div className="in">
          <div className="intro">
            <span className="eye">{t('للمدربين', 'For coaches')}</span>
            <h2>
              {t('دوّر على اللاعب', 'Find the player')} <em>{t('اللي ناقص فريقك', 'your team is missing')}</em>
            </h2>
            <p className="quiet lead">
              {t('صفّي بالمركز والسن والطول والمحافظة، وافتح كارت اللاعب جنب النتايج.', 'Filter by position, age, height and governorate, and open a card beside the results.')}
            </p>
          </div>
          <div className="scout">
            <div className="box">
              <div className="box-head">
                <h3>{t('البحث', 'Search')}</h3>
                <Tag>{t('مثال', 'Example')}</Tag>
              </div>
              <ul className="wrap">
                {[t('بنات', 'Girls'), t('من ١٢ لـ ١٤ سنة', '12 to 14 years old'), t('من ١٥٥ سم', '155 cm or taller'), t('كل المحافظات', 'All governorates')].map((f) => (
                  <li key={f} className="tag">
                    {f}
                  </li>
                ))}
              </ul>
              <ul className="found">
                {[examples[0]!, examples[2]!].map(([image, name, city, age, tall, position], n) => (
                  <li key={name} className={n ? undefined : 'on'}>
                    <div className="face">
                      <img src={image} alt="" loading="lazy" />
                    </div>
                    <div>
                      <b>{name}</b>
                      <br />
                      <span className="quiet">
                        {position}
                        {t('، ', ', ')}
                        {city}
                      </span>
                    </div>
                    <span className="num">
                      {tall} <small>{t('سم', 'cm')}</small>
                      <span className="sr">
                        {t('، السن', ', age')} {age}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="box">
              <div className="box-head">
                <div>
                  <p className="quiet">{t('كارت اللاعب', 'Player card')}</p>
                  <h3>{sample![1]}</h3>
                </div>
                <span className="pos">{sample![5]}</span>
              </div>
              <Facts
                of={[
                  [t('السن', 'Age'), t('١٤ سنة', '14 years old')],
                  [t('الطول', 'Height'), t('١٦٣ سم', '163 cm')],
                  [t('الوزن', 'Weight'), t('٥٢ كجم', '52 kg')],
                  [t('الفيديو', 'Video'), t('١:٢٠، فيه ٣ لحظات', '1:20, with 3 moments')],
                ]}
              />
              <Go to="/login?next=/cards" look="main">
                {t('ابدأ البحث', 'Start searching')}
                <Icon name="go" />
              </Go>
            </div>
          </div>
        </div>
      </section>

      <section className="sec" id="how">
        <div className="in">
          <div className="intro">
            <span className="eye">{t('إزاي بتشتغل', 'How it works')}</span>
            <h2>
              {t('من الكارت', 'From the card')} <em>{t('للتمرينة', 'to the tryout')}</em>
            </h2>
          </div>
          <ol className="steps">
            {steps.map(([icon, title, text], n) => (
              <li key={title} className="box">
                <span className="ghost num" aria-hidden="true">
                  {t('١٢٣٤', '1234')[n]}
                </span>
                <span className="tile">
                  <Icon name={icon} />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="sec band" id="platform">
        <div className="in">
          <div className="intro">
            <span className="eye">{t('الموقع', 'The site')}</span>
            <h2>
              {t('من أول الكارت', 'From the first card')} <em>{t('لحد الملعب', 'to the court')}</em>
            </h2>
          </div>
          <div className="g3">
            {platform.map(([icon, title, text]) => (
              <div key={title} className="box feature">
                <span className="tile">
                  <Icon name={icon} />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="sec" id="safety">
        <div className="in split">
          <div className="box">
            <Tag>{t('مثال لدعوة', 'Example invitation')}</Tag>
            <h3>{t('تمرينة في نادي المثال', 'Tryout at Example Club')}</h3>
            <p className="when">{t('السبت، ٦:٠٠ م', 'Saturday, 6:00 pm')}</p>
            <Facts
              of={[
                [t('المكان', 'Place'), t('الصالة المغطاة، بوابة ٢', 'Indoor hall, gate 2')],
                [t('هتستلم مريم وتسلّمها', 'Meets Mariam and hands her back'), t('هالة، إدارية السلة', 'Hala, basketball officer')],
                [t('تكلفة التمرينة', 'Cost'), t('مفيش', 'None')],
              ]}
            />
            <Way guardian="wait" />
          </div>
          <div>
            <span className="eye">{t('لأولياء الأمور', 'For parents')}</span>
            <h2>
              {t('القرار', 'The decision')} <em>{t('في إيدك إنت وأهلك', 'stays with you and your family')}</em>
            </h2>
            <ul className="stack promises">
              {safety.map(([icon, title, text]) => (
                <li key={title} className="promise">
                  <span className="tile">
                    <Icon name={icon} />
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p className="quiet">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="parents">
              {t(
                'ابنك أو بنتك بيسجلوا برقمك، وبيوصلك لينك تشوف منه البيانات وتوافق أو ترفض. وبعدها كل دعوة بتستنى ردك.',
                'Your child signs up with your number. You get a link where you see the details and say yes or no. After that, every invitation waits for your answer.',
              )}
            </p>
            <Go to="/login">{t('ادخل على حسابك', 'Go to your account')}</Go>
          </div>
        </div>
      </section>

      <section className="sec last">
        <div className="in">
          <h2>
            {t('جاهز', 'Ready to')} <em>{t('تورّي لعبك؟', 'show your game?')}</em>
          </h2>
          <Go to="/signup" look="main">
            {t('اعمل كارتك', 'Make your card')}
            <Icon name="go" />
          </Go>
        </div>
      </section>
    </Open>
  );
}
