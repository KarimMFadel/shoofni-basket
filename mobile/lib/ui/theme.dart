import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../data/language.dart';

/// The colours of one mode. The whole look is in this file and in `court.dart`:
/// change it here, not in the screens. Orange is for the main action and for
/// what matters most on a screen.
@immutable
class Look extends ThemeExtension<Look> {
  const Look({
    required this.brightness, required this.page, required this.band, required this.card, required this.field, required this.line, required this.border, required this.ink, required this.quiet, required this.accent, required this.onAccent, required this.tint, required this.wordFrom, required this.wordTo, required this.glow, required this.halo, required this.court, required this.courtKey, required this.courtLine, required this.good, required this.goodBack, required this.wait, required this.waitBack, required this.bad, required this.badBack, //
  });

  static const dark = Look(
    brightness: Brightness.dark,
    page: Color(0xFF080705),
    band: Color(0xFF0C0A08),
    card: Color(0xFF130F0C),
    field: Color(0xFF080705),
    line: Color(0xFF2A221C),
    border: Color(0xFF7A6C61),
    ink: Color(0xFFFAF7F4),
    quiet: Color(0xFFA8A19B),
    accent: Color(0xFFFF7315),
    onAccent: Color(0xFF0B0705),
    tint: Color(0xFF2B190D),
    wordFrom: Color(0xFFFF7A1C),
    wordTo: Color(0xFFF04A2A),
    glow: Color(0x61FF7315),
    halo: Color(0x1CFF7315),
    court: Color(0xFF1B1410),
    courtKey: Color(0xFF3D1D0D),
    courtLine: Color(0xFFB98F73),
    good: Color(0xFF5FD39A),
    goodBack: Color(0xFF0F2A1D),
    wait: Color(0xFFF5C25B),
    waitBack: Color(0xFF2E220A),
    bad: Color(0xFFFF8A7D),
    badBack: Color(0xFF361512),
  );
  static const light = Look(
    brightness: Brightness.light,
    page: Color(0xFFFAF6F2),
    band: Color(0xFFF3ECE5),
    card: Color(0xFFFFFFFF),
    field: Color(0xFFFFFFFF),
    line: Color(0xFFE6DBD1),
    border: Color(0xFF8C7F75),
    ink: Color(0xFF1A120D),
    quiet: Color(0xFF62574F),
    accent: Color(0xFFB63C0B),
    onAccent: Color(0xFFFFFFFF),
    tint: Color(0xFFFFEBDD),
    wordFrom: Color(0xFFD9480F),
    wordTo: Color(0xFFB91C1C),
    glow: Color(0x47EC5A14),
    halo: Color(0x21FF7315),
    court: Color(0xFFF6E3D3),
    courtKey: Color(0xFFEBC4A6),
    courtLine: Color(0xFF8A4B25),
    good: Color(0xFF15633A),
    goodBack: Color(0xFFDDF3E6),
    wait: Color(0xFF754C00),
    waitBack: Color(0xFFFCEFCF),
    bad: Color(0xFFA8231B),
    badBack: Color(0xFFFBE4E1),
  );

  final Brightness brightness;
  final Color page, band, card, field, line, border, ink, quiet, accent, onAccent, tint, wordFrom, wordTo, glow, halo, court, courtKey, courtLine;
  final Color good, goodBack, wait, waitBack, bad, badBack;

  /// The main button and what matters most, in both modes: orange at the top
  /// where reading starts, and red at the bottom where it ends.
  static const heat = LinearGradient(
      colors: [Color(0xFFFF7315), Color(0xFFEC3A26)], begin: AlignmentDirectional.topStart, end: AlignmentDirectional.bottomEnd);
  static const onHeat = Color(0xFF0B0705);

  /// For words of 28 and up. Smaller ones would be hard to read.
  LinearGradient get wordHeat => LinearGradient(colors: [wordFrom, wordTo], begin: AlignmentDirectional.centerStart, end: AlignmentDirectional.centerEnd);

