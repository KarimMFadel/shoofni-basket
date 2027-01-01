/// Every word the server sends as a name, in Egyptian Arabic and English. The website
/// has the same in `web/src/words.ts`.
library;

import 'package:intl/intl.dart';

import 'api.dart';
import 'language.dart';

/// Temporary: the name isn't chosen yet. To change it, change it here and in
/// `android/app/src/main/res/values/strings.xml`; a test compares the two.
const appName = 'CourtScout';

Map<String, String> get positions => {
  'point_guard': t('صانع ألعاب', 'Point guard'),
  'shooting_guard': t('مدافع مسدد', 'Shooting guard'),
  'small_forward': t('جناح', 'Small forward'),
  'power_forward': t('جناح قوي', 'Power forward'),
  'center': t('ارتكاز', 'Center'),
};
Map<String, String> get categories => {'boys': t('بنين', 'Boys'), 'girls': t('بنات', 'Girls')};
Map<String, String> get registrations => {'free': t('حر', 'Free agent'), 'registered': t('مقيّد', 'Registered'), 'unsure': t('مش متأكد', 'Not sure')};
Map<String, String> get hands => {'right': t('اليمين', 'Right'), 'left': t('الشمال', 'Left'), 'both': t('الاتنين', 'Both')};
Map<String, String> get sources => {'player': t('كلام اللاعب', 'The player'), 'former_coach': t('مدرب سابق', 'A former coach'), 'match_video': t('ماتش مصوّر', 'A recorded game')};
Map<String, String> get days => {
  'sat': t('السبت', 'Saturday'),
  'sun': t('الأحد', 'Sunday'),
  'mon': t('الاتنين', 'Monday'),
  'tue': t('التلات', 'Tuesday'),
  'wed': t('الأربع', 'Wednesday'),
  'thu': t('الخميس', 'Thursday'),
  'fri': t('الجمعة', 'Friday'),
};
Map<String, String> get settings => {'match': t('ماتش', 'Game'), 'training': t('تمرين', 'Practice')};
Map<String, String> get moments => {
  'with_ball': t('بالكورة', 'With the ball'),
  'without_ball': t('من غير كورة', 'Off the ball'),
  'skill': t('مهارة', 'Skill'),
  'shooting': t('تسديد', 'Shooting'),
};
Map<String, String> get decisions => {'trial': t('أشوفه في تمرينة', 'Invite to a tryout'), 'question': t('محتاج معلومة', 'Need more info'), 'save': t('أحفظه لبعدين', 'Save for later'), 'decline': t('مش مناسب', 'Not a fit')};
Map<String, String> get playerStatuses => {
  'draft': t('لسه ما اتبعتش', 'Not sent yet'),
  'in_review': t('عند المراجع', 'In review'),
  'published': t('ظاهر للمدربين', 'Visible to coaches'),
  'rejected': t('محتاج تعديل', 'Needs changes'),
};
Map<String, String> get videoStatuses => {
  'uploading': t('الرفع ما كملش', 'Upload not finished'),
  'processing': t('بنجهّز الفيديو', 'Preparing the video'),
  'in_review': t('عند المراجع', 'In review'),
  'approved': t('ظاهر للمدربين', 'Visible to coaches'),
  'rejected': t('المراجع رفضه', 'Not accepted by the reviewer'),
  'failed': t('الفيديو ما نفعش', "The video didn't work"),
};
Map<String, String> get invitationStates => {
  'awaiting_club': t('مستنية تأكيد النادي', 'Waiting for the club'),
  'awaiting_guardian': t('مستنية ولي الأمر', 'Waiting for the guardian'),
  'accepted': t('مؤكدة', 'Confirmed'),
  'club_declined': t('النادي ما أكدهاش', 'Not confirmed by the club'),
  'guardian_declined': t('ولي الأمر اعتذر', 'Declined by the guardian'),
  'cancelled': t('اتلغت', 'Cancelled'),
};
Map<String, String> get consentTitles => {'show_profile': t('عرض الكارت والفيديو', 'Showing the card and videos'), 'ask_previous_club': t('السؤال عنه في ناديه السابق', 'Asking the previous club')};
Map<String, String> get accountStates => {'held': t('عند المراجع', 'In review'), 'open': t('مفتوح', 'Open'), 'closed': t('مقفول', 'Closed')};
Map<String, String> get mandateKinds => {'coach': t('مدرب', 'Coach'), 'officer': t('إداري', 'Club officer')};
Map<String, String> get reportAbout => {
  'coach': t('المدرب', 'The coach'), 'officer': t('إداري النادي', 'The club officer'), 'guardian': t('ولي الأمر', 'The guardian'), 'invitation': t('تفاصيل الدعوة', 'The invitation details'),
  'player_card': t('كارت لاعب', 'A player card'), 'general': t('بلاغ عام', 'General report'), //
};
Map<String, String> get reportReasons => {
  'money': t('طلب فلوس', 'Asked for money'),
  'changed_place': t('غيّر المكان بره المنصة', 'Changed the place outside the app'),
  'impersonation': t('مش هو الشخص اللي بيقول عليه', 'Not who they say they are'),
  'behaviour': t('تصرف مش مناسب', 'Inappropriate behaviour'),
  'false_information': t('كلام مش صح', 'False information'),
  'inappropriate_content': t('محتوى مسيء أو مش لايق', 'Offensive or indecent content'),
  'other': t('حاجة تانية', 'Something else'),
};
Map<String, String> get blockWho => {'coach': t('المدرب ده', 'This coach'), 'club': t('النادي كله', 'The whole club')};
Map<String, String> get notices => {
  'player_published': t('المراجع وافق على الكارت، وبقى ظاهر للمدربين', 'The card was approved, and coaches can see it now'),
  'player_sent_back': t('المراجع رجّع الكارت ومحتاج تعديل', 'The reviewer sent the card back for changes'),
  'video_approved': t('المراجع وافق على الفيديو', 'The video was approved'),
  'video_rejected': t('المراجع رفض فيديو. افتح الكارت وشوف السبب', "A video wasn't accepted. Open the card to see why"),
  'report_closed': t('المراجع خلّص مراجعة بلاغك', 'The reviewer finished with your report'),
  'video_failed': t('فيديو ما نفعش. افتح الكارت وشوف السبب', "A video didn't work. Open the card to see why"),
  'invitation_to_confirm': t('دعوة جديدة محتاجة تأكيد النادي', 'A new invitation needs the club to confirm it'),
  'invitation_changed': t('ميعاد أو مكان التمرينة اتغيّر، ولازم يتأكد من تاني', 'The time or place of the tryout changed, and must be confirmed again'),
  'invitation_confirmed_by_club': t('النادي أكد دعوة لتمرينة', 'The club confirmed an invitation to a tryout'),
  'invitation_club_declined': t('النادي ما أكدش الدعوة', "The club didn't confirm the invitation"),
  'invitation_accepted': t('ولي الأمر وافق على التمرينة', 'The guardian accepted the tryout'),
  'invitation_guardian_declined': t('ولي الأمر اعتذر عن التمرينة', 'The guardian declined the tryout'),
  'invitation_cancelled': t('دعوة اتلغت', 'An invitation was cancelled'),
  'answers_due': t('وقت الرد قرّب، وفيه لاعيبة لسه ما رديتش عليهم', 'Time to answer is running out, and some players still have no answer'),
  'invitation_needs_confirming_again': t('دعوة محتاجة النادي يأكدها من تاني', 'An invitation needs the club to confirm it again'),
  'account_opened': t('الحساب اتفتح', 'The account is open'),
  'account_held': t('موافقة ولي الأمر عند المراجع', "The reviewer has the guardian's approval"),
  'account_refused': t('المراجع ما فتحش حساب اللاعب، وبياناته اتمسحت', "The reviewer didn't open the player's account, and its details are erased"),
  'approval_held': t('موافقة ولي أمر مستنية المراجعة على الموقع', "A guardian's approval waits for review on the website"),
  'player_account_erased': t('لاعب مسح حسابه، والكارت والفيديوهات اتمسحوا معاه', 'A player deleted their account, and the card and videos went with it'),
  'player_card_added': t('فيه كارت جديد مستني موافقتك على العرض', 'A new card waits for your agreement to show it'),
  'player_social_changed': t('اللاعب كتب أو غيّر حساب سوشيال ميديا على كارته', 'The player added or changed a social media account on their card'),
  'player_changed_card': t('اللاعب عدّل الكارت، ورجع للمراجع', 'The player changed the card, and it went back to the reviewer'),
  'invitation_without_officer': t('دعوة مستنية نادي مفيهوش حد يقدر يأكدها', 'An invitation waits for a club where nobody can confirm it'),
};
/// Kept and sent in Arabic, whatever the language on the screen.
const governorates = {
  'القاهرة': 'Cairo',
  'الجيزة': 'Giza',
  'إسكندرية': 'Alexandria',
  'القليوبية': 'Qalyubia',
  'الدقهلية': 'Dakahlia',
  'الشرقية': 'Sharqia',
  'الغربية': 'Gharbia',
  'المنوفية': 'Monufia',
  'البحيرة': 'Beheira',
  'كفر الشيخ': 'Kafr El Sheikh',
  'دمياط': 'Damietta',
  'بورسعيد': 'Port Said',
  'الإسماعيلية': 'Ismailia',
  'السويس': 'Suez',
  'الفيوم': 'Faiyum',
  'بني سويف': 'Beni Suef',
  'المنيا': 'Minya',
  'أسيوط': 'Asyut',
  'سوهاج': 'Sohag',
  'قنا': 'Qena',
  'الأقصر': 'Luxor',
  'أسوان': 'Aswan',
  'البحر الأحمر': 'Red Sea',
  'مطروح': 'Matrouh',
  'الوادي الجديد': 'New Valley',
  'شمال سيناء': 'North Sinai',
  'جنوب سيناء': 'South Sinai',
};
/// Before a child writes or films something that other people will see.
String get keepSafe => t('ما تكتبش وما تصوّرش عنوانك أو مدرستك أو أرقام تليفونات، وما تركزش على وش ولاد تانيين.',
    "Don't write or film a home address, a school or phone numbers, and don't focus on other children's faces.");

