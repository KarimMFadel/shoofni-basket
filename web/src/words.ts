/** Every word the server sends as a name, in Egyptian Arabic. The app has the same in labels.dart. */
import { PasskeyProblem } from './passkey';
import { ApiError, Offline, type Block, type ReportAbout, type ReportReason, type Decision, type Invitation, type Mandate, type Player } from './api';

/** No name is chosen yet. This is a placeholder, and index.html repeats it. */
export const siteName = 'منصة السلة';

export type Tone = 'quiet' | 'good' | 'wait' | 'bad';
export type Words = Readonly<Record<string, string>>;

export const modes = { device: 'زي الجهاز', dark: 'غامق', light: 'فاتح' } as const;

export const positions = {
  point_guard: 'صانع ألعاب',
  shooting_guard: 'مدافع مسدد',
  small_forward: 'جناح',
  power_forward: 'جناح قوي',
  center: 'ارتكاز',
} as const;
export const categories = { boys: 'بنين', girls: 'بنات' } as const;
export const registrations = { free: 'حر', registered: 'مقيّد', unsure: 'مش متأكد' } as const;
export const hands = { right: 'اليمين', left: 'الشمال', both: 'الاتنين' } as const;
export const sources = { player: 'كلام اللاعب', former_coach: 'مدرب سابق', match_video: 'ماتش مصوّر' } as const;
export const days = {
  sat: 'السبت',
  sun: 'الأحد',
  mon: 'الاتنين',
  tue: 'التلات',
  wed: 'الأربع',
  thu: 'الخميس',
  fri: 'الجمعة',
} as const;
export const settings = { match: 'ماتش', training: 'تمرين' } as const;
export const moments = { with_ball: 'بالكورة', without_ball: 'من غير كورة', skill: 'مهارة', shooting: 'تسديد' } as const;
export const decisions: Record<Decision, string> = {
  trial: 'أشوفه في تمرينة',
  question: 'محتاج معلومة',
  save: 'أحفظه لبعدين',
  decline: 'مش مناسب',
};
export const decisionTones: Record<Decision, Tone> = { trial: 'good', question: 'wait', save: 'quiet', decline: 'bad' };
export const playerStatuses: Record<Player['status'], string> = {
  draft: 'لسه ما اتبعتتش',
  in_review: 'عند المراجع',
  published: 'ظاهرة للمدربين',
  rejected: 'محتاجة تعديل',
};
export const playerTones: Record<Player['status'], Tone> = { draft: 'quiet', in_review: 'wait', published: 'good', rejected: 'bad' };
export const videoStatuses: Words = {
  uploading: 'الرفع ما كملش',
  processing: 'بنجهّز الفيديو',
  in_review: 'عند المراجع',
  approved: 'ظاهر للمدربين',
  rejected: 'المراجع رفضه',
  failed: 'الفيديو ما نفعش',
};
export const invitationStates: Record<Invitation['state'], string> = {
  awaiting_club: 'مستنية تأكيد النادي',
  awaiting_guardian: 'مستنية ولي الأمر',
  accepted: 'مؤكدة',
  club_declined: 'النادي ما أكدهاش',
  guardian_declined: 'ولي الأمر اعتذر',
  cancelled: 'اتلغت',
};
export const invitationTones: Record<Invitation['state'], Tone> = {
  awaiting_club: 'wait',
  awaiting_guardian: 'wait',
  accepted: 'good',
  club_declined: 'bad',
  guardian_declined: 'bad',
  cancelled: 'bad',
};
export const consentTitles = { show_profile: 'عرض البطاقة والفيديو', ask_previous_club: 'السؤال عنه في ناديه السابق' } as const;
export const mandateKinds: Record<Mandate['kind'], string> = { coach: 'مدرب', officer: 'إداري' };
export const reportAbout: Record<ReportAbout, string> = {
  coach: 'المدرب',
  officer: 'إداري النادي',
  guardian: 'ولي الأمر',
  invitation: 'تفاصيل الدعوة',
  player_card: 'بطاقة لاعب',
};
export const reportReasons: Record<ReportReason, string> = {
  money: 'طلب فلوس',
  changed_place: 'غيّر المكان بره المنصة',
  impersonation: 'مش هو الشخص اللي بيقول عليه',
  behaviour: 'تصرف مش مناسب',
  false_information: 'كلام مش صح',
  other: 'حاجة تانية',
};
export const blockWho: Record<Block['who'], string> = { coach: 'المدرب ده', club: 'النادي كله' };
export const reportOutcomes = { acted: 'اتاخد إجراء', no_action: 'من غير إجراء' } as const;
export const notices: Words = {
  report_opened: 'بلاغ جديد محتاج مراجعة',
  report_closed: 'المراجع خلّص مراجعة بلاغك',
  player_published: 'المراجع وافق على البطاقة، وبقت ظاهرة للمدربين',
  player_sent_back: 'المراجع رجّع البطاقة ومحتاجة تعديل',
  video_approved: 'المراجع وافق على الفيديو',
  video_rejected: 'المراجع رفض فيديو. افتح البطاقة وشوف السبب',
  video_failed: 'فيديو ما نفعش. افتح البطاقة وشوف السبب',
  invitation_to_confirm: 'دعوة جديدة محتاجة تأكيد النادي',
  invitation_changed: 'ميعاد أو مكان التمرينة اتغيّر، ولازم يتأكد من تاني',
  invitation_confirmed_by_club: 'النادي أكد دعوة لتمرينة',
  invitation_club_declined: 'النادي ما أكدش الدعوة',
  invitation_accepted: 'ولي الأمر وافق على التمرينة',
  invitation_guardian_declined: 'ولي الأمر اعتذر عن التمرينة',
  invitation_cancelled: 'دعوة اتلغت',
  invitation_needs_confirming_again: 'دعوة محتاجة النادي يأكدها من تاني',
};
export const governorates = [
  'القاهرة', 'الجيزة', 'إسكندرية', 'القليوبية', 'الدقهلية', 'الشرقية', 'الغربية', 'المنوفية', 'البحيرة',
  'كفر الشيخ', 'دمياط', 'بورسعيد', 'الإسماعيلية', 'السويس', 'الفيوم', 'بني سويف', 'المنيا', 'أسيوط', 'سوهاج',
  'قنا', 'الأقصر', 'أسوان', 'البحر الأحمر', 'مطروح', 'الوادي الجديد', 'شمال سيناء', 'جنوب سيناء',
];