  /// One plain shadow, no blur filter, so it costs a cheap phone nothing.
  List<BoxShadow> get shine => [BoxShadow(color: glow, offset: const Offset(0, 6), blurRadius: 24)];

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
  static const card = BorderRadius.all(Radius.circular(12));
  static const control = BorderRadius.all(Radius.circular(8));
  static const tag = BorderRadius.all(Radius.circular(6));
  static const bar = BorderRadius.all(Radius.circular(9));
}

const body = 'PlexArabic';

/// Headings, names and big numbers. The font has one weight: a bold on top of it
/// is drawn by the phone, and looks broken.
/// English has its own narrow font, so it is drawn larger. A name typed in Arabic
/// stays in Lalezar there.
TextStyle head(double size, [Color? color]) => language.english
    ? wordmark(size * 1.12, color).copyWith(height: 1.2)
    : TextStyle(fontFamily: 'Lalezar', fontSize: size, fontWeight: FontWeight.w400, height: 1.3, color: color);

/// The name of the app looks the same in both languages.
TextStyle wordmark(double size, [Color? color]) => TextStyle(
    fontFamily: 'BebasNeue', fontFamilyFallback: const ['Lalezar'], fontSize: size, letterSpacing: size * .015, fontWeight: FontWeight.w400, color: color);

/// For gradients drawn by hand, which don't know which way the page reads.
TextDirection get reading => t(TextDirection.rtl, TextDirection.ltr);

/// Short words on tags, on the court and under icons.
const tagText = TextStyle(fontFamily: body, fontSize: 15, height: 1.5, fontWeight: FontWeight.w600);

/// The clock and the back buttons of the phone, readable on our page.
SystemUiOverlayStyle overlay(Look look) =>
    (look.brightness == Brightness.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
        .copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: look.card);

/// For what can't be taken back: red words and a red edge, without the heat of the main button.
ButtonStyle danger(Look look) => ButtonStyle(
      foregroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.disabled) ? look.quiet : look.bad),
      iconColor: WidgetStatePropertyAll(look.bad),
      side: WidgetStateProperty.resolveWith((s) => BorderSide(color: s.contains(WidgetState.disabled) ? look.line : look.bad)),
    );

