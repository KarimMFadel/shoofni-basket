import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/api.dart';
import 'package:scouting/data/language.dart';
import 'package:scouting/data/media.dart';
import 'package:scouting/data/session.dart';
import 'package:scouting/data/uploads.dart';
import 'package:scouting/screens/add_clip.dart';
import 'package:scouting/ui/parts.dart';

import 'helpers.dart';

/// Keeps a list instead of sending.
class ListUploads extends Uploads {
  int cleared = 0, resumed = 0;
  @override
  Future<void> start(String video, File file) async => set(video, const UploadState(0));
  @override
  Future<void> resume() async => resumed++;
  @override
  Future<void> cancel(String video) async => set(video, null);
  @override
  Future<void> cancelAll() async => cleared++;
}

class _CountingMedia extends Media {
  int cleared = 0;
  @override
  Future<void> clear({Duration olderThan = Duration.zero}) async => cleared++;
}

const _meta = {'min_app_version': '0.0.1', 'max_clips': 3, 'max_player_seconds': 120, 'max_upload_bytes': 1000, 'min_signup_age': 13};
Map<String, Object?> _me(String id) =>
    {'id': id, 'name': 'تجربة', 'phone': '+201900000005', 'is_reviewer': false, 'verified': false, 'mandates': <Object>[]};

(Session, ListUploads) _session(Future<http.Response> Function(http.Request) answer) {
  final uploads = ListUploads();
  return (Session(api: Api(MockClient(answer), Uri.parse('https://test.invalid')), uploads: uploads), uploads);
}

http.Response _json(Object? body, [int status = 200]) =>
    http.Response.bytes(utf8.encode(jsonEncode(body)), status, headers: {'content-type': 'application/json'});

