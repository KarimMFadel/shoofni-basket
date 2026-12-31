import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/api.dart';
import 'package:scouting/data/demo.dart';
import 'package:scouting/data/language.dart';
import 'package:scouting/data/session.dart';
import 'package:scouting/screens/watch.dart';
import 'package:scouting/ui/court.dart';

import 'helpers.dart';

Future<void> _birth(WidgetTester t_, String arabicYear) async {
  await t_.choose('اختار التاريخ');
  await t_.choose(arabicYear);
  await t_.pressText(t('حسنًا', 'OK'));
}

Future<void> _signUp(WidgetTester tester) async {
  await tester.choose('لاعب');
  await tester.write('اسمك الأول', 'نور');
  await _birth(tester, '٢٠١٢');
  await tester.write('رقم موبايل ولي أمرك', '01900000006');
  await tester.choose('ابعت لي الكود');
  await tester.write('اكتب الكود', '123456');
}

Future<void> _become(WidgetTester tester, String role) async {
  await tester.choose('حسابي');
  await tester.choose('خروج');
  await tester.choose(role);
}

void main() {
  inBoth('a player signs up, waits, and makes a card that only the guardian can show', (tester) async {
    late Line line;
    await openApp(tester, line: (backend) => line = Line(backend));
    await tester.choose('لاعب');
    await tester.choose('ابعت لي الكود');
    expect(find.text(w('اختار تاريخ الميلاد')), findsOneWidget);
    await tester.write('رقم موبايل ولي أمرك', '01900000100');
    await tester.choose('ابعت لي الكود');
    expect(find.text(w('رقم ولي الأمر لازم يكون غير رقمك.')), findsOneWidget);
    await tester.write('اسمك الأول', 'نور');
    await _birth(tester, '٢٠١٦');
    expect(find.textContaining(t('ولي الأمر هو اللي بيعمل الحساب', 'your guardian opens the account')), findsOneWidget);
    expect(line.sent.where((s) => s.$1 == 'code'), hasLength(1)); // Only the demo's try to sign in.
    await tester.pressText(t('١ يناير ٢٠١٦', '1 January 2016'));
    await tester.choose('٢٠١٢');
    await tester.pressText(t('حسنًا', 'OK'));
    await tester.write('رقم موبايل ولي أمرك', '01900000006');
    await shot(tester, '30-sign-up');
    await tester.choose('ابعت لي الكود');
    expect(line.body('code').keys, unorderedEquals(['phone', 'language'])); // Nothing else leaves before the code is right.
    await tester.write('اكتب الكود', '123456');
    await shot(tester, '31-sign-up-code');
    await tester.choose('ابعت الطلب لولي أمري');
    expect(line.body('signup')['guardian_phone'], '+201900000006');

    expect(find.text(w('مستنيين موافقة ولي أمرك')), findsOneWidget);
    expect(find.byType(NavigationBar), findsNothing);
    await shot(tester, '32-waiting');
    final copied = <String>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'Clipboard.setData') copied.add((call.arguments as Map)['text'] as String);
      return null;
    });
    await tester.choose('انسخ الرابط');
    expect(copied.single, contains('/approve#'));
    expect(copied.single, isNot(contains('نور'))); // The link goes through other apps: no name with it.
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await tester.choose('الرقم غلط؟ صححه');
    await tester.write('رقم موبايل ولي أمرك', '01900000005');
    await shot(tester, '33-correct');
    await tester.choose('احفظ وابعت الطلب');
    expect(find.text(w('الرقم غلط؟ صححه')), findsNothing);
    await tester.choose('كأنه وافق');

    expect(find.text(w('حسابك اتفتح')), findsOneWidget);
    await shot(tester, '34-open');
    await tester.choose('اعمل الكارت');
    expect(find.text(w('ولي أمرك يصححه من حسابه')), findsOneWidget);
    await tester.choose('بنين');
    final wing = find.descendant(of: find.byType(CourtPicker), matching: find.text(w('جناح')));
    await tester.scrollUntilVisible(wing, 100, scrollable: find.byType(Scrollable).first);
    await tester.ensureVisible(wing);
    await tester.pumpAndSettle();
    await tester.tap(wing);
    await tester.pumpAndSettle();
    await tester.choose('مش عارف الطول');
    await tester.write('لعبت فين وفي أنهي مواسم', 'أكاديمية موسم واحد');
    await tester.choose('حر');
    await tester.scrollUntilVisible(find.text(w('تقدر تسافر لحد فين')), 200, scrollable: find.byType(Scrollable).first);
    await tester.pumpAndSettle();
    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.choose('إسكندرية');
    await shot(tester, '35-own-form');
    await tester.choose('احفظ الكارت');
    expect(find.text(w('لسه محتاج موافقة ولي أمرك على العرض')), findsOneWidget);
    for (final guardians in ['ابعت الكارت للمراجعة', 'اقرا ووافق', 'امسح الكارت']) {
      expect(find.text(w(guardians), skipOffstage: false), findsNothing);
    }
    await shot(tester, '36-own-card');
    await tester.choose('ضيف فيديو'); // The yes to the account covers keeping clips.
    expect(find.text(w('فيديو جديد')), findsOneWidget);
    await tester.goBack();

    // The guardian finds the account and the card, and agrees to show it.
    await _become(tester, 'ولي أمر');
    for (final first in ['نور', w('اقرا ووافق')]) {
      await tester.ensureVisible(find.text(first, skipOffstage: false).first);
      await tester.pumpAndSettle();
      await tester.tap(find.text(first).hitTestable().first);
      await tester.pumpAndSettle();
    }
    await tester.choose('قريت وموافق');
    await tester.scrollUntilVisible(find.text(w('امسح الكارت')), 200, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text(w('امسح الكارت')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.textContaining(t('عنده حساب بيدخل بيه', 'has their own account')), findsOneWidget);
    await tester.tap(find.text(w('رجوع')));
    await tester.pumpAndSettle();
    await tester.goBack();
    await shot(tester, '37-guardian-players');
    await tester.pressText(t('مفتوح', 'Open'));
    await shot(tester, '38-guardian-account');
    await tester.goBack();
    await _become(tester, 'لاعب');
    await tester.choose('ابعت الكارت للمراجعة');
    expect(find.text(w('الكارت عند المراجع')), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a guardian who says no: the player is told, and nothing of them stays', (tester) async {
    await openApp(tester);
    await _signUp(tester);
    await tester.choose('ابعت الطلب لولي أمري');
    await tester.choose('كأنه رفض');
    expect(find.text(w('الطلب ده اتقفل')), findsOneWidget);
    expect(find.textContaining('نور'), findsNothing);
    await shot(tester, '39-ended');
    await tester.choose('ولي أمر');
    await tester.choose('حسابي');
    await tester.choose('خروج');
    expect(find.text(w('الطلب ده اتقفل')), findsNothing); // Not the next person's business.
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a player who cancels gets no explanation, and can start again', (tester) async {
    await openApp(tester);
    await _signUp(tester);
    await tester.choose('ابعت الطلب لولي أمري');
    await tester.scrollUntilVisible(find.text(w('الغي الطلب')), 200, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text(w('الغي الطلب'))); // Its button waits, turning, while the question is open.
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    await tester.tap(find.widgetWithText(OutlinedButton, w('الغي الطلب')).last);
    await tester.pumpAndSettle();
    expect(find.text(w('الطلب ده اتقفل')), findsNothing);
    await tester.choose('لاعب');
    expect(find.text(w('حساب لاعب جديد')), findsOneWidget);
  });

  inBoth('a player reads an invitation and decides nothing', (tester) async {
    await openApp(tester, line: (backend) => _AsPlayer(backend));
    await tester.choose('ولي أمر');
    await tester.choose('الدعوات');
    await tester.choose('ياسين');
    expect(find.text(w('الصالة المغطاة، بوابة ٢')), findsOneWidget);
    await shot(tester, '40-own-invitation');
    for (final word in ['مش موافق', 'الغي الدعوة', 'احظر المدرب أو النادي']) {
      expect(find.text(w(word), skipOffstage: false), findsNothing);
    }
    expect(find.textContaining('+20', skipOffstage: false), findsNothing);
    expect(find.textContaining(t('وقول لولي أمرك فورًا', 'Tell your guardian at once')), findsOneWidget);
    await tester.choose('بلّغ عن مشكلة');
    expect(find.text(w('إنت في خطر دلوقتي؟')), findsOneWidget);
    expect(find.text(w('وتحظر كمان؟')), findsNothing);
    await tester.goBack();
    await tester.goBack();
    expect(find.byType(Watch), findsNothing);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('held and closed accounts say so, and offer no way in', (tester) async {
    for (final (state, words) in [('held', 'وصلنا رد ولي أمرك'), ('closed', 'حسابك مقفول دلوقتي')]) {
      await openApp(tester, line: (backend) => _AsPlayer(backend, state));
      await tester.choose('ولي أمر');
      expect(find.text(w(words)), findsOneWidget);
      expect(find.byType(NavigationBar), findsNothing);
      await shot(tester, '41-$state');
      await tester.choose('خروج');
      await tester.pumpWidget(const SizedBox());
    }
    await tester.pump(const Duration(seconds: 20));
  });

  test('a request that ended while the app was closed is explained, and only its state was kept', () async {
    FlutterSecureStorage.setMockInitialValues({'token': 't', 'owner': 'a', 'player_account': 'waiting'});
    const meta = {'min_app_version': '0.0.1', 'max_clips': 3, 'max_player_seconds': 120, 'max_upload_bytes': 1000, 'min_signup_age': 13};
    Session open() => Session(
        api: Api(MockClient((r) async => r.url.path == '/v1/meta' ? http.Response(jsonEncode(meta), 200) : http.Response('{"code":"signed_out"}', 401)), Uri.parse('https://test.invalid')),
        uploads: DemoUploads(DemoBackend()));
    final first = open();
    await first.start();
    await pumpEventQueue();
    expect((first.stage, first.endedFrom), (Stage.signedOut, 'waiting'));
    final again = open(); // Closed before it was read.
    await again.start();
    expect((again.stage, again.endedFrom), (Stage.signedOut, 'waiting'));
    expect((await const FlutterSecureStorage().readAll()).keys, unorderedEquals(['owner', 'player_account']));
  });
}

/// The made-up guardian's own pages, as the server shows them to a player.
class _AsPlayer extends Line {
  _AsPlayer(super.backend, [this.state = 'open']);
  final String state;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final answer = await http.Response.fromStream(await super.send(request));
    Object? change(Object? v) => switch (v) {
          final Map<String, dynamic> m => {
              for (final e in m.entries) e.key: e.key == 'official_phone' ? '' : e.key == 'as' ? 'player' : change(e.value),
              if (m.containsKey('mandates')) 'player_account': state,
            },
          final List<dynamic> l => [for (final x in l) change(x)],
          _ => v,
        };
    return http.StreamedResponse(Stream.value(utf8.encode(jsonEncode(change(jsonDecode(answer.body.isEmpty ? 'null' : utf8.decode(answer.bodyBytes)))))), answer.statusCode);
  }
}
