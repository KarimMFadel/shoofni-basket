/** Every word the server sends as a name, in Egyptian Arabic and English. The app has the same in labels.dart. */
import { digits } from './format';
import { t } from './lang';
import { PasskeyProblem } from './passkey';
import {
  ApiError,
  Offline,
  type PlayerAccount,
  type Relation,
  type Block,
  type ReportAbout,
  type ReportReason,
  type Decision,
  type Invitation,
  type Mandate,
  type PhotoToReview,
  type Player,
  type WholeCard,
} from './api';

export { siteName } from './name';

export type Tone = 'quiet' | 'good' | 'wait' | 'bad';
export type Words = Readonly<Record<string, string>>;

/** Arabic words differ for a girl and a boy. */
export const by = (category: Player['category'], boy: string, girl: string) => (category === 'girls' ? girl : boy);

export const modes = { device: t('زي الجهاز', 'Same as device'), dark: t('غامق', 'Dark'), light: t('فاتح', 'Light') } as const;

/** Where a player may be found, if they wrote it. */
export const sites: Record<NonNullable<WholeCard['social']>[number]['site'], string> = {
  instagram: t('إنستجرام', 'Instagram'),
  facebook: t('فيسبوك', 'Facebook'),
  tiktok: t('تيك توك', 'TikTok'),
  youtube: t('يوتيوب', 'YouTube'),
  x: t('إكس', 'X'),
};

/** Nobody rates these yet, and who will isn't decided. The pages show their places, empty. */
export const skills = [
  t('التسديد', 'Shooting'),
  t('الدفاع', 'Defence'),
  t('اللياقة', 'Fitness'),
  t('السرعة', 'Speed'),
  t('ذكاء اللعب', 'Game intelligence'),
  t('الإمكانيات', 'Potential'),
];
export const positions = {
  point_guard: t('صانع ألعاب', 'Point guard'),
  shooting_guard: t('مدافع مسدد', 'Shooting guard'),
  small_forward: t('جناح', 'Small forward'),
  power_forward: t('جناح قوي', 'Power forward'),
  center: t('ارتكاز', 'Center'),
} as const;
export const categories = { boys: t('بنين', 'Boys'), girls: t('بنات', 'Girls') } as const;
export const registrations = { free: t('حر', 'Free agent'), registered: t('مقيّد', 'Registered'), unsure: t('مش متأكد', 'Not sure') } as const;
export const registrationName = (p: Pick<Player, 'registration' | 'category'>) =>
  t(by(p.category, registrations[p.registration], { free: 'حرة', registered: 'مقيّدة', unsure: 'مش متأكد' }[p.registration]), registrations[p.registration]);
export const hands = { right: t('اليمين', 'Right'), left: t('الشمال', 'Left'), both: t('الإيدين', 'Both') } as const;
export const sources = {
  player: t('كلام اللاعب', 'The player'),
  former_coach: t('مدرب سابق', 'A former coach'),
  match_video: t('ماتش مصوّر', 'A recorded game'),
} as const;
export const sourceName = (p: Pick<Player, 'information_source' | 'category'>) =>
  p.information_source === 'player' ? t(by(p.category, sources.player, 'كلام اللاعبة'), sources.player) : sources[p.information_source];
