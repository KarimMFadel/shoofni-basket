import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/labels.dart';
import 'package:scouting/data/language.dart';
import 'package:scouting/screens/watch.dart';
import 'package:scouting/ui/court.dart';
import 'package:scouting/ui/parts.dart';

import 'helpers.dart';

void main() {
  inBoth('a guardian adds a player, agrees, and sends a clip and the card', (tester) async {
    await openApp(tester);
    await shot(tester, '01-sign-in');
    await tester.choose('ولي أمر');
    expect(find.text(w('مازن')), findsOneWidget);
    await shot(tester, '02-players');

    await tester.choose('ضيف لاعب');
    await tester.choose('احفظ الكارت');
    expect(find.text(w('اختار المركز على الملعب')), findsWidgets);
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await tester.write('الاسم الأول', 'نور');
    await tester.choose('اختار التاريخ');
    await tester.choose('٢٠١٢');
    await tester.pressText(t('حسنًا', 'OK'));
    await tester.choose('بنين');
    final wing = find.descendant(of: find.byType(CourtPicker), matching: find.text(w('جناح')));
    await tester.scrollUntilVisible(wing, 100, scrollable: find.byType(Scrollable).first);
    await tester.ensureVisible(wing);
    await tester.pumpAndSettle();
    await tester.tap(wing);
    await tester.pumpAndSettle();
    await shot(tester, '03-form');
    await tester.write('الطول بالسنتي', '١٨١');
    await tester.write('لعب فين وفي أنهي مواسم', 'أكاديمية موسم واحد');
    await tester.choose('حر');
    await tester.scrollUntilVisible(find.text(w('يقدر يسافر لحد فين')), 200, scrollable: find.byType(Scrollable).first);
    await tester.pumpAndSettle();
    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.choose('إسكندرية');
    await tester.choose('احفظ الكارت');
    expect(find.text(w('لسه ما اتبعتش')), findsOneWidget);

    // Without the yes, neither the clip nor the card can go.
    await tester.choose('ضيف فيديو');
    expect(find.text(w('قريت وموافق')), findsOneWidget);
    await shot(tester, '04-consent');
    await tester.choose('قريت وموافق');
    await shot(tester, '05-choose-clip');
    await tester.choose('اختار من الموبايل');
    await shot(tester, '06-cut-clip');
    final mark = find.widgetWithText(ActionChip, w('تسديد'));
    await tester.ensureVisible(mark);
    await tester.pumpAndSettle();
    await tester.tap(mark);
    await tester.pumpAndSettle();
    expect(find.widgetWithText(InputChip, t('تسديد ٠:٠٠', 'Shooting 0:00')), findsOneWidget);
    await tester.choose('ماتش');
    await tester.write('رقم القميص ولونه', '٧ أزرق');
    await tester.tap(find.textContaining(t('ارفع ٠:١٢', 'Upload 0:12')));
    // Reading the file is real work, so real time has to pass as well.
    for (var i = 0; i < 5; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.textContaining(t('بنرفع', 'Uploading')), findsOneWidget);
    await shot(tester, '07-uploading');
    await tester.pump(const Duration(seconds: 5));
    await tester.pump(const Duration(seconds: 10));
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(find.text(w('المراجع وافق عليه')), findsOneWidget);
    expect(find.text(w('ظاهر للمدربين')), findsNothing); // The card itself isn't out yet.
    await tester.choose('ابعت الكارت للمراجعة');
    await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
    await tester.pumpAndSettle();
    expect(find.text(w('عند المراجع')), findsWidgets);
    await shot(tester, '08-player');
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('coach, club and guardian agree on a trial, and a change starts again', (tester) async {
    await openApp(tester);
    await tester.choose('مدرب');
    await tester.tap(find.byTooltip(w('الإشعارات')));
    await tester.pumpAndSettle();
    await tester.pressText(notices['answers_due']!);
    expect(find.text(w('مالك')), findsOneWidget); // Straight to the players who wait.
    await tester.choose('ياسين');
    await shot(tester, '24-ruler');
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -560));
    await tester.pumpAndSettle();
    await shot(tester, '25-candidate-facts');
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -3000));
    await tester.pumpAndSettle();
    await shot(tester, '26-candidate-end');
    await tester.goBack();
    await tester.goBack();
    await tester.goBack();
    await tester.choose('احتياج جديد');
    await tester.choose('صانع ألعاب');
    await shot(tester, '09-need');
    await tester.choose('بنين');
    await tester.choose('شوف اللاعيبة المناسبين');
    expect(find.text(w('سيف')), findsOneWidget);
    expect(find.text(w('ياسين')), findsNothing); // Another position.
    await shot(tester, '10-candidates');
    await tester.choose('مازن');
    await shot(tester, '11-candidate');
    await tester.pressText(t('تسديد ٠:٠٥', 'Shooting 0:05'));
    expect(player.sought.last, const Duration(milliseconds: 5200));
    await tester.choose('محتاج معلومة');
    expect(find.textContaining(t('مش بتتبعت', 'not sent')), findsOneWidget);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, w('احفظ'))).onPressed, isNull);
    await tester.enterText(find.byType(TextField), 'عايز أشوف دفاعه');
    await tester.pump();
    await tester.choose('احفظ');
    await tester.choose('أشوفه في تمرينة');
    await tester.choose('اختار اليوم والساعة');
    await tester.pressText(t('حسنًا', 'OK'));
    await tester.pressText(t('حسنًا', 'OK'));
    await tester.write('المكان بالتفصيل', 'الصالة المغطاة، بوابة ٢');
    await tester.write('مين يستلم اللاعب ويسلّمه', 'إداري السلة');
    await shot(tester, '12-invite');
    await tester.choose('ابعت الدعوة للنادي');
    await tester.goBack();
    expect(find.textContaining(t('رديت عليهم', 'Answered')), findsOneWidget);
    await tester.goBack();

    Future<void> become(String who) async {
      await tester.choose('حسابي');
      await tester.choose('خروج');
      await tester.choose(who);
    }

    await become('ولي أمر');
    await tester.choose('الدعوات');
    expect(find.text(w('مازن')), findsNothing); // The club hasn't confirmed it.
    await become('إداري النادي');
    await tester.choose('مازن');
    await shot(tester, '13-club');
    await tester.choose('أكد الدعوة عن النادي');
    await tester.choose('أيوه، النادي بيأكدها');
    expect(find.text(w('مستنية ولي الأمر')), findsOneWidget);
    await tester.goBack();
    await become('ولي أمر');
    await tester.choose('الدعوات');
    await shot(tester, '14-invitations');
    await tester.choose('مازن');
    await shot(tester, '15-guardian-invitation');
    await tester.pressText(t('موافق على تمرينة مازن', 'Yes, Mazen can go'));
    // Nobody says yes to a place or a cost they didn't see.
    final sheet = find.byType(BottomSheet);
    for (final seen in ['الصالة المغطاة، بوابة ٢', 'مفيش', 'إداري السلة']) {
      expect(find.descendant(of: sheet, matching: find.text(w(seen))), findsWidgets);
    }
    expect(tester.widget<Tick>(find.byType(Tick)).on, isFalse);
    await shot(tester, '27-confirm');
    await tester.pressText(t('أيوه، موافق على التمرينة', 'Yes, Mazen is going'));
    expect(find.text(w('مؤكدة')), findsWidgets);
    expect(find.text(w('وافق')), findsOneWidget);
    await tester.goBack();

    await become('مدرب');
    await tester.choose('الدعوات');
    await tester.choose('مازن');
    await tester.choose('غيّر الميعاد أو المكان');
    await tester.write('المكان بالتفصيل', 'ملعب تاني');
    await tester.choose('ابعت التغيير للنادي');
    await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
    await tester.pumpAndSettle();
    expect(find.text(w('مستنية تأكيد النادي')), findsOneWidget);
    await tester.goBack();
    await become('ولي أمر');
    await tester.choose('الدعوات');
    await tester.choose('مازن');
    expect(find.textContaining('ملعب تاني'), findsNothing);
    expect(find.textContaining(t('ما تروحش', "don't go")), findsWidgets);
    await shot(tester, '16-changed');
    await tester.goBack();
    await tester.tap(find.byTooltip(w('الإشعارات')));
    await tester.pumpAndSettle();
    await shot(tester, '17-notices');
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('withdrawing the consent erases the clips and the invitation', (tester) async {
    await openApp(tester);
    await tester.choose('ولي أمر');
    await tester.choose('ياسين');
    expect(find.byType(Watch), findsNothing);
    await tester.scrollUntilVisible(find.text(w('اسحب')), 200, scrollable: find.byType(Scrollable).first);
    await tester.pumpAndSettle();
    await tester.choose('اسحب');
    await tester.choose('اسحب الموافقة');
    await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
    await tester.pumpAndSettle();
    expect(find.text(w('لسه ما اتبعتش')), findsOneWidget);
    expect(find.textContaining(t('أحسن فيديو من ماتش', 'A game video is best')), findsOneWidget);
    await tester.goBack();
    await tester.choose('الدعوات');
    expect(find.text(w('اتلغت')), findsOneWidget);
  });

  inBoth('another name on a card warns that invitations may be cancelled', (tester) async {
    late Line line;
    await openApp(tester, line: (backend) => line = Line(backend));
    await tester.choose('ولي أمر');
    await tester.choose('ياسين');
    await tester.choose('عدّل');
    await tester.write('الاسم الأول', 'آدم');
    Future<void> save() async {
      await tester.tap(find.text(w('احفظ الكارت')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
    }

    await save();
    expect(find.text(w('تحفظ التغيير ده؟')), findsOneWidget);
    await shot(tester, '46-change-warning');
    final before = line.sent.length;
    await tester.choose('رجوع');
    expect(line.sent.length, before);
    await save();
    await tester.choose('احفظ');
    expect(line.sent.length, before + 1);

    await tester.choose('عدّل');
    await tester.choose('بنات');
    await save();
    expect(find.text(w('تحفظ التغيير ده؟')), findsOneWidget);
    await tester.choose('رجوع');
    await tester.choose('بنين');
    await tester.write('لعب فين وفي أنهي مواسم', 'مدرسة');
    await tester.choose('احفظ الكارت'); // Nothing that needs a call.
    expect(line.sent.length, before + 2);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a guardian reports and blocks, and the coach sees only a cancelled invitation', (tester) async {
    await openApp(tester);
    await tester.choose('ولي أمر');
    await tester.choose('الدعوات');
    await tester.choose('ياسين');
    await tester.choose('بلّغ عن مشكلة');
    await tester.choose('ابعت البلاغ');
    expect(find.text(w('اختار السبب')), findsOneWidget);
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await tester.pressText(t('المدرب', 'The coach'));
    await tester.choose('طلب فلوس');
    await shot(tester, '20-report');
    await tester.write('إيه اللي حصل (اختياري)', 'طلب ٥٠٠ جنيه قبل التمرينة');
    await tester.choose('ابعت البلاغ');
    expect(find.text(w('البلاغ وصل')), findsOneWidget);
    await shot(tester, '21-reported');
    await tester.goBack();
    await tester.choose('احظر المدرب أو النادي');
    await tester.pressText(t('نادي المثال وكل مدربينه', 'Example Club and all its coaches'));
    await shot(tester, '22-block');
    await tester.choose('احظر');
    expect(find.text(t('السبب: الدعوة ما بقتش متاحة', 'Reason: The invitation is no longer available')), findsOneWidget);
    await tester.goBack();
    await tester.choose('حسابي');
    await tester.choose('بلاغاتي والحظر');
    expect(find.text(w('نادي المثال')), findsOneWidget);
    await shot(tester, '23-my-reports');
    await tester.goBack();
    await tester.choose('خروج');
    await tester.choose('مدرب');
    await tester.tap(find.textContaining(t('جناح، من', 'Small forward, ages')).first);
    await tester.pumpAndSettle();
    expect(find.text(w('ياسين')), findsNothing);
    await tester.choose('مالك');
    await tester.choose('بلّغ عن الكارت');
    await tester.goBack();
    await tester.goBack();
    await tester.goBack();
    await tester.choose('الدعوات');
    expect(find.text(w('ياسين')), findsNothing); // The card isn't theirs to see any more, and nothing says why.
    await tester.choose('الكارت ده ما بقاش متاح');
    expect(find.text(w('اتلغت')), findsWidgets);
    expect(find.textContaining(t('السبب', 'Reason')), findsNothing);
    expect(find.textContaining(t('حظر', 'lock')), findsNothing);
    await tester.goBack();
    await tester.choose('حسابي');
    await tester.choose('خروج');
    await tester.choose('ولي أمر');
    await tester.choose('حسابي');
    await tester.choose('بلاغاتي والحظر');
    await tester.tap(find.text(w('شيل الحظر'))); // Its button waits, turning, while the question is open.
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    await tester.tap(find.widgetWithText(OutlinedButton, w('شيل الحظر')).last);
    await tester.pumpAndSettle();
    expect(find.text(w('محظورين')), findsNothing);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('every screen holds with large text', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 1.6;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openApp(tester);
    await tester.choose('مدرب');
    await tester.tap(find.textContaining(t('جناح، من', 'Small forward, ages')).first);
    await tester.pumpAndSettle();
    await tester.choose('ياسين');
    await shot(tester, '18-large-text');
    await tester.goBack();
    await tester.goBack();
    await tester.choose('الدعوات');
    await tester.choose('ياسين');
    await tester.choose('بلّغ عن مشكلة');
    await tester.goBack();
    await tester.goBack();
    await tester.choose('حسابي');
    await tester.choose('خروج');
    await tester.choose('ولي أمر');
    await tester.choose('ضيف لاعب');
    await shot(tester, '19-large-form');
  });
}
