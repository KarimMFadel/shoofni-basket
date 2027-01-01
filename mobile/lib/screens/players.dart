import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
import '../ui/theme.dart';
import 'invitations.dart';
import 'player.dart';
import 'player_account.dart';
import 'player_form.dart';

/// The guardian's players, and the invitations that wait for an answer.
class PlayersScreen extends StatelessWidget {
  const PlayersScreen({super.key});

  @override
  Widget build(BuildContext context) => Loader<(List<Player>, List<Invitation>, List<PlayerAccount>)>(
        load: (api) async {
          final a = api.players(), b = api.invitations(), c = api.playerAccounts();
          await Future.wait([a, b, c]); // Gives the first error as it is, to be put into words.
          return (await a, await b, await c);
        },
        builder: (context, data, reload) {
          final (players, invitations, accounts) = data;
          Future<void> add() async {
            final id = await context.open<String>(const PlayerForm());
            if (id != null && context.mounted) await context.open<void>(PlayerScreen(id));
            await reload();
          }

          if (players.isEmpty && accounts.isEmpty) {
            return Empty(
                title: t('لسه مفيش لاعيبة', 'No players yet'),
                body: t('ضيف كارت اللاعب: مركزه وطوله ولعب فين. هتاخد حوالي ٣ دقايق.', 'Add a player card: position, height and where they have played. It takes about 3 minutes.'),
                action: MainButton(onPressed: add, child: Text(t('ضيف لاعب', 'Add a player'))));
          }
          return Screen(children: [
            Align(
                alignment: AlignmentDirectional.centerStart,
                child: OutlinedButton.icon(onPressed: add, icon: const Icon(Icons.add), label: Text(t('ضيف لاعب', 'Add a player')))),
            for (final p in players)
              _PlayerRow(p, invitations.where((i) => i.player?.id == p.id && i.waitsForMe).firstOrNull, reload),
            if (accounts.isNotEmpty) ...[
              Text(t('لاعيبة بيدخلوا بحسابهم', 'Players with their own account'), style: context.text.titleMedium),
              LineBox(children: [
                for (final a in accounts)
                  LineRow(
                    icon: Icons.person_outline,
                    title: a.firstName,
                    note: a.state == 'open' && a.playerId == null ? t('لسه ما عملش الكارت', 'No card yet') : t('موافقتك لحد ${shortDate(a.agreedUntil)}', 'You agreed until ${shortDate(a.agreedUntil)}'),
                    end: Tag(accountStates[a.state] ?? a.state, tone: switch (a.state) { 'open' => Tone.good, 'held' => Tone.wait, _ => Tone.bad }),
                    onTap: () async {
                      await context.open<void>(PlayerAccountScreen(a));
                      await reload();
                    },
                  ),
              ]),
            ],
          ]);
        },
      );
}

class _PlayerRow extends StatelessWidget {
  const _PlayerRow(this.player, this.invitation, this.reload);
  final Player player;
  final Invitation? invitation;
  final Future<void> Function() reload;

  @override
  Widget build(BuildContext context) {
    final p = player, i = invitation;
    VoidCallback go(Widget screen) => () async {
          await context.open<void>(screen);
          await reload();
        };
    return Box(onTap: go(PlayerScreen(p.id)), children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
        SizedBox(
            width: 100, height: 115, child: ClipRRect(borderRadius: Round.control, child: PlayerPicture(p.category))),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(p.firstName, style: context.text.headlineSmall),
            Text([positions[p.position] ?? p.position, years(ageOn(p.birthDate, DateTime.now())), if (p.heightCm != null) height(p.heightCm)].join(t('، ', ', ')),
                style: context.text.bodySmall),
            if (i?.details case final d?)
              Text(t('دعوة: ${day(d.startsAt)}، ${clock(d.startsAt)}', 'Invitation: ${day(d.startsAt)}, ${clock(d.startsAt)}'), style: context.text.titleSmall!.copyWith(fontSize: 16)),
            const SizedBox(height: 6),
            Tag(playerStatuses[p.status] ?? p.status, tone: playerTone(p.status)),
          ]),
        ),
      ]),
      if (i != null) MainButton(onPressed: go(InvitationScreen(i.id)), child: Text(t('شوف الدعوة', 'See invitation'))),
    ]);
  }
}

/// A line in a list: where the player stands, who, and a few facts.
class PlayerLine extends StatelessWidget {
  const PlayerLine({required this.name, required this.position, this.second, required this.facts, this.tag, super.key});
  final String name, position;
  final String? second;
  final List<String> facts;
  final Widget? tag;

  @override
  Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 14, children: [
        CourtBadge(position, second: second, size: 84),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: context.text.titleMedium),
            Text([positions[position] ?? position, ...facts].join(t('، ', ', ')), style: context.text.bodySmall),
            if (tag != null) Padding(padding: const EdgeInsets.only(top: 8), child: tag),
          ]),
        ),
      ]);
}

/// The top of a player's page.
class PlayerHead extends StatelessWidget {
  const PlayerHead(this.card, {required this.lines, this.tag, super.key});
  final PlayerCard card;
  final List<String> lines;
  final Widget? tag;

  @override
  Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
        Container(
          width: 108,
          height: 124,
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(borderRadius: Round.card, border: Border.all(color: context.look.line)),
          child: PlayerPicture(card.category),
        ),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            PositionTag(card.position),
            FittedBox(fit: BoxFit.scaleDown, child: Text(card.firstName, style: context.text.headlineMedium)),
            for (final line in lines) Text(line, style: context.text.bodyMedium!.copyWith(color: context.look.quiet, height: 1.45)),
            if (tag != null) Padding(padding: const EdgeInsets.only(top: 8), child: tag),
          ]),
        ),
      ]);
}
