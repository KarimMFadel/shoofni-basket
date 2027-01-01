/** Made-up people only. No name, number or club here belongs to anyone. */
import type { components } from '../src/schema';

type Schemas = components['schemas'];
export type Input = Omit<Schemas['PlayerInput'], '$schema' | 'birth_date'>;

/** What was typed by made-up people, in Arabic and then English. Governorates are always stored in Arabic. */
const words: [ar: string, en: string][] = [
  ['نادي المثال', 'Example Club'],
  ['كابتن طارق', 'Coach Tarek'],
  ['مدرب الناشئين', 'Youth coach'],
  ['هالة', 'Hala'],
  ['ولي أمر', 'Guardian'],
  ['مريم', 'Mariam'],
  ['سيف', 'Seif'],
  ['حبيبة', 'Habiba'],
  ['زياد', 'Ziad'],
  ['عمر', 'Omar'],
  ['نور', 'Nour'],
  ['آدم', 'Adam'],
  ['فارس', 'Fares'],
  ['ليلى', 'Laila'],
  ['جنى', 'Jana'],
  ['ياسين', 'Yassin'],
  ['أكاديمية ٣ مواسم، وفريق المدرسة', 'An academy for 3 seasons, and the school team'],
  ['نادي ٥ مواسم، ولعب دوري المحافظة', 'A club for 5 seasons, in the governorate league'],
  ['أكاديمية موسمين', 'An academy, two seasons'],
  ['مركز شباب ٤ مواسم', 'A youth centre, 4 seasons'],
  ['أول سنة سلة', 'First year of basketball'],
  ['أكاديمية المثال', 'Example Academy'],
  ['مركز شباب المثال', 'Example Youth Centre'],
  ['تحت ١٤', 'Under 14'],
  ['الفريق الأول', 'First team'],
  ['تحت ١٨', 'Under 18'],
  ['أحسن لاعبة في دورة الأكاديمية', "Best player in the academy's tournament"],
  ['تاني دوري المحافظة', 'Second place in the governorate league'],
  ['رؤية الملعب', 'Court vision'],
  ['تحكم في الكورة', 'Ball control'],
  ['الريباوند', 'Rebounds'],
  ['قوة تحت السلة', 'Strength under the basket'],
  ['التسديد من برّه', 'Outside shooting'],
  ['الدفاع', 'Defence'],
  ['السرعة', 'Speed'],
  ['الطول', 'Height'],
  ['التسديد', 'Shooting'],
  ['إيده الشمال', 'Left hand'],
  ['التسديد من بعيد', 'Long-range shooting'],
  ['القاهرة والدلتا', 'Cairo and the Delta'],
  ['جوه المحافظة', 'Inside the governorate'],
  ['الصالة المغطاة، بوابة ٢', 'Indoor hall, gate 2'],
  ['هالة، إدارية السلة', 'Hala, basketball officer'],
  ['منى، إدارية السلة', 'Mona, basketball officer'],
  ['مفيش', 'None'],
  ['٧ برتقالي', '7 orange'],
];
const english = new Map(words);

/** An answer with the made-up people's words in English. A real site shows what people typed. */
export function inEnglish<T>(answer: T): T {
  if (typeof answer === 'string') return (english.get(answer) ?? answer) as T;
  if (Array.isArray(answer)) return answer.map(inEnglish) as T;
  if (answer && typeof answer === 'object')
    return Object.fromEntries(Object.entries(answer).map(([k, v]) => [k, k === 'governorate' ? v : inEnglish(v)])) as T;
  return answer;
}

const arabic = new Map(words.map(([ar, en]) => [en, ar]));
/** What the English form sends back, so that saving it doesn't put English in the Arabic site. */
export function inArabic<T>(sent: T): T {
  if (typeof sent === 'string') return (arabic.get(sent) ?? sent) as T;
  if (Array.isArray(sent)) return sent.map(inArabic) as T;
  if (sent && Object.getPrototypeOf(sent) === Object.prototype) return Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, inArabic(v)])) as T;
  return sent;
}

const year = new Date().getFullYear();
export type Picture = 'mariam' | 'seif' | 'habiba' | 'ziad' | 'omar' | 'nour' | 'adam' | 'fares' | 'laila' | 'jana';
interface Person {
  age: number;
  /** A picture drawn for the site. It is nobody's. */
  picture?: Picture;
  clips: number;
  card: Input;
}
const card = (c: Partial<Input> & Pick<Input, 'first_name' | 'category' | 'position' | 'height_cm' | 'governorate'>): Input => ({
  registration: 'free',
  experience: 'أكاديمية موسمين',
  information_source: 'player',
  dominant_hand: 'right',
  strengths: ['السرعة'],
  travel: 'جوه المحافظة',
  training_days: ['sat', 'mon', 'wed'],
  clubs: [],
  ...c,
});

