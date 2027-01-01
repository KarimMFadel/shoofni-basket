import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/labels.dart';
import 'common.dart' show sure, working;
import 'theme.dart';

/// The name of the app beside its ball. The second word takes the heat.
class Brand extends StatelessWidget {
  const Brand({super.key});

  @override
  Widget build(BuildContext context) {
    final at = appName.indexOf(RegExp('[A-Z]'), 1), cut = at < 0 ? appName.length : at;
    return Semantics(
      label: appName,
      excludeSemantics: true,
      child: Row(mainAxisAlignment: MainAxisAlignment.center, mainAxisSize: MainAxisSize.min, spacing: 12, children: [
        const Tile(Icons.sports_basketball_outlined, hot: true),
        Flexible(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Row(textDirection: TextDirection.ltr, children: [
              Text(appName.substring(0, cut).toUpperCase(), style: wordmark(42, context.look.ink)),
              if (cut < appName.length) HotText(appName.substring(cut).toUpperCase(), style: wordmark(42)),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// Words in the heat. For 28 and up only, and for one phrase on a screen.
class HotText extends StatelessWidget {
  const HotText(this.text, {required this.style, super.key});
  final String text;
  final TextStyle style;

  @override
  Widget build(BuildContext context) => ShaderMask(
      blendMode: BlendMode.srcIn, shaderCallback: (box) => context.look.wordHeat.createShader(box, textDirection: Directionality.of(context)),
      child: Text(text, style: style.copyWith(color: Colors.white, height: 1.35)));
}

/// A square with an icon, before a line in a list.
class Tile extends StatelessWidget {
  const Tile(this.icon, {this.hot = false, super.key});
  final IconData icon;
  final bool hot;

  @override
  Widget build(BuildContext context) => Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
            color: context.look.tint, gradient: hot ? Look.heat : null, borderRadius: Round.control, boxShadow: hot ? context.look.shine : null),
        child: Icon(icon, size: hot ? 30 : 24, color: hot ? Look.onHeat : context.look.accent),
      );
}

/// A tile, two lines, and something at the end. Lines in one box are split by a thin line.
class LineRow extends StatelessWidget {
  const LineRow({required this.icon, required this.title, this.note, this.end, this.onTap, super.key});
  final IconData icon;
  final String title;
  final String? note;
  final Widget? end;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Row(spacing: 14, children: [
            Tile(icon),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: Theme.of(context).textTheme.titleSmall),
                if (note != null) Text(note!, style: Theme.of(context).textTheme.bodySmall),
              ]),
            ),
            ?end,
          ]),
        ),
      );
}

class LineBox extends StatelessWidget {
  const LineBox({required this.children, super.key});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Card(
        child: Column(children: [
          for (final (i, row) in children.indexed) ...[if (i > 0) const Divider(indent: 16, endIndent: 16), row],
        ]),
      );
}

enum Tone { quiet, good, wait, bad }

extension Tones on Look {
  (Color, Color) of(Tone tone) => switch (tone) {
        Tone.quiet => (quiet, band),
        Tone.good => (good, goodBack),
        Tone.wait => (wait, waitBack),
        Tone.bad => (bad, badBack),
      };
}

const toneIcons = {Tone.good: Icons.check, Tone.wait: Icons.schedule, Tone.bad: Icons.warning_amber_rounded};

/// A state in a few words. The icon says it too, for people who don't see the colour.
class Tag extends StatelessWidget {
  const Tag(this.text, {this.tone = Tone.quiet, this.icon, super.key});
  final String text;
  final Tone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final (front, back) = context.look.of(tone);
    final mark = icon ?? toneIcons[tone];
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
      decoration: BoxDecoration(
          color: back, borderRadius: Round.tag, border: tone == Tone.quiet ? Border.all(color: context.look.line) : null),
      child: Row(mainAxisSize: MainAxisSize.min, spacing: 5, children: [
        if (mark != null) Icon(mark, size: 17, color: front),
        Flexible(child: Text(text, style: tagText.copyWith(color: front))),
      ]),
    );
  }
}

/// Something to know before going on.
class Note extends StatelessWidget {
  const Note(this.text, {this.title, this.tone = Tone.wait, this.icon = Icons.warning_amber_rounded, this.action, super.key});
  final String text;
  final String? title;
  final Tone tone;
  final IconData icon;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final (front, back) = context.look.of(tone);
    final fonts = Theme.of(context).textTheme;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: back, borderRadius: Round.card),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
        Padding(padding: const EdgeInsets.only(top: 2), child: Icon(icon, color: front)),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (title != null) Text(title!, style: fonts.titleSmall),
            Text(text, style: fonts.bodyMedium),
            ?action,
          ]),
        ),
      ]),
    );
  }
}