export const days = {
  sat: t('السبت', 'Saturday'),
  sun: t('الأحد', 'Sunday'),
  mon: t('الاتنين', 'Monday'),
  tue: t('التلات', 'Tuesday'),
  wed: t('الأربع', 'Wednesday'),
  thu: t('الخميس', 'Thursday'),
  fri: t('الجمعة', 'Friday'),
} as const;
export const settings = { match: t('ماتش', 'Game'), training: t('تمرين', 'Practice') } as const;
export const moments = {
  with_ball: t('بالكورة', 'With the ball'),
  without_ball: t('من غير كورة', 'Off the ball'),
  skill: t('مهارة', 'Skill'),
  shooting: t('تسديد', 'Shooting'),
} as const;
export const decisions: Record<Decision, string> = {
  trial: t('أشوفه في تمرينة', 'Invite to a tryout'),
  question: t('محتاج أعرف أكتر', 'Want to know more'),
  save: t('أحفظه لبعدين', 'Save for later'),
  decline: t('مش مناسب', 'Not a fit'),
};
/** The same about a girl. */
const aboutHer: Record<Decision, string> = { trial: 'أشوفها في تمرينة', question: 'محتاج أعرف أكتر', save: 'أحفظها لبعدين', decline: 'مش مناسبة' };
export const decisionName = (d: Decision, category: Player['category']) => t(by(category, decisions[d], aboutHer[d]), decisions[d]);
export const decisionTones: Record<Decision, Tone> = { trial: 'good', question: 'wait', save: 'quiet', decline: 'bad' };
export const playerStatuses: Record<Player['status'], string> = {
  draft: t('لسه ما اتبعتش', 'Not sent yet'),
  in_review: t('عند المراجع', 'In review'),
  published: t('منشور', 'Published'),
  rejected: t('محتاج تعديل', 'Needs changes'),
};
export const playerTones: Record<Player['status'], Tone> = { draft: 'quiet', in_review: 'wait', published: 'good', rejected: 'bad' };
export const shownTo: Record<Player['shown_to'], string> = {
  nobody: t('مش ظاهر', 'Hidden'),
  coaches: t('ظاهر للمدربين بس', 'Visible to coaches only'),
  everyone: t('ظاهر لكل المشتركين', 'Visible to all members'),
};
type PhotoStatus = PhotoToReview['status'];
export const photoTones: Record<PhotoStatus, Tone> = { in_review: 'wait', approved: 'good', rejected: 'bad' };
export const photoStatuses: Record<PhotoStatus, string> = {
  in_review: t('عند المراجع', 'In review'),
  approved: t('المراجع وافق عليها', 'Accepted by the reviewer'),
  rejected: t('المراجع رفضها', 'Not accepted by the reviewer'),
};
export const videoStatuses: Words = {
  uploading: t('الرفع ما كملش', 'Upload not finished'),
  processing: t('بنجهّز الفيديو', 'Preparing the video'),
  in_review: t('عند المراجع', 'In review'),
  approved: t('المراجع وافق عليه', 'Accepted by the reviewer'),
  rejected: t('المراجع رفضه', 'Not accepted by the reviewer'),
  failed: t('الفيديو ما نفعش', "The video didn't work"),
};
export const invitationStates: Record<Invitation['state'], string> = {
  awaiting_club: t('مستنية تأكيد النادي', 'Waiting for the club'),
  awaiting_guardian: t('مستنية ولي الأمر', 'Waiting for the guardian'),
  accepted: t('ولي الأمر وافق', 'The guardian agreed'),
  club_declined: t('النادي ما أكدهاش', 'Not confirmed by the club'),
  guardian_declined: t('ولي الأمر اعتذر', 'Declined by the guardian'),
  cancelled: t('اتلغت', 'Cancelled'),
};
/** An adult player answers for themselves. */
export const invitationState = (i: { state: Invitation['state']; adult: boolean }) =>
  (i.adult &&
    {
      awaiting_guardian: t('مستنية اللاعب', 'Waiting for the player'),
      accepted: t('اللاعب وافق', 'The player agreed'),
      guardian_declined: t('اللاعب اعتذر', 'Declined by the player'),
    }[i.state as string]) ||
  invitationStates[i.state];
export const invitationTones: Record<Invitation['state'], Tone> = {
  awaiting_club: 'wait',
  awaiting_guardian: 'wait',
  accepted: 'good',
  club_declined: 'bad',
  guardian_declined: 'bad',
  cancelled: 'bad',
};
export const consentTitles = {
  show_profile: t('عرض الكارت والفيديو', 'Showing the card and videos'),
  show_own_profile: t('عرض الكارت والفيديو', 'Showing the card and videos'),
  ask_previous_club: t('السؤال في النادي السابق', 'Asking the previous club'),
} as const;
export const relations: Record<Relation, string> = {
  father: t('الأب', 'Father'),
  mother: t('الأم', 'Mother'),
  other: t('ولي أمر تاني', 'Another guardian'),
};
export const accountStates: Record<PlayerAccount['state'] | 'waiting', string> = {
  waiting: t('مستني ولي الأمر', 'Waiting for the guardian'),
  held: t('مستني المراجع', 'Waiting for the reviewer'),
  open: t('مفتوح', 'Open'),
  closed: t('مقفول', 'Closed'),
};
export const accountTones: Record<PlayerAccount['state'] | 'waiting', Tone> = { waiting: 'wait', held: 'wait', open: 'good', closed: 'bad' };
/** Why an approval waits for a reviewer. */
export const heldReasons: Words = {
  club_or_reviewer: t('ولي الأمر مدرب أو إداري أو مراجع عندنا', 'The guardian is a coach, a club officer or a reviewer here'),
  many_players: t('نفس الرقم ولي أمر للاعيبة كتير', 'The same number is the guardian of many players'),
  adult_player: t('رقم ولي الأمر ده عليه حساب لاعب عنده ١٨ سنة أو أكتر', "The guardian's phone has the account of a player of 18 or older"),
  said_under_18: t(
    'سجّل إنه ١٨ سنة أو أكتر، ونفس الرقم أو الجهاز كتب قبلها سن أصغر من ١٨',
    'Signed up as 18 or older, and the same phone or device gave an age under 18 before',
  ),
  refused_before: t('رقم من الاتنين كان في موافقة اترفضت قريب', 'One of the two phones was in an approval refused lately'),
};
export const mandateKinds: Record<Mandate['kind'], string> = { coach: t('مدرب', 'Coach'), officer: t('إداري', 'Club officer') };
export const reportAbout: Record<ReportAbout, string> = {
  coach: t('المدرب', 'The coach'),
  officer: t('إداري النادي', 'The club officer'),
  guardian: t('ولي الأمر', 'The guardian'),
  invitation: t('تفاصيل الدعوة', 'The invitation details'),
  player_card: t('كارت لاعب', 'A player card'),
  general: t('بلاغ عام', 'General report'),
};
export const consentLasts = (n: number) =>
  t(`الموافقة سارية ${digits(n)} يوم، وتقدر تسحبها في أي وقت.`, `Your consent lasts ${n} days, and you can withdraw it at any time.`);
