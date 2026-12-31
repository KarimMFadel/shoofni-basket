/// The real upload code against a real backend, without a phone. trial.sh runs
/// it on Linux, cuts the connection and kills it half way.
///
/// flutter run -d linux -t tool/upload_trial.dart --dart-define=API_URL=...
///
/// On an Android phone or emulator, name a clip there with --dart-define=CLIP=
/// and read the lines with `adb logcat`.
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:scouting/data/api.dart';
import 'package:scouting/data/session.dart';
import 'package:scouting/data/uploads.dart';

const guardian = '+201900000006';

void say(String line) => Platform.isAndroid ? debugPrint('TRIAL $line') : stdout.writeln('TRIAL $line');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // This computer may have no keyring. The phone's safe storage is not on trial here.
  // ignore: invalid_use_of_visible_for_testing_member
  if (Platform.isLinux) FlutterSecureStorage.setMockInitialValues({});
  runApp(const SizedBox());
  final base = Uri.parse(apiUrl), uploads = BackgroundUploads(base);
  await uploads.open();
  final session = Session(api: Api(http.Client(), base), uploads: uploads);
  await session.start();
  final file = Platform.environment['CLIP'] ?? (const bool.hasEnvironment('CLIP') ? const String.fromEnvironment('CLIP') : null);
  final before = await BackgroundUploads.folder().then((f) => f.list().length);
  say('waiting on this phone: $before');
  uploads.addListener(() {
    for (final id in uploads.ids) {
      final s = uploads.of(id)!;
      say('$id ${(s.progress * 100).round()}% ${s.failure ?? ''}');
    }
  });
  uploads.finished.listen((id) async {
    say('sent $id, still on this phone: ${await BackgroundUploads.folder().then((f) => f.list().length)}');
    while (true) {
      final clips = [for (final p in await session.api.players()) ...p.videos];
      final v = clips.firstWhere((v) => v.id == id);
      if (v.status != 'processing') {
        say('server says ${v.status} ${v.failure} ${v.length.inMilliseconds}ms');
        exit(v.status == 'in_review' ? 0 : 1);
      }
      await Future<void>.delayed(const Duration(seconds: 1));
    }
  });
  // Signing in also picks up what an earlier run left behind.
  await session.signIn(guardian, (await session.api.requestCode(guardian))!);
  if (before == 0 && file != null) {
    final player = (await session.api.players()).firstWhere((p) => p.videos.isEmpty);
    final copy = await File(file).copy('${Directory.systemTemp.path}/trial-clip.mp4');
    final id = await session.api.startVideo(player.id,
        {'size_bytes': await copy.length(), 'duration_ms': 20000, 'setting': 'training', 'jersey': '', 'moments': <Json>[]});
    await uploads.start(id, copy);
  }
}