/// A link inside the page.
class Link extends StatelessWidget {
  const Link(this.text, this.onPressed, {this.icon, super.key});
  final String text;
  final IconData? icon;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) => Align(
        alignment: AlignmentDirectional.centerStart,
        child: TextButton.icon(
          onPressed: onPressed,
          icon: icon == null ? null : Icon(icon),
          style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 4)),
          label: Text(text, style: TextStyle(decoration: TextDecoration.underline, decorationColor: context.look.accent)),
        ),
      );
}

/// The one main action on a screen. Its glow falls outside the button, so it isn't cut there.
class MainButton extends StatelessWidget {
  const MainButton({required this.onPressed, required this.child, this.icon, super.key});
  final VoidCallback? onPressed;
  final Widget child;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => FilledButton(
        onPressed: onPressed,
        clipBehavior: Clip.none,
        child: icon == null
            ? child
            : Row(mainAxisAlignment: MainAxisAlignment.center, mainAxisSize: MainAxisSize.min, spacing: 10, children: [
                Icon(icon, size: 24),
                Flexible(child: child),
              ]),
      );
}

/// One drawing for everyone in a category. It must never look like a guess at
/// what this child looks like, so don't add hair, skin or clothes to choose from.
class PlayerPicture extends StatelessWidget {
  const PlayerPicture(this.category, {super.key});
  final String category;

  @override
  Widget build(BuildContext context) => Image.asset(
        'assets/art/player-${category == 'girls' ? 'girl' : 'boy'}.webp',
        fit: BoxFit.cover,
        alignment: const Alignment(0, -.6),
        excludeFromSemantics: true,
        cacheWidth: 420,
      );
}

/// The position on a player's card.
class PositionTag extends StatelessWidget {
  const PositionTag(this.position, {this.size = 17, super.key});
  final String position;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 1),
        decoration: const BoxDecoration(gradient: Look.heat, borderRadius: Round.tag),
        child: Text(positions[position] ?? position, style: head(size, Look.onHeat).copyWith(height: 1.5)),
      );
}

/// A name over a field, so it stays readable while the field is full.
class Labeled extends StatelessWidget {
  const Labeled(this.label, {required this.child, super.key});
  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) => MergeSemantics(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 7, children: [
          Text(label, style: Theme.of(context).textTheme.titleSmall),
          child,
        ]),
      );
}

/// What is wrong with an answer, right under it.
class Problem extends StatelessWidget {
  const Problem(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Text(text, style: tagText.copyWith(fontSize: 16, color: context.look.bad));
}

/// Brings the first [Problem] or wrong field under [context] into view. False when there is none.
bool showFirstProblem(BuildContext context) {
  BuildContext? found;
  void look(Element e) {
    if (found != null) return;
    if (e.widget is Problem || e is StatefulElement && e.state is FormFieldState && (e.state as FormFieldState).hasError) {
      found = e;
    } else {
      e.visitChildren(look);
    }
  }

  context.visitChildElements(look);
  if (found == null) return false;
  Scrollable.ensureVisible(found!, alignment: .4, duration: const Duration(milliseconds: 250));
  return true;
}

/// After the problems were drawn: shows the first one.
void showProblem(BuildContext context) => WidgetsBinding.instance.addPostFrameCallback((_) {
      if (context.mounted) showFirstProblem(context);
    });

/// Asks before throwing away what was typed.
class KeepTyped extends StatelessWidget {
  const KeepTyped({required this.typed, required this.child, super.key});
  final bool Function() typed;
  final Widget child;

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (popped, _) async {
          if (popped || working) return;
          final navigator = Navigator.of(context);
          if (!typed() || await sure(context, title: t('تخرج من غير حفظ؟', 'Leave without saving?'), body: t('اللي كتبته هنا هيضيع.', 'What you wrote here will be lost.'), yes: t('اخرج', 'Leave'))) navigator.pop();
        },
        child: child,
      );
}

/// Looks like a field, and opens something to choose from.
class PickField extends StatelessWidget {
  const PickField({required this.label, required this.value, required this.empty, required this.icon, required this.onTap, this.error, super.key});
  final String label, empty;
  final String? value, error;
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Labeled(label,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 7, children: [
        OutlinedButton(
          onPressed: onTap,
          style: error == null ? null : OutlinedButton.styleFrom(side: BorderSide(color: context.look.bad, width: 2)),
          child: Row(children: [
            Expanded(
              child: Text(value ?? empty,
                  style: TextStyle(fontWeight: FontWeight.w400, color: value == null ? context.look.quiet : context.look.ink)),
            ),
            Icon(icon),
          ]),
        ),
        if (error != null) Problem(error!),
      ]));
}