/** Said before an account is erased by the person themselves. */
export const reportStays = t(' لو بعت بلاغ، بيفضل عند المراجعين لحد ما يتقفل.', ' If you sent a report, it stays with the reviewers until it is closed.');
export const reportReasons: Record<ReportReason, string> = {
  money: t('طلب فلوس', 'Asked for money'),
  changed_place: t('غيّر المكان بره المنصة', 'Changed the place outside this site'),
  impersonation: t('مش هو الشخص اللي بيقول عليه', 'Not who they say they are'),
  behaviour: t('تصرف مش مناسب', 'Inappropriate behaviour'),
  false_information: t('كلام مش صح', 'False information'),
  inappropriate_content: t('محتوى مسيء أو مش لايق', 'Offensive or indecent content'),
  looks_under_18: t('شكله أصغر من ١٨ سنة', 'Looks younger than 18'),
  other: t('حاجة تانية', 'Something else'),
};
export const blockWho: Record<Block['who'], string> = { coach: t('المدرب ده', 'This coach'), club: t('النادي كله', 'The whole club') };
export const reportOutcomes = { acted: t('اتاخد إجراء', 'Action taken'), no_action: t('من غير إجراء', 'No action') } as const;
export const notices: Words = {
  report_opened: t('بلاغ جديد محتاج مراجعة', 'A new report needs review'),
  report_closed: t('المراجع خلّص مراجعة بلاغك', 'The reviewer finished with your report'),
  player_published: t('المراجع وافق على الكارت، وبقى ظاهر', 'The card was approved, and is visible now'),
  player_sent_back: t('المراجع رجّع الكارت ومحتاج تعديل', 'The reviewer sent the card back for changes'),
  photo_approved: t('المراجع وافق على الصورة', 'The photo was approved'),
  photo_rejected: t('المراجع رفض الصورة. افتح الكارت وشوف السبب', "The photo wasn't accepted. Open the card to see why"),
  video_approved: t('المراجع وافق على الفيديو', 'The video was approved'),
  video_rejected: t('المراجع رفض فيديو. افتح الكارت وشوف السبب', "A video wasn't accepted. Open the card to see why"),
  video_failed: t('فيديو ما نفعش. افتح الكارت وشوف السبب', "A video didn't work. Open the card to see why"),
  answers_due: t('وقت الرد قرّب، وفيه لاعيبة لسه ما رديتش عليهم', 'Time to answer is running out, and some players still have no answer'),
  invitation_received: t('دعوة جديدة لتمرينة', 'A new invitation to a tryout'),
  invitation_to_confirm: t('دعوة جديدة محتاجة تأكيد النادي', 'A new invitation needs the club to confirm it'),
  invitation_changed: t('ميعاد أو مكان التمرينة اتغيّر، ومحتاج موافقة من جديد', 'The time or place of the tryout changed, and needs a new yes'),
  invitation_confirmed_by_club: t('النادي أكد دعوة لتمرينة', 'The club confirmed an invitation to a tryout'),
  invitation_club_declined: t('النادي ما أكدش الدعوة', "The club didn't confirm the invitation"),
  invitation_accepted: t('الأهل أو اللاعب وافقوا على التمرينة', 'The player or their guardian accepted the tryout'),
  invitation_guardian_declined: t('الأهل أو اللاعب اعتذروا عن التمرينة', 'The player or their guardian declined the tryout'),
  invitation_cancelled: t('دعوة اتلغت', 'An invitation was cancelled'),
  invitation_needs_confirming_again: t('دعوة محتاجة النادي يأكدها من تاني', 'An invitation needs the club to confirm it again'),
  account_opened: t('حساب اللاعب اتفتح', "The player's account is open"),
  account_held: t('الحساب عند المراجع، وبعد ما يراجعه يفتح', 'The reviewer is looking at the account. It opens after that'),
  account_refused: t('المراجع ما فتحش حساب اللاعب، وبياناته اتمسحت', "The reviewer didn't open the player's account, and its details are erased"),
  approval_held: t('حساب لاعب محتاج مراجع قبل ما يفتح', "A player's account needs a reviewer before it opens"),
  player_card_added: t('اللاعب عمل كارته. راجعه وقرر يتعرض ولا لأ', 'The player made their card. Read it and decide if it may be shown'),
  player_social_changed: t('اللاعب كتب أو غيّر حساب سوشيال ميديا على كارته', 'The player added or changed a social media account on their card'),
  player_changed_card: t('اللاعب عدّل كارته، ورجع للمراجع', 'The player changed their card, and it went back to the reviewer'),
  player_account_erased: t('اللاعب مسح حسابه وكل اللي فيه', 'The player deleted their account and everything in it'),
  player_soon_18: t(
    'كمان شهر اللاعب هيبقى مسؤول عن حسابه. ساعتها هو اللي بيوافق، وموافقة ولي الأمر بتخلص',
    "In a month the player answers for their own account. Then they agree themselves, and the guardian's agreement ends",
  ),
  player_turned_18: t('اللاعب كبر وبقى مسؤول عن حسابه بنفسه، وموافقتك خلصت', 'The player is an adult now and answers for their own account. Your agreement has ended'),
  card_turned_18: t(
    'اللاعب كبر، فالكارت ما بقاش ظاهر. يقدر يفتح حساب باسمه ويعمل كارته',
    'The player is an adult now, so the card is hidden. They can open an account of their own and make their card',
  ),
  new_yes_needed: t('نص الموافقة على عرض الكارت اتغيّر. اقراه وقرر', 'The text about showing the card has changed. Read it and decide'),
  cards_opened: t('تقدر تشوف كروت اللاعيبة دلوقتي', "You can see the players' cards now"),
  invitation_without_officer: t('دعوة مستنية نادي مفيهوش حد يقدر يأكدها', 'An invitation waits for a club where nobody can confirm it'),
};
/** Stored in Arabic, whatever the language of the page. */
export const governorates: Words = {
  القاهرة: t('القاهرة', 'Cairo'),
  الجيزة: t('الجيزة', 'Giza'),
  إسكندرية: t('إسكندرية', 'Alexandria'),
  القليوبية: t('القليوبية', 'Qalyubia'),
  الدقهلية: t('الدقهلية', 'Dakahlia'),
  الشرقية: t('الشرقية', 'Sharqia'),
  الغربية: t('الغربية', 'Gharbia'),
  المنوفية: t('المنوفية', 'Monufia'),
  البحيرة: t('البحيرة', 'Beheira'),
  'كفر الشيخ': t('كفر الشيخ', 'Kafr El Sheikh'),
  دمياط: t('دمياط', 'Damietta'),
  بورسعيد: t('بورسعيد', 'Port Said'),
  الإسماعيلية: t('الإسماعيلية', 'Ismailia'),
  السويس: t('السويس', 'Suez'),
  الفيوم: t('الفيوم', 'Faiyum'),
  'بني سويف': t('بني سويف', 'Beni Suef'),
  المنيا: t('المنيا', 'Minya'),
  أسيوط: t('أسيوط', 'Asyut'),
  سوهاج: t('سوهاج', 'Sohag'),
  قنا: t('قنا', 'Qena'),
  الأقصر: t('الأقصر', 'Luxor'),
  أسوان: t('أسوان', 'Aswan'),
  'البحر الأحمر': t('البحر الأحمر', 'Red Sea'),
  مطروح: t('مطروح', 'Matrouh'),
  'الوادي الجديد': t('الوادي الجديد', 'New Valley'),
  'شمال سيناء': t('شمال سيناء', 'North Sinai'),
  'جنوب سيناء': t('جنوب سيناء', 'South Sinai'),
};
export const governorateName = (stored: string) => governorates[stored] ?? stored;

