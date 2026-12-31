import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

/// The colours of one mode. The whole look is in this file and in `court.dart`:
/// change it here, not in the screens. Orange is for the main action and for
/// what matters most on a screen.
@immutable
class Look extends ThemeExtension<Look> {
  const Look({
    required this.brightness, required this.page, required this.card, required this.field, required this.line,
    required this.border, required this.ink, required this.quiet, required this.accent, required this.tint,
    required this.onTint, required this.hot, required this.onHot, required this.glow, required this.court,
    required this.courtKey, required this.courtLine, required this.good, required this.goodBack, required this.wait,
    required this.waitBack, required this.bad, required this.badBack, //
  });

  static const dark = Look(
    brightness: Brightness.dark,
    page: Color(0xFF080605),
    card: Color(0xFF15100D),
    field: Color(0xFF0C0907),
    line: Color(0xFF2A221D),
    border: Color(0xFF6E6158),
    ink: Color(0xFFF7F3EF),
    quiet: Color(0xFFA89E96),
    accent: Color(0xFFFF7A1A),
    tint: Color(0xFF331A0B),
    onTint: Color(0xFFFFC79E),
    hot: [Color(0xFFFF7A1A), Color(0xFFF2442B)],
    onHot: Color(0xFF160A04),
    glow: Color(0x59FF6A1A),
    court: Color(0xFF1C1410),
    courtKey: Color(0xFF331A0B),
    courtLine: Color(0xFFB98B6C),
    good: Color(0xFF6FD9A2),
    goodBack: Color(0xFF0F2B1E),
    wait: Color(0xFFF5C65B),
    waitBack: Color(0xFF30240A),
    bad: Color(0xFFFF8C7E),
    badBack: Color(0xFF3A1411),
  );
  static const light = Look(
    brightness: Brightness.light,
    page: Color(0xFFFAF7F4),
    card: Color(0xFFFFFFFF),
    field: Color(0xFFFFFFFF),
    line: Color(0xFFE7DED6),
    border: Color(0xFF8E8178),
    ink: Color(0xFF1B1310),
    quiet: Color(0xFF665B54),
    accent: Color(0xFFBF3F0A),
    tint: Color(0xFFFFE7D6),
    onTint: Color(0xFF7A2A07),
    hot: [Color(0xFFFF7A1A), Color(0xFFF2442B)],
    onHot: Color(0xFF160A04),
    glow: Color(0x33FF6A1A),
    court: Color(0xFFF3DDC9),
    courtKey: Color(0xFFE9BF9C),
    courtLine: Color(0xFF9A5A33),
    good: Color(0xFF10714A),
    goodBack: Color(0xFFDDF3E8),
    wait: Color(0xFF7A5200),
    waitBack: Color(0xFFFCEFCF),
    bad: Color(0xFFB3261E),
    badBack: Color(0xFFFBE4E2),
  );

  final Brightness brightness;
  final Color page, card, field, line, border, ink, quiet, accent, tint, onTint, onHot, glow, court, courtKey, courtLine;
  final Color good, goodBack, wait, waitBack, bad, badBack;

  /// The two ends of the main button.
  final List<Color> hot;

  LinearGradient get heat => LinearGradient(colors: hot, begin: Alignment.centerRight, end: Alignment.centerLeft);

  @override
  Look copyWith() => this;
  @override
  Look lerp(Look? other, double t) => t < .5 ? this : other ?? this;
}

