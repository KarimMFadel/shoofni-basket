/// Choosing a clip and making it small before it uses the family's data plan.
library;

import 'dart:io';

import 'package:image_picker/image_picker.dart';
import 'package:light_compressor_v2/light_compressor_v2.dart' as lc;
import 'package:path_provider/path_provider.dart';

import 'language.dart';

class Media {
  const Media();

  Future<File?> pick({required bool camera, required Duration limit}) async {
    final picked = await ImagePicker()
        .pickVideo(source: camera ? ImageSource.camera : ImageSource.gallery, maxDuration: camera ? limit : null);
    return picked == null ? null : File(picked.path);
  }

  /// A cheap phone can close the app while the camera is open. Android keeps the clip.
  Future<File?> lost() async {
    if (!Platform.isAndroid) return null;
    final answer = await ImagePicker().retrieveLostData();
    return answer.file == null ? null : File(answer.file!.path);
  }

  /// Android gives the app its own copy of a chosen clip. It is large, and it
  /// shows a child, so it goes as soon as the small one is on its way.
  Future<void> forget(File source) async {
    if (Platform.isAndroid && source.existsSync()) await source.delete();
  }

  /// Copies that were left behind: the app was closed, or the clip was never sent.
  Future<void> clear({Duration olderThan = Duration.zero}) async {
    if (!Platform.isAndroid) return;
    final before = DateTime.now().subtract(olderThan);
    Future<void> sweep(Stream<FileSystemEntity> files, RegExp name) async {
      await for (final file in files) {
        if (file is File && name.hasMatch(file.path) && file.lastModifiedSync().isBefore(before)) await file.delete();
      }
    }

    try {
      await sweep((await getTemporaryDirectory()).list(recursive: true), _clip);
      // The small copy waits here for a moment, between shrinking and sending.
      await sweep((await getApplicationSupportDirectory()).list(), RegExp(r'/clip\d+\.mp4$'));
    } on FileSystemException {
      // Android cleans this folder too. The next start tries again.
    }
  }

  static final _clip = RegExp(r'\.(mp4|3gp|3gpp|mov|mkv|webm|avi|m4v|ts)$', caseSensitive: false);

  /// Cuts [from]..[to] out of [source] at 720p. Nobody ever watches more than
  /// that, and it is 5 to 8 times smaller than what phones record.
  Future<File> shrink(File source, Duration from, Duration to, void Function(double) progress) async {
    final phone = lc.LightCompressor();
    final info = await phone.getMediaInfo(source.path);
    final width = info.width ?? 0, height = info.height ?? 0;
    final shortSide = width < height ? width : height;
    int even(num n) => (n / 2).round() * 2;
    final scale = shortSide > 720 ? 720 / shortSide : 1.0;
    final listener = phone.onProgressUpdated.listen((percent) => progress(percent / 100));
    try {
      final result = await phone.compressVideo(
        path: source.path,
        videoQuality: lc.VideoQuality.medium,
        isMinBitrateCheckEnabled: false, // It would skip short cuts of small files.
        android: lc.AndroidConfig(isSharedStorage: false),
        ios: lc.IOSConfig(saveInGallery: false),
        background: lc.BackgroundConfig(notificationTitle: t('بنصغّر الفيديو', 'Making the video smaller')),
        edit: lc.VideoEdit(trimStartMs: from.inMilliseconds, trimEndMs: to.inMilliseconds),
        video: lc.Video(
          videoName: 'clip${DateTime.now().millisecondsSinceEpoch}.mp4',
          videoBitrateInMbps: 3,
          videoFps: 30,
          videoWidth: width == 0 ? null : even(width * scale),
          videoHeight: height == 0 ? null : even(height * scale),
        ),
      );
      if (result is lc.OnSuccess) return File(result.destinationPath);
      throw const MediaError();
    } on lc.LightCompressorException {
      throw const MediaError();
    } finally {
      await listener.cancel();
    }
  }
}

/// This phone could not read or shrink the clip.
class MediaError implements Exception {
  const MediaError();
}