const errors: Words = {
  wrong_code: t('الكود غلط أو وقته خلص. اطلب كود جديد لو محتاج.', 'The code is wrong or has expired. Ask for a new one if you need it.'),
  too_many_codes: t('طلبت أكواد كتير. استنى شوية وجرّب تاني.', 'Too many codes requested. Wait a while and try again.'),
  signed_out: t('سجّل دخولك من تاني.', 'Please sign in again.'),
  consent_needed: t('لازم توافق على عرض الكارت الأول.', 'You need to agree to showing the card first.'),
  consent_text_changed: t('نص الموافقة اتغيّر. اقرا النص الجديد ووافق عليه.', 'The consent text has changed. Read the new one and agree to it.'),
  key_reused: t('حصل لخبطة في الطلب. جرّب تاني.', 'That request got mixed up. Try again.'),
  guardian_phone_needed: t('محتاجين رقم ولي أمرك. ارجع للبيانات واكتبه.', "We need your guardian's number. Go back to your details and write it."),
  same_guardian_phone: t('ده نفس الرقم المكتوب عندنا.', 'That is the number we already have.'),
  bad_name: t('اكتب الاسم الأول بالحروف بس.', 'Write the first name with letters only.'),
  approval_held: t('المراجع بيتأكد من موافقتك الأول، وبعدها تقدر تضيف لاعيبة.', 'The reviewer checks your approval first. After that you can add players.'),
  reviewer_account: t('المراجع بيمسح حسابه بنفسه.', 'A reviewer erases their own account.'),
  same_phone: t('رقم ولي الأمر لازم يكون غير رقم اللاعب.', "The guardian's number must not be the player's."),
  signup_refused: t('الرقم ده ما ينفعش يفتح حساب دلوقتي.', "This number can't open an account now."),
  too_soon: t('استنى شوية قبل ما تطلب رسالة تانية.', 'Wait a little before asking for another message.'),
  share_link_instead: t('مش هنقدر نبعت له رسالة دلوقتي. ابعت له اللينك بنفسك.', "We can't message them now. Send them the link yourself."),
  already_corrected: t('الرقم بيتصلّح مرة واحدة. الغي الطلب وابدأ من جديد.', 'The number can be corrected once. Cancel the request and start again.'),
  not_waiting: t('الطلب ده اترد عليه.', 'This request was already answered.'),
  link_over: t('اللينك ده خلص. الطلب اترد عليه أو اتلغى أو مدته خلصت.', 'This link is over. The request was answered or cancelled, or its time ran out.'),
  cannot_be_guardian: t('الرقم ده ما ينفعش يوافق على حساب لاعب. كلّمنا.', "This number can't approve a player's account. Contact us."),
  reviewer_only: t('المراجع بس اللي يقدر يغيّر تاريخ الميلاد.', 'Only the reviewer can change the date of birth.'),
  handover_needed: t('اكتب مين يستلم اللاعب من الأهل ويرجّعه لهم.', 'Write who meets the player and hands them back.'),
  wrong_consent: t('الموافقة دي مش لحسابك. افتح الكارت من جديد.', "This consent isn't for your account. Open the card again."),
  not_an_adult: t('السبب ده للاعب مسجّل إنه ١٨ سنة أو أكتر بس.', 'This reason is only for a player who signed up as 18 or older.'),
  already_waiting: t('الحساب ده مستني ولي أمر أصلًا.', 'This account is already waiting for a guardian.'),
  needs_guardian: t('السن ده أقل من ١٨. استخدم «رجّعه يستنى ولي أمر».', 'That is under 18. Use "Send back to wait for a guardian".'),
  guardian_only: t('دي ولي الأمر بس اللي يقدر يعملها.', 'Only the guardian can do this.'),
  card_exists: t('الكارت معمول خلاص. عدّل تاريخ الميلاد من الكارت.', 'There is a card already. Change the date of birth on the card.'),
  own_case: t('دي عيلتك إنت، فلازم مراجع تاني يقرر.', 'This is your own family, so another reviewer must decide.'),
  player_account: t('ده حساب لاعب، وما ينفعش ياخد تفويض من نادي.', "This is a player's account, so it can't act for a club."),
  guardian_approval_needed: t('الحساب لسه مستني موافقة ولي الأمر.', "The account is still waiting for the guardian's approval."),
  account_closed: t('الحساب مقفول دلوقتي.', 'The account is closed for now.'),
  too_many_clips: t('وصلت لأقصى عدد فيديوهات. امسح واحد الأول.', 'You have the most videos allowed. Delete one first.'),
  too_long: t('الفيديوهات مع بعض أطول من الوقت المسموح.', 'The videos together are longer than the time allowed.'),
  file_too_big: t('حجم الفيديو أكبر من المسموح. اختار جزء أقصر.', 'The video file is too big. Choose a shorter part.'),
  already_submitted: t('الكارت اتبعت قبل كده.', 'The card was already sent.'),
  check_birth_date: t('راجع تاريخ الميلاد.', 'Check the date of birth.'),
  terms_needed: t('لازم توافق على شروط الاستخدام الأول.', 'Accept the terms of use first.'),
  terms_changed: t('الشروط اتغيّرت. اقرا الجديدة ووافق عليها.', 'The terms have changed. Read the new ones and accept them.'),
  age_not_accepted: t(
    'ولي الأمر بيضيف اللي أصغر من ١٨ سنة بس. الأكبر بيعمل حسابه بنفسه. راجع تاريخ الميلاد.',
    'A guardian adds only players under 18. Older ones make their own account. Check the date of birth.',
  ),
  no_mandate: t('محتاج هوية متراجعة وتفويض ساري من النادي. كلّم المراجع.', 'This needs a checked identity and a current club authorisation. Contact the reviewer.'),
  own_invitation: t('حد غير المدرب لازم يأكد الدعوة عن النادي.', 'Someone other than the coach must confirm the invitation for the club.'),
  already_invited: t('اللاعب ده عنده دعوة مفتوحة منك.', 'This player already has an open invitation from you.'),
  invitation_changed: t(
    'الدعوة اتغيّرت وإنت فاتحها. راجع التفاصيل الجديدة قبل ما ترد.',
    'The invitation changed while you had it open. Check the new details before you answer.',
  ),
  time_has_passed: t('الميعاد لازم يكون لسه ما جاش.', 'The time must be in the future.'),
  time_too_far: t('الميعاد لازم يكون في خلال سنة.', 'The time must be within a year.'),
  card_changed: t('الكارت اتعدّل وإنت بتقراه. اقراه تاني قبل ما تقرر.', 'The card changed while you were reading. Read it again before you decide.'),
  too_many_players: t('وصلت لأكبر عدد لاعيبة للحساب الواحد.', 'This account has the most players it can have.'),
  last_reviewer: t('إنت آخر مراجع. لازم يبقى فيه مراجع تاني الأول.', 'You are the last reviewer. There must be another one first.'),
  question_missing: t('اكتب المعلومة اللي محتاجها.', 'Write what you need to know.'),
  invalid_request: t('فيه بيانات مش مظبوطة. راجعها وجرّب تاني.', 'Some details are not right. Check them and try again.'),
  cannot_invite: t(
    'اللاعب ده مش متاح لدعوة من النادي ده دلوقتي. حدّثنا الكارت، فراجعه وجرّب تاني.',
    "This player can't be invited from this club right now. We loaded the card again, so check it and try again.",
  ),
  not_found: t('الحاجة دي ما بقتش متاحة. ممكن تكون اتمسحت أو اتقفلت.', 'This is no longer available. It may have been deleted or closed.'),
  forbidden: t('الصفحة دي مش متاحة لحسابك.', "This page isn't available to your account."),
  phone_taken: t('الرقم ده عنده حساب قبل كده.', 'This number already has an account.'),
  own_account: t('ما ينفعش توقف حسابك إنت.', "You can't suspend your own account."),
  reason_needed: t('اكتب السبب عشان يعرفوا يصلّحوه.', 'Write the reason, so they can fix it.'),
  not_in_review: t('حد راجعها قبلك، أو صاحبها غيّرها.', 'Someone reviewed it before you, or its owner changed it.'),
  second_step_needed: t('استخدم مفتاح الدخول الأول.', 'Use your passkey first.'),
  enrol_code_needed: t('الكود غلط أو وقته خلص. اطلب كود جديد من المسؤول عن السيرفر.', 'The code is wrong or has expired. Ask whoever runs the server for a new one.'),
  passkey_failed: t('المفتاح ما نفعش. جرّب تاني.', "The passkey didn't work. Try again."),
  no_passkey: t('مفيش مفتاح دخول على الحساب ده.', 'This account has no passkey.'),
  last_passkey: t('ده آخر مفتاح. ضيف واحد تاني قبل ما تمسحه.', 'This is the last passkey. Add another before you delete it.'),
  nobody_to_report: t('لسه مفيش إداري رد على الدعوة دي.', 'No club officer has answered this invitation yet.'),
  own_side: t('ما ينفعش تبلّغ عن نفسك أو عن كارتك.', "You can't report yourself or your own card."),
  unreadable_photo: t('الصورة دي مش نوع نقدر نفتحه. جرّب صورة تانية.', "We can't open this kind of picture. Try another one."),
  busy: t('السيرفر بيجهّز صور تانية دلوقتي. جرّب كمان شوية.', 'Other photos are being prepared right now. Try again in a moment.'),
  photo_too_big: t('الصورة كبيرة أوي. جرّب صورة تانية.', 'This picture is too big. Try another one.'),
  too_many_photos: t('بعت صور كتير ورا بعض. استنى ربع ساعة وجرّب تاني.', 'That is too many photos at once. Wait 15 minutes and try again.'),
  bad_social: t('راجع أسماء حسابات السوشيال ميديا.', 'Check the names of the social media accounts.'),
  bad_clubs: t('راجع الأندية: كل نادي ليه اسم، والسنين مترتبة ومش في المستقبل.', 'Check the clubs: each needs a name, and years in order that are not in the future.'),
  too_many_cards: t('فتحت كروت كتير النهارده. جرّب تاني بكرة.', 'You opened many cards today. Try again tomorrow.'),
  too_many_searches: t('دوّرت كتير في وقت قصير. استنى شوية وجرّب تاني.', 'Too many searches in a short time. Wait a while and try again.'),
  too_many_reports: t(
    'بعت بلاغات كتير. استنى المراجعين يردوا عليها، وجرّب تاني بعدين. لو فيه خطر، كلّم ١٦٠٠٠.',
    'You have sent many reports. Wait for the reviewers to answer them, and try again later. If there is danger, call 16000.',
  ),
  note_needed: t('اكتب اللي حصل.', 'Write what happened.'),
  already_closed: t('البلاغ ده اتقفل قبل كده.', 'This report was already closed.'),
  own_report: t('إنت طرف في البلاغ ده، ولازم مراجع تاني يشوفه.', 'You are part of this report, so another reviewer must handle it.'),
  not_published: t('الكارت ده مش ظاهر أصلًا.', "This card isn't visible anyway."),
  bad_mandate_end: t('التفويض لازم ينتهي خلال سنة.', 'The authorisation must end within a year.'),
};

