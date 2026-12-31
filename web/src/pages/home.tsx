import { Link, Navigate } from 'react-router';
import { t } from '../lang';
import example1 from '../art/example-1.svg';
import example2 from '../art/example-2.svg';
import example3 from '../art/example-3.svg';
import heroDark from '../art/hero-dark.svg';
import heroLight from '../art/hero-light.svg';
import { dark } from '../mode';
import { siteName } from '../name';
import { Icon, type IconName } from '../ui/icon';
import { Brand, Open, sectionsOf, useSession } from '../ui/page';
import { Facts, Go, Tag, Way } from '../ui/parts';

const steps: [IconName, string, string][] = [
  ['id', t('الكارت والفيديو', 'Card and video'), t('المركز والطول والسن، وفيديو قصير.', 'Position, height and age, and a short video.')],
  ['msg', t('المدرب يرد', 'The coach answers'), t('بيشوف اللي مناسب لاحتياجه بس، ويقول رأيه.', 'They see only who fits their need, and say what they think.')],
  [
    'club',
    t('النادي يأكد', 'The club confirms'),
    t('إداري النادي يأكد الميعاد والمكان ومين هيستقبل اللاعب.', 'The club officer confirms the time, the place and who will receive the player.'),
  ],
  ['ok', t('إنت تقرر', 'You decide'), t('توافق أو ترفض. من غير موافقتك مفيش تمرينة.', 'Say yes or no. Without your yes there is no tryout.')],
];
const forCoaches: [IconName, string, string][] = [
  ['find', t('على مقاس احتياجك', 'Made to your need'), t('المركز والسن والطول.', 'Position, age and height.')],
  [
    'vid',
    t('اللحظة على طول', 'Straight to the moment'),
    t('دوس على «تسديد» أو «من غير كورة» والفيديو يروح لها.', 'Press "Shooting" or "Off the ball" and the video goes there.'),
  ],
  ['save', t('احفظ وارجع', 'Save and come back'), t('اللي محتاج تفكير يفضل عندك في الاحتياج.', 'Whoever needs more thought stays with your need.')],
  [
    'club',
    t('الدعوة عن طريق النادي', 'Invitations go through the club'),
    t('الإداري يأكدها، وبعدها ولي الأمر يقرر.', 'The officer confirms, then the guardian decides.'),
  ],
];
const safety: [IconName, string, string][] = [
  [
    'lock',
    t('الكارت مش منشور للناس', "The card isn't public"),
    t('بيشوفه بس المدربين اللي راجعنا شغلهم في النادي، ولو احتياجهم مناسب.', 'Only coaches whose work at the club we checked can see it, and only if their need fits.'),
  ],
  ['eyeoff', t('رقمك مش ظاهر', 'Your number is hidden'), t('ما يوصلش للنادي غير لو وافقت تشاركه.', 'The club gets it only if you agree to share it.')],
  [
    'undo',
    t('تقدر تسحب موافقتك', 'You can withdraw your consent'),
    t('الكارت يختفي من عند المدربين، والفيديو يتمسح من عندنا.', 'The card disappears from coaches, and we delete the video.'),
  ],
];
/** Drawings, not people. Real cards never show here. */
const examples: [image: string, name: string, city: string, age: string, height: string, position: string, clip: string][] = [
  [example1, t('مريم', 'Mariam'), t('المنصورة', 'Mansoura'), t('١٤', '14'), t('١٦٣', '163'), t('صانع ألعاب', 'Point guard'), t('١:٢٠', '1:20')],
  [example2, t('سيف', 'Seif'), t('طنطا', 'Tanta'), t('١٥', '15'), t('١٨٦', '186'), t('جناح قوي', 'Power forward'), t('١:٥٠', '1:50')],
  [example3, t('حبيبة', 'Habiba'), t('الجيزة', 'Giza'), t('١٢', '12'), t('١٥٨', '158'), t('مدافع مسدد', 'Shooting guard'), t('٠:٥٥', '0:55')],
];