String placeName(String governorate) => t(governorate, governorates[governorate] ?? governorate);

Map<String, String> get _errors => {
  'wrong_code': t('الكود غلط أو وقته خلص. اطلب كود جديد لو محتاج.', 'The code is wrong or has expired. Ask for a new one if you need it.'),
  'too_many_codes': t('طلبت أكواد كتير. استنى ربع ساعة وجرّب تاني.', 'Too many codes requested. Wait 15 minutes and try again.'),
  'signed_out': t('سجّل دخولك من تاني.', 'Please sign in again.'),
  'consent_needed': t('لازم ولي الأمر يوافق على عرض الكارت الأول.', 'The guardian needs to agree to showing the card first.'),
  'consent_text_changed': t('نص الموافقة اتغيّر. اقرا النص الجديد ووافق عليه.', 'The consent text has changed. Read the new one and agree to it.'),
  'key_reused': t('حصل لخبطة في الطلب. جرّب تاني.', 'That request got mixed up. Try again.'),
  'too_many_clips': t('وصلت لأقصى عدد فيديوهات. امسح واحد الأول.', 'You have the most videos allowed. Delete one first.'),
  'too_long': t('الفيديوهات مع بعض أطول من الوقت المسموح.', 'The videos together are longer than the time allowed.'),
  'file_too_big': t('حجم الفيديو أكبر من المسموح. اختار جزء أقصر.', 'The video file is too big. Choose a shorter part.'),
  'already_submitted': t('الكارت اتبعت قبل كده.', 'The card was already sent.'),
  'age_not_accepted': t('السن لازم يكون من ٦ لـ ١٧ سنة.', 'The age must be from 6 to 17.'),
  'no_mandate': t('محتاج هوية متراجعة وتفويض ساري من النادي. كلّم المراجع.', 'This needs a checked identity and a current club authorisation. Contact the reviewer.'),
  'own_invitation': t('حد غير المدرب لازم يأكد الدعوة عن النادي.', 'Someone other than the coach must confirm the invitation for the club.'),
  'already_invited': t('اللاعب ده عنده دعوة مفتوحة لنفس الاحتياج.', 'This player already has an open invitation for the same need.'),
  'invitation_changed': t('الدعوة اتغيّرت وإنت فاتحها. راجع التفاصيل الجديدة قبل ما ترد.', 'The invitation changed while you had it open. Check the new details before you answer.'),
  'time_has_passed': t('الميعاد لازم يكون لسه ما جاش.', 'The time must be in the future.'),
  'time_too_far': t('الميعاد لازم يكون في خلال سنة.', 'The time must be within a year.'),
  'too_many_players': t('وصلت لأكبر عدد لاعيبة للحساب الواحد.', 'This account has the most players it can have.'),
  'guardian_approval_needed': t('الحساب لسه مستني موافقة ولي الأمر.', "The account still waits for the guardian's approval."),
  'account_closed': t('الحساب مقفول دلوقتي. اتكلم مع ولي أمرك.', 'The account is closed for now. Talk to your guardian.'),
  'guardian_only': t('ولي الأمر بس اللي يقدر يعمل ده.', 'Only the guardian can do this.'),
  'guardian_must_start': t('في السن ده ولي الأمر هو اللي بيعمل الحساب ويضيف اللاعب.', 'At this age the guardian opens the account and adds the player.'),
  'request_over': t('وقت الطلب خلص من غير رد. اتكلم مع ولي أمرك، وتقدر تبدأ من جديد.', 'The request ran out without an answer. Talk to your guardian, and you can start again.'),
  'same_phone': t('رقم ولي الأمر لازم يكون غير رقمك.', "The guardian's number must be different from yours."),
  'same_guardian_phone': t('ده نفس الرقم المكتوب.', 'This is the number that is there already.'),
  'bad_name': t('اكتب الاسم حروف بس.', 'Write the name with letters only.'),
  'approval_held': t('المراجع بيبص على موافقتك الأول. تقدر تضيف لاعب بعد ما يخلّص.', 'The reviewer looks at your approval first. You can add a player after that.'),
  'phone_taken': t('الرقم ده ليه حساب. ارجع وسجّل دخولك بيه.', 'This number already has an account. Go back and sign in with it.'),
  'signup_refused': t('مش هينفع تفتح حساب بالرقم ده دلوقتي.', "An account can't be opened with this number now."),
  'not_waiting': t('الحساب ده ما بقاش مستني رد. اسحب الصفحة لتحت عشان تتحدّث.', 'This account is no longer waiting. Pull the page down to refresh it.'),
  'already_corrected': t('الرقم اتصحح مرة قبل كده. الغي الطلب وابدأ من جديد.', 'The number was already corrected once. Cancel the request and start again.'),
  'too_soon': t('استنى شوية قبل ما تطلب رسالة تانية.', 'Wait a while before asking for another message.'),
  'share_link_instead': t('مش هنقدر نبعت رسالة دلوقتي. ابعت الرابط بنفسك.', "We can't send a message now. Send the link yourself."),
  'card_exists': t('الكارت اتعمل خلاص. التعديل بيبقى منه.', 'There is already a card. Make changes there.'),
  'last_reviewer': t('إنت آخر مراجع. لازم يبقى فيه مراجع تاني الأول.', 'You are the last reviewer. There must be another one first.'),
  'question_missing': t('اكتب المعلومة اللي محتاجها.', 'Write what you need to know.'),
  'nobody_to_report': t('لسه مفيش إداري رد على الدعوة دي.', 'No club officer has answered this invitation yet.'),
  'note_needed': t('اكتب اللي حصل.', 'Tell us what happened.'),
  'own_side': t('ما ينفعش تبلّغ عن نفسك.', "You can't report yourself."),
  'too_many_reports': t('بعت بلاغات كتير. استنى المراجعين يردوا عليها، وجرّب تاني بعدين. لو فيه خطر، كلّم ١٦٠٠٠.', 'You have sent many reports. Wait for the reviewers to answer them, and try again later. If there is danger, call 16000.'),
  'invalid_request': t('فيه بيانات مش مظبوطة. راجعها وجرّب تاني.', 'Some details are not right. Check them and try again.'),
  'not_found': t('الحاجة دي ما بقتش متاحة. ممكن تكون اتمسحت أو اتقفلت.', 'This is no longer available. It may have been deleted or closed.'),
};

