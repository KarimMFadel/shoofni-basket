import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/data/api.dart';
import 'package:scouting/data/demo.dart';
import 'package:scouting/data/labels.dart';
import 'package:scouting/data/language.dart';
import 'package:scouting/data/media.dart';
import 'package:scouting/data/session.dart';
import 'package:scouting/main.dart';
import 'package:scouting/ui/mode.dart';
import 'package:scouting/ui/parts.dart';
import 'package:video_player_platform_interface/video_player_platform_interface.dart';

/// Real letters in test pictures instead of grey boxes.
Future<void> loadFonts() async {
  final families = jsonDecode(await rootBundle.loadString('FontManifest.json')) as List;
  for (final f in families.cast<Map<String, dynamic>>()) {
    final loader = FontLoader(f['family'] as String);
    for (final font in (f['fonts'] as List).cast<Map<String, dynamic>>()) {
      loader.addFont(rootBundle.load(font['asset'] as String));
    }
    await loader.load();
  }
}

/// Stands in for the phone's video player: a 12 second clip that shows one picture.
class FakePlayer extends VideoPlayerPlatform {
  ui.Image? picture;
  final sought = <Duration>[];

  @override
  Future<void> init() async {}
  @override
  Future<int?> createWithOptions(VideoCreationOptions options) async => 1;
  @override
  Stream<VideoEvent> videoEventsFor(int id) => Stream.value(VideoEvent(
      eventType: VideoEventType.initialized, duration: const Duration(seconds: 12), size: const Size(640, 360)));
  @override
  Future<void> dispose(int id) async {}
  @override
  Future<void> play(int id) async {}
  @override
  Future<void> pause(int id) async {}
  @override
  Future<void> setLooping(int id, bool looping) async {}
  @override
  Future<void> setVolume(int id, double volume) async {}
  @override
  Future<void> setPlaybackSpeed(int id, double speed) async {}
  @override
  Future<void> seekTo(int id, Duration position) async => sought.add(position);
  @override
  Future<Duration> getPosition(int id) async => sought.lastOrNull ?? Duration.zero;
  @override
  Widget buildViewWithOptions(VideoViewOptions options) =>
      picture == null ? const SizedBox.expand() : RawImage(image: picture, fit: BoxFit.cover);
}

class FakeMedia extends Media {
  const FakeMedia(this.file);
  final File file;
  @override
  Future<File?> pick({required bool camera, required Duration limit}) async => file;
  @override
  Future<File?> lost() async => null;
  @override
  Future<File> shrink(File source, Duration from, Duration to, void Function(double) progress) async => source;
}

/// The English of every fixed Arabic word in the app, read from the code itself.
final _english = {
  for (final file in Directory('lib').listSync(recursive: true).whereType<File>())
    for (final m in RegExp(r'''\bt\(\s*'([^'$]*)',\s*(?:'([^'$]*)'|"([^"$]*)")''').allMatches(file.readAsStringSync())) m[1]!: m[2] ?? m[3]!,
  ...governorates,
  ...demoWords,
};

/// What the screen says for this Arabic, in the language of the test.
String w(String arabic) {
  if (!language.english) return arabic;
  return _english[arabic] ??
      (RegExp('^[٠-٩:]+\$').hasMatch(arabic) ? latinDigits(arabic) : throw StateError('no English for "$arabic"'));
}

/// The same test in Arabic and in English.
void inBoth(String name, Future<void> Function(WidgetTester t) body) {
  for (final code in LanguageChoice.all.keys) {
    testWidgets('$name ($code)', (t) async {
      language.value = code;
      addTearDown(() => language.value = 'ar');
      await body(t);
    });
  }
}

late FakePlayer player;

/// Opens the app on made-up data, on a small phone.
Future<Session> openApp(WidgetTester t, {Size size = const Size(360, 740), http.Client Function(DemoBackend)? line}) async {
  t.view.physicalSize = size * 2;
  t.view.devicePixelRatio = 2;
  addTearDown(t.view.reset);
  mode.value = Platform.environment['MODE'] == 'light' ? ThemeMode.light : ThemeMode.dark;
  FlutterSecureStorage.setMockInitialValues({});
  player = FakePlayer();
  VideoPlayerPlatform.instance = player;
  await t.runAsync(() async {
    await initializeDateFormatting('ar_EG');
    await initializeDateFormatting('en_GB');
    await loadFonts();
    final codec = await ui.instantiateImageCodec(await File('test/clip_frame.png').readAsBytes());
    player.picture = (await codec.getNextFrame()).image;
  });
  final backend = DemoBackend(pause: Duration.zero, reviewAfter: const Duration(seconds: 6));
  final session = Session(
      api: Api(line?.call(backend) ?? backend, Uri.parse('https://demo.invalid')),
      uploads: DemoUploads(backend, tick: const Duration(milliseconds: 20)),
      media: FakeMedia(File('assets/demo_clip.mp4')),
      demo: true,
      demoGuardian: backend.guardianAnswers);
  await t.pumpWidget(ScoutingApp(session));
  unawaited(session.start());
  await t.pumpAndSettle();
  return session;
}

