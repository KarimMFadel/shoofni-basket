import 'package:material_ui/material_ui.dart';

import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';

// The words match the website's `pages/reports.tsx`. People never learn that
// they were reported or blocked, so no screen of theirs may hint at it.

const _whoKnows = 'البلاغ بيوصل للمراجع بس. اللي بتبلّغ عنه مش هيعرف إن فيه بلاغ ولا مين بعته.';
const _whatBlockDoes =
    'الحظر بيلغي الدعوات المفتوحة معاهم، وما بيخليهمش يشوفوا لاعيبتك أو يدعوهم تاني. هيشوفوا إن الدعوة اتلغت بس.';

/// The state's child helpline, day and night.
const _helpline = '16000';

class _Danger extends StatelessWidget {
  const _Danger();

  @override
  Widget build(BuildContext context) => Note(
        'ما تستناش ردنا. كلّم خط نجدة الطفل، شغال ٢٤ ساعة.',
        title: 'فيه خطر على اللاعب دلوقتي؟',
        tone: Tone.bad,
        action: Link('كلّم ${ltr(ar(_helpline))}', () => call(context, _helpline), icon: Icons.call_outlined),
      );
}

/// A report about someone in an invitation, about its details, or about a player's card.
class ReportScreen extends StatefulWidget {
  ReportScreen.invitation(Invitation i, {super.key})
      : target = {'invitation_id': i.id},
        abouts = [
          for (final side in ['coach', if (i.confirmedBy != null) 'officer', 'guardian']) // The officer is known after answering.
            if (side != i.as) side,
          'invitation',
        ],
        reasons = const ['money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'other'],
        mayBlock = i.as == 'guardian';

  ReportScreen.card(String player, {super.key})
      : target = {'player_id': player},
        abouts = const ['player_card'],
        reasons = const ['false_information', 'impersonation', 'other'],
        mayBlock = false;

  final Json target;
  final List<String> abouts, reasons;

  /// Only the guardian blocks: the coach and the club can simply say no.
  final bool mayBlock;

  @override
  State<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends State<ReportScreen> {
  late String? _about = widget.abouts.length == 1 ? widget.abouts.first : null;
  final _note = TextEditingController();
  String? _reason, _block;
  bool _tried = false, _sent = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  String? get _aboutError => _about == null ? 'اختار البلاغ عن إيه' : null;
  String? get _reasonError => _reason == null ? 'اختار السبب' : null;
  String? get _noteError => _reason == 'other' && _note.text.trim().isEmpty ? 'اكتب اللي حصل' : null;

  Future<void> _send() async {
    setState(() => _tried = true);
    final problem = _aboutError ?? _reasonError ?? _noteError;
    if (problem != null) {
      context.say(problem);
      return showProblem(context);
    }
    await context.api.report({
      ...widget.target,
      'about': _about,
      'reason': _reason,
      'note': _note.text.trim(),
      'block': ?_block,
    });
    if (mounted) setState(() => _sent = true);
  }

  @override
  Widget build(BuildContext context) {
    if (_sent) {
      return Scaffold(
        appBar: AppBar(title: const Text('البلاغ وصل')),
        body: Screen(key: const ValueKey('sent'), children: [
          const Text('المراجع هيقراه، وهيوصلك إشعار لما يخلّص مراجعته. $_whoKnows'),
          if (_block != null) const Text('واتعمل الحظر كمان، والدعوات المفتوحة معاهم اتلغت.'),
          const _Danger(),
          OutlinedButton(onPressed: () => context.open<void>(const MyReportsScreen()), child: const Text('بلاغاتي والحظر')),
        ]),
      );
    }
    return KeepTyped(typed: () => _note.text.trim().isNotEmpty || _reason != null, child: Scaffold(
      appBar: AppBar(title: const Text('بلّغ عن مشكلة')),
      body: Screen(
        bottom: ActionButton('ابعت البلاغ', _send),
        children: [
          const _Danger(),
          const Text(_whoKnows),
          Box(children: [
            if (widget.abouts.length > 1)
              Pick(
                  label: 'البلاغ عن إيه',
                  options: {for (final a in widget.abouts) a: reportAbout[a]!},
                  value: _about,
                  onChanged: (v) => setState(() => _about = v),
                  error: _tried ? _aboutError : null),
            Pick(
                label: 'السبب',
                options: {for (final r in widget.reasons) r: reportReasons[r]!},
                value: _reason,
                onChanged: (v) => setState(() => _reason = v),
                error: _tried ? _reasonError : null),
            Labeled(_reason == 'other' ? 'إيه اللي حصل' : 'إيه اللي حصل (اختياري)',
                child: TextField(
                    controller: _note,
                    minLines: 3,
                    maxLines: 6,
                    maxLength: 1000,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                        hintText: 'اكتب اللي شفته أو اتقالك، وإمتى', counterText: '', errorText: _tried ? _noteError : null))),
          ]),
          if (widget.mayBlock)
            Box(children: [
              Pick(
                  label: 'وتحظر كمان؟',
                  optional: true,
                  options: blockWho,
                  value: _block,
                  onChanged: (v) => setState(() => _block = v)),
              Text(_whatBlockDoes, style: context.text.bodySmall),
            ]),
        ],
      ),
    ));
  }
}

class BlockScreen extends StatefulWidget {
  const BlockScreen(this.invitation, {super.key});
  final Invitation invitation;

