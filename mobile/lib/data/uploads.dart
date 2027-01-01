/// Sends clips to storage in small parts, and carries on after a lost
/// connection, a closed app or a restarted phone.
///
/// The parts are given to Android (WorkManager), not kept in this app, so they
/// go on without it. The server is the only one that knows which parts have
/// arrived: we ask it, send what is missing, and ask again.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'language.dart';

import 'package:background_downloader/background_downloader.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

const tokenKey = 'token';
const _protocol = 'clip', _group = 'clips', _folder = 'clips';

@pragma('vm:entry-point')
LogicalTaskHandler clipHandler() => _ClipHandler();

/// Decides the next step after each request ends. Android may call it in an
/// isolate of its own, with no app around it, so it keeps nothing in memory.
final class _ClipHandler extends LogicalTaskHandler {
  @override
  Future<LogicalTaskResponse> onStart(LogicalTaskContext context) => _ask(context, status: TaskStatus.running);

  @override
  Future<LogicalTaskResponse> onSubTaskStatusUpdate(LogicalTaskContext context, TaskStatusUpdate update) async {
    if (!update.status.isFinalState) return const LogicalTaskResponse();
    if (update.status == TaskStatus.canceled) {
      return const LogicalTaskResponse(cancelAllSubTasks: true, status: TaskStatus.canceled);
    }
    final ok = update.status == TaskStatus.complete;
    final state = context.state;
    switch (update.task.metaData) {
      case 'ask' when ok:
        final upload = jsonDecode(update.responseBody!) as Map<String, dynamic>;
        final missing = (upload['missing'] as List? ?? const []).cast<Map<String, dynamic>>();
        return missing.isEmpty ? _finish(context) : _sendParts(context, missing);
      case 'part':
        final sending = (state['sending'] as List?)?.toList();
        // Android can close the app between handing out parts and saving this
        // state. The server still knows what arrived, so ask it.
        if (sending == null) return _ask(context);
        if (!sending.remove(update.task.taskId)) return const LogicalTaskResponse(); // From before such a stop.
        state['sending'] = sending;
        // Progress means the connection works, so start the patience again.
        ok ? state['tries'] = 0 : state['failed'] = true;
        if (sending.isNotEmpty) return const LogicalTaskResponse();
        // A part that didn't arrive may only need a fresh link.
        return state['failed'] == true ? _retry(context) : _ask(context);
      case 'finish' when ok:
        await _delete(File(context.filePath(context.task)));
        return LogicalTaskResponse.complete(context.task);
    }

    // Asking or finishing went wrong.
    final code = _code(update);
    final refusal = update.exception; // Android puts the status only here.
    switch (update.responseStatusCode ?? (refusal is TaskHttpException ? refusal.httpResponseCode : null)) {
      case 409 when code == 'parts_missing':
        return _retry(context);
      case 409: // Finished earlier, and the answer got lost on the way.
        await _delete(File(context.filePath(context.task)));
        return LogicalTaskResponse.complete(context.task);
      case 404: // The clip was deleted, or the consent withdrawn.
        await _delete(File(context.filePath(context.task)));
        return LogicalTaskResponse.fail(context.task, TaskException('gone'));
      case 403: // The player's account is closed for now. Kept too: it goes on once the account is open.
        return LogicalTaskResponse.fail(context.task, TaskException('closed'));
      case 401: // Kept on the phone: it goes on after the next sign-in.
        return LogicalTaskResponse.fail(context.task, TaskException('signed_out'));
    }
    return _retry(context);
  }

  /// The person pressed "cancel" on the notification: the clip must not start
  /// again by itself. Our own restart also cancels, and says so first.
  @override
  Future<LogicalTaskResponse> onCancel(LogicalTaskContext context) async {
    final clip = File(context.filePath(context.task));
    if (await _restarts(clip)) {
      await _delete(_restartNote(clip)); // Good for one cancel: the next one is the person's.
    } else {
      await _delete(clip);
    }
    return const LogicalTaskResponse(cancelAllSubTasks: true, status: TaskStatus.canceled);
  }

  Future<LogicalTaskResponse> _ask(LogicalTaskContext context, {TaskStatus? status, Duration? delay}) async {
    context.state['sending'] = <String>[];
    return LogicalTaskResponse(
      status: status,
      tasksToEnqueue: [LogicalSubTaskRequest(await _call(context, 'ask', 'GET', 'upload'), delay: delay, progressWeight: 0)],
    );
  }

  Future<LogicalTaskResponse> _finish(LogicalTaskContext context) async => LogicalTaskResponse(
        progress: .99,
        tasksToEnqueue: [LogicalSubTaskRequest(await _call(context, 'finish', 'POST', 'complete'), progressWeight: 0)],
      );

