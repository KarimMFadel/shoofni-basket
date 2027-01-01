import 'dart:async';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/labels.dart';
import 'package:scouting/data/language.dart';

import 'helpers.dart';

Future<String?> _saved(String key) => const FlutterSecureStorage().read(key: key);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  tearDown(() => language.value = 'ar');

  test('Arabic comes first, and a choice is remembered', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final first = LanguageChoice();
    await first.load();
    expect(first.value, 'ar');
    await first.choose('en');
    final again = LanguageChoice();
    await again.load();
    expect(again.value, 'en');
  });

  test('a choice made before signing in goes to the account; otherwise the account decides', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final sent = <String>[], here = LanguageChoice();
    Future<void> save(String l) async => sent.add(l);
    await here.choose('en');
    await here.follow('a', 'ar', save);
    await pumpEventQueue();
    expect((here.value, sent.join()), ('en', 'en'));
    expect(await _saved('language_to_send'), isNull);
    await here.follow('a', 'ar', save); // Changed on the website since.
    expect((here.value, sent.join(), await _saved('language')), ('ar', 'en', 'ar'));
    await here.follow('a', null, save); // Never chosen: the account learns what is on the screen.
    await pumpEventQueue();
    expect(sent, ['en', 'ar']);
  });

  test('a choice that could not be sent is sent the next time', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final here = LanguageChoice();
    await here.choose('en', save: (_) async => throw const FormatException('no line'));
    await pumpEventQueue();
    expect(await _saved('language_to_send'), isNotNull);
    final sent = <String>[];
    await here.follow('a', 'ar', (l) async => sent.add(l));
    await pumpEventQueue();
    expect((here.value, sent.join()), ('en', 'en'));
  });

  test('two quick choices end with the last one, on the phone and in the account', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final sent = <String>[], slow = Completer<void>(), here = LanguageChoice();
    Future<void> save(String l) async {
      sent.add(l);
      if (sent.length == 1) await slow.future;
    }

    await here.choose('en', person: 'a', save: save);
    await here.choose('ar', person: 'a', save: save);
    slow.complete();
    await pumpEventQueue();
    expect((sent.join(' '), await _saved('language'), await _saved('language_to_send')), ('en ar', 'ar', null));
  });

  test("one person's unsent choice stays out of the next person's account", () async {
    FlutterSecureStorage.setMockInitialValues({});
    final here = LanguageChoice(), sent = <String>[];
    await here.choose('en', person: 'a', save: (_) async => throw const FormatException('no line'));
    await pumpEventQueue();
    await here.follow('b', 'ar', (l) async => sent.add(l));
    await pumpEventQueue();
    expect((here.value, sent.length), ('ar', 0));
  });

  // Written out by hand: the other tests take the English from the code, so they would follow a wrong word.
  test('the words that keep a child safe say what they must, in both languages', () {
    final code = File('lib/screens/invitations.dart').readAsStringSync() + File('lib/screens/reports.dart').readAsStringSync();
    for (final words in [
      'لو حد كلّمك من رقم تاني وغيّر المكان أو طلب فلوس، ما تروحش وكلّم النادي.',
      "If someone calls from another number, changes the place or asks for money, don't go. Call the club.",
      'اتأكد من النادي نفسه على رقمه الرسمي قبل ما توافق.',
      'Check with the club itself, on its official number, before you say yes.',
      'الميعاد القديم اتلغى، فما تروحش لحد ما نبعتلك التأكيد.',
      "The old time is cancelled, so don't go until we send you the confirmation.",
      'ما تروحش غير لما تكلّم النادي.',
      "Don't go until you have called the club.",
      'ما تستناش ردنا. كلّم خط نجدة الطفل، شغال ٢٤ ساعة.',
      "Don't wait for us. Call the child helpline, open 24 hours.",
    ]) {
      expect(code, contains(words));
    }
  });

  test('dates, numbers and the time left read right in both', () async {
    await initializeDateFormatting('ar_EG');
    await initializeDateFormatting('en_GB');
    final at = DateTime(2027, 1, 9, 18);
    final hours = {for (final h in [1, 2, 5, 23, 24, 48, 96]) h: DateTime.now().add(Duration(hours: h, minutes: 5))};
    expect('${day(at)}، ${clock(at)}', 'السبت ٩ يناير، ٦:٠٠\u00A0م');
    expect([for (final t in hours.values) remaining(t)], [
      'باقي ساعة للرد', 'باقي ساعتين للرد', 'باقي ٥ ساعات للرد', 'باقي ٢٣ ساعة للرد', 'باقي يوم للرد', 'باقي يومين للرد', 'باقي ٤ أيام للرد', //
    ]);
    expect((years(6), years(14)), ('٦ سنين', '١٤ سنة'));
    language.value = 'en';
    expect('${day(at)}, ${clock(at)}', 'Saturday 9 January, 6:00\u00A0pm');
    expect([for (final t in hours.values) remaining(t)], [
      '1 hour left to answer', '2 hours left to answer', '5 hours left to answer', '23 hours left to answer', //
      '1 day left to answer', '2 days left to answer', '4 days left to answer',
    ]);
    expect((years(14), height(171), placeName('البحيرة')), ('14 years', '171 cm', 'Beheira'));
  });

  testWidgets('the language changes on the spot, and the page turns around', (t) async {
    FlutterSecureStorage.setMockInitialValues({});
    await openApp(t);
    await t.pressText('English');
    expect(find.text('Welcome'), findsOneWidget);
    expect(Directionality.of(t.element(find.text('Welcome'))), TextDirection.ltr);
    await t.pressText('Guardian');
    await t.pressText('Account');
    await shot(t, '29-account');
    await t.pressText('العربية');
    expect(find.text('حسابي'), findsWidgets);
    expect(find.text('اللغة / Language'), findsOneWidget); // Still on the same page.
    expect(Directionality.of(t.element(find.text('اللغة / Language'))), TextDirection.rtl);
    await shot(t, '29-account');
    await t.pump(const Duration(seconds: 20));
  });
}