extension Hands on WidgetTester {
  Future<void> choose(String arabic, {int at = 0}) => pressText(w(arabic), at: at);

  Future<void> pressText(String text, {int at = 0}) async {
    final found = find.text(text).hitTestable();
    if (found.evaluate().isEmpty) {
      if (find.text(text, skipOffstage: false).evaluate().isEmpty && find.byType(Dialog).evaluate().isNotEmpty) {
        fail('no "$text" among ${[for (final w in widgetList<Text>(find.byType(Text))) w.data]}');
      }
      await scrollUntilVisible(at == 0 ? find.text(text) : find.text(text).at(at), 150, scrollable: find.byType(Scrollable).hitTestable().first);
      await ensureVisible(find.text(text).at(at));
      await pumpAndSettle();
    }
    await tap(find.text(text).hitTestable().at(at));
    await pumpAndSettle();
  }

  Future<void> write(String arabic, String value) async {
    final label = w(arabic);
    final field = find.descendant(of: find.widgetWithText(Labeled, label), matching: find.byType(TextField));
    if (field.hitTestable().evaluate().isEmpty) {
      await scrollUntilVisible(field, 150, scrollable: find.byType(Scrollable).hitTestable().first);
      await ensureVisible(field);
      await pumpAndSettle();
    }
    await enterText(field, value);
    await pumpAndSettle();
  }

  Future<void> goBack() async {
    await tap(find.byType(BackButton).hitTestable());
    await pumpAndSettle();
  }
}

/// Set SHOTS=folder to keep pictures of the screens, and MODE=light for the light ones.
final _shots = Platform.environment['SHOTS'];

Future<void> shot(WidgetTester t, String name) async {
  expect(t.takeException(), isNull);
  if (language.english) {
    final arabic = [
      for (final w in t.widgetList<Text>(find.byType(Text)))
        if (w.data case final s? when s.contains(RegExp('[ء-ي]'))) s,
    ];
    // Only what a person typed, and the button that says "Arabic".
    expect(arabic.where((s) => !RegExp('نور|أكاديمية موسم واحد|العربية|اللغة / Language').hasMatch(s)), isEmpty, reason: name);
  }
  if (_shots == null) return;
  // Shadows are off in tests, and pictures from files load only in real time.
  final images = find.byType(Image).evaluate().toList();
  await t.runAsync(() async {
    for (final e in images) {
      await precacheImage((e.widget as Image).image, e);
    }
  });
  Future<void> paint({required bool shadows}) {
    debugDisableShadows = !shadows;
    void all(RenderObject o) {
      o.markNeedsPaint();
      o.visitChildren(all);
    }

    all(t.binding.renderViews.first);
    return t.pump();
  }

  await paint(shadows: true);
  final layer = t.binding.renderViews.first.debugLayer! as OffsetLayer;
  await t.runAsync(() async {
    final image = await layer.toImage(Offset.zero & t.view.physicalSize);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    await File('$_shots/${language.value}/$name.png').create(recursive: true).then((f) => f.writeAsBytes(bytes!.buffer.asUint8List()));
  });
  await paint(shadows: false);
}

/// Between the app and the made-up backend: keeps what was sent, and can hold an answer back.
class Line extends http.BaseClient {
  Line(this.backend);
  final DemoBackend backend;
  final sent = <(String, Map<String, dynamic>)>[];
  String? slow;
  Completer<void> arrives = Completer();

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final body = (request as http.Request).body;
    if (request.method != 'GET') sent.add((request.url.path.split('/').last, body.isEmpty ? {} : jsonDecode(body) as Map<String, dynamic>));
    final answer = await backend.send(request);
    if (slow != null && request.url.path.endsWith(slow!)) await arrives.future;
    return answer;
  }

  Map<String, dynamic> body(String of) => sent.lastWhere((s) => s.$1 == of).$2;
}