extension Looks on BuildContext {
  Look get look => Theme.of(this).extension<Look>()!;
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

/// The clock and the back buttons of the phone, readable on our page.
SystemUiOverlayStyle overlay(Look look) =>
    (look.brightness == Brightness.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
        .copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: look.page);

/// For what can't be taken back: plain red, without the heat of the main button.
ButtonStyle danger(BuildContext context) {
  final colors = Theme.of(context).colorScheme;
  return FilledButton.styleFrom(backgroundColor: colors.error, foregroundColor: colors.onError)
      .copyWith(backgroundBuilder: (_, _, child) => child!);
}

ThemeData theme(Look look) {
  final scheme = ColorScheme(
    brightness: look.brightness,
    primary: look.accent,
    onPrimary: look.brightness == Brightness.dark ? look.onHot : Colors.white,
    primaryContainer: look.tint,
    onPrimaryContainer: look.onTint,
    secondary: look.accent,
    onSecondary: look.brightness == Brightness.dark ? look.onHot : Colors.white,
    secondaryContainer: look.tint,
    onSecondaryContainer: look.onTint,
    error: look.bad,
    onError: look.brightness == Brightness.dark ? look.onHot : Colors.white,
    surface: look.card,
    onSurface: look.ink,
    onSurfaceVariant: look.quiet,
    surfaceContainerLow: look.card,
    surfaceContainer: look.card,
    surfaceContainerHigh: look.card,
    surfaceContainerHighest: look.tint,
    outline: look.border,
    outlineVariant: look.line,
  );
  const shape = RoundedRectangleBorder(borderRadius: Round.control);
  const label = TextStyle(fontFamily: body, fontSize: 16, fontWeight: FontWeight.w600);
  TextStyle head(double size, [FontWeight weight = FontWeight.w600]) =>
      TextStyle(fontFamily: display, fontSize: size, fontWeight: weight, color: look.ink, height: 1.4);
  return ThemeData(
    colorScheme: scheme,
    fontFamily: body,
    extensions: [look],
    scaffoldBackgroundColor: look.page,
    splashFactory: InkRipple.splashFactory, // Light on weak graphics chips.
    textTheme: TextTheme(
      headlineSmall: head(24, FontWeight.w700),
      titleLarge: head(19),
      titleMedium: head(16),
      titleSmall: head(14),
      bodyLarge: TextStyle(fontSize: 16, height: 1.55, color: look.ink),
      bodyMedium: TextStyle(fontSize: 15, height: 1.55, color: look.ink),
      bodySmall: TextStyle(fontSize: 13, height: 1.5, color: look.quiet),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: look.page,
      foregroundColor: look.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      systemOverlayStyle: overlay(look),
      titleTextStyle: head(19),
    ),
    cardTheme: CardThemeData(
      color: look.card,
      elevation: 0,
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(borderRadius: Round.card, side: BorderSide(color: look.line)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, 52),
        shape: shape,
        textStyle: label.copyWith(fontWeight: FontWeight.w700),
        backgroundColor: Colors.transparent,
        foregroundColor: look.onHot,
        shadowColor: Colors.transparent,
        disabledBackgroundColor: look.line,
        disabledForegroundColor: look.quiet,
      ).copyWith(
        // One plain shadow, drawn once: the glow costs a cheap phone nothing.
        backgroundBuilder: (context, states, child) => states.contains(WidgetState.disabled)
            ? child!
            : DecoratedBox(decoration: BoxDecoration(gradient: look.heat, borderRadius: Round.control), child: child),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
          minimumSize: const Size(64, 50), shape: shape, textStyle: label, foregroundColor: look.ink, iconColor: look.accent, side: BorderSide(color: look.border)),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(minimumSize: const Size(48, 48), textStyle: label)),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: look.field,
      border: OutlineInputBorder(borderRadius: Round.control),
      enabledBorder: OutlineInputBorder(
          borderRadius: Round.control, borderSide: BorderSide(color: look.border)),
      helperMaxLines: 3,
      errorMaxLines: 3,
    ),
    chipTheme: ChipThemeData(
      backgroundColor: look.card,
      selectedColor: look.tint,
      side: BorderSide(color: look.border),
      shape: RoundedRectangleBorder(borderRadius: Round.chip),
      labelStyle: TextStyle(fontFamily: body, fontSize: 15, color: look.ink),
      showCheckmark: false,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: look.card,
      indicatorColor: look.tint,
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(
          fontFamily: body, fontSize: 13, color: look.ink,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w400)),
    ),
    snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: look.ink,
        contentTextStyle: TextStyle(fontFamily: body, fontSize: 15, color: look.page)),
    sliderTheme: SliderThemeData(inactiveTrackColor: look.line, activeTrackColor: look.accent, thumbColor: look.accent),
    dividerTheme: DividerThemeData(color: look.line, space: 1),
  );
}
