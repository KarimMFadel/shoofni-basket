import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
import '../ui/theme.dart';
import 'candidate.dart';

String needTitle(Need n) => '${positions[n.position] ?? n.position}، من ${ar(n.minAge)} لـ ${ar(n.maxAge)} سنة';

/// What the coach is looking for.
class NeedsScreen extends StatelessWidget {
  const NeedsScreen({super.key});

  @override
  Widget build(BuildContext context) => Loader<List<Need>>(
        load: (api) => api.needs(),
        builder: (context, needs, reload) {
          Future<void> add() async {
            final need = await context.open<Need>(const NeedForm());
            if (need != null && context.mounted) await context.open<void>(CandidatesScreen(need));
            await reload();
          }

          if (needs.isEmpty) {
            return Empty(
                title: 'محتاج لاعب في مركز إيه؟',
                body: 'اكتب المركز والسن، وهتشوف اللاعيبة المناسبين بس.',
                action: MainButton(onPressed: add, child: const Text('اكتب احتياج')));
          }
          return Screen(children: [
            Align(
                alignment: AlignmentDirectional.centerStart,
                child: OutlinedButton.icon(onPressed: add, icon: const Icon(Icons.add), label: const Text('احتياج جديد'))),
            for (final n in needs)
              Box(
                  onTap: n.open
                      ? () async {
                          await context.open<void>(CandidatesScreen(n));
                          await reload();
                        }
                      : null,
                  children: [
                    Row(spacing: 14, children: [
                      CourtBadge(n.position, size: 84),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(needTitle(n), style: context.text.titleMedium),
                          Text([categories[n.category], if (n.minHeightCm != null) 'من ${height(n.minHeightCm)}'].nonNulls.join('، '), style: context.text.bodySmall),
                          Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: n.open
                                ? replyTag(n)
                                : const Tag('اتقفل'),
                          ),
                        ]),
                      ),
                    ]),
                  ],
                ),
          ]);
        },
      );
}

class NeedForm extends StatefulWidget {
  const NeedForm({super.key});

  @override
  State<NeedForm> createState() => _NeedFormState();
}

class _NeedFormState extends State<NeedForm> {
  final _note = TextEditingController(), _height = TextEditingController();
  late String _club = context.session.me!.coaching.first.clubId;
  String? _position, _category;
  RangeValues _ages = const RangeValues(14, 16);
  String? _heightProblem;
  bool _tried = false;

  @override
  void dispose() {
    _note.dispose();
    _height.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final typed = latinDigits(_height.text.trim()), least = int.tryParse(typed);
    setState(() {
      _tried = true;
      _heightProblem = typed.isNotEmpty && (least == null || least < 100 || least > 240) ? 'اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠' : null;
    });
    if (_position == null || _category == null || _heightProblem != null) return showProblem(context);
    final navigator = Navigator.of(context);
    navigator.pop(await context.api.createNeed({
      'club_id': _club,
      'category': _category,
      'position': _position,
      'min_age': _ages.start.round(),
      'max_age': _ages.end.round(),
      'min_height_cm': ?least,
      'note': _note.text.trim(),
    }));
  }

  @override
  Widget build(BuildContext context) {
    final clubs = {for (final m in context.session.me!.coaching) m.clubId: m.clubName};
    return Scaffold(
      appBar: AppBar(title: const Text('احتياج جديد')),
      body: Screen(
        bottom: ActionButton('شوف اللاعيبة المناسبين', _save),
        children: [
          if (clubs.length > 1)
            Box(children: [Pick(label: 'النادي', options: clubs, value: _club, onChanged: (v) => setState(() => _club = v!))]),
          Box(title: 'المركز', children: [
            Text('دوس على مكانه في الملعب', style: context.text.bodySmall),
            CourtPicker(value: _position, onChanged: (v) => setState(() => _position = v)),
            if (_tried && _position == null) const Problem('اختار المركز على الملعب'),
          ]),
          Box(title: 'السن: من ${ar(_ages.start.round())} لـ ${ar(_ages.end.round())} سنة', children: [
            RangeSlider(
                values: _ages,
                min: 6,
                max: 17,
                divisions: 11,
                labels: RangeLabels(ar(_ages.start.round()), ar(_ages.end.round())),
                onChanged: (v) => setState(() => _ages = v)),
            Pick(label: 'الفئة', options: categories, value: _category, onChanged: (v) => setState(() => _category = v), error: _tried && _category == null ? 'اختار بنين ولا بنات' : null),
          ]),
          Box(title: 'اختياري', children: [
            Labeled('أقل طول بالسنتي',
                child: TextField(
                    controller: _height,
                    keyboardType: TextInputType.number,
                    style: head(24, context.look.ink),
                    decoration: const InputDecoration(helperText: 'اللي طوله مش معروف هيظهر برضه'))),
            if (_heightProblem != null) Problem(_heightProblem!),
            Labeled('ملاحظة ليك',
                child: TextField(
                    controller: _note,
                    maxLength: 500,
                    minLines: 2,
                    maxLines: 5,
                    decoration: const InputDecoration(counterText: ''))),
          ]),
        ],
      ),
    );
  }
}