  /// Waits longer each time. Android also waits by itself for a connection.
  /// After about six hours without one part arriving it stops, and the app
  /// starts it again the next time it opens.
  Future<LogicalTaskResponse> _retry(LogicalTaskContext context) async {
    final tries = ((context.state['tries'] as num?)?.toInt() ?? 0) + 1;
    context.state['tries'] = tries;
    if (tries > 30) return LogicalTaskResponse.fail(context.task, TaskException('no_connection'));
    final seconds = tries > 8 ? 900 : 2 << tries;
    return _ask(context, delay: Duration(seconds: seconds));
  }

  LogicalTaskResponse _sendParts(LogicalTaskContext context, List<Map<String, dynamic>> missing) {
    final parent = context.task, size = File(context.filePath(parent)).lengthSync();
    final bytes = missing.fold(0, (sum, p) => sum + (p['size'] as int));
    // A few at a time: enough to fill a phone line, little to repeat.
    final now = {for (final p in missing.take(3)) _subTaskId(context, 'part${p['number']}'): p};
    context.state
      ..['sending'] = [...now.keys]
      ..['failed'] = false;
    return LogicalTaskResponse(
      progress: (size - bytes) / size,
      tasksToEnqueue: [
        for (final MapEntry(key: id, value: p) in now.entries)
          LogicalSubTaskRequest(
            UploadTask(
              taskId: id,
              url: p['url'] as String,
              httpRequestMethod: 'PUT',
              post: 'binary',
              // The downloader reads this part of the file and doesn't send the header on.
              headers: {
                'Range': 'bytes=${p['offset']}-${(p['offset'] as int) + (p['size'] as int) - 1}',
                'Content-Disposition': '',
              },
              baseDirectory: parent.baseDirectory,
              directory: parent.directory,
              filename: parent.filename,
              group: '$_group.parts',
              updates: Updates.statusAndProgress,
              metaData: 'part',
              priority: parent.priority,
            ),
            progressWeight: (p['size'] as int) / size,
          ),
      ],
    );
  }

  Future<DataTask> _call(LogicalTaskContext context, String step, String method, String path) async {
    final token = await const FlutterSecureStorage().read(key: tokenKey);
    return DataTask(
      taskId: _subTaskId(context, step),
      url: '${context.task.protocolData['api']}/v1/videos/${context.task.taskId}/$path',
      httpRequestMethod: method,
      headers: {'Authorization': 'Bearer $token', 'Accept': 'application/json'},
      group: '$_group.parts',
      metaData: step,
      priority: context.task.priority,
    );
  }

  /// Unique, because Android remembers finished ids.
  String _subTaskId(LogicalTaskContext context, String step) =>
      '${context.task.taskId}.$step.${DateTime.now().microsecondsSinceEpoch}';

  String? _code(TaskStatusUpdate update) {
    // A refused request carries its body in the exception.
    for (final text in [update.responseBody, update.exception?.description]) {
      final code = RegExp(r'"code"\s*:\s*"(\w+)"').firstMatch(text ?? '')?.group(1);
      if (code != null) return code;
    }
    return null;
  }
}

/// A note beside the clip, because the handler may run without the app.
File _restartNote(File clip) => File('${clip.path}.again');

Future<bool> _restarts(File clip) async {
  final note = _restartNote(clip);
  return await note.exists() && DateTime.now().difference(await note.lastModified()) < const Duration(minutes: 1);
}

Future<void> _delete(File file) async {
  if (await file.exists()) await file.delete();
}

/// Where one clip stands. [failure] is null while it moves or waits.
class UploadState {
  const UploadState(this.progress, {this.failure});
  final double progress;
  final String? failure;
}

abstract class Uploads extends ChangeNotifier {
  final Map<String, UploadState> _states = {};

  /// Null when this phone has nothing to send for this clip.
  UploadState? of(String video) => _states[video];
  Iterable<String> get ids => _states.keys;

  /// Tells listeners when the server has the whole clip.
  final _done = StreamController<String>.broadcast();
  Stream<String> get finished => _done.stream;

  void set(String video, UploadState? state) {
    state == null ? _states.remove(video) : _states[video] = state;
    notifyListeners();
  }

  void finish(String video) {
    set(video, null);
    _done.add(video);
  }

  /// Takes over [file] and starts sending it.
  Future<void> start(String video, File file);

  /// Picks up everything that isn't finished. Safe to call at any time.
  Future<void> resume();
  Future<void> cancel(String video);
  Future<void> cancelAll();
}

class BackgroundUploads extends Uploads {
  BackgroundUploads(this.api);
  final Uri api;

  static const patience = Duration(seconds: 45);
  final Map<String, DateTime> _moved = {};
  final Map<String, Timer> _watch = {};

  /// Clips whose next "cancelled" is our own doing.
  final Set<String> _restarting = {};

  /// The files in this folder are the list of clips that are still to be sent.
  static Future<Directory> folder() async =>
      Directory('${(await getApplicationSupportDirectory()).path}/$_folder').create(recursive: true);

