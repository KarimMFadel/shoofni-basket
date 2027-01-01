import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import 'theme.dart';

Map<String, String> get modes => {'system': t('زي الموبايل', 'Same as device'), 'light': t('فاتح', 'Light'), 'dark': t('غامق', 'Dark')};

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

/// A button with an edge, in the bar at the top.
class BarButton extends StatelessWidget {
  const BarButton({required this.tooltip, required this.icon, required this.onPressed, this.dot = false, super.key});
  final String tooltip;
  final IconData icon;
  final bool dot;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsetsDirectional.only(start: 8),
        child: Badge(
          isLabelVisible: dot,
          smallSize: 11,
          backgroundColor: context.look.accent,
          child: IconButton(
            tooltip: tooltip,
            onPressed: onPressed,
            icon: Icon(icon),
            style: IconButton.styleFrom(
                fixedSize: const Size(48, 48),
                shape: const RoundedRectangleBorder(borderRadius: Round.control),
                side: BorderSide(color: context.look.border)),
          ),
        ),
      );
}

/// Says the other language in that language, for pages before the account page.
class LanguageButton extends StatelessWidget {
  const LanguageButton({this.person, this.save, super.key});
  final String? person;
  final Future<void> Function(String)? save;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsetsDirectional.only(start: 8),
        child: OutlinedButton(
          onPressed: () => language.choose(t('en', 'ar'), person: person, save: save),
          style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)),
          child: Text(t('English', 'العربية'), textScaler: MediaQuery.textScalerOf(context).clamp(maxScaleFactor: 1.4)),
        ),
      );
}

/// Turns the light on or off from any main screen.
class ModeButton extends StatelessWidget {
  const ModeButton({super.key});

  @override
  Widget build(BuildContext context) {
    final dark = context.look.brightness == Brightness.dark;
    return BarButton(
      tooltip: dark ? t('الشكل الفاتح', 'Light look') : t('الشكل الغامق', 'Dark look'),
      icon: dark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
      onPressed: () => mode.choose(dark ? 'light' : 'dark'),
    );
  }
}