/// One choice out of a few.
class Choice extends StatelessWidget {
  const Choice(this.text, {required this.on, required this.onChanged, super.key});
  final String text;
  final bool on;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        selected: on,
        child: Material( // Not a chip: a chip cuts a long name at its first line.
          color: on ? context.look.tint : context.look.field,
          shape: RoundedRectangleBorder(
              borderRadius: Round.control, side: BorderSide(color: on ? context.look.accent : context.look.border, width: on ? 2 : 1)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => onChanged(!on),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Text(text, style: TextStyle(fontSize: 17, height: 1.4, color: context.look.ink, fontWeight: on ? FontWeight.w600 : FontWeight.w400)),
            ),
          ),
        ),
      );
}

/// A box to tick. The whole line can be pressed.
class Tick extends StatelessWidget {
  const Tick(this.text, {required this.on, required this.onChanged, super.key});
  final String text;
  final bool on;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => Semantics(
        checked: on,
        child: InkWell(
          onTap: () => onChanged(!on),
          borderRadius: Round.control,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 14, children: [
              Container(
                width: 28,
                height: 28,
                decoration: BoxDecoration(
                    color: context.look.field,
                    gradient: on ? Look.heat : null,
                    borderRadius: Round.tag,
                    border: on ? null : Border.all(color: context.look.border, width: 2)),
                child: on ? const Icon(Icons.check, size: 24, color: Look.onHeat) : null,
              ),
              Expanded(child: Text(text, style: Theme.of(context).textTheme.bodyMedium)),
            ]),
          ),
        ),
      );
}

/// Coach, club, guardian: always in this order.
class Steps extends StatelessWidget {
  const Steps(this.steps, {super.key});
  final List<(String name, String note, Tone tone)> steps;

  @override
  Widget build(BuildContext context) {
    final look = context.look;
    Widget circle(Tone tone) => Container(
          width: 46,
          height: 46,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: tone == Tone.quiet ? look.card : look.of(tone).$2,
            gradient: tone == Tone.wait ? Look.heat : null,
            border: tone == Tone.quiet ? Border.all(color: look.border, width: 2) : null,
            boxShadow: tone == Tone.wait ? look.shine : null,
          ),
          child: Icon(
              switch (tone) { Tone.good => Icons.check, Tone.wait => Icons.schedule, Tone.bad => Icons.close, Tone.quiet => Icons.person_outline },
              color: tone == Tone.wait ? Look.onHeat : look.of(tone).$1),
        );
    if (MediaQuery.textScalerOf(context).scale(10) > 13) { // Large text: three in a row would break every word.
      return Column(spacing: 10, children: [
        for (final (name, note, tone) in steps)
          MergeSemantics(
            child: Row(spacing: 14, children: [
              circle(tone),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(name, style: Theme.of(context).textTheme.titleSmall),
                  Text(note, style: tagText.copyWith(fontWeight: FontWeight.w400, color: look.quiet)),
                ]),
              ),
            ]),
          ),
      ]);
    }
    final last = steps.length - 1;
    Widget line(bool there) => Expanded(child: SizedBox(height: 2, child: there ? ColoredBox(color: look.border) : null));
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final (i, (name, note, tone)) in steps.indexed)
        Expanded(
          child: MergeSemantics(
            child: Column(children: [
              Row(spacing: 7, children: [line(i > 0), circle(tone), line(i < last)]),
              const SizedBox(height: 6),
              Text(name, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleSmall),
              Text(note, textAlign: TextAlign.center, style: tagText.copyWith(fontWeight: FontWeight.w400, color: look.quiet)),
            ]),
          ),
        ),
    ]);
  }
}

/// The height as the biggest thing on the page, beside what the coach asked for.
class HeightRuler extends StatelessWidget {
  const HeightRuler({required this.height, this.least, this.note, super.key});
  final int height;
  final int? least;
  final String? note;