String errorText(Object error) => switch (error) {
      Offline() => t('مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.', "Can't reach the server. Check your internet and try again."),
      ApiError(:final code) => _errors[code] ?? t('حصلت مشكلة عندنا. جرّب تاني بعد شوية.', 'Something went wrong on our side. Try again in a little while.'),
      _ => t('حصلت مشكلة. جرّب تاني.', 'Something went wrong. Try again.'),
    };

/// Also the reason after a block, so it must not guess at one.
String endReasonText(String reason) =>
    reason == 'no_longer_allowed' ? t('الدعوة ما بقتش متاحة', 'The invitation is no longer available') : reason;

/// The coach's form starts with "none", in the coach's language. Everyone reads it in their own.
String costText(String note) => const {'مفيش', 'None'}.contains(note.trim()) ? t('مفيش', 'None') : note;

String videoFailureText(String failure) => switch (failure) {
      'too_long' => _errors['too_long']!,
      'unreadable' => t('الملف مش فيديو نقدر نقراه.', "The file isn't a video we can read."),
      'processing_error' =>
        t('حصلت مشكلة عندنا وإحنا بنجهّزه. ارفعه تاني.', 'Something went wrong while we prepared it. Upload it again.'),
      _ => failure,
    };

/// Digits the way they are written in the language on the screen: ١٢ or 12.
String digits(Object? value) => t(arabicDigits(value), '$value');

