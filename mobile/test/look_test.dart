import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:scouting/ui/theme.dart';

double contrast(Color a, Color b) {
  final x = a.computeLuminance(), y = b.computeLuminance();
  return (max(x, y) + .05) / (min(x, y) + .05);
}

void main() {
  for (final look in [Look.dark, Look.light]) {
    test('words can be read in ${look.brightness.name} mode', () {
      for (final (name, front, backs) in [
        ('ink', look.ink, [look.page, look.card, look.field, look.tint]),
        ('quiet', look.quiet, [look.page, look.card, look.field]),
        ('accent', look.accent, [look.page, look.card]),
        ('onTint', look.onTint, [look.tint]),
        ('onHot', look.onHot, look.hot),
        ('good', look.good, [look.card, look.goodBack]),
        ('wait', look.wait, [look.card, look.waitBack]),
        ('bad', look.bad, [look.page, look.card, look.badBack]),
      ]) {
        for (final back in backs) {
          expect(contrast(front, back), greaterThanOrEqualTo(4.5), reason: '$name on $back');
        }
      }
      // Edges of fields and buttons, and the lines of the court.
      expect(contrast(look.border, look.card), greaterThanOrEqualTo(3));
      expect(contrast(look.courtLine, look.court), greaterThanOrEqualTo(3));
    });
  }
}