export function Home() {
  const { me } = useSession(),
    night = dark.use();
  if (me) return <Navigate to={sectionsOf(me)[0]![0]} replace />;
  return (
    <Open
      title={t(`${siteName}: فرصة في نادي سلة`, `${siteName}: a chance at a basketball club`)}
      look="front"
      start={
        <>
          <Brand />
          <nav className="links-in" aria-label={t('في الصفحة دي', 'On this page')}>
            <Link to="#how">{t('إزاي بتشتغل', 'How it works')}</Link>
            <Link to="#coaches">{t('للمدربين', 'For coaches')}</Link>
            <Link to="#safety">{t('أمان الولاد', 'Child safety')}</Link>
          </nav>
        </>
      }
      end={
        <Go to="/login" look="small">
          {t('دخول', 'Sign in')}
        </Go>
      }
      foot={
        <footer>
          <div className="in">
            <Brand />
            <p className="quiet">{t('الحسابات بالدعوة بس دلوقتي.', 'Accounts are by invitation for now.')}</p>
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
            <span className="pill">{t('سلة للناشئين تحت ١٨ سنة في مصر', 'Basketball for under-18s in Egypt')}</span>
            <h1>
              {t('لاقي فرصة لابنك أو بنتك', 'Find your child a chance')} <em>{t('في نادي سلة', 'at a basketball club')}</em>
            </h1>
            <p>
              {t(
                'اعمل كارت لاعب معاه فيديو قصير، والمدرب اللي محتاج نفس المركز يشوفه. لو فيه دعوة لتمرينة، النادي يأكدها وإنت اللي تقرر.',
                "Make a player card with a short video, and a coach who needs that position sees it. If there's an invitation to a tryout, the club confirms it and you decide.",
              )}
            </p>
            <div className="cta">
              <Go to="/login?next=/players/new" look="main">
                {t('أنا ولي أمر: اعمل كارت لاعب', "I'm a parent: make a player card")}
                <Icon name="go" />
              </Go>
              <Go to="/login?next=/needs/new">{t('أنا مدرب: اكتب احتياجك', "I'm a coach: write your need")}</Go>
            </div>
            <ul className="sure">
              <li>
                <Icon name="lock" />
                {t('الكارت مش منشور للناس', "The card isn't public")}
              </li>
              <li>
                <Icon name="shield" />
                {t('النادي يأكد كل دعوة', 'The club confirms every invitation')}
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="sec band" id="how">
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

      <section className="sec">
        <div className="in">
          <div className="intro">
            <span className="eye">{t('كارت اللاعب', 'The player card')}</span>
            <h2>
              {t('كل اللي المدرب محتاجه', 'All a coach needs')} <em>{t('في نظرة', 'at a glance')}</em>
            </h2>
            <p className="quiet">
              {t(
                'دي أمثلة مرسومة. الكروت الحقيقية مش بتظهر هنا، وبيشوفها بس المدربين اللي راجعنا شغلهم في النادي.',
                'These are drawn examples. Real cards never show here, and only coaches whose work at the club we checked can see them.',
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
        <div className="in split">
          <div>
            <span className="eye">{t('للمدربين', 'For coaches')}</span>
            <h2>
              {t('اكتب احتياجك،', 'Write your need,')} <em>{t('وشوف المناسبين بس', 'see only who fits')}</em>
            </h2>
            <p className="quiet lead">
              {t(
                'مركز وسن وطول، من غير ما تلف على كروت مش ليك. ولو لاعب عجبك، ادعيه لتمرينة عن طريق ناديك.',
                "Position, age and height, without going through cards that aren't for you. If you like a player, invite them to a tryout through your club.",
              )}
            </p>
            <Go to="/login?next=/needs/new" look="main">
              {t('اكتب احتياجك', 'Write your need')}
              <Icon name="go" />
            </Go>
          </div>
          <div className="g2">
            {forCoaches.map(([icon, title, text]) => (
              <div key={title} className="box feature">
                <Icon name={icon} />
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
            <Tag>{t('مثال لدعوة', 'Example of an invitation')}</Tag>
            <h3>{t('تمرينة في نادي المثال', 'Tryout at Example Club')}</h3>
            <p className="when">{t('السبت، ٦:٠٠ م', 'Saturday, 6:00 pm')}</p>
            <Facts
              of={[
                [t('المكان', 'Place'), t('الصالة المغطاة، بوابة ٢', 'Indoor hall, gate 2')],
                [t('هيستقبل مريم', 'Who receives Mariam'), t('إدارية السلة عند البوابة', 'Basketball officer at the gate')],
                [t('تكلفة التمرينة', 'Cost of the tryout'), t('مفيش', 'None')],
              ]}
            />
            <Way club="good" guardian="wait" />
          </div>
          <div>
            <span className="eye">{t('أمان الولاد', 'Child safety')}</span>
            <h2>
              {t('القرار', 'The decision')} <em>{t('في إيد الأهل', "is the family's")}</em>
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
          </div>
        </div>
      </section>
    </Open>
  );
}
