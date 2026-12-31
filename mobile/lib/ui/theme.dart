import 'package:material_ui/material_ui.dart';

/// Colours of a painted indoor court: blue floor, white lines, one orange ball.
/// The whole look is in this file and in `court.dart`: change it here, not in the screens.
/// Orange is kept for the ball and for the one main action of a screen.
abstract final class Court {
  static const floor = Color(0xFF17408B);
  static const deep = Color(0xFF0E2A5E);
  static const paint = Color(0xFFDCE6F7);
  static const ball = Color(0xFFD9500B);
  static const ink = Color(0xFF14203A);
  static const quiet = Color(0xFF56627C);
  static const line = Color(0xFFD3DBE8);
  static const border = Color(0xFFAFBBD0);
  static const outline = Color(0xFF8592AB);
  static const track = Color(0xFFB9C7E0);
  static const page = Color(0xFFF2F5FA);
  static const good = Color(0xFF10714A);
  static const goodBack = Color(0xFFDDF3E8);
  static const wait = Color(0xFF7A5200);
  static const waitBack = Color(0xFFFCEFCF);
  static const bad = Color(0xFFB3261E);
  static const badBack = Color(0xFFFBE4E2);
}

/// How round the corners are.
abstract final class Round {
  static const card = BorderRadius.all(Radius.circular(14));
  static const control = BorderRadius.all(Radius.circular(12));
  static const chip = BorderRadius.all(Radius.circular(10));
  static const tag = BorderRadius.all(Radius.circular(7));
  static const bar = BorderRadius.all(Radius.circular(3));
}

const display = 'Alexandria';
const body = 'PlexArabic';

/// Short words on tags, on the court and under icons.
const tagText = TextStyle(fontSize: 13, height: 1.5, fontWeight: FontWeight.w600);

ThemeData theme() {
  const scheme = ColorScheme(
    brightness: Brightness.light,
    primary: Court.floor,
    onPrimary: Colors.white,
    primaryContainer: Court.paint,
    onPrimaryContainer: Court.deep,
    secondary: Court.ball,
    onSecondary: Colors.white,
    secondaryContainer: Court.paint,
    onSecondaryContainer: Court.deep,
    error: Court.bad,
    onError: Colors.white,
    surface: Colors.white,
    onSurface: Court.ink,
    onSurfaceVariant: Court.quiet,
    outline: Court.outline,
    outlineVariant: Court.line,
  );
  const shape = RoundedRectangleBorder(borderRadius: Round.control);
  const label = TextStyle(fontFamily: body, fontSize: 16, fontWeight: FontWeight.w600);
  TextStyle head(double size, [FontWeight weight = FontWeight.w600]) =>
      TextStyle(fontFamily: display, fontSize: size, fontWeight: weight, color: Court.ink, height: 1.4);
  return ThemeData(
    colorScheme: scheme,
    fontFamily: body,
    scaffoldBackgroundColor: Court.page,
    splashFactory: InkRipple.splashFactory, // Light on weak graphics chips.
    textTheme: TextTheme(
      headlineSmall: head(24, FontWeight.w700),
      titleLarge: head(19),
      titleMedium: head(16),
      titleSmall: head(14),
      bodyLarge: const TextStyle(fontSize: 16, height: 1.55, color: Court.ink),
      bodyMedium: const TextStyle(fontSize: 15, height: 1.55, color: Court.ink),
      bodySmall: const TextStyle(fontSize: 13, height: 1.5, color: Court.quiet),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: Court.page,
      foregroundColor: Court.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: head(19),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(borderRadius: Round.card, side: const BorderSide(color: Court.line)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(minimumSize: const Size(64, 50), shape: shape, textStyle: label),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
          minimumSize: const Size(64, 50), shape: shape, textStyle: label, side: const BorderSide(color: Court.border)),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(minimumSize: const Size(48, 48), textStyle: label)),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: Round.control),
      enabledBorder: OutlineInputBorder(
          borderRadius: Round.control, borderSide: const BorderSide(color: Court.border)),
      helperMaxLines: 3,
      errorMaxLines: 3,
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: Court.paint,
      side: const BorderSide(color: Court.border),
      shape: RoundedRectangleBorder(borderRadius: Round.chip),
      labelStyle: const TextStyle(fontFamily: body, fontSize: 15, color: Court.ink),
      showCheckmark: false,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      indicatorColor: Court.paint,
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(
          fontFamily: body, fontSize: 13, color: Court.ink,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w400)),
    ),
    snackBarTheme: const SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: Court.ink,
        contentTextStyle: TextStyle(fontFamily: body, fontSize: 15, color: Colors.white)),
    sliderTheme: const SliderThemeData(inactiveTrackColor: Court.track, activeTrackColor: Court.floor, thumbColor: Court.floor),
    dividerTheme: const DividerThemeData(color: Court.line, space: 1),
  );
}
