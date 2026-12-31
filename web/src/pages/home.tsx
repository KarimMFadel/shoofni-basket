import { Link, Navigate } from 'react-router';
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
  ['id', 'الكارت والفيديو', 'المركز والطول والسن، وفيديو قصير.'],
  ['msg', 'المدرب يرد', 'بيشوف اللي مناسب لاحتياجه بس، ويقول رأيه.'],
  ['club', 'النادي يأكد', 'إداري النادي يأكد الميعاد والمكان ومين هيستقبل اللاعب.'],
  ['ok', 'إنت تقرر', 'توافق أو ترفض. من غير موافقتك مفيش تمرينة.'],
];
const forCoaches: [IconName, string, string][] = [
  ['find', 'على مقاس احتياجك', 'المركز والسن والطول.'],
  ['vid', 'اللحظة على طول', 'دوس على «تسديد» أو «من غير كورة» والفيديو يروح لها.'],
  ['save', 'احفظ وارجع', 'اللي محتاج تفكير يفضل عندك في الاحتياج.'],
  ['club', 'الدعوة عن طريق النادي', 'الإداري يأكدها، وبعدها ولي الأمر يقرر.'],
];
const safety: [IconName, string, string][] = [
  ['lock', 'الكارت مش منشور للناس', 'بيشوفه بس المدربين اللي راجعنا شغلهم في النادي، ولو احتياجهم مناسب.'],
  ['eyeoff', 'رقمك مش ظاهر', 'ما يوصلش للنادي غير لو وافقت تشاركه.'],
  ['undo', 'تقدر تسحب موافقتك', 'الكارت يختفي من عند المدربين، والفيديو يتمسح من عندنا.'],
];
/** Drawings, not people. Real cards never show here. */
const examples: [image: string, name: string, city: string, age: string, height: string, position: string, clip: string][] = [
  [example1, 'مريم', 'المنصورة', '١٤', '١٦٣', 'صانع ألعاب', '١:٢٠'],
  [example2, 'سيف', 'طنطا', '١٥', '١٨٦', 'جناح قوي', '١:٥٠'],
  [example3, 'حبيبة', 'الجيزة', '١٢', '١٥٨', 'مدافع مسدد', '٠:٥٥'],
];

export function Home() {
  const { me } = useSession(),
    night = dark.use();
  if (me) return <Navigate to={sectionsOf(me)[0]![0]} replace />;
  return (
    <Open
      title={`${siteName}: فرصة في نادي سلة`}
      look="front"
      start={
        <>
          <Brand />
          <nav className="links-in" aria-label="في الصفحة دي">
            <Link to="#how">إزاي بتشتغل</Link>
            <Link to="#coaches">للمدربين</Link>
            <Link to="#safety">أمان الولاد</Link>
          </nav>
        </>
      }
      end={
        <Go to="/login" look="small">
          دخول
        </Go>
      }
      foot={
        <footer>
          <div className="in">
            <Brand />
            <p className="quiet">الحسابات بالدعوة بس دلوقتي.</p>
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
            <span className="pill">سلة للناشئين تحت ١٨ سنة في مصر</span>
            <h1>
              لاقي فرصة لابنك أو بنتك <em>في نادي سلة</em>
            </h1>
            <p>اعمل كارت لاعب معاه فيديو قصير، والمدرب اللي محتاج نفس المركز يشوفه. لو فيه دعوة لتمرينة، النادي يأكدها وإنت اللي تقرر.</p>
            <div className="cta">
              <Go to="/login?next=/players/new" look="main">
                أنا ولي أمر: اعمل كارت لاعب
                <Icon name="go" />
              </Go>
              <Go to="/login?next=/needs/new">أنا مدرب: اكتب احتياجك</Go>
            </div>
            <ul className="sure">
              <li>
                <Icon name="lock" />
                الكارت مش منشور للناس
              </li>
              <li>
                <Icon name="shield" />
                النادي يأكد كل دعوة
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="sec band" id="how">
        <div className="in">
          <div className="intro">
            <span className="eye">إزاي بتشتغل</span>
            <h2>
              من الكارت <em>للتمرينة</em>
            </h2>
          </div>
          <ol className="steps">
            {steps.map(([icon, title, text], n) => (
              <li key={title} className="box">
                <span className="ghost num" aria-hidden="true">
                  {'١٢٣٤'[n]}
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
            <span className="eye">كارت اللاعب</span>
            <h2>
              كل اللي المدرب محتاجه <em>في نظرة</em>
            </h2>
            <p className="quiet">دي أمثلة مرسومة. الكروت الحقيقية مش بتظهر هنا، وبيشوفها بس المدربين اللي راجعنا شغلهم في النادي.</p>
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
                      {name} <small>مثال</small>
                    </h3>
                    <span className="city">
                      <Icon name="pin" />
                      {city}
                    </span>
                  </div>
                </div>
                <dl>
                  <div>
                    <dt>السن</dt>
                    <dd>{age}</dd>
                  </div>
                  <div>
                    <dt>الطول</dt>
                    <dd>{tall} سم</dd>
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
            <span className="eye">للمدربين</span>
            <h2>
              اكتب احتياجك، <em>وشوف المناسبين بس</em>
            </h2>
            <p className="quiet lead">مركز وسن وطول، من غير ما تلف على كروت مش ليك. ولو لاعب عجبك، ادعيه لتمرينة عن طريق ناديك.</p>
            <Go to="/login?next=/needs/new" look="main">
              اكتب احتياجك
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
            <Tag>مثال لدعوة</Tag>
            <h3>تمرينة في نادي المثال</h3>
            <p className="when">السبت، ٦:٠٠ م</p>
            <Facts
              of={[
                ['المكان', 'الصالة المغطاة، بوابة ٢'],
                ['هيستقبل مريم', 'إدارية السلة عند البوابة'],
                ['تكلفة التمرينة', 'مفيش'],
              ]}
            />
            <Way club="good" guardian="wait" />
          </div>
          <div>
            <span className="eye">أمان الولاد</span>
            <h2>
              القرار <em>في إيد الأهل</em>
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