String arabicDigits(Object? value) =>
    '$value'.replaceAllMapped(RegExp('[0-9]'), (m) => String.fromCharCode(m[0]!.codeUnitAt(0) - 48 + 0x0660));

/// Turns ٠١٢ typed on an Arabic keyboard into 012.
String latinDigits(String value) => value.replaceAllMapped(RegExp('[٠-٩۰-۹]'), (m) {
      final c = m[0]!.codeUnitAt(0);
      return '${c - (c >= 0x06f0 ? 0x06f0 : 0x0660)}';
    });

String _date(String shape, DateTime time) => digits(DateFormat(shape, t('ar_EG', 'en_GB')).format(time));
String day(DateTime time) => _date('EEEE d MMMM', time);
/// The hour and its ص or م stay on one line.
String clock(DateTime time) => _date('h:mm a', time).replaceAll(' ', '\u00A0');
String shortDate(DateTime time) => _date('d MMMM yyyy', time);
String month(DateTime time) => _date('MMMM yyyy', time);
String wireDate(DateTime time) => time.toIso8601String().substring(0, 10);
String height(int? cm) => cm == null ? t('مش معروف', 'Not known') : '${digits(cm)} ${t('سم', 'cm')}';

String years(int n) => t('${digits(n)} ${n >= 3 && n <= 10 ? 'سنين' : 'سنة'}', '$n years');