  /// The words in the notifications, for clips that start from now on.
  void _name() {
    FileDownloader().configureNotificationForGroup(
      _group,
      running: TaskNotification(t('بنرفع الفيديو', 'Uploading the video'), t('{progress}. تقدر تقفل التطبيق والرفع هيكمّل', '{progress}. You can close the app and the upload will carry on')),
      complete: TaskNotification(t('الفيديو اترفع', 'The video was uploaded'), t('المراجع هيشوفه الأول', 'The reviewer looks at it first')),
      error: TaskNotification(t('الرفع وقف', 'The upload stopped'), t('افتح التطبيق عشان يكمّل من مكانه', 'Open the app so it can carry on')),
      progressBar: true,
    );
  }

  Future<void> open() async {
    final downloader = FileDownloader();
    await downloader.registerLogicalTaskHandler(protocol: _protocol, factory: clipHandler, registerPlugins: true);
    await downloader.configure(
      androidConfig: (Config.runInForeground, Config.always),
    );
    // Its owner never came back to send it.
    final old = DateTime.now().subtract(const Duration(days: 7));
    await for (final file in (await folder()).list()) {
      if (file is File && file.lastModifiedSync().isBefore(old)) await file.delete();
    }
    _name();
    language.addListener(_name);
    downloader.registerCallbacks(group: _group, taskStatusCallback: _status, taskProgressCallback: _progress);
    await downloader.start(autoCleanDatabase: true);
  }

  void _status(TaskStatusUpdate u) {
    final id = u.task.taskId, now = of(id)?.progress ?? 0;
    _moved[id] = DateTime.now();
    switch (u.status) {
      case TaskStatus.complete:
        finish(id);
      case TaskStatus.canceled:
        _stopped(id);
      case TaskStatus.failed || TaskStatus.notFound:
        final reason = u.exception?.description ?? '';
        set(id, reason == 'gone' ? null : UploadState(now, failure: reason));
      default:
        set(id, UploadState(now));
    }
  }

  Future<void> _stopped(String video) async {
    final clip = File('${(await folder()).path}/$video.mp4');
    if (await clip.exists() && _restarting.remove(video)) return;
    await _delete(clip);
    set(video, null);
  }

  void _progress(TaskProgressUpdate u) {
    _moved[u.task.taskId] = DateTime.now();
    if (u.progress >= 0 && of(u.task.taskId) != null) set(u.task.taskId, UploadState(u.progress));
  }

  @override
  Future<void> start(String video, File file) async {
    final target = '${(await folder()).path}/$video.mp4';
    try {
      await file.rename(target);
    } on FileSystemException {
      await file.copy(target); // Another disk.
      await file.delete();
    }
    if (Platform.isAndroid && await FileDownloader().permissions.status(PermissionType.notifications) != PermissionStatus.granted) {
      await FileDownloader().permissions.request(PermissionType.notifications);
    }
    await _enqueue(video);
  }

  Future<void> _enqueue(String video) async {
    set(video, UploadState(of(video)?.progress ?? 0));
    await FileDownloader().enqueue(LogicalTask(
      protocol: _protocol,
      protocolData: {'api': api.toString().replaceFirst(RegExp(r'/$'), '')},
      taskId: video,
      baseDirectory: BaseDirectory.applicationSupport,
      directory: _folder,
      filename: '$video.mp4',
      group: _group,
      updates: Updates.statusAndProgress,
      priority: 0, // The person is waiting for it: Android 14 and later don't cut it short.
    ));
  }

  @override
  Future<void> resume() async {
    final active = {for (final t in await FileDownloader().allTasks(group: _group)) t.taskId};
    await for (final file in (await folder()).list()) {
      if (!file.path.endsWith('.mp4')) continue;
      final video = file.uri.pathSegments.last.replaceFirst('.mp4', '');
      if (active.contains(video)) {
        if (of(video) == null) set(video, const UploadState(0));
        _watch[video]?.cancel();
        _watch[video] = Timer.periodic(patience, (timer) => _restartIfStuck(video, timer));
      } else {
        await _enqueue(video);
      }
    }
  }

  /// Android can close the app between two steps, and then nothing is left to
  /// start the next one. Nothing that arrived is sent again.
  Future<void> _restartIfStuck(String video, Timer timer) async {
    final state = of(video), moved = _moved[video];
    if (state == null || state.failure != null) return timer.cancel();
    if (moved != null && DateTime.now().difference(moved) < patience) return;
    timer.cancel();
    _restarting.add(video);
    await _restartNote(File('${(await folder()).path}/$video.mp4')).writeAsString('');
    await FileDownloader().cancelTaskWithId(video);
    await _enqueue(video);
  }

  @override
  Future<void> cancel(String video) async {
    await FileDownloader().cancelTaskWithId(video);
    await _delete(File('${(await folder()).path}/$video.mp4'));
    set(video, null);
  }

  @override
  Future<void> cancelAll() async {
    await FileDownloader().cancelAll(group: _group);
    await for (final file in (await folder()).list()) {
      await file.delete();
    }
    _states.clear();
    notifyListeners();
  }
}
