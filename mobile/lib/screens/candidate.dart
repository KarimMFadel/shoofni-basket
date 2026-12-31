import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
import '../ui/theme.dart';
import 'invitations.dart';
import 'needs.dart';
import 'player.dart';
import 'players.dart';
import 'reports.dart';
import 'watch.dart';

/// One player as the coach sees them, with the four answers always in reach.
class CandidateScreen extends StatefulWidget {
  const CandidateScreen({required this.need, required this.candidate, this.others = const [], super.key});
  final Need need;
  final Candidate candidate;

  /// Who else fits this need and has no answer yet.
  final List<Candidate> others;

  @override
  State<CandidateScreen> createState() => _CandidateScreenState();
}

class _CandidateScreenState extends State<CandidateScreen> {
  late String? _decision = widget.candidate.decision;
  late String _note = widget.candidate.note;
  int _clip = 0;

  Future<void> _answer(String decision) async {
    final c = widget.candidate;
    if (decision == 'trial') {
      try {
        final open = await _openInvitation();
        if (!mounted) return;
        if (open != null) return await context.open<void>(InvitationScreen(open.id));
      } catch (e) {
        if (mounted) context.say(errorText(e));
        return;
      }
      final sent = await context.open<Invitation>(InviteForm(needId: widget.need.id, playerId: c.id, playerName: c.firstName));
      if (sent != null && mounted) {
        context.say('الدعوة راحت لإداري النادي يأكدها');
        setState(() => _decision = 'trial');
      }
      return;
    }
    final String? note;
    if (decision == 'question') {
      note = await askText(context,
          title: 'محتاج تعرف إيه؟', hint: 'مثال: عايز أشوف دفاعه', yes: 'احفظ', note: 'ملاحظة ليك إنت بس. مش بتتبعت لولي الأمر.',
          start: _note, needed: true, max: 500);
    } else if (decision == 'decline') {
      note = await askText(context,
          title: 'ليه مش مناسب؟ (اختياري)', hint: 'إنت بس اللي هتقرا ده', yes: 'مش مناسب', start: _note, max: 500);
    } else {
      note = _note;
    }
    if (note == null || !mounted) return;
    final kept = note;
    try {
      await context.api.respond(widget.need.id, c.id, decision, kept);
      if (!mounted) return;
      setState(() {
        _decision = decision;
        _note = kept;
      });
      if (decision != 'decline') return;
      final open = await _openInvitation();
      if (open == null || !mounted) return;
      final cancel = await sure(context,
          title: 'تلغي دعوته كمان؟',
          body: 'فيه دعوة مفتوحة لـ${c.firstName}. لو سبتها، ولي الأمر ممكن يوافق عليها.',
          yes: 'الغي الدعوة');
      if (cancel && mounted) await context.api.cancelInvitation(open.id, '');
    } catch (e) {
      if (mounted) context.say(errorText(e));
    }
  }

  Future<Invitation?> _openInvitation() async =>
      (await context.api.invitations()).where((i) => i.playerId == widget.candidate.id && i.live && i.as == 'coach').firstOrNull;

  /// Takes the place of this page, so going back leads to the list.
  void _go(Candidate next) => Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
      builder: (_) => CandidateScreen(need: widget.need, candidate: next, others: [for (final o in widget.others) if (o.id != next.id) o])));

  @override
  Widget build(BuildContext context) {
    final c = widget.candidate;
    return Scaffold(
      appBar: AppBar(title: Text(c.firstName)),
      body: Screen(
        bottom: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 8, children: [
          MainButton(onPressed: () => _answer('trial'), icon: decisionIcons['trial'], child: Text(decisions['trial']!)),
          IntrinsicHeight(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 8, children: [
              for (final key in const ['question', 'save', 'decline'])
                Expanded(child: _Answer(key, on: _decision == key, onPressed: () => _answer(key))),
            ]),
          ),
        ]),
        children: [
          Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 8, children: [
            Text('احتياجك: ${needLine(widget.need)}', style: context.text.titleSmall!.copyWith(fontSize: 16)),
            replyTag(widget.need),
          ]),
          PlayerHead(c,
              lines: ['${years(c.age)}، ${c.governorate}', 'القيد: ${registrations[c.registration] ?? c.registration}'],
              tag: _decision == null ? null : decisionTag(_decision!)),
          if (_note.isNotEmpty) Text('ملاحظتك: $_note'),
          if (c.heightCm == null)
            Text('الطول مش معروف', style: head(34, context.look.ink))
          else
            HeightRuler(height: c.heightCm!, least: widget.need.minHeightCm, note: measured(c)),
          if (c.videos.isEmpty)
            const Note('لو محتاج تشوفه، اختار «محتاج معلومة».', title: 'مفيش فيديو للاعب ده', icon: Icons.videocam_off_outlined)
          else ...[
            Watch(c.videos[_clip], key: ValueKey(c.videos[_clip].id)),
            if (c.videos.length > 1)
              Wrap(spacing: 10, runSpacing: 10, children: [
                for (final (i, v) in c.videos.indexed)
                  Choice('فيديو ${ar(i + 1)}، ${minutes(v.length)}', on: i == _clip, onChanged: (_) => setState(() => _clip = i)),
              ]),
          ],
          Box(title: 'عن ${c.firstName}', children: [
            Text('المعلومات دي احنا ما راجعناش أرقامها.', style: context.text.bodySmall),
            CardFacts(c, more: [
              ('ناديه السابق', c.mayAskPreviousClub ? 'ولي الأمر موافق إنك تسأل عنه' : 'ولي الأمر لسه ما وافقش إنك تسأل عنه'),
            ]),
          ]),
          Box(title: 'المكان في الملعب', children: [Court(position: c.position, second: c.secondPosition)]),
          if (widget.others.isNotEmpty) ...[
            Text('كمان مناسبين لاحتياجك', style: context.text.titleMedium),
            for (final o in widget.others.take(3)) _Other(o, () => _go(o)),
          ],
          Link('بلّغ عن الكارت', () => context.open<void>(ReportScreen.card(c.id)), icon: Icons.flag_outlined),
          if (c.synthetic) Text('لاعب وهمي للتجربة، مش شخص حقيقي.', style: context.text.bodySmall),
        ],
      ),
    );
  }
}

class _Answer extends StatelessWidget {
  const _Answer(this.decision, {required this.on, required this.onPressed});
  final String decision;
  final bool on;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Semantics(
        selected: on,
        child: OutlinedButton(
          onPressed: onPressed,
          style: OutlinedButton.styleFrom(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
            backgroundColor: on ? context.look.tint : null,
            side: on ? BorderSide(color: context.look.accent, width: 2) : null,
          ),
          child: Column(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
            Icon(decisionIcons[decision], size: 20),
            Text(decisions[decision]!, textAlign: TextAlign.center, style: tagText.copyWith(fontSize: 14, height: 1.35)),
          ]),
        ),
      );
}

class _Other extends StatelessWidget {
  const _Other(this.player, this.open);
  final Candidate player;
  final VoidCallback open;

  @override
  Widget build(BuildContext context) => Card(
        child: InkWell(
          onTap: open,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(spacing: 14, children: [
              SizedBox.square(dimension: 68, child: ClipRRect(borderRadius: Round.control, child: PlayerPicture(player.category))),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(player.firstName, style: context.text.titleMedium),
                  Text('${years(player.age)}، ${positions[player.position] ?? player.position}', style: context.text.bodySmall),
                ]),
              ),
              if (player.heightCm != null) Text(ar(player.heightCm), style: head(34, context.look.ink)),
            ]),
          ),
        ),
      );
}