/// 1:05
String minutes(Duration d) => digits('${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}');

String remaining(DateTime until) {
  final left = until.difference(DateTime.now()), hours = left.inHours, days = left.inDays;
  if (left.isNegative) return t('وقت الرد خلص', 'Time to answer is over');
  if (hours < 1) return t('باقي أقل من ساعة للرد', 'Less than an hour left to answer');
  final arabic = switch (hours) {
    >= 72 => '${digits(days)} أيام',
    >= 48 => 'يومين',
    >= 24 => 'يوم',
    >= 11 => '${digits(hours)} ساعة',
    >= 3 => '${digits(hours)} ساعات',
    2 => 'ساعتين',
    _ => 'ساعة',
  };
  final (n, unit) = hours >= 24 ? (days, 'day') : (hours, 'hour');
  return t('باقي $arabic للرد', '$n $unit${n == 1 ? '' : 's'} left to answer');
}

int ageOn(DateTime birth, DateTime day) {
  final hadBirthday = day.month > birth.month || day.month == birth.month && day.day >= birth.day;
  return day.year - birth.year - (hadBirthday ? 0 : 1);
}

/// 01012345678 becomes +201012345678. Returns null when it can't be a phone.
/// A player's first name goes into a message, so the server takes no links or numbers in it.
bool isName(String typed) => RegExp(r"^[\p{L}\p{M} '’-]*\p{L}[\p{L}\p{M} '’-]*$", unicode: true).hasMatch(typed.trim());

String? phoneToWire(String typed) {
  var p = latinDigits(typed).replaceAll(RegExp(r'[\s()-]'), '');
  if (p.startsWith('00')) p = '+${p.substring(2)}';
  if (RegExp(r'^01[0-9]{9}$').hasMatch(p)) p = '+2$p';
  return RegExp(r'^\+201[0-9]{9}$').hasMatch(p) ? p : null; // The trial is in Egypt only.
}
