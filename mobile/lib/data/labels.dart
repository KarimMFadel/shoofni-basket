/// Every word the server sends as a name, in Egyptian Arabic.
library;

import 'package:intl/intl.dart';

import 'api.dart';

/// Temporary: the name isn't chosen yet. To change it, change it here and in
/// `android/app/src/main/res/values/strings.xml`; a test compares the two.
const appName = 'CourtScout';

const positions = {
  'point_guard': 'صانع ألعاب',
  'shooting_guard': 'مدافع مسدد',
  'small_forward': 'جناح',
  'power_forward': 'جناح قوي',
  'center': 'ارتكاز',
};
const categories = {'boys': 'بنين', 'girls': 'بنات'};
const registrations = {'free': 'حر', 'registered': 'مقيّد', 'unsure': 'مش متأكد'};
const hands = {'right': 'اليمين', 'left': 'الشمال', 'both': 'الاتنين'};
const sources = {'player': 'كلام اللاعب', 'former_coach': 'مدرب سابق', 'match_video': 'ماتش مصوّر'};
const days = {
  'sat': 'السبت',
  'sun': 'الأحد',
  'mon': 'الاتنين',
  'tue': 'التلات',
  'wed': 'الأربع',
  'thu': 'الخميس',
  'fri': 'الجمعة',
};
const settings = {'match': 'ماتش', 'training': 'تمرين'};
const moments = {
  'with_ball': 'بالكورة',
  'without_ball': 'من غير كورة',
  'skill': 'مهارة',
  'shooting': 'تسديد',
};
const decisions = {'trial': 'أشوفه في تمرينة', 'question': 'محتاج معلومة', 'save': 'أحفظه لبعدين', 'decline': 'مش مناسب'};
const playerStatuses = {
  'draft': 'لسه ما اتبعتش',
  'in_review': 'عند المراجع',
  'published': 'ظاهر للمدربين',
  'rejected': 'محتاج تعديل',
};
const videoStatuses = {
  'uploading': 'الرفع ما كملش',
  'processing': 'بنجهّز الفيديو',
  'in_review': 'عند المراجع',
  'approved': 'ظاهر للمدربين',
  'rejected': 'المراجع رفضه',
  'failed': 'الفيديو ما نفعش',
};
const invitationStates = {
  'awaiting_club': 'مستنية تأكيد النادي',
  'awaiting_guardian': 'مستنية ولي الأمر',
  'accepted': 'مؤكدة',
  'club_declined': 'النادي ما أكدهاش',
  'guardian_declined': 'ولي الأمر اعتذر',
  'cancelled': 'اتلغت',
};
const consentTitles = {'show_profile': 'عرض الكارت والفيديو', 'ask_previous_club': 'السؤال عنه في ناديه السابق'};
const mandateKinds = {'coach': 'مدرب', 'officer': 'إداري'};
const reportAbout = {
  'coach': 'المدرب', 'officer': 'إداري النادي', 'guardian': 'ولي الأمر', 'invitation': 'تفاصيل الدعوة',
  'player_card': 'كارت لاعب', //
};
const reportReasons = {
  'money': 'طلب فلوس',
  'changed_place': 'غيّر المكان بره المنصة',
  'impersonation': 'مش هو الشخص اللي بيقول عليه',
  'behaviour': 'تصرف مش مناسب',
  'false_information': 'كلام مش صح',
  'other': 'حاجة تانية',
};
const blockWho = {'coach': 'المدرب ده', 'club': 'النادي كله'};
const notices = {
  'player_published': 'المراجع وافق على الكارت، وبقى ظاهر للمدربين',
  'player_sent_back': 'المراجع رجّع الكارت ومحتاج تعديل',
  'video_approved': 'المراجع وافق على الفيديو',
  'video_rejected': 'المراجع رفض فيديو. افتح الكارت وشوف السبب',
  'report_closed': 'المراجع خلّص مراجعة بلاغك',
  'video_failed': 'فيديو ما نفعش. افتح الكارت وشوف السبب',
  'invitation_to_confirm': 'دعوة جديدة محتاجة تأكيد النادي',
  'invitation_changed': 'ميعاد أو مكان التمرينة اتغيّر، ولازم يتأكد من تاني',
  'invitation_confirmed_by_club': 'النادي أكد دعوة لتمرينة',
  'invitation_club_declined': 'النادي ما أكدش الدعوة',
  'invitation_accepted': 'ولي الأمر وافق على التمرينة',
  'invitation_guardian_declined': 'ولي الأمر اعتذر عن التمرينة',
  'invitation_cancelled': 'دعوة اتلغت',
  'answers_due': 'وقت الرد قرّب، وفيه لاعيبة لسه ما رديتش عليهم',
  'invitation_needs_confirming_again': 'دعوة محتاجة النادي يأكدها من تاني',
};
const governorates = [
  'القاهرة', 'الجيزة', 'إسكندرية', 'القليوبية', 'الدقهلية', 'الشرقية', 'الغربية', 'المنوفية', 'البحيرة',
  'كفر الشيخ', 'دمياط', 'بورسعيد', 'الإسماعيلية', 'السويس', 'الفيوم', 'بني سويف', 'المنيا', 'أسيوط', 'سوهاج',
  'قنا', 'الأقصر', 'أسوان', 'البحر الأحمر', 'مطروح', 'الوادي الجديد', 'شمال سيناء', 'جنوب سيناء', //
];