ThemeData theme(Look look) {
  final scheme = ColorScheme(
    brightness: look.brightness,
    primary: look.accent,
    onPrimary: look.onAccent,
    primaryContainer: look.tint,
    onPrimaryContainer: look.ink,
    secondary: look.accent,
    onSecondary: look.onAccent,
    secondaryContainer: look.tint,
    onSecondaryContainer: look.ink,
    error: look.bad,
    onError: look.onAccent,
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
  const label = TextStyle(fontFamily: body, fontSize: 17, height: 1.4, fontWeight: FontWeight.w600);
  const padding = EdgeInsets.symmetric(horizontal: 16, vertical: 10);
  OutlineInputBorder edge(Color color, double width) =>
      OutlineInputBorder(borderRadius: Round.control, borderSide: BorderSide(color: color, width: width));
  return ThemeData(
    colorScheme: scheme,
    fontFamily: body,
    extensions: [look],
    scaffoldBackgroundColor: look.page,
    splashFactory: InkRipple.splashFactory, // Light on weak graphics chips.
    textTheme: TextTheme(
      headlineMedium: head(46, look.ink),
      headlineSmall: head(31, look.ink),
      titleLarge: head(27, look.ink),
      titleMedium: head(25, look.ink),
      titleSmall: label.copyWith(color: look.ink),
      bodyLarge: TextStyle(fontSize: 17, height: 1.6, color: look.ink),
      bodyMedium: TextStyle(fontSize: 17, height: 1.6, color: look.ink),
      bodySmall: TextStyle(fontSize: 16, height: 1.5, color: look.quiet),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: look.page,
      foregroundColor: look.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      toolbarHeight: 64,
      shape: Border(bottom: BorderSide(color: look.line)),
      systemOverlayStyle: overlay(look),
      titleTextStyle: head(27, look.ink),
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
        minimumSize: const Size(64, 54),
        padding: padding,
        shape: shape,
        textStyle: label,
        backgroundColor: Colors.transparent,
        foregroundColor: Look.onHeat,
        iconColor: Look.onHeat,
        shadowColor: Colors.transparent,
        disabledBackgroundColor: look.band,
        disabledForegroundColor: look.quiet,
        disabledIconColor: look.quiet,
      ).copyWith(
        side: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.disabled) ? BorderSide(color: look.line) : null),
        backgroundBuilder: (_, states, child) => states.contains(WidgetState.disabled)
            ? child!
            : DecoratedBox(
                decoration: BoxDecoration(gradient: Look.heat, borderRadius: Round.control, boxShadow: look.shine), child: child),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(64, 52),
        padding: padding,
        shape: shape,
        textStyle: label,
        backgroundColor: look.field,
        foregroundColor: look.ink,
        iconColor: look.accent,
        iconSize: 22,
        side: BorderSide(color: look.border),
      ),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(minimumSize: const Size(48, 48), textStyle: label)),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: look.field,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
      hintStyle: TextStyle(color: look.quiet, fontWeight: FontWeight.w400),
      helperStyle: TextStyle(fontFamily: body, fontSize: 16, height: 1.5, color: look.quiet),
      errorStyle: TextStyle(fontFamily: body, fontSize: 16, height: 1.5, color: look.bad, fontWeight: FontWeight.w600),
      border: edge(look.border, 1),
      enabledBorder: edge(look.border, 1),
      focusedBorder: edge(look.accent, 3),
      errorBorder: edge(look.bad, 2),
      focusedErrorBorder: edge(look.bad, 3),
      helperMaxLines: 3,
      errorMaxLines: 3,
    ),
    chipTheme: ChipThemeData(
      backgroundColor: look.field,
      selectedColor: look.tint,
      disabledColor: look.band,
      side: WidgetStateBorderSide.resolveWith((s) => s.contains(WidgetState.selected)
          ? BorderSide(color: look.accent, width: 2)
          : BorderSide(color: s.contains(WidgetState.disabled) ? look.line : look.border)),
      shape: const RoundedRectangleBorder(borderRadius: Round.control),
      labelStyle: TextStyle(fontFamily: body, fontSize: 17, height: 1.4, color: look.ink),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 11),
      iconTheme: IconThemeData(color: look.accent, size: 20),
      deleteIconColor: look.quiet,
      showCheckmark: false,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: look.card,
      elevation: 0,
      height: 72,
      indicatorColor: look.tint,
      iconTheme: WidgetStateProperty.resolveWith(
          (s) => IconThemeData(size: 24, color: s.contains(WidgetState.selected) ? look.accent : look.quiet)),
      labelTextStyle: WidgetStateProperty.resolveWith(
          (s) => tagText.copyWith(color: s.contains(WidgetState.selected) ? look.accent : look.quiet)),
    ),
    dialogTheme: DialogThemeData(
        backgroundColor: look.card,
        shape: RoundedRectangleBorder(borderRadius: Round.card, side: BorderSide(color: look.line))),
    bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: look.card,
        dragHandleColor: look.border,
        shape: RoundedRectangleBorder(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(12)), side: BorderSide(color: look.line))),
    snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        shape: shape,
        backgroundColor: look.ink,
        contentTextStyle: TextStyle(fontFamily: body, fontSize: 16, height: 1.5, color: look.page)),
    sliderTheme: SliderThemeData(
        trackHeight: 8,
        inactiveTrackColor: look.line,
        activeTrackColor: look.accent,
        thumbColor: look.accent,
        activeTickMarkColor: Colors.transparent,
        inactiveTickMarkColor: Colors.transparent,
        valueIndicatorColor: look.ink,
        valueIndicatorTextStyle: tagText.copyWith(color: look.page)),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: look.accent, linearTrackColor: look.line),
    dividerTheme: DividerThemeData(color: look.line, space: 1, thickness: 1),
  );
}
