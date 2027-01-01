/// Cuts and shrinks a clip on a phone with the app's real code, and prints what
/// came out: `flutter run --release -t tool/shrink_trial.dart`.
library;

import 'dart:io';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:scouting/data/media.dart';
import 'package:video_player/video_player.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SizedBox());
  final source = File('${(await getTemporaryDirectory()).path}/trial.mp4');
  final given = File('${(await getExternalStorageDirectory())!.path}/trial.mp4');
  final bytes = given.existsSync()
      ? await given.readAsBytes()
      : (await rootBundle.load('assets/demo_clip.mp4')).buffer.asUint8List();
  await source.writeAsBytes(bytes);
  try {
    final watch = Stopwatch()..start();
    final small =
        await const Media().shrink(source, const Duration(seconds: 2), const Duration(seconds: 7), (_) {});
    final player = VideoPlayerController.file(small);
    await player.initialize();
    debugPrint('TRIAL ${await source.length()} bytes became ${await small.length()}, '
        '${player.value.duration.inMilliseconds} ms, ${player.value.size.width} x ${player.value.size.height}, took ${watch.elapsed.inSeconds} s');
    await small.copy('${given.parent.path}/small.mp4');
  } catch (e) {
    debugPrint('TRIAL failed: $e');
  }
}
