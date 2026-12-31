import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';
import '../ui/court.dart';
import '../ui/theme.dart';
import 'candidate.dart';
import 'players.dart';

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
                action: FilledButton(onPressed: add, child: const Text('اكتب احتياج')));
          }
          return Screen(bottom: FilledButton(onPressed: add, child: const Text('احتياج جديد')), children: [
            for (final n in needs)
              Opacity(
                opacity: n.open ? 1 : .6,
                child: Box(
                  onTap: n.open
                      ? () async {
                          await context.open<void>(CandidatesScreen(n));
                          await reload();
                        }
                      : null,
                  children: [
                    Row(spacing: 14, children: [
                      CourtBadge(n.position),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(needTitle(n), style: context.text.titleMedium),
                          Text([categories[n.category], if (n.minHeightCm != null) 'من ${height(n.minHeightCm)}'].nonNulls.join('، ')),
                          Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: n.open
                                ? Tag(remaining(n.replyBy), tone: n.replyBy.isBefore(DateTime.now()) ? Tone.bad : Tone.wait)
                                : const Tag('اتقفل'),
                          ),
                        ]),
                      ),
                    ]),
                  ],
                ),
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

  @override
  void dispose() {
    _note.dispose();
    _height.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final typed = latinDigits(_height.text.trim()), least = int.tryParse(typed);
    if (typed.isNotEmpty && (least == null || least < 100 || least > 240)) {
      return setState(() => _heightProblem = 'اكتب الطول بالسنتي، من ١٠٠ لـ ٢٤٠');
    }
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
        bottom: ActionButton('شوف اللاعيبة المناسبين', _position == null || _category == null ? null : _save),
        children: [
          if (clubs.length > 1)
            Box(children: [Pick(label: 'النادي', options: clubs, value: _club, onChanged: (v) => setState(() => _club = v!))]),
          Box(title: 'المركز: دوس على مكانه في الملعب', children: [
            CourtPicker(value: _position, onChanged: (v) => setState(() => _position = v)),
          ]),
          Box(title: 'السن: من ${ar(_ages.start.round())} لـ ${ar(_ages.end.round())} سنة', children: [
            RangeSlider(
                values: _ages,
                min: 6,
                max: 17,
                divisions: 11,
                labels: RangeLabels(ar(_ages.start.round()), ar(_ages.end.round())),
                onChanged: (v) => setState(() => _ages = v)),
            Pick(label: 'الفئة', options: categories, value: _category, onChanged: (v) => setState(() => _category = v)),
          ]),
          Box(title: 'اختياري', children: [
            TextField(
                controller: _height,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                    labelText: 'أقل طول بالسنتي', errorText: _heightProblem, helperText: 'اللي طوله مش معروف هيظهر برضه')),
            TextField(
                controller: _note,
                maxLength: 500,
                minLines: 2,
                maxLines: 5,
                decoration: const InputDecoration(labelText: 'ملاحظة ليك', counterText: '')),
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
        appBar: AppBar(title: Text(positions[need.position] ?? need.position), actions: [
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
            Widget row(Candidate c) => Box(
                  onTap: () async {
                    await context.open<void>(CandidateScreen(need: need, candidate: c));
                    await reload();
                  },
                  children: [
                    PlayerLine(
                      name: c.firstName,
                      position: c.position,
                      second: c.secondPosition,
                      facts: [years(c.age), height(c.heightCm), c.governorate],
                      tag: Wrap(spacing: 6, runSpacing: 4, children: [
                        if (c.decision != null) decisionTag(c.decision!),
                        Tag(c.videos.isEmpty ? 'مفيش فيديو' : 'فيديو ${minutes(c.videos.fold(Duration.zero, (s, v) => s + v.length))}'),
                        if (c.registration != 'free') Tag(registrations[c.registration] ?? c.registration, tone: Tone.wait),
                      ]),
                    ),
                  ],
                );
            return Screen(children: [
              if (waiting.isNotEmpty)
                Text('مستنيين ردك: ${ar(waiting.length)} (${remaining(need.replyBy)})', style: context.text.titleMedium),
              ...waiting.map(row),
              if (answered.isNotEmpty) Text('رديت عليهم: ${ar(answered.length)}', style: context.text.titleMedium),
              ...answered.map(row),
            ]);
          },
        ),
      );
}

Widget decisionTag(String decision) => Tag(decisions[decision] ?? decision,
    tone: switch (decision) { 'trial' => Tone.good, 'question' => Tone.wait, 'decline' => Tone.bad, _ => Tone.quiet });

const decisionIcons = {
  'trial': Icons.event_available_outlined,
  'question': Icons.help_outline,
  'save': Icons.bookmark_border,
  'decline': Icons.close,
};
const decisionColors = {'trial': Court.ball, 'question': Court.floor, 'save': Court.floor, 'decline': Court.bad};