/// Players who fit one need. The unanswered ones come first.
class CandidatesScreen extends StatelessWidget {
  const CandidatesScreen(this.need, {super.key});
  final Need need;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('المناسبين'), actions: [
          TextButton(
            onPressed: () async {
              final yes = await sure(context,
                  title: 'تقفل الاحتياج؟', body: 'مش هتشوف لاعيبته تاني. الدعوات اللي بعتها هتفضل زي ما هي.', yes: 'اقفله');
              if (!yes || !context.mounted) return;
              final navigator = Navigator.of(context);
              try {
                await context.api.closeNeed(need.id);
                navigator.pop();
              } catch (e) {
                if (context.mounted) context.say(errorText(e));
              }
            },
            child: const Text('اقفله'),
          ),
        ]),
        body: Loader<List<Candidate>>(
          load: (api) => api.candidates(need.id),
          builder: (context, all, reload) {
            if (all.isEmpty) {
              return const Empty(title: 'مفيش لاعيبة مناسبين دلوقتي', body: 'جرّب توسّع السن أو تشيل شرط الطول في احتياج جديد.');
            }
            final waiting = [for (final c in all) if (c.decision == null) c];
            final answered = [for (final c in all) if (c.decision != null) c];
            Widget row(Candidate c) => _CandidateRow(c, () async {
                  await context.open<void>(CandidateScreen(need: need, candidate: c, others: [for (final x in waiting) if (x.id != c.id) x]));
                  await reload();
                });
            return Screen(children: [
              Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 8, children: [
                Text(needLine(need), style: context.text.bodySmall),
                replyTag(need),
              ]),
              if (waiting.isNotEmpty) Text('مستنيين ردك: ${ar(waiting.length)}', style: context.text.titleMedium),
              ...waiting.map(row),
              if (answered.isNotEmpty) Text('رديت عليهم: ${ar(answered.length)}', style: context.text.titleMedium),
              ...answered.map(row),
            ]);
          },
        ),
      );
}

String needLine(Need n) => [
      '${positions[n.position] ?? n.position}، ${categories[n.category] ?? n.category}',
      'من ${ar(n.minAge)} لـ ${ar(n.maxAge)} سنة',
      if (n.minHeightCm != null) '${height(n.minHeightCm)} أو أكتر',
    ].join('، ');

Widget replyTag(Need n) => Tag(remaining(n.replyBy), tone: n.replyBy.isBefore(DateTime.now()) ? Tone.bad : Tone.wait);

String clipsLength(PlayerCard c) =>
    c.videos.isEmpty ? 'لسه مفيش' : minutes(c.videos.fold(Duration.zero, (sum, v) => sum + v.length));

/// Position, age and height at a glance. That is what a coach looks for first.
class _CandidateRow extends StatelessWidget {
  const _CandidateRow(this.player, this.open);
  final Candidate player;
  final VoidCallback open;

  @override
  Widget build(BuildContext context) {
    final c = player, quiet = context.text.bodySmall!;
    Widget cell(String name, String value) => Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
            child: Column(children: [
              Text(name, style: quiet),
              FittedBox(fit: BoxFit.scaleDown, child: Text(value, style: head(25, context.look.ink))),
            ]),
          ),
        );
    Widget line(String name, String value) => Text.rich(TextSpan(
        text: '$name: ', style: quiet, children: [TextSpan(text: value, style: TextStyle(color: context.look.ink, fontWeight: FontWeight.w600))]));
    // With very large text the facts need the whole width.
    final big = MediaQuery.textScalerOf(context).scale(10) > 14;
    final picture = Stack(fit: StackFit.expand, children: [
                PlayerPicture(c.category),
                const DecoratedBox(
                    decoration: BoxDecoration(
                        gradient: LinearGradient(
                            begin: Alignment.center, end: Alignment.bottomCenter, colors: [Color(0x000C0907), Color(0xF00C0907)]))),
                PositionedDirectional(
                    top: 10, start: 10, end: 10,
                    child: Align(alignment: AlignmentDirectional.centerStart, child: FittedBox(child: PositionTag(c.position)))),
                PositionedDirectional(
                    bottom: 4, start: 12, end: 12,
                    child: Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: FittedBox(child: Text(c.firstName, style: head(29, const Color(0xFFFAF7F4)))))),
              ]);
    final facts = Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                IntrinsicHeight(
                  child: Row(children: [
                    cell('السن', ar(c.age)),
                    VerticalDivider(width: 1, color: context.look.line),
                    cell('الطول', height(c.heightCm)),
                  ]),
                ),
                const Divider(),
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    line('القيد', registrations[c.registration] ?? c.registration),
                    line('الفيديو', clipsLength(c)),
                    const SizedBox(height: 6),
                    if (c.decision != null)
                      decisionTag(c.decision!)
                    else
                      Text('افتح الكارت',
                          style: tagText.copyWith(
                              fontSize: 16,
                              color: context.look.accent,
                              decoration: TextDecoration.underline,
                              decorationColor: context.look.accent)),
                  ]),
                ),
              ]);
    return Card(
      child: InkWell(
        onTap: open,
        child: big
            ? Column(children: [SizedBox(height: 180, width: double.infinity, child: picture), facts])
            : IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  SizedBox(width: 134, child: picture),
                  Expanded(child: facts),
                ]),
              ),
      ),
    );
  }
}

Widget decisionTag(String decision) => Tag(decisions[decision] ?? decision,
    tone: switch (decision) { 'trial' => Tone.good, 'question' => Tone.wait, 'decline' => Tone.bad, _ => Tone.quiet });

const decisionIcons = {
  'trial': Icons.event_available_outlined,
  'question': Icons.help_outline,
  'save': Icons.bookmark_border,
  'decline': Icons.close,
};
