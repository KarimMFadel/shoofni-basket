import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/labels.dart';
import 'package:scouting/screens/watch.dart';
import 'package:scouting/ui/court.dart';
import 'package:scouting/ui/parts.dart';

import 'helpers.dart';

void main() {
  testWidgets('a guardian adds a player, agrees, and sends a clip and the card', (t) async {
    await openApp(t);
    await shot(t, '01-sign-in');
    await t.choose('ولي أمر');
    expect(find.text('مازن'), findsOneWidget);
    await shot(t, '02-players');

    await t.choose('ضيف لاعب');
    await t.choose('احفظ الكارت');
    expect(find.text('اختار المركز على الملعب'), findsWidgets);
    await t.pump(const Duration(seconds: 5));
    await t.pumpAndSettle();
    await t.write('الاسم الأول', 'نور');
    await t.choose('اختار التاريخ');
    await t.choose('٢٠١٢');
    await t.choose('حسنًا');
    await t.choose('بنين');
    final wing = find.descendant(of: find.byType(CourtPicker), matching: find.text('جناح'));
    await t.scrollUntilVisible(wing, 100, scrollable: find.byType(Scrollable).first);
    await t.ensureVisible(wing);
    await t.pumpAndSettle();
    await t.tap(wing);
    await t.pumpAndSettle();
    await shot(t, '03-form');
    await t.write('الطول بالسنتي', '١٨١');
    await t.write('لعب فين وفي أنهي مواسم', 'أكاديمية موسم واحد');
    await t.choose('حر');
    await t.scrollUntilVisible(find.text('يقدر يسافر لحد فين'), 200, scrollable: find.byType(Scrollable).first);
    await t.pumpAndSettle();
    await t.tap(find.byType(DropdownButtonFormField<String>));
    await t.pumpAndSettle();
    await t.choose('إسكندرية');
    await t.choose('احفظ الكارت');
    expect(find.text('لسه ما اتبعتش'), findsOneWidget);

    // Without the yes, neither the clip nor the card can go.
    await t.choose('ضيف فيديو');
    expect(find.text('قريت وموافق'), findsOneWidget);
    await shot(t, '04-consent');
    await t.choose('قريت وموافق');
    await shot(t, '05-choose-clip');
    await t.choose('اختار من الموبايل');
    await shot(t, '06-cut-clip');
    final mark = find.widgetWithText(ActionChip, 'تسديد');
    await t.ensureVisible(mark);
    await t.pumpAndSettle();
    await t.tap(mark);
    await t.pumpAndSettle();
    expect(find.widgetWithText(InputChip, 'تسديد ٠:٠٠'), findsOneWidget);
    await t.choose('ماتش');
    await t.write('رقم القميص ولونه', '٧ أزرق');
    await t.tap(find.textContaining('ارفع ٠:١٢'));
    // Reading the file is real work, so real time has to pass as well.
    for (var i = 0; i < 5; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await t.pump(const Duration(milliseconds: 100));
    }
    expect(find.textContaining('بنرفع'), findsOneWidget);
    await shot(t, '07-uploading');
    await t.pump(const Duration(seconds: 5));
    await t.pump(const Duration(seconds: 10));
    await t.pump(const Duration(seconds: 5));
    await t.pumpAndSettle();
    expect(find.text('ظاهر للمدربين'), findsOneWidget);
    await t.choose('ابعت الكارت للمراجعة');
    await t.drag(find.byType(Scrollable).first, const Offset(0, 3000));
    await t.pumpAndSettle();
    expect(find.text('عند المراجع'), findsWidgets);
    await shot(t, '08-player');
    await t.pump(const Duration(seconds: 20));
  });

  testWidgets('coach, club and guardian agree on a trial, and a change starts again', (t) async {
    await openApp(t);
    await t.choose('مدرب');
    await t.tap(find.byTooltip('الإشعارات'));
    await t.pumpAndSettle();
    await t.choose(notices['answers_due']!);
    expect(find.text('مالك'), findsOneWidget); // Straight to the players who wait.
    await t.choose('ياسين');
    await shot(t, '24-ruler');
    await t.drag(find.byType(Scrollable).first, const Offset(0, -560));
    await t.pumpAndSettle();
    await shot(t, '25-candidate-facts');
    await t.drag(find.byType(Scrollable).first, const Offset(0, -3000));
    await t.pumpAndSettle();
    await shot(t, '26-candidate-end');
    await t.goBack();
    await t.goBack();
    await t.goBack();
    await t.choose('احتياج جديد');
    await t.choose('صانع ألعاب');
    await shot(t, '09-need');
    await t.choose('بنين');
    await t.choose('شوف اللاعيبة المناسبين');
    expect(find.text('سيف'), findsOneWidget);
    expect(find.text('ياسين'), findsNothing); // Another position.
    await shot(t, '10-candidates');
    await t.choose('مازن');
    await shot(t, '11-candidate');
    await t.choose('تسديد ٠:٠٥');
    expect(player.sought.last, const Duration(milliseconds: 5200));
    await t.choose('محتاج معلومة');
    expect(find.textContaining('مش بتتبعت'), findsOneWidget);
    expect(t.widget<FilledButton>(find.widgetWithText(FilledButton, 'احفظ')).onPressed, isNull);
    await t.enterText(find.byType(TextField), 'عايز أشوف دفاعه');
    await t.pump();
    await t.choose('احفظ');
    await t.choose('أشوفه في تمرينة');
    await t.choose('اختار اليوم والساعة');
    await t.choose('حسنًا');
    await t.choose('حسنًا');
    await t.write('المكان بالتفصيل', 'الصالة المغطاة، بوابة ٢');
    await t.write('مين يستلم اللاعب ويسلّمه', 'إداري السلة');
    await shot(t, '12-invite');
    await t.choose('ابعت الدعوة للنادي');
    await t.goBack();
    expect(find.textContaining('رديت عليهم'), findsOneWidget);
    await t.goBack();

    Future<void> become(String who) async {
      await t.choose('حسابي');
      await t.choose('خروج');
      await t.choose(who);
    }

    await become('ولي أمر');
    await t.choose('الدعوات');
    expect(find.text('مازن'), findsNothing); // The club hasn't confirmed it.
    await become('إداري النادي');
    await t.choose('مازن');
    await shot(t, '13-club');
    await t.choose('أكد الدعوة عن النادي');
    await t.choose('أيوه، النادي بيأكدها');
    expect(find.text('مستنية ولي الأمر'), findsOneWidget);
    await t.goBack();
    await become('ولي أمر');
    await t.choose('الدعوات');
    await shot(t, '14-invitations');
    await t.choose('مازن');
    await shot(t, '15-guardian-invitation');
    await t.choose('موافق إن مازن يروح');
    // Nobody says yes to a place or a cost they didn't see.
    final sheet = find.byType(BottomSheet);
    for (final seen in ['الصالة المغطاة، بوابة ٢', 'مفيش', 'إداري السلة']) {
      expect(find.descendant(of: sheet, matching: find.text(seen)), findsWidgets);
    }
    expect(t.widget<Tick>(find.byType(Tick)).on, isFalse);
    await shot(t, '27-confirm');
    await t.choose('أيوه، مازن هيروح');
    expect(find.text('مؤكدة'), findsOneWidget);
    await t.goBack();

    await become('مدرب');
    await t.choose('الدعوات');
    await t.choose('مازن');
    await t.choose('غيّر الميعاد أو المكان');
    await t.write('المكان بالتفصيل', 'ملعب تاني');
    await t.choose('ابعت التغيير للنادي');
    await t.drag(find.byType(Scrollable).first, const Offset(0, 3000));
    await t.pumpAndSettle();
    expect(find.text('مستنية تأكيد النادي'), findsOneWidget);
    await t.goBack();
    await become('ولي أمر');
    await t.choose('الدعوات');
    await t.choose('مازن');
    expect(find.textContaining('ملعب تاني'), findsNothing);
    expect(find.textContaining('ما تروحش'), findsWidgets);
    await shot(t, '16-changed');
    await t.goBack();
    await t.tap(find.byTooltip('الإشعارات'));
    await t.pumpAndSettle();
    await shot(t, '17-notices');
    await t.pump(const Duration(seconds: 20));
  });

  testWidgets('withdrawing the consent erases the clips and the invitation', (t) async {
    await openApp(t);
    await t.choose('ولي أمر');
    await t.choose('ياسين');
    expect(find.byType(Watch), findsNothing);
    await t.scrollUntilVisible(find.text('اسحب'), 200, scrollable: find.byType(Scrollable).first);
    await t.pumpAndSettle();
    await t.choose('اسحب');
    await t.choose('اسحب الموافقة');
    await t.drag(find.byType(Scrollable).first, const Offset(0, 3000));
    await t.pumpAndSettle();
    expect(find.text('لسه ما اتبعتش'), findsOneWidget);
    expect(find.textContaining('أحسن فيديو من ماتش'), findsOneWidget);
    await t.goBack();
    await t.choose('الدعوات');
    expect(find.text('اتلغت'), findsOneWidget);
  });

  testWidgets('a guardian reports and blocks, and the coach sees only a cancelled invitation', (t) async {
    await openApp(t);
    await t.choose('ولي أمر');
    await t.choose('الدعوات');
    await t.choose('ياسين');
    await t.choose('بلّغ عن مشكلة');
    await t.choose('ابعت البلاغ');
    expect(find.text('اختار السبب'), findsOneWidget);
    await t.pump(const Duration(seconds: 5));
    await t.pumpAndSettle();
    await t.choose('المدرب');
    await t.choose('طلب فلوس');
    await shot(t, '20-report');
    await t.write('إيه اللي حصل (اختياري)', 'طلب ٥٠٠ جنيه قبل التمرينة');
    await t.choose('ابعت البلاغ');
    expect(find.text('البلاغ وصل'), findsOneWidget);
    await shot(t, '21-reported');
    await t.goBack();
    await t.choose('احظر المدرب أو النادي');
    await t.choose('نادي المثال وكل مدربينه');
    await shot(t, '22-block');
    await t.choose('احظر');
    expect(find.text('السبب: الدعوة ما بقتش متاحة'), findsOneWidget);
    await t.goBack();
    await t.choose('حسابي');
    await t.choose('بلاغاتي والحظر');
    expect(find.text('نادي المثال'), findsOneWidget);
    await shot(t, '23-my-reports');
    await t.goBack();
    await t.choose('خروج');
    await t.choose('مدرب');
    await t.tap(find.textContaining('جناح، من').first);
    await t.pumpAndSettle();
    expect(find.text('ياسين'), findsNothing);
    await t.choose('مالك');
    await t.choose('بلّغ عن الكارت');
    await t.goBack();
    await t.goBack();
    await t.goBack();
    await t.choose('الدعوات');
    await t.choose('ياسين');
    expect(find.text('اتلغت'), findsWidgets);
    expect(find.textContaining('السبب'), findsNothing);
    expect(find.textContaining('حظر'), findsNothing);
    await t.goBack();
    await t.choose('حسابي');
    await t.choose('خروج');
    await t.choose('ولي أمر');
    await t.choose('حسابي');
    await t.choose('بلاغاتي والحظر');
    await t.tap(find.text('شيل الحظر')); // Its button waits, turning, while the question is open.
    await t.pump();
    await t.pump(const Duration(milliseconds: 500));
    await t.tap(find.widgetWithText(OutlinedButton, 'شيل الحظر').last);
    await t.pumpAndSettle();
    expect(find.text('محظورين'), findsNothing);
    await t.pump(const Duration(seconds: 20));
  });

  testWidgets('every screen holds with large text', (t) async {
    t.platformDispatcher.textScaleFactorTestValue = 1.6;
    addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
    await openApp(t);
    await t.choose('مدرب');
    await t.tap(find.textContaining('جناح، من').first);
    await t.pumpAndSettle();
    await t.choose('ياسين');
    await shot(t, '18-large-text');
    await t.goBack();
    await t.goBack();
    await t.choose('الدعوات');
    await t.choose('ياسين');
    await t.choose('بلّغ عن مشكلة');
    await t.goBack();
    await t.goBack();
    await t.choose('حسابي');
    await t.choose('خروج');
    await t.choose('ولي أمر');
    await t.choose('ضيف لاعب');
    await shot(t, '19-large-form');
  });
}