const errors: Words = {
  wrong_code: 'الكود غلط أو وقته خلص. اطلب كود جديد لو محتاج.',
  too_many_codes: 'طلبت أكواد كتير. استنى ربع ساعة وجرّب تاني.',
  signed_out: 'سجّل دخولك من تاني.',
  consent_needed: 'لازم توافق على عرض البطاقة الأول.',
  consent_text_changed: 'نص الموافقة اتغيّر. اقرا النص الجديد ووافق عليه.',
  too_many_clips: 'وصلت لأقصى عدد فيديوهات. امسح واحد الأول.',
  too_long: 'الفيديوهات مع بعض أطول من الوقت المسموح.',
  file_too_big: 'حجم الفيديو أكبر من المسموح. اختار جزء أقصر.',
  already_submitted: 'البطاقة اتبعتت قبل كده.',
  age_not_accepted: 'السن لازم يكون من ٦ لـ ١٧ سنة.',
  no_mandate: 'محتاج هوية متراجعة وتفويض ساري من النادي. كلّم المراجع.',
  own_invitation: 'حد غير المدرب لازم يأكد الدعوة عن النادي.',
  already_invited: 'اللاعب ده عنده دعوة مفتوحة لنفس الاحتياج.',
  invitation_changed: 'الدعوة اتغيّرت وإنت فاتحها. راجع التفاصيل الجديدة قبل ما ترد.',
  time_has_passed: 'الميعاد لازم يكون لسه ما جاش.',
  question_missing: 'اكتب المعلومة اللي محتاجها.',
  invalid_request: 'فيه بيانات مش مظبوطة. راجعها وجرّب تاني.',
  not_found: 'الحاجة دي ما بقتش متاحة. ممكن تكون اتمسحت أو اتقفلت.',
  forbidden: 'الصفحة دي مش متاحة لحسابك.',
  phone_taken: 'الرقم ده عنده حساب قبل كده.',
  own_account: 'ما ينفعش توقف حسابك إنت.',
  reason_needed: 'اكتب السبب عشان ولي الأمر يعرف يصلّحه.',
  not_in_review: 'حد راجعها قبلك، أو ولي الأمر غيّرها.',
  second_step_needed: 'استخدم مفتاح الدخول الأول.',
  enrol_code_needed: 'الكود غلط أو وقته خلص. اطلب كود جديد من المسؤول عن السيرفر.',
  passkey_failed: 'المفتاح ما نفعش. جرّب تاني.',
  no_passkey: 'مفيش مفتاح دخول على الحساب ده.',
  last_passkey: 'ده آخر مفتاح. ضيف واحد تاني قبل ما تمسحه.',
  nobody_to_report: 'لسه مفيش إداري رد على الدعوة دي.',
  own_side: 'ما ينفعش تبلّغ عن نفسك.',
  too_many_reports: 'عندك ١٠ بلاغات مفتوحة. استنى المراجع يرد عليهم. لو فيه خطر، كلّم ١٦٠٠٠.',
  already_closed: 'البلاغ ده اتقفل قبل كده.',
  own_report: 'البلاغ ده عنك، ولازم مراجع تاني يشوفه.',
  not_published: 'البطاقة دي مش ظاهرة أصلًا.',
  bad_mandate_end: 'التفويض لازم ينتهي خلال سنة.',
};

