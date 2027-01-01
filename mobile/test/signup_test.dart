import 'dart:async';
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
import 'package:scouting/data/media.dart';
import 'package:scouting/data/session.dart';
import 'package:scouting/screens/watch.dart';
import 'package:scouting/ui/court.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';
import 'package:url_launcher_platform_interface/link.dart';
import 'package:url_launcher_platform_interface/url_launcher_platform_interface.dart';

import 'helpers.dart';
import 'trouble_test.dart' show ListUploads;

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
    expect(find.textContaining(t('ولي الأمر هو اللي بيضيفك', 'your guardian adds you')), findsOneWidget);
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
    final top = tester.getTopLeft(find.text(w('ابعته لولي أمرك بس، مش لجروب'))).dy;
    expect(top, lessThan(tester.getTopLeft(find.text(w('ابعت على واتساب'))).dy)); // Read before it is sent.
    final opened = _Opened();
    UrlLauncherPlatform.instance = opened;
    await tester.choose('ابعت على واتساب');
    expect(opened.urls.single, startsWith('whatsapp://send?text=')); // Never a web address: that would hand the link to a server.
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
    expect(find.textContaining(t('الكارت ده تبع حساب', 'has their own account')), findsOneWidget);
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
    await tester.choose('حسابي');
    await _ask(tester, 'امسح حسابي');
    expect(find.textContaining(t('وهنبلّغ ولي أمرك', 'tell your guardian')), findsOneWidget);
    await tester.tap(find.text(w('رجوع')));
    await tester.pumpAndSettle();
    await tester.choose('خروج');

    // The guardian withdraws, and is asked first.
    await tester.choose('ولي أمر');
    await tester.scrollUntilVisible(find.text(t('مفتوح', 'Open')), 200, scrollable: find.byType(Scrollable).first);
    await tester.pressText(t('مفتوح', 'Open'));
    await _ask(tester, 'اسحب موافقتك وامسح الحساب');
    expect(line.sent.where((s) => s.$1 == 'account'), isEmpty);
    await tester.tap(find.text(w('اسحب الموافقة وامسح')));
    await tester.pumpAndSettle();
    expect(find.text(w('لاعيبتي')), findsWidgets);
    expect(find.text('نور', skipOffstage: false), findsNothing);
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
    expect(find.textContaining(w('وتحظر كمان؟'), skipOffstage: false), findsNothing);
    expect(find.text(t('النادي كله', 'The whole club'), skipOffstage: false), findsNothing);
    await tester.goBack();
    await tester.goBack();
    expect(find.byType(Watch), findsNothing);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('held and closed accounts say so, and offer no way in, only out', (tester) async {
    late _AsPlayer line;
    for (final (state, words, erase) in [('held', 'وصلنا رد ولي أمرك', 'الغي الطلب'), ('closed', 'حسابك مقفول دلوقتي', 'امسح حسابي')]) {
      await openApp(tester, line: (backend) => line = _AsPlayer(backend, state));
      await tester.choose('ولي أمر');
      expect(find.text(w(words)), findsOneWidget);
      expect(find.byType(NavigationBar), findsNothing);
      await shot(tester, '41-$state');
      await tester.tap(find.text(w(erase)));
      await tester.pump(const Duration(milliseconds: 500));
      await tester.tap(find.text(w(erase)).last); // In the dialog.
      await tester.pumpAndSettle();
      expect(line.sent.last.$1, 'me');
      expect(find.text(w('ولي أمر')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a player whose account is not open reports a problem, and an answer meanwhile does not take the page away', (tester) async {
    late _AsPlayer line;
    await openApp(tester, line: (backend) => line = _AsPlayer(backend, 'held'));
    await tester.choose('ولي أمر');
    await tester.choose('بلّغ عن مشكلة');
    expect(find.text(w('إنت في خطر دلوقتي؟')), findsOneWidget);
    await tester.choose('تصرف مش مناسب');
    await tester.choose('ابعت البلاغ');
    expect(line.sent.where((x) => x.$1 == 'reports'), isEmpty); // The words are needed.
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await tester.write('إيه اللي حصل', 'حد بيبعتلي رسايل');
    await shot(tester, '45-general-report');
    line.state = 'open';
    await tester.pump(const Duration(seconds: 25));
    for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused, AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
      tester.binding.handleAppLifecycleStateChanged(s);
    }
    await tester.pumpAndSettle();
    await tester.choose('ابعت البلاغ');
    expect(line.sent.last.$1, 'reports');
    expect(line.sent.last.$2, {'about': 'general', 'reason': 'behaviour', 'note': 'حد بيبعتلي رسايل'});
    line.state = 'held'; // The server would refuse to list blocks now, and the page does not ask.
    await tester.choose('بلاغاتي');
    line.state = 'open';
    expect(find.text(w('تصرف مش مناسب')), findsOneWidget);
    await tester.goBack();
    await tester.goBack();
    await tester.pump(const Duration(seconds: 25));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a look on its way when the report opens does not take it away', (tester) async {
    late _AsPlayer line;
    await openApp(tester, line: (backend) => line = _AsPlayer(backend, 'held'));
    await tester.choose('ولي أمر');
    line
      ..state = 'open'
      ..slow = '/me';
    await tester.pump(const Duration(seconds: 21));
    await tester.choose('بلّغ عن مشكلة');
    await tester.write('إيه اللي حصل', 'نور');
    line.arrives.complete();
    line.slow = null;
    await tester.pumpAndSettle();
    expect(find.text('نور'), findsOneWidget);
    await tester.goBack();
    await tester.choose('اخرج');
    await tester.pump(const Duration(seconds: 21));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a state this version does not know opens nothing', (tester) async {
    await openApp(tester, line: (backend) => _AsPlayer(backend, 'paused'));
    await tester.choose('ولي أمر');
    expect(find.text(w('النسخة دي قديمة')), findsOneWidget);
    expect(find.byType(NavigationBar), findsNothing);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('the guardian corrects the date and agrees again; the player gets the new date', (tester) async {
    late DemoBackend backend;
    late Line line;
    final session = await openApp(tester, line: (b) => line = Line(backend = b));
    await _signUp(tester);
    await tester.choose('ابعت الطلب لولي أمري');
    backend.guardianAnswers(true);
    await tester.pump(const Duration(seconds: 21)); // Nobody pressed anything: the page looks by itself.
    await tester.pumpAndSettle();
    expect(find.text(w('حسابك اتفتح')), findsOneWidget);
    await _become(tester, 'ولي أمر');
    await tester.scrollUntilVisible(find.text('نور'), 200, scrollable: find.byType(Scrollable).first);
    await tester.pressText('نور');
    await _ask(tester, 'صحح تاريخ الميلاد');
    await tester.tap(find.text(t('٢', '2')));
    await tester.pump(const Duration(milliseconds: 300));
    line.slow = 'birth-date';
    await tester.tap(find.text(t('حسنًا', 'OK')));
    await tester.pump(const Duration(milliseconds: 500));
    await tester.binding.handlePopRoute(); // Back, while the answer is on its way.
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text(w('تاريخ الميلاد')), findsOneWidget);
    line.arrives.complete();
    await tester.pumpAndSettle();
    expect(line.body('birth-date')['birth_date'], '2012-01-02');
    expect(find.text(w('لاعيبتي')), findsWidgets);
    line.slow = null;
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await _become(tester, 'لاعب');
    expect(session.me!.isPlayer, isTrue);
    await tester.choose('اعمل الكارت');
    expect(find.text(t('٢ يناير ٢٠١٢', '2 January 2012')), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a request too old to show still has a way out', (tester) async {
    await openApp(tester, line: (backend) => _AsPlayer(backend, 'waiting')); // No request behind it: 404.
    await tester.choose('ولي أمر');
    expect(find.textContaining(t('وقت الطلب خلص', 'The request ran out')), findsOneWidget);
    expect(find.text(w('الغي الطلب'), skipOffstage: false), findsOneWidget);
    await tester.choose('خروج');
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a correction whose answer got lost is taken once, and never another number', (tester) async {
    late _LosesOne line;
    await openApp(tester, line: (backend) => line = _LosesOne(backend));
    await _signUp(tester);
    await tester.choose('ابعت الطلب لولي أمري');
    await tester.choose('الرقم غلط؟ صححه');
    Future<void> save(String number) async {
      await tester.write('رقم موبايل ولي أمرك', number);
      await tester.choose('احفظ وابعت الطلب');
      await tester.pump(const Duration(seconds: 10)); // The message at the bottom goes away.
      await tester.pumpAndSettle();
    }

    line.lose = 'guardian-phone';
    await save('01900000077');
    await save('01900000088');
    expect(find.text(w('تصحيح الرقم')), findsOneWidget); // The server has the first one, so this can't pass for saved.
    await save('01900000077');
    expect(find.text(w('تصحيح الرقم')), findsNothing);
    expect(find.text(w('الرقم غلط؟ صححه'), skipOffstage: false), findsNothing);
    expect(find.textContaining(t('٠٧٧', '077'), skipOffstage: false), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });

  testWidgets('the new pages hold on the smallest phone with large text', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 1.6;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openApp(tester, size: const Size(320, 568));
    await _signUp(tester);
    await shot(tester, '42-large-code');
    await tester.choose('ابعت الطلب لولي أمري');
    await shot(tester, '43-large-waiting');
    await tester.scrollUntilVisible(find.text('ابعت على واتساب'), 100, scrollable: find.byType(Scrollable).first);
    await shot(tester, '44-large-share');
    await tester.choose('كأنه وافق');
    await tester.pump(const Duration(seconds: 20));
  });

  group('one phone, several people', () {
    const meta = {'min_app_version': '0.0.1', 'max_clips': 3, 'max_player_seconds': 120, 'max_upload_bytes': 1000, 'min_signup_age': 13};
    Map<String, Object?> me(String id, [String? account]) =>
        {'id': id, 'name': 'اسم $id', 'phone': '+201900000005', 'is_reviewer': false, 'verified': false, 'mandates': <Object>[], 'player_account': ?account};
    http.Response json(Object? body, [int status = 200]) => http.Response.bytes(utf8.encode(jsonEncode(body)), status);

    test('an answer that comes after signing out changes nothing', () async {
      FlutterSecureStorage.setMockInitialValues({'token': 'a'});
      final late_ = Completer<void>();
      var asked = 0;
      final session = Session(
          media: const _NoMedia(),
          uploads: ListUploads(),
          api: Api(MockClient((r) async {
            switch (r.url.path) {
              case '/v1/meta':
                return json(meta);
              case '/v1/me':
                if (asked++ > 0) await late_.future;
                return json(me('a', 'waiting'));
              case '/v1/auth/login':
                return json({'token': 'b', 'me': me('b')});
            }
            return http.Response('', 204);
          }), Uri.parse('https://test.invalid')));
      await session.start();
      expect(session.me!.playerAccount, 'waiting');
      final look = session.look();
      await session.signOut();
      await session.signIn('+201900000005', '123456');
      late_.complete();
      await look;
      expect((session.me!.id, session.me!.playerAccount), ('b', null));
      expect((await const FlutterSecureStorage().readAll()).keys, isNot(contains('player_account')));
    });

    test('an erased player leaves no clip and no name; a guardian whose session ended keeps the clip', () async {
      for (final (account, cleared) in [('open', 1), (null, 0)]) {
        FlutterSecureStorage.setMockInitialValues({});
        final uploads = ListUploads();
        var erased = false;
        final session = Session(
            media: const _NoMedia(),
            uploads: uploads,
            api: Api(MockClient((r) async {
              if (r.url.path == '/v1/meta') return json(meta);
              if (r.url.path == '/v1/signup') return json({'token': 'a', 'me': me('a', account)});
              return erased ? json({'code': 'signed_out'}, 401) : json(me('a', account));
            }), Uri.parse('https://test.invalid')));
        await session.start();
        await session.signUp((phone: '+201900000100', firstName: 'نور', birthDate: '2012-01-01', guardianPhone: '+201900000005'), '123456');
        final kept = (await const FlutterSecureStorage().readAll()).toString();
        for (final secret in ['اسم', 'نور', '2012', '+20']) {
          expect(kept, isNot(contains(secret)));
        }
        erased = true;
        await session.look();
        await pumpEventQueue();
        expect((session.stage, session.endedFrom, uploads.cleared), (Stage.signedOut, account, cleared));
      }
    });

    test('a closed account shows at the first refusal', () async {
      FlutterSecureStorage.setMockInitialValues({'token': 'a'});
      var state = 'open';
      final uploads = ListUploads();
      final session = Session(
          media: const _NoMedia(),
          uploads: uploads,
          api: Api(
              MockClient((r) async => switch (r.url.path) {
                    '/v1/meta' => json(meta),
                    '/v1/me' => json(me('a', state)),
                    _ => json({'code': 'account_closed'}, 403),
                  }),
              Uri.parse('https://test.invalid')));
      await session.start();
      state = 'closed';
      await expectLater(session.api.players(), throwsA(isA<ApiError>()));
      await pumpEventQueue();
      expect((session.me!.playerAccount, uploads.resumed), ('closed', 1));
      state = 'open';
      await session.look();
      expect((session.me!.playerAccount, uploads.resumed), ('open', 2)); // What stopped then goes on.
    });
  });

  test('a player gets no details the club did not confirm', () {
    final j = {
      'id': 'i', 'state': 'cancelled', 'revision': 2, 'as': 'player', 'end_reason': '', 'coach_name': 'c', 'confirmed_by': null, 'player': null,
      'details': {'starts_at': '2027-02-20T19:00:00Z', 'venue': 'v', 'handover': 'h', 'cost_note': ''}, 'club': {'name': 'n', 'official_phone': ''},
      'guardian_phone': null, 'needs_release_check': false, 'over': false, //
    };
    expect(Invitation.read(j).details, isNull);
    expect(Invitation.read({...j, 'state': 'awaiting_guardian'}).waitsForMe, isFalse);
  });

  test('a request that ended while the app was closed is explained, and only its state was kept', () async {
    FlutterSecureStorage.setMockInitialValues({'token': 't', 'owner': 'a', 'player_account': 'waiting'});
    const meta = {'min_app_version': '0.0.1', 'max_clips': 3, 'max_player_seconds': 120, 'max_upload_bytes': 1000, 'min_signup_age': 13};
    Session open() => Session(
        api: Api(MockClient((r) async => r.url.path == '/v1/meta' ? http.Response(jsonEncode(meta), 200) : http.Response('{"code":"signed_out"}', 401)), Uri.parse('https://test.invalid')),
        media: const _NoMedia(),
        uploads: ListUploads());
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

/// Presses a button that asks first. It waits, turning, while the question is open.
Future<void> _ask(WidgetTester tester, String arabic) async {
  await tester.scrollUntilVisible(find.text(w(arabic)), 200, scrollable: find.byType(Scrollable).first);
  await tester.tap(find.text(w(arabic)));
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 500));
}

/// Loses one answer on the way back.
class _LosesOne extends Line {
  _LosesOne(super.backend);
  String? lose;
  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final answer = await super.send(request);
    if (lose == null || !request.url.path.endsWith(lose!)) return answer;
    lose = null;
    throw http.ClientException('lost');
  }
}

class _NoMedia extends Media {
  const _NoMedia();
  @override
  Future<void> clear({Duration olderThan = Duration.zero}) async {}
}

class _Opened extends UrlLauncherPlatform with MockPlatformInterfaceMixin {
  final urls = <String>[];
  @override
  LinkDelegate? get linkDelegate => null;
  @override
  Future<bool> launchUrl(String url, LaunchOptions options) async {
    urls.add(url);
    return true;
  }
}

/// The made-up guardian's own pages, as the server shows them to a player.
class _AsPlayer extends Line {
  _AsPlayer(super.backend, [this.state = 'open']);
  String state;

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
