import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api.dart';
import 'language.dart';
import 'media.dart';
import 'uploads.dart';

/// Must be the version in pubspec.yaml. A test compares them.
const appVersion = '0.5.2';

enum Stage { starting, offline, tooOld, signedOut, signedIn }

/// Who is signed in, and the parts of the app that live as long as they do.
class Session extends ChangeNotifier {
  Session({required this.api, required this.uploads, this.media = const Media(), this.demo = false, this.demoGuardian}) {
    api.onSignedOut = _signedOut;
    api.onAccountChanged = () {
      if (stage == Stage.signedIn) look();
    };
  }

  final Api api;
  final Uploads uploads;
  final Media media;

  /// True when the app talks to the made-up backend inside it.
  final bool demo;

  /// Answers for the guardian in the demo, where there is no website.
  final void Function(bool yes)? demoGuardian;

  Stage stage = Stage.starting;
  late Meta meta;
  Me? me;

  /// Where signing in stands. It stays when the language changes on that page.
  String typedPhone = '';
  String? codeSentTo, devCode;

  /// The open tab. It stays when the language changes and every screen is drawn again.
  int tab = 0;

  /// A player's account is erased when the guardian says no, or doesn't answer in
  /// time, and the server then only says "signed out". This is where the account
  /// stood before, so the sign-in page can say what happened. Nothing else is kept.
  String? endedFrom;
  String? _stood;

  static const _store = FlutterSecureStorage(), _owner = 'owner', _account = 'player_account';

  Future<void> _remember(String? account) async {
    endedFrom = null;
    if (account == _stood) return;
    _stood = account;
    if (!demo) await _store.write(key: _account, value: account); // Null deletes it.
  }

  bool _looking = false;

  /// Looks quietly whether the account changed. A change closes every open page,
  /// so [may] is asked again once the answer is here. If not, the next look will tell.
  Future<void> look({bool Function()? may}) async {
    if (_looking || me == null) return;
    _looking = true;
    try {
      await refreshMe(may: may);
    } catch (_) {
      // No connection: the next look will tell.
    } finally {
      _looking = false;
    }
  }

  Future<void> start() async {
    _go(Stage.starting);
    try {
      meta = await api.meta();
      if (olderThan(appVersion, meta.minAppVersion)) return _go(Stage.tooOld);
      api.token = demo ? null : await _store.read(key: tokenKey);
      _stood = demo ? null : await _store.read(key: _account);
      if (api.token == null) {
        endedFrom = _stood;
        return _go(Stage.signedOut);
      }
      me = await api.me();
      await _remember(me!.playerAccount);
      await _own(me!);
      await language.follow(me!.id, me!.language, api.setLanguage);
      _go(Stage.signedIn);
      await uploads.resume();
    } on ApiError catch (e) {
      if (e.status != 401) _go(Stage.offline); // 401 already went through _signedOut.
    } catch (_) {
      // No connection, or this phone's storage failed. Never leave the person on a turning wheel.
      if (stage == Stage.starting) _go(Stage.offline);
    }
  }

  /// Clips on this phone wait for the person who chose them. When someone else
  /// signs in, they go: that person may not see or send them.
  Future<void> _own(Me person) async {
    if (demo) return;
    if (await _store.read(key: _owner) case final before? when before != person.id) {
      await uploads.cancelAll();
      await media.clear();
    }
    await _store.write(key: _owner, value: person.id);
  }

  Future<void> signIn(String phone, String code) async => _enter(await api.login(phone, code));

  Future<void> signUp(NewAccount account, String code) async => _enter(await api.signUp(account, code));

  Future<void> _enter((String, Me) answer) async {
    final (token, person) = answer;
    await _own(person); // Before the token: a waiting upload must not use it for someone else's clip.
    if (!demo) await _store.write(key: tokenKey, value: token);
    api.token = token;
    me = person;
    await _remember(person.playerAccount);
    typedPhone = '';
    codeSentTo = devCode = null;
    await language.follow(person.id, person.language, api.setLanguage);
    _go(Stage.signedIn);
    await uploads.resume();
  }

  Future<void> refreshMe({bool Function()? may}) async {
    final asked = api.token, now = await api.me();
    if (asked == null || asked != api.token) return; // Signed out meanwhile, or someone else came.
    final changed = now.playerAccount != me?.playerAccount;
    if (changed && may != null && !may()) return;
    if (changed) tab = 0;
    me = now;
    await _remember(now.playerAccount);
    notifyListeners();
    if (changed && now.playerAccount == 'open') await uploads.resume(); // They stopped when it closed.
  }

  /// Clips that were not sent yet stay with the person who chose them, so they
  /// don't outlive the sign-out.
  Future<void> signOut({bool everywhere = false}) async {
    try {
      await api.logout(everywhere: everywhere);
    } catch (e) {
      // The other devices would stay signed in. A 401 means this session had ended already.
      if (everywhere && !(e is ApiError && e.status == 401)) rethrow;
    }
    await _leave();
  }

  Future<void> deleteAccount() async {
    try {
      await api.deleteMe();
    } on ApiError catch (e) {
      if (e.status != 401) rethrow; // Deleted before, and the answer got lost.
    }
    await _leave();
  }

  /// Nothing of the family stays on this phone.
  Future<void> _leave() async {
    await uploads.cancelAll();
    await media.clear();
    await _remember(null); // They left themselves: there is nothing to explain.
    await _signedOut();
  }

  Future<void> _signedOut() async {
    api.token = null;
    me = null;
    endedFrom = _stood;
    _go(Stage.signedOut);
    // Clips wait for their owner to sign in again. But for a player this also means
    // "erased", and then none may stay. Before the token: if the app is closed
    // half way, the next start comes here again.
    if (_stood != null) {
      await uploads.cancelAll();
      await media.clear();
    }
    if (!demo) await _store.delete(key: tokenKey);
  }

  void _go(Stage next) {
    stage = next;
    tab = 0;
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