Future<http.Response> _signedIn(http.Request r, {http.Response Function()? logout, String id = 'a'}) async => switch (r.url.path) {
      '/v1/meta' => _json(_meta),
      '/v1/me' when r.method == 'GET' => _json(_me(id)),
      _ => logout!(),
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('the first screen always comes', () {
    for (final (name, answer) in <(String, Future<http.Response> Function(http.Request))>[
      ('no connection', (_) async => throw const SocketException('down')),
      ('a wrong clock or a listening network', (_) async => throw const HandshakeException('bad certificate')),
      ('the sign-in page of a Wi-Fi network', (_) async => http.Response('<html>Sign in</html>', 200)),
      ('a broken server', (_) async => http.Response('oops', 502)),
      ('an answer without what we need', (_) async => _json({})),
    ]) {
      test(name, () async {
        FlutterSecureStorage.setMockInitialValues({});
        final (session, _) = _session(answer);
        await session.start();
        expect(session.stage, Stage.offline);
      });
    }
  });

  group('signing out leaves nothing of the family on the phone', () {
    for (final status in [204, 401, 500]) {
      test('when the server answers $status', () async {
        FlutterSecureStorage.setMockInitialValues({'token': 't'});
        final (session, uploads) = _session((r) => _signedIn(r, logout: () => _json({'code': 'x'}, status)));
        await session.start();
        expect(session.stage, Stage.signedIn);
        await session.signOut();
        expect((session.stage, uploads.cleared), (Stage.signedOut, 1));
        expect(await const FlutterSecureStorage().read(key: 'token'), isNull);
      });
    }

    test('but "everywhere" says when it failed', () async {
      FlutterSecureStorage.setMockInitialValues({'token': 't'});
      final (session, _) = _session((r) => _signedIn(r, logout: () => _json({'code': 'internal'}, 500)));
      await session.start();
      await expectLater(session.signOut(everywhere: true), throwsA(isA<ApiError>()));
      expect(session.stage, Stage.signedIn);
    });
  });

  test('a session the server ended signs out, and the clip waits only for its owner', () async {
    FlutterSecureStorage.setMockInitialValues({'token': 't', 'owner': 'a'});
    final (same, kept) = _session((r) => _signedIn(r));
    await same.start();
    expect((kept.cleared, kept.resumed), (0, 1));
    final (other, gone) = _session((r) => _signedIn(r, id: 'b'));
    await other.start();
    expect((gone.cleared, gone.resumed), (1, 1));

    final (ended, _) = _session((r) async => r.url.path == '/v1/meta' ? _json(_meta) : _json({'code': 'signed_out'}, 401));
    await ended.start();
    expect(ended.stage, Stage.signedOut);
  });

  inBoth('an invitation opened on a small phone warns, and asks again before the yes', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 1.6;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openApp(tester, size: const Size(320, 568));
    await tester.choose('ولي أمر');
    await tester.choose('الدعوات');
    await tester.choose('ياسين');
    expect(find.textContaining(t('اتأكد من النادي نفسه', 'Check with the club itself')), findsOneWidget);
    await tester.pressText(t('موافق على تمرينة ياسين', 'Yes, Yassin can go'));
    expect(find.descendant(of: find.byType(BottomSheet), matching: find.text(w('الصالة المغطاة، بوابة ٢'))), findsOneWidget);
    // The page has the warning below its fixed button, so the sheet must say it again.
    expect(find.descendant(of: find.byType(BottomSheet), matching: find.textContaining(t('ما تروحش وكلّم النادي', "don't go. Call the club"))), findsOneWidget);
    await shot(tester, '28-small-confirm');
    await tester.tapAt(const Offset(20, 20)); // Beside the sheet: that is not a yes.
    await tester.pumpAndSettle();
    expect(find.text(w('مستنية ردك')), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a yes says what was ticked, and nobody can leave while it is on its way', (tester) async {
    late Line line;
    await openApp(tester, line: (backend) => line = Line(backend));
    await tester.choose('ولي أمر');
    await tester.choose('الدعوات');
    await tester.choose('ياسين');
    Future<void> yes({required bool share}) async {
      await tester.pressText(t('موافق على تمرينة ياسين', 'Yes, Yassin can go'));
      if (share) await tester.choose('إداري النادي يشوف رقمي، أو المدرب لو النادي مالوش إداري هنا، عشان ينسّق معايا (اختياري)');
      final button = find.text(t('أيوه، موافق على التمرينة', 'Yes, Yassin is going'));
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
    }

    line.slow = 'guardian-decision';
    await yes(share: false);
    await tester.pump(const Duration(milliseconds: 50));
    await tester.tapAt(const Offset(20, 20));
    await tester.pump(const Duration(seconds: 1));
    expect(find.byType(BottomSheet), findsOneWidget);
    line.arrives.complete();
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsNothing);
    expect(find.text(t('دعوة لتمرينة', 'Invitation to a tryout')), findsOneWidget); // The page behind it stays.
    expect(line.body('guardian-decision')['share_phone'], isFalse);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('the consent says which language was read', (tester) async {
    late Line line;
    await openApp(tester, line: (backend) => line = Line(backend));
    await tester.choose('ولي أمر');
    await tester.choose('مازن');
    await tester.choose('اقرا ووافق');
    await tester.choose('قريت وموافق');
    expect(line.body('consents')['language'], language.value);
    await tester.pump(const Duration(seconds: 20));
  });

  test('a guardian never gets details the club did not confirm, and a card can be gone for the coach', () {
    Map<String, Object?> invitation(String as, String state, {Object? by, Object? player}) => {
          'id': 'i', 'state': state, 'revision': 2, 'as': as, 'end_reason': '', 'coach_name': 'c', 'confirmed_by': by, 'player': player,
          'details': {'starts_at': '2027-02-20T19:00:00Z', 'venue': 'v', 'handover': 'h', 'cost_note': 'None'},
          'club': {'name': 'n', 'official_phone': '+20390000000'}, 'guardian_phone': null, 'needs_release_check': false, 'over': true, //
        };
    expect(Invitation.read(invitation('guardian', 'cancelled')).details, isNull);
    expect(Invitation.read(invitation('guardian', 'cancelled', by: {'name': 'o', 'title': ''})).details, isNotNull);
    final gone = Invitation.read(invitation('coach', 'awaiting_club'));
    expect((gone.details != null, gone.player, gone.live), (true, null, false));
  });

  test('a card whose answer got lost is not made twice', () async {
    final keys = <String?>[];
    final api = Api(MockClient((r) async {
      keys.add(r.headers['Idempotency-Key']);
      if (keys.length == 1) throw const SocketException('lost');
      return _json({'code': 'invalid_request'}, 422);
    }), Uri.parse('https://test.invalid'));
    await expectLater(api.createPlayer({'first_name': 'x'}), throwsA(isA<Offline>()));
    await expectLater(api.createPlayer({'first_name': 'x'}), throwsA(isA<ApiError>()));
    await expectLater(api.createPlayer({'first_name': 'x'}), throwsA(isA<ApiError>()));
    expect(keys[0], matches(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')));
    expect((keys[1] == keys[0], keys[2] == keys[0]), (true, false));
  });

  test('someone else signing in finds nothing of the last person', () async {
    FlutterSecureStorage.setMockInitialValues({'owner': 'a'});
    final media = _CountingMedia(), uploads = ListUploads();
    final session = Session(
        api: Api(MockClient((r) async => switch (r.url.path) {
              '/v1/auth/login' => _json({'token': 't', 'me': _me('b')}),
              _ => _json(null),
            }), Uri.parse('https://test.invalid')),
        uploads: uploads,
        media: media);
    await session.signIn('+201900000005', '123456');
    expect((uploads.cleared, media.cleared), (1, 1));
    await session.signOut();
    expect((uploads.cleared, media.cleared), (2, 2));
  });

  inBoth('a form shows what is missing, and asks before losing what was typed', (tester) async {
    await openApp(tester);
    await tester.choose('ولي أمر');
    await tester.choose('ضيف لاعب');
    await tester.write('الاسم الأول', 'نور');
    await tester.choose('احفظ الكارت');
    expect(find.text(w('اختار تاريخ الميلاد')), findsOneWidget);
    expect(find.text(w('اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠')), findsOneWidget);
    await tester.goBack();
    expect(find.text(w('تخرج من غير حفظ؟')), findsOneWidget);
    await tester.choose('رجوع');
    expect(find.text('نور'), findsOneWidget);
    await tester.goBack();
    await tester.choose('اخرج');
    expect(find.text(w('ياسين')), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });

  inBoth('a moment outside the part that is sent stays out', (tester) async {
    await openApp(tester);
    await tester.choose('ولي أمر');
    await tester.choose('ياسين');
    await tester.choose('ضيف فيديو');
    await tester.choose('اختار من الموبايل');
    final mark = find.widgetWithText(ActionChip, w('تسديد'));
    await tester.ensureVisible(mark);
    await tester.pumpAndSettle();
    await tester.tap(mark);
    await tester.pumpAndSettle();
    expect(find.byType(InputChip), findsOneWidget);
    tester.widget<RangeSlider>(find.byType(RangeSlider, skipOffstage: false)).onChanged!(const RangeValues(5500, 12000));
    await tester.pumpAndSettle();
    expect(find.byType(InputChip), findsNothing);
    await tester.tap(find.textContaining(t('ارفع', 'Upload'))); // Says what is missing instead of doing nothing.
    await tester.pumpAndSettle();
    expect(find.byType(Problem), findsOneWidget);
    expect(find.byType(AddClip), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
  });
}