const _errors = {
  'wrong_code': 'الكود غلط أو وقته خلص. اطلب كود جديد لو محتاج.',
  'too_many_codes': 'طلبت أكواد كتير. استنى ربع ساعة وجرّب تاني.',
  'signed_out': 'سجّل دخولك من تاني.',
  'consent_needed': 'لازم توافق على عرض الكارت الأول.',
  'consent_text_changed': 'نص الموافقة اتغيّر. اقرا النص الجديد ووافق عليه.',
  'too_many_clips': 'وصلت لأقصى عدد فيديوهات. امسح واحد الأول.',
  'too_long': 'الفيديوهات مع بعض أطول من الوقت المسموح.',
  'file_too_big': 'حجم الفيديو أكبر من المسموح. اختار جزء أقصر.',
  'already_submitted': 'الكارت اتبعت قبل كده.',
  'age_not_accepted': 'السن لازم يكون من ٦ لـ ١٧ سنة.',
  'no_mandate': 'محتاج هوية متراجعة وتفويض ساري من النادي. كلّم المراجع.',
  'own_invitation': 'حد غير المدرب لازم يأكد الدعوة عن النادي.',
  'already_invited': 'اللاعب ده عنده دعوة مفتوحة لنفس الاحتياج.',
  'invitation_changed': 'الدعوة اتغيّرت وإنت فاتحها. راجع التفاصيل الجديدة قبل ما ترد.',
  'time_has_passed': 'الميعاد لازم يكون لسه ما جاش.',
  'question_missing': 'اكتب المعلومة اللي محتاجها.',
  'nobody_to_report': 'لسه مفيش إداري رد على الدعوة دي.',
  'own_side': 'ما ينفعش تبلّغ عن نفسك.',
  'too_many_reports': 'عندك ١٠ بلاغات مفتوحة. استنى المراجع يرد عليهم. لو فيه خطر، كلّم ١٦٠٠٠.',
  'invalid_request': 'فيه بيانات مش مظبوطة. راجعها وجرّب تاني.',
  'not_found': 'الحاجة دي ما بقتش متاحة. ممكن تكون اتمسحت أو اتقفلت.',
};

String errorText(Object error) => switch (error) {
      Offline() => 'مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.',
      ApiError(:final code) => _errors[code] ?? 'حصلت مشكلة عندنا. جرّب تاني بعد شوية.',
      _ => 'حصلت مشكلة. جرّب تاني.',
    };

/// Also the reason after a block, so it must not guess at one.
String endReasonText(String reason) => reason == 'no_longer_allowed' ? 'الدعوة ما بقتش متاحة' : reason;

String videoFailureText(String failure) => switch (failure) {
      'too_long' => 'الفيديوهات مع بعض أطول من الوقت المسموح.',
      'unreadable' => 'الملف مش فيديو نقدر نقراه.',
      'processing_error' => 'حصلت مشكلة عندنا وإحنا بنجهّزه. ارفعه تاني.',
      _ => failure,
    };

/// Digits the way they are written in Egypt.
String ar(Object? value) =>
    '$value'.replaceAllMapped(RegExp('[0-9]'), (m) => String.fromCharCode(m[0]!.codeUnitAt(0) - 48 + 0x0660));

/// Turns ٠١٢ typed on an Arabic keyboard into 012.
String latinDigits(String value) => value.replaceAllMapped(RegExp('[٠-٩۰-۹]'), (m) {
      final c = m[0]!.codeUnitAt(0);
      return '${c - (c >= 0x06f0 ? 0x06f0 : 0x0660)}';
    });

String day(DateTime t) => ar(DateFormat('EEEE d MMMM', 'ar_EG').format(t));
/// The hour and its ص or م stay on one line.
String clock(DateTime t) => ar(DateFormat('h:mm a', 'ar_EG').format(t)).replaceAll(' ', '\u00A0');
String shortDate(DateTime t) => ar(DateFormat('d MMMM yyyy', 'ar_EG').format(t));
String month(DateTime t) => ar(DateFormat('MMMM yyyy', 'ar_EG').format(t));
String wireDate(DateTime t) => t.toIso8601String().substring(0, 10);
String height(int? cm) => cm == null ? 'مش معروف' : '${ar(cm)} سم';

String years(int n) => switch (n) { >= 3 && <= 10 => '${ar(n)} سنين', _ => '${ar(n)} سنة' };

/// 1:05
String minutes(Duration d) => ar('${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}');

String remaining(DateTime until) {
  final left = until.difference(DateTime.now());
  if (left.isNegative) return 'وقت الرد خلص';
  if (left.inHours >= 72) return 'باقي ${ar(left.inDays)} أيام للرد';
  if (left.inHours >= 48) return 'باقي يومين للرد';
  if (left.inHours >= 24) return 'باقي يوم للرد';
  if (left.inHours >= 11) return 'باقي ${ar(left.inHours)} ساعة للرد';
  if (left.inHours >= 3) return 'باقي ${ar(left.inHours)} ساعات للرد';
  if (left.inHours >= 1) return left.inHours == 2 ? 'باقي ساعتين للرد' : 'باقي ساعة للرد';
  return 'باقي أقل من ساعة للرد';
}

int ageOn(DateTime birth, DateTime day) {
  final hadBirthday = day.month > birth.month || day.month == birth.month && day.day >= birth.day;
  return day.year - birth.year - (hadBirthday ? 0 : 1);
}

/// 01012345678 becomes +201012345678. Returns null when it can't be a phone.
String? phoneToWire(String typed) {
  var p = latinDigits(typed).replaceAll(RegExp(r'[\s()-]'), '');
  if (p.startsWith('00')) p = '+${p.substring(2)}';
  if (RegExp(r'^01[0-9]{9}$').hasMatch(p)) p = '+2$p';
  return RegExp(r'^\+[1-9][0-9]{7,14}$').hasMatch(p) ? p : null;
}