export function errorText(error: unknown): string {
  if (error instanceof Offline) return t('مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.', "Can't reach the server. Check your internet and try again.");
  if (error instanceof PasskeyProblem)
    return {
      unsupported: t('المتصفح ده قديم على مفتاح الدخول. حدّثه، أو جرّب من متصفح تاني.', 'This browser is too old for passkeys. Update it, or try another browser.'),
      stopped: t('ما كملتش. جرّب تاني، واتأكد إن الجهاز عليه قفل شاشة.', "It wasn't completed. Try again, and make sure the device has a screen lock."),
      already_here: t('الجهاز ده عليه مفتاح لحسابك قبل كده.', 'This device already has a passkey for your account.'),
    }[error.kind];
  if (error instanceof ApiError) return errors[error.code] ?? t('حصلت مشكلة عندنا. جرّب تاني بعد شوية.', 'Something went wrong on our side. Try again in a little while.');
  return t('حصلت مشكلة. جرّب تاني.', 'Something went wrong. Try again.');
}

/** Who ended an invitation, for the guardian. A coach's own words may hold another phone number, so they never get there. */
export const endedBy: Partial<Record<NonNullable<Invitation['ended_by']>, string>> = {
  coach: t('المدرب لغى الدعوة.', 'The coach cancelled the invitation.'),
  officer: t('النادي وقّف الدعوة.', 'The club stopped the invitation.'),
  reviewer: t('المراجع لغى الدعوة.', 'The reviewer cancelled the invitation.'),
};

