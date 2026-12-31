import 'package:material_ui/material_ui.dart';

import '../data/labels.dart';
import '../data/language.dart';
import 'theme.dart';

/// Where each position stands on a half court 300 wide and 250 high, basket on
/// top, and the number basketball gives it.
const _spots = {
  'point_guard': (Offset(150, 208), 1),
  'shooting_guard': (Offset(52, 158), 2),
  'small_forward': (Offset(248, 158), 3),
  'power_forward': (Offset(92, 78), 4),
  'center': (Offset(206, 58), 5),
};
const _wide = 300.0, _high = 250.0;

class _HalfCourt extends CustomPainter {
  const _HalfCourt(this.look, {this.position, this.second, this.numbered = false});
  final Look look;
  final String? position, second;

  /// The ball carries the position's number. Too small to read on a badge.
  final bool numbered;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / _wide, size.height / _high);
    canvas.drawRect(const Rect.fromLTWH(0, 0, _wide, _high), Paint()..color = look.court);
    const key = Rect.fromLTRB(101, 1, 199, 116);
    canvas.drawRect(key, Paint()..color = look.courtKey);
    final line = Paint()
      ..color = look.courtLine
      ..style = PaintingStyle.stroke
      ..strokeWidth = numbered ? 2.5 : 4;
    canvas
      ..drawRect(const Rect.fromLTRB(1, 1, 299, 249), line)
      ..drawRect(key, line)
      ..drawCircle(const Offset(150, 116), 36, line)
      ..drawPath(
          Path()
            ..moveTo(18, 1)
            ..lineTo(18, 52)
            ..arcToPoint(const Offset(282, 52), radius: const Radius.circular(134), clockwise: false)
            ..lineTo(282, 1),
          line)
      ..drawLine(const Offset(132, 22), const Offset(168, 22), line)
      ..drawCircle(const Offset(150, 31), 7, line)
      ..drawArc(Rect.fromCircle(center: const Offset(150, 249), radius: 38), 3.1416, 3.1416, false, line);

    final r = numbered ? 22.0 : 32.0;
    if (_spots[second] case (final at, _)) canvas.drawCircle(at, r * .8, line..strokeWidth = 7..color = look.accent);
    if (_spots[position] case (final at, final number)) {
      canvas
        ..drawCircle(at, r * 1.6, Paint()..color = look.accent.withValues(alpha: .22))
        ..drawCircle(at, r, Paint()..shader = Look.heat.createShader(Rect.fromCircle(center: at, radius: r), textDirection: reading));
      if (numbered) {
        final text = TextPainter(text: TextSpan(text: digits(number), style: head(30, Look.onHeat)), textDirection: TextDirection.rtl)
          ..layout();
        text.paint(canvas, at - Offset(text.width / 2, text.height / 2));
        text.dispose();
      }
    }
  }

  @override
  bool shouldRepaint(_HalfCourt old) => old.position != position || old.second != second || old.look != look;
}

/// A whole half court, with the ball where the player stands. Empty without a position.
class Court extends StatelessWidget {
  const Court({this.position, this.second, super.key});
  final String? position, second;

  @override
  Widget build(BuildContext context) => Semantics(
        label: positions[position],
        child: ClipRRect(
          borderRadius: Round.control,
          child: AspectRatio(
              aspectRatio: _wide / _high,
              child: CustomPaint(painter: _HalfCourt(context.look, position: position, second: second, numbered: true))),
        ),
      );
}

/// A small court with the ball where this player plays.
class CourtBadge extends StatelessWidget {
  const CourtBadge(this.position, {this.second, this.size = 64, super.key});
  final String position;
  final String? second;
  final double size;

  @override
  Widget build(BuildContext context) => Semantics(
        label: positions[position],
        child: ClipRRect(
          borderRadius: Round.control,
          child: CustomPaint(
              size: Size(size, size * _high / _wide), painter: _HalfCourt(context.look, position: position, second: second)),
        ),
      );
}

/// Choose a position by tapping where the player stands.
class CourtPicker extends StatelessWidget {
  const CourtPicker({required this.value, required this.onChanged, super.key});
  final String? value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) => AspectRatio(
          aspectRatio: _wide / _high,
          // The five names would run into each other with very large text.
          child: MediaQuery.withClampedTextScaling(
            maxScaleFactor: 1.1,
            child: LayoutBuilder(builder: (context, box) {
              final w = box.maxWidth, h = box.maxHeight, small = w < 270;
              final r = small ? 20.0 : 23.0;
              return Stack(clipBehavior: Clip.none, children: [
                Positioned.fill(
                    child: ClipRRect(
                        borderRadius: Round.control, child: CustomPaint(painter: _HalfCourt(context.look, numbered: true)))),
                for (final MapEntry(:key, value: (at, number)) in _spots.entries)
                  Positioned(
                    left: at.dx / _wide * w - 52,
                    top: at.dy / _high * h - r,
                    width: 104,
                    child: Semantics(
                      button: true,
                      selected: key == value,
                      label: positions[key],
                      excludeSemantics: true,
                      child: GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () => onChanged(key),
                        child: _Spot(number: number, name: positions[key]!, on: key == value, radius: r, small: small),
                      ),
                    ),
                  ),
              ]);
            }),
          ),
        );
}

class _Spot extends StatelessWidget {
  const _Spot({required this.number, required this.name, required this.on, required this.radius, required this.small});
  final int number;
  final String name;
  final bool on, small;
  final double radius;

  @override
  Widget build(BuildContext context) => Column(spacing: 2, children: [
        Container(
          width: radius * 2,
          height: radius * 2,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: context.look.card,
            gradient: on ? Look.heat : null,
            border: Border.all(color: on ? context.look.ink : context.look.border, width: 2),
            boxShadow: on ? context.look.shine : null,
          ),
          child: Text(digits(number), style: head(24, on ? Look.onHeat : context.look.ink).copyWith(height: 1.1)),
        ),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 5),
          decoration: BoxDecoration(color: context.look.card, borderRadius: Round.tag),
          child: Text(name,
              maxLines: t(1, 2),
              textAlign: TextAlign.center,
              textWidthBasis: TextWidthBasis.longestLine,
              style: tagText.copyWith(color: context.look.ink, fontSize: small ? 14 : 15, height: t(1.45, 1.15))),
        ),
      ]);
}
