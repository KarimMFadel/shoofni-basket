import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api.dart';
import 'media.dart';
import 'uploads.dart';

/// Must be the version in pubspec.yaml. A test compares them.
const appVersion = '0.2.0';

enum Stage { starting, offline, tooOld, signedOut, signedIn }

/// Who is signed in, and the parts of the app that live as long as they do.
class Session extends ChangeNotifier {
  Session({required this.api, required this.uploads, this.media = const Media(), this.demo = false}) {
    api.onSignedOut = _signedOut;
  }

  final Api api;
  final Uploads uploads;
  final Media media;

  /// True when the app talks to the made-up backend inside it.
  final bool demo;

  Stage stage = Stage.starting;
  late Meta meta;
  Me? me;

  static const _store = FlutterSecureStorage();

  Future<void> start() async {
    _go(Stage.starting);
    try {
      meta = await api.meta();
      if (olderThan(appVersion, meta.minAppVersion)) return _go(Stage.tooOld);
      api.token = demo ? null : await _store.read(key: tokenKey);
      if (api.token == null) return _go(Stage.signedOut);
      me = await api.me();
      _go(Stage.signedIn);
      await uploads.resume();
    } on ApiError catch (e) {
      if (e.status != 401) _go(Stage.offline); // 401 already went through _signedOut.
    } on Offline {
      _go(Stage.offline);
    }
  }

  Future<void> signIn(String phone, String code) async {
    final (token, person) = await api.login(phone, code);
    if (!demo) await _store.write(key: tokenKey, value: token);
    api.token = token;
    me = person;
    _go(Stage.signedIn);
    await uploads.resume();
  }

  Future<void> refreshMe() async {
    me = await api.me();
    notifyListeners();
  }

  /// Clips that were not sent yet stay with the person who chose them, so they
  /// don't outlive the sign-out.
  Future<void> signOut({bool everywhere = false}) async {
    try {
      await api.logout(everywhere: everywhere);
    } on Offline {
      if (everywhere) rethrow; // The other devices would stay signed in.
    }
    await uploads.cancelAll();
    await _signedOut();
  }

  Future<void> deleteAccount() async {
    await api.deleteMe();
    await uploads.cancelAll();
    await _signedOut();
  }

  Future<void> _signedOut() async {
    api.token = null;
    me = null;
    _go(Stage.signedOut);
    if (!demo) await _store.delete(key: tokenKey);
  }

  void _go(Stage next) {
    stage = next;
    notifyListeners();
  }
}

bool olderThan(String version, String minimum) {
  List<int> parts(String v) => [for (final p in v.split('.')) int.tryParse(p) ?? 0, 0, 0, 0];
  final a = parts(version), b = parts(minimum);
  for (var i = 0; i < 3; i++) {
    if (a[i] != b[i]) return a[i] < b[i];
  }
  return false;
}

/// The address of the backend is fixed when the app is built:
/// flutter run --dart-define=API_URL=http://10.0.2.2:8080
/// Without it the app runs on made-up data and needs no server.
const apiUrl = String.fromEnvironment('API_URL');