export const whoEnded: Record<NonNullable<Invitation['ended_by']>, string> = {
  coach: t('المدرب', 'The coach'),
  officer: t('إداري النادي', 'The club officer'),
  reviewer: t('المراجع', 'A reviewer'),
  guardian: t('ولي الأمر أو اللاعب', 'The guardian or the player'),
  system: t('الموقع لوحده، لأن موافقة أو تفويض وقف', 'The site itself, because a consent or an authorisation ended'),
};

/** In place of the name, once the family is out of reach. It must not guess at why. */
export const hiddenPlayer = t('لاعب', 'A player');

// Also the reason after a block, so it must not guess at one.
export const endReasonText = (reason: string) => (reason === 'no_longer_allowed' ? t('الدعوة ما بقتش متاحة', 'The invitation is no longer available') : reason);

export const videoFailureText = (failure: string) =>
  ({
    too_long: t('الفيديوهات مع بعض أطول من الوقت المسموح.', 'The videos together are longer than the time allowed.'),
    unreadable: t('الملف مش فيديو نقدر نقراه.', "The file isn't a video we can read."),
    processing_error: t('حصلت مشكلة عندنا وإحنا بنجهّزه. ارفعه تاني.', 'Something went wrong while we prepared it. Upload it again.'),
  })[failure] ?? failure;