export function errorText(error: unknown): string {
  if (error instanceof Offline) return 'مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.';
  if (error instanceof PasskeyProblem)
    return {
      unsupported: 'المتصفح ده قديم على مفتاح الدخول. حدّثه، أو جرّب من متصفح تاني.',
      stopped: 'ما كملتش. جرّب تاني، واتأكد إن الجهاز عليه قفل شاشة.',
      already_here: 'الجهاز ده عليه مفتاح لحسابك قبل كده.',
    }[error.kind];
  if (error instanceof ApiError) return errors[error.code] ?? 'حصلت مشكلة عندنا. جرّب تاني بعد شوية.';
  return 'حصلت مشكلة. جرّب تاني.';
}

// Also the reason after a block, so it must not guess at one.
export const endReasonText = (reason: string) =>
  reason === 'no_longer_allowed' ? 'الدعوة ما بقتش متاحة' : reason;

export const videoFailureText = (failure: string) =>
  ({
    too_long: 'الفيديوهات مع بعض أطول من الوقت المسموح.',
    unreadable: 'الملف مش فيديو نقدر نقراه.',
    processing_error: 'حصلت مشكلة عندنا وإحنا بنجهّزه. ارفعه تاني.',
  })[failure] ?? failure;

/** The history shows which part changed, never its value. */
export const auditWords: Words = {
  insert: 'اتضاف', update: 'اتغيّر', delete: 'اتمسح',
  users: 'الحساب', mandates: 'التفويض', players: 'البطاقة', consents: 'الموافقة', videos: 'الفيديو',
  passkeys: 'مفتاح الدخول', reports: 'بلاغ', blocks: 'حظر', closed_at: 'القفل', outcome: 'النتيجة', outcome_note: 'ملاحظة القفل',
  needs: 'الاحتياج', responses: 'رد المدرب', invitations: 'الدعوة',
  name: 'الاسم', phone: 'الموبايل', verified_at: 'مراجعة الهوية', suspended_at: 'الوقف', is_reviewer: 'صفة المراجع',
  status: 'الحالة', state: 'الحالة', review_note: 'ملاحظة المراجع', first_name: 'الاسم الأول', birth_date: 'تاريخ الميلاد',
  category: 'الفئة', position: 'المركز', second_position: 'المركز التاني', height_cm: 'الطول', height_measured_on: 'تاريخ القياس',
  dominant_hand: 'الإيد الأساسية', experience: 'لعب فين', registration: 'القيد', governorate: 'المحافظة', travel: 'السفر',
  training_days: 'الأيام', strengths: 'أقوى حاجة', improving: 'بيحسّن', stats: 'الإحصائيات', source: 'مصدر الكلام',
  valid_until: 'مدة التفويض', revoked_at: 'سحب التفويض', withdrawn_at: 'سحب الموافقة', failure: 'السبب', duration_ms: 'المدة',
};
