import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart';

const modes = {'system': 'زي الموبايل', 'light': 'فاتح', 'dark': 'غامق'};

/// Light or dark: the phone's setting, unless the person chose one here.
final mode = ModeChoice();

class ModeChoice extends ValueNotifier<ThemeMode> {
  ModeChoice() : super(ThemeMode.system);

  static const _store = FlutterSecureStorage(), _key = 'mode';

  Future<void> load() async {
    try {
      final saved = await _store.read(key: _key);
      value = ThemeMode.values.firstWhere((m) => m.name == saved, orElse: () => ThemeMode.system);
    } on Exception {
      // The phone's setting is a fine answer.
    }
  }

  Future<void> choose(String name) async {
    value = ThemeMode.values.byName(name);
    await _store.write(key: _key, value: name);
  }
}
