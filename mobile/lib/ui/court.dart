import 'package:material_ui/material_ui.dart';

import '../data/labels.dart';
import 'theme.dart';

/// Where each position usually stands on a half court with the basket on top.
const _spots = {
  'point_guard': Offset(.50, .74),
  'shooting_guard': Offset(.84, .62),
  'small_forward': Offset(.13, .54),
  'power_forward': Offset(.71, .30),
  'center': Offset(.37, .24),
};

class _HalfCourt extends CustomPainter {
  const _HalfCourt(this.position, this.second, {required this.detailed});
  final String? position, second;
  final bool detailed;

  @override
  void paint(Canvas canvas, Size s) {
    final w = s.width, h = s.height;
    canvas.drawRect(Offset.zero & s, Paint()..color = Court.floor);
    final key = Rect.fromLTWH(w * .335, 0, w * .33, h * .41);
    canvas.drawRect(key, Paint()..color = Court.deep);
    final line = Paint()
      ..color = Colors.white.withValues(alpha: .85)
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * .013;
    canvas.drawRect(key, line);
    canvas.drawArc(Rect.fromCircle(center: Offset(w * .5, h * .41), radius: w * .1), 0, 3.1416, false, line);
    final three = Path()
      ..moveTo(w * .06, 0)
      ..lineTo(w * .06, h * .21)
      ..arcToPoint(Offset(w * .94, h * .21), radius: Radius.circular(w * .455), clockwise: false)
      ..lineTo(w * .94, 0);
    canvas.drawPath(three, line);
    canvas.drawArc(Rect.fromCircle(center: Offset(w * .5, h), radius: w * .1), 3.1416, 3.1416, false, line);
    canvas.drawLine(Offset(w * .44, h * .085), Offset(w * .56, h * .085), line);
    canvas.drawCircle(Offset(w * .5, h * .125), w * .028, line);

    for (final MapEntry(:key, value: spot) in _spots.entries) {
      final at = Offset(spot.dx * w, spot.dy * h), r = w * (detailed ? .062 : .1);
      if (key == position) {
        canvas.drawCircle(at, r * 1.35, Paint()..color = Colors.white);
        canvas.drawCircle(at, r * 1.05, Paint()..color = Court.ball);
      } else if (key == second) {
        canvas.drawCircle(at, r, line..strokeWidth = w * .03);
        line.strokeWidth = w * .013;
      } else if (detailed) {
        canvas.drawCircle(at, r, Paint()..color = Colors.white.withValues(alpha: .9));
      }
    }
  }

  @override
  bool shouldRepaint(_HalfCourt old) => old.position != position || old.second != second;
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
          borderRadius: BorderRadius.circular(size * .14),
          child: CustomPaint(size: Size(size, size * .94), painter: _HalfCourt(position, second, detailed: false)),
        ),
      );
}

/// Choose a position by tapping where the player stands.
class CourtPicker extends StatelessWidget {
  const CourtPicker({required this.value, required this.onChanged, super.key});
  final String? value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(14),
        child: AspectRatio(
          aspectRatio: 1.12,
          child: LayoutBuilder(builder: (context, box) {
            final w = box.maxWidth, h = box.maxHeight;
            return Stack(children: [
              Positioned.fill(child: CustomPaint(painter: _HalfCourt(value, null, detailed: true))),
              for (final MapEntry(:key, value: spot) in _spots.entries)
                Positioned(
                  left: spot.dx * w - 56,
                  top: spot.dy * h - 28,
                  width: 112,
                  height: 72,
                  child: Semantics(
                    button: true,
                    selected: key == value,
                    label: positions[key],
                    excludeSemantics: true,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: () => onChanged(key),
                      child: Align(
                        alignment: Alignment.bottomCenter,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6),
                          decoration: BoxDecoration(
                              color: Court.deep.withValues(alpha: .82), borderRadius: BorderRadius.circular(6)),
                          child: Text(positions[key]!,
                              maxLines: 1,
                              style: TextStyle(
                                  fontSize: 12.5,
                                  height: 1.6,
                                  color: Colors.white,
                                  fontWeight: key == value ? FontWeight.w600 : FontWeight.w400)),
                        ),
                      ),
                    ),
                  ),
                ),
            ]);
          }),
        ),
      );
}