export const mariam: Person = {
  age: 14,
  picture: 'mariam',
  clips: 2,
  card: card({
    first_name: 'مريم',
    category: 'girls',
    position: 'point_guard',
    other_positions: ['shooting_guard', 'small_forward'],
    second_position: 'shooting_guard',
    social: [{ site: 'instagram', handle: 'mariam.example' }],
    height_cm: 163,
    weight_kg: 52,
    governorate: 'الدقهلية',
    experience: 'أكاديمية ٣ مواسم، وفريق المدرسة',
    strengths: ['رؤية الملعب', 'تحكم في الكورة'],
    improving: 'التسديد من بعيد',
    travel: 'القاهرة والدلتا',
    clubs: [{ name: 'أكاديمية المثال', from_year: year - 4, to_year: year - 1, team: 'تحت ١٤', achievements: 'أحسن لاعبة في دورة الأكاديمية' }],
  }),
};
export const seif: Person = {
  age: 21,
  picture: 'seif',
  clips: 2,
  card: card({
    first_name: 'سيف',
    category: 'boys',
    position: 'power_forward',
    other_positions: ['center'],
    second_position: 'center',
    social: [
      { site: 'instagram', handle: 'seif.example' },
      { site: 'tiktok', handle: 'seif.example' },
    ],
    height_cm: 186,
    weight_kg: 84,
    governorate: 'الغربية',
    experience: 'نادي ٥ مواسم، ولعب دوري المحافظة',
    strengths: ['الريباوند', 'قوة تحت السلة'],
    travel: 'القاهرة والدلتا',
    clubs: [
      { name: 'نادي المثال', from_year: year - 3, team: 'الفريق الأول', achievements: 'تاني دوري المحافظة' },
      { name: 'مركز شباب المثال', from_year: year - 8, to_year: year - 3, team: 'تحت ١٨' },
    ],
  }),
};
/** The rest of the players, each with a family of their own. */
export const others: Person[] = [
  {
    age: 12,
    picture: 'habiba',
    clips: 1,
    card: card({ first_name: 'حبيبة', category: 'girls', position: 'shooting_guard', height_cm: 158, weight_kg: 47, governorate: 'الجيزة', strengths: ['التسديد من برّه'] }),
  },
  { age: 19, picture: 'ziad', clips: 1, card: card({ first_name: 'زياد', category: 'boys', position: 'center', height_cm: 194, weight_kg: 82, governorate: 'كفر الشيخ', experience: 'مركز شباب ٤ مواسم', strengths: ['الطول', 'الريباوند'] }) },
  { age: 17, picture: 'omar', clips: 1, card: card({ first_name: 'عمر', category: 'boys', position: 'shooting_guard', height_cm: 182, weight_kg: 74, governorate: 'إسكندرية', registration: 'registered', experience: 'نادي ٥ مواسم، ولعب دوري المحافظة', strengths: ['التسديد من برّه', 'الدفاع'] }) },
  { age: 15, picture: 'nour', clips: 1, card: card({ first_name: 'نور', category: 'girls', position: 'center', height_cm: 176, weight_kg: 63, governorate: 'القاهرة', strengths: ['الريباوند', 'الدفاع'] }) },
  { age: 13, picture: 'adam', clips: 0, card: card({ first_name: 'آدم', category: 'boys', position: 'point_guard', height_cm: 160, governorate: 'الشرقية', experience: 'أول سنة سلة', strengths: ['تحكم في الكورة'] }) },
  { age: 16, picture: 'fares', clips: 1, card: card({ first_name: 'فارس', category: 'boys', position: 'small_forward', height_cm: 181, weight_kg: 70, governorate: 'القليوبية', dominant_hand: 'left', strengths: ['السرعة', 'التسديد'] }) },
  { age: 20, picture: 'laila', clips: 1, card: card({ first_name: 'ليلى', category: 'girls', position: 'small_forward', height_cm: 172, weight_kg: 61, governorate: 'بورسعيد', registration: 'registered', experience: 'مركز شباب ٤ مواسم', strengths: ['الدفاع', 'السرعة'] }) },
  { age: 13, picture: 'jana', clips: 1, card: card({ first_name: 'جنى', category: 'girls', position: 'point_guard', other_positions: ['shooting_guard'], second_position: 'shooting_guard', height_cm: 159, weight_kg: 48, governorate: 'إسكندرية', strengths: ['السرعة', 'رؤية الملعب'] }) },
];