/** The history shows which part changed, never its value. */
export const auditWords: Words = {
  insert: t('اتضاف', 'added'),
  update: t('اتغيّر', 'changed'),
  delete: t('اتمسح', 'deleted'),
  watch: t('خد لينك يشوفه', 'was given a link to watch'),
  open: t('فتح', 'opened'),
  users: t('الحساب', 'Account'),
  mandates: t('التفويض', 'Authorisation'),
  players: t('الكارت', 'Card'),
  consents: t('الموافقة', 'Consent'),
  videos: t('الفيديو', 'Video'),
  photos: t('الصورة', 'Photo'),
  photo: t('اتعرضت له الصورة', 'was shown the photo'),
  passkeys: t('مفتاح الدخول', 'Passkey'),
  reports: t('بلاغ', 'Report'),
  blocks: t('حظر', 'Block'),
  closed_at: t('القفل', 'closing'),
  outcome: t('النتيجة', 'outcome'),
  outcome_note: t('ملاحظة القفل', 'closing note'),
  player_accounts: t('حساب اللاعب', "Player's account"),
  held: t('أسباب الانتظار', 'reasons to wait'),
  approved_at: t('موافقة ولي الأمر', "guardian's approval"),
  guardian_id: t('ولي الأمر', 'guardian'),
  relation: t('صلة القرابة', 'relation'),
  needs: t('الاحتياج', 'Need'),
  responses: t('رد المدرب', "Coach's answer"),
  invitations: t('الدعوة', 'Invitation'),
  name: t('الاسم', 'name'),
  phone: t('الموبايل', 'mobile'),
  verified_at: t('مراجعة الهوية', 'identity check'),
  suspended_at: t('الوقف', 'suspension'),
  is_reviewer: t('صفة المراجع', 'reviewer role'),
  status: t('الحالة', 'status'),
  state: t('الحالة', 'status'),
  review_note: t('ملاحظة المراجع', "reviewer's note"),
  first_name: t('الاسم الأول', 'first name'),
  birth_date: t('تاريخ الميلاد', 'date of birth'),
  category: t('الفئة', 'category'),
  position: t('المركز', 'position'),
  second_position: t('المركز التاني', 'second position'),
  no_marketing: t('من غير تسويق', 'no marketing'),
  other_positions: t('المراكز التانية', 'other positions'),
  social: t('السوشيال ميديا', 'social media'),
  clubs: t('الأندية', 'clubs'),
  height_cm: t('الطول', 'height'),
  weight_kg: t('الوزن', 'weight'),
  height_measured_on: t('تاريخ القياس', 'date measured'),
  dominant_hand: t('الإيد الأساسية', 'main hand'),
  experience: t('لعب فين', 'where they played'),
  registration: t('القيد', 'registration'),
  governorate: t('المحافظة', 'governorate'),
  travel: t('السفر', 'travel'),
  training_days: t('الأيام', 'days'),
  strengths: t('أقوى حاجة', 'strengths'),
  improving: t('بيحسّن', 'working on'),
  stats: t('الإحصائيات', 'statistics'),
  source: t('مصدر الكلام', 'source'),
  valid_until: t('مدة التفويض', 'authorisation end'),
  revoked_at: t('سحب التفويض', 'authorisation withdrawn'),
  withdrawn_at: t('سحب الموافقة', 'consent withdrawn'),
  failure: t('السبب', 'reason'),
  duration_ms: t('المدة', 'length'),
};