  @override
  State<BlockScreen> createState() => _BlockScreenState();
}

class _BlockScreenState extends State<BlockScreen> {
  String? _who;

  @override
  Widget build(BuildContext context) {
    final i = widget.invitation;
    return Scaffold(
      appBar: AppBar(title: const Text('حظر')),
      body: Screen(
        bottom: ActionButton(
            'احظر',
            _who == null
                ? null
                : () async {
                    await context.api.block(i.id, _who!);
                    if (!context.mounted) return;
                    context.say('اتعمل الحظر. تقدر تشيله في أي وقت من حسابك.');
                    Navigator.pop(context);
                  },
            danger: true),
        children: [
          const Text(_whatBlockDoes),
          Box(children: [
            Pick(
                label: 'تحظر مين',
                options: {'coach': 'المدرب ${i.coachName}', 'club': '${i.clubName} وكل مدربينه'},
                value: _who,
                onChanged: (v) => setState(() => _who = v)),
          ]),
          TextButton(
              onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute<void>(builder: (_) => ReportScreen.invitation(i))),
              child: const Text('فيه مشكلة أكبر؟ بلّغ عنها')),
        ],
      ),
    );
  }
}

class MyReportsScreen extends StatelessWidget {
  const MyReportsScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('بلاغاتي والحظر')),
        body: Loader<(List<MyReport>, List<Block>)>(
          load: (api) => (api.reports(), api.blocks()).wait,
          builder: (context, data, reload) {
            final (reports, blocks) = data;
            if (reports.isEmpty && blocks.isEmpty) {
              return const Empty(title: 'مفيش بلاغات ولا حظر', body: 'لو حصلت مشكلة، افتح الدعوة ودوس «بلّغ عن مشكلة».');
            }
            return Screen(children: [
              if (reports.isNotEmpty) Text('بلاغاتي', style: context.text.titleMedium),
              if (reports.isNotEmpty)
                LineBox(children: [
                  for (final r in reports)
                    LineRow(
                        icon: Icons.flag_outlined,
                        title: reportReasons[r.reason] ?? reportReasons['other']!,
                        note: '${reportAbout[r.about] ?? 'بلاغ'}، ${day(r.createdAt)}، ${clock(r.createdAt)}',
                        end: r.open ? const Tag('عند المراجع', tone: Tone.wait) : const Tag('اتقفل', tone: Tone.good)),
                ]),
              if (blocks.isNotEmpty) Text('محظورين', style: context.text.titleMedium),
              for (final b in blocks)
                Box(title: b.name, trailing: Tag(b.who == 'club' ? 'نادي' : 'مدرب'), children: [
                  ActionButton('شيل الحظر', () async {
                    final yes = await sure(context,
                        title: 'تشيل الحظر عن ${b.name}؟',
                        body: 'هيقدروا يشوفوا كروت لاعيبتك المنشورة ويبعتوا دعوات تاني.',
                        yes: 'شيل الحظر');
                    if (!yes || !context.mounted) return;
                    await context.api.unblock(b.id);
                    await reload();
                  }, main: false),
                ]),
            ]);
          },
        ),
      );
}