  @override
  Widget build(BuildContext context) {
    final need = least ?? height, look = context.look;
    final low = need - 15 < height - 5 ? need - 15 : height - 5, high = need + 20 > height + 5 ? need + 20 : height + 5;
    double at(int cm) => (cm - low) / (high - low);
    final small = tagText.copyWith(fontWeight: FontWeight.w400, color: look.quiet);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(spacing: 18, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, spacing: 6, children: [
          MediaQuery.withClampedTextScaling(maxScaleFactor: 1.2, child: HotText(digits(height), style: head(76))),
          Text(t('سم', 'cm'), style: head(24, look.quiet)),
        ]),
        Expanded(
          child: MediaQuery.withClampedTextScaling(
            maxScaleFactor: 1.2,
            child: LayoutBuilder(
              builder: (context, box) => SizedBox(
                height: 62,
                child: Stack(clipBehavior: Clip.none, children: [
                  PositionedDirectional(
                      start: 0, end: 0, top: 10, height: 12, child: DecoratedBox(decoration: BoxDecoration(color: look.line, borderRadius: Round.bar))),
                  PositionedDirectional(
                      start: 0,
                      width: box.maxWidth * at(height),
                      top: 10,
                      height: 12,
                      child: const DecoratedBox(decoration: BoxDecoration(gradient: Look.heat, borderRadius: Round.bar))),
                  if (least != null) ...[
                    PositionedDirectional(
                        start: box.maxWidth * at(need) - 2,
                        width: 4,
                        top: 1,
                        height: 30,
                        child: DecoratedBox(decoration: BoxDecoration(color: look.ink, borderRadius: Round.bar))),
                    PositionedDirectional(
                        start: box.maxWidth * at(need) - 60,
                        width: 120,
                        top: 34,
                        child: Text(t('المطلوب ${digits(need)}', 'Needed: ${digits(need)}'), textAlign: TextAlign.center, style: tagText.copyWith(color: look.ink))),
                  ] else ...[
                    PositionedDirectional(start: 0, top: 34, child: Text(digits(low), style: small)),
                    PositionedDirectional(end: 0, top: 34, child: Text(digits(high), style: small)),
                  ],
                ]),
              ),
            ),
          ),
        ),
      ]),
      if (note != null) Text(note!, style: Theme.of(context).textTheme.bodySmall),
    ]);
  }
}

/// The part of a clip that stays: warm between two handles.
class TrimTrack extends RangeSliderTrackShape {
  const TrimTrack(this.look);
  final Look look;

  @override
  Rect getPreferredRect(
      {required RenderBox parentBox, Offset offset = Offset.zero, required SliderThemeData sliderTheme, bool isEnabled = false, bool isDiscrete = false}) {
    const high = 52.0;
    return Rect.fromLTWH(offset.dx + 16, offset.dy + (parentBox.size.height - high) / 2, parentBox.size.width - 32, high);
  }

  @override
  void paint(PaintingContext context, Offset offset,
      {required RenderBox parentBox, required SliderThemeData sliderTheme, required Animation<double> enableAnimation,
      required Offset startThumbCenter, required Offset endThumbCenter,
      bool isEnabled = false, bool isDiscrete = false, required TextDirection textDirection}) {
    final all = getPreferredRect(parentBox: parentBox, offset: offset, sliderTheme: sliderTheme);
    final kept = Rect.fromLTRB(startThumbCenter.dx, all.top, endThumbCenter.dx, all.bottom);
    final edge = Paint()..color = look.accent;
    context.canvas
      ..drawRRect(RRect.fromRectAndRadius(all.inflate(0), const Radius.circular(8)), Paint()..color = look.line)
      ..drawRect(kept, Paint()..color = look.tint)
      ..drawRect(Rect.fromLTWH(kept.left, kept.top, kept.width, 3), edge)
      ..drawRect(Rect.fromLTWH(kept.left, kept.bottom - 3, kept.width, 3), edge);
  }
}

class TrimHandle extends RangeSliderThumbShape {
  const TrimHandle();

  @override
  Size getPreferredSize(bool isEnabled, bool isDiscrete) => const Size(28, 60);

  @override
  void paint(PaintingContext context, Offset center,
      {required Animation<double> activationAnimation, required Animation<double> enableAnimation, bool isDiscrete = false,
      bool isEnabled = false, bool? isOnTop, TextDirection? textDirection, required SliderThemeData sliderTheme, Thumb? thumb, bool? isPressed}) {
    final box = Rect.fromCenter(center: center, width: 28, height: 60);
    context.canvas
      ..drawRRect(RRect.fromRectAndRadius(box, const Radius.circular(7)), Paint()..shader = Look.heat.createShader(box, textDirection: reading))
      ..drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: center, width: 4, height: 24), const Radius.circular(2)),
          Paint()..color = Look.onHeat);
  }
}
