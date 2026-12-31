import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/api.dart';
import 'package:scouting/data/language.dart';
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

const _meta = {'min_app_version': '0.0.1', 'max_clips': 3, 'max_player_seconds': 120, 'max_upload_bytes': 1000};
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
    await tester.pressText(t('موافق إن ياسين يروح', 'Yes, Yassin can go'));
    expect(find.descendant(of: find.byType(BottomSheet), matching: find.text(w('الصالة المغطاة، بوابة ٢'))), findsOneWidget);
    await shot(tester, '28-small-confirm');
    await tester.tapAt(const Offset(20, 20)); // Beside the sheet: that is not a yes.
    await tester.pumpAndSettle();
    expect(find.text(w('مستنية ولي الأمر')), findsOneWidget);
    await tester.pump(const Duration(seconds: 20));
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
