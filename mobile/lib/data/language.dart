/// Arabic or English. Arabic unless the person chooses, here or on the website.
library;

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// The same words in both languages, side by side, so neither can be forgotten.
T t<T>(T arabic, T english) => language.english ? english : arabic;

final language = LanguageChoice();

class LanguageChoice extends ValueNotifier<String> {
  LanguageChoice() : super('ar');

  static const all = {'ar': 'العربية', 'en': 'English'};
  static const _store = FlutterSecureStorage(), _key = 'language', _toSend = 'language_to_send', _anyone = 'anyone';

  bool get english => value == 'en';

  Future<void> load() async {
    try {
      if (await _store.read(key: _key) case final saved? when all.containsKey(saved)) value = saved;
    } on Exception {
      // Arabic is a fine answer.
    }
  }

  /// The person chose it. When they are signed in, [person] is their id and
  /// [save] tells their account.
  Future<void> choose(String next, {String? person, Future<void> Function(String)? save}) async {
    value = next;
    await _store.write(key: _key, value: next);
    await _store.write(key: _toSend, value: person ?? _anyone);
    if (save != null) unawaited(_send(save));
  }

  /// After signing in: the language of the account, unless [person], or whoever
  /// is signing in now, has just chosen another one on this phone.
  Future<void> follow(String person, String? account, Future<void> Function(String) save) async {
    try {
      final waits = await _store.read(key: _toSend);
      if (account == null || waits == person || waits == _anyone) return unawaited(_send(save));
      if (waits != null) await _store.delete(key: _toSend); // Somebody else's.
      if (!all.containsKey(account) || account == value) return;
      value = account;
      await _store.write(key: _key, value: account);
    } on Exception {
      // The words on the screen are right; only remembering them failed.
    }
  }

  bool _sending = false;

  /// Never waited for: the person goes on while it is sent. One at a time, until
  /// the account has what is on the screen.
  Future<void> _send(Future<void> Function(String) save) async {
    if (_sending) return;
    _sending = true;
    try {
      String sent;
      do {
        sent = value;
        await save(sent);
      } while (sent != value);
      await _store.delete(key: _toSend);
    } catch (_) {
      // Tried again the next time the app opens.
    } finally {
      _sending = false;
    }
  }
}
