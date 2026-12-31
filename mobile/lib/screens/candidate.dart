import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/theme.dart';
import 'invitations.dart';
import 'needs.dart';
import 'player.dart';
import 'players.dart';
import 'reports.dart';
import 'watch.dart';

/// One player as the coach sees them, with the four answers always in reach.
class CandidateScreen extends StatefulWidget {
  const CandidateScreen({required this.need, required this.candidate, super.key});
  final Need need;
  final Candidate candidate;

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
          title: 'محتاج تعرف إيه؟', hint: 'مثال: عايز أشوف دفاعه', yes: 'احفظ', start: _note, needed: true, max: 500);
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
    } catch (e) {
      if (mounted) context.say(errorText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.candidate;
    return Scaffold(
      appBar: AppBar(title: Text(c.firstName)),
      body: Screen(
        bottom: Row(children: [
          for (final MapEntry(:key, :value) in decisions.entries)
            Expanded(
              child: InkWell(
                borderRadius: Round.chip,
                onTap: () => _answer(key),
                child: Semantics(
                  button: true,
                  selected: _decision == key,
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 2),
                    decoration: BoxDecoration(
                        color: _decision == key ? context.look.tint : null, borderRadius: Round.chip),
                    child: Column(mainAxisSize: MainAxisSize.min, spacing: 4, children: [
                      Icon(decisionIcons[key], color: key == 'decline' ? context.look.bad : context.look.accent),
                      Text(value, textAlign: TextAlign.center, style: tagText.copyWith(fontSize: 12, height: 1.3)),
                    ]),
                  ),
                ),
              ),
            ),
        ]),
        children: [
          if (c.videos.isEmpty)
            const Box(children: [Text('مفيش فيديو للاعب ده. لو محتاج تشوفه، اختار «محتاج معلومة».')])
          else ...[
            Watch(c.videos[_clip], key: ValueKey(c.videos[_clip].id)),
            if (c.videos.length > 1)
              Wrap(spacing: 8, children: [
                for (final (i, v) in c.videos.indexed)
                  ChoiceChip(
                      label: Text('فيديو ${ar(i + 1)}، ${minutes(v.length)}'),
                      selected: i == _clip,
                      onSelected: (_) => setState(() => _clip = i)),
              ]),
          ],
          Box(children: [
            PlayerLine(
                name: c.firstName,
                position: c.position,
                second: c.secondPosition,
                facts: [years(c.age), height(c.heightCm)],
                tag: _decision == null ? null : decisionTag(_decision!)),
            if (_note.isNotEmpty) Text('ملاحظتك: $_note'),
          ]),
          Box(title: 'البطاقة', children: [
            CardFacts(c),
            Fact('ناديه السابق', c.mayAskPreviousClub ? 'ولي الأمر موافق إنك تسأل عنه' : 'ولي الأمر لسه ما وافقش إنك تسأل عنه'),
          ]),
          TextButton(
              onPressed: () => context.open<void>(ReportScreen.card(c.id)),
              style: TextButton.styleFrom(foregroundColor: context.look.bad),
              child: const Text('بلّغ عن البطاقة')),
          if (c.synthetic) Text('لاعب وهمي للتجربة، مش شخص حقيقي.', style: context.text.bodySmall),
        ],
      ),
    );
  }
}
