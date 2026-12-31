import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
import 'player.dart';
import 'player_form.dart';

/// The guardian's players.
class PlayersScreen extends StatelessWidget {
  const PlayersScreen({super.key});

  @override
  Widget build(BuildContext context) => Loader<List<Player>>(
        load: (api) => api.players(),
        builder: (context, players, reload) {
          Future<void> add() async {
            final id = await context.open<String>(const PlayerForm());
            if (id != null && context.mounted) await context.open<void>(PlayerScreen(id));
            await reload();
          }

          if (players.isEmpty) {
            return Empty(
                title: 'لسه مفيش لاعيبة',
                body: 'ضيف بطاقة اللاعب: مركزه وطوله ولعب فين. هتاخد حوالي ٣ دقايق.',
                action: FilledButton(onPressed: add, child: const Text('ضيف لاعب')));
          }
          return Screen(
            bottom: FilledButton(onPressed: add, child: const Text('ضيف لاعب')),
            children: [
              for (final p in players)
                Box(
                  onTap: () async {
                    await context.open<void>(PlayerScreen(p.id));
                    await reload();
                  },
                  children: [
                    PlayerLine(
                        name: p.firstName,
                        position: p.position,
                        second: p.secondPosition,
                        facts: [years(ageOn(p.birthDate, DateTime.now())), height(p.heightCm)],
                        tag: Tag(playerStatuses[p.status] ?? p.status, tone: playerTone(p.status))),
                  ],
                ),
            ],
          );
        },
      );
}

class PlayerLine extends StatelessWidget {
  const PlayerLine({required this.name, required this.position, this.second, required this.facts, this.tag, super.key});
  final String name, position;
  final String? second;
  final List<String> facts;
  final Widget? tag;

  @override
  Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 14, children: [
        CourtBadge(position, second: second, size: 72),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: context.text.titleMedium),
            Text([positions[position] ?? position, ...facts].join('، '), style: context.text.bodyMedium),
            if (tag != null) Padding(padding: const EdgeInsets.only(top: 6), child: tag),
          ]),
        ),
      ]);
}
