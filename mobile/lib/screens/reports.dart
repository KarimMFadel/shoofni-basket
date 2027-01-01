import 'package:material_ui/material_ui.dart';

import '../data/language.dart';
import '../data/api.dart';
import '../data/labels.dart';
import '../ui/common.dart';

// The words match the website's `pages/reports.tsx`. People never learn that
// they were reported or blocked, so no screen of theirs may hint at it.

String get _whoKnows => t('البلاغ بيوصل للمراجع بس. اللي بتبلّغ عنه مش هيعرف إن فيه بلاغ ولا مين بعته.', "Only the reviewer gets the report. The person you report won't know about it or who sent it.");
String get _whoReads => t('البلاغ بيوصل للمراجعين عندنا بس. أي مراجع يقدر يقراه، حتى لو البلاغ عنه.', 'Only our reviewers get the report. Any of them can read it, even if it is about them.');

/// The end of every question before an account or a request is erased.
String get reportStays => t(' لو بعت بلاغ، بيفضل عند المراجعين لحد ما يتقفل.', ' If you sent a report, it stays with the reviewers until it is closed.');
String get _whatBlockDoes =>
    t('الحظر بيلغي الدعوات المفتوحة معاهم، وما بيخليهمش يشوفوا لاعيبتك أو يدعوهم تاني. هيشوفوا إن الدعوة اتلغت بس.', "Blocking cancels open invitations with them, and they can't see your players or invite them again. They only see that the invitation was cancelled.");

/// Only a guardian blocks, so a player's page doesn't speak of it.
String _myReports(BuildContext context) => context.session.me!.isPlayer ? t('بلاغاتي', 'My reports') : t('بلاغاتي والحظر', 'My reports and blocks');

/// The state's child helpline, day and night.
const _helpline = '16000';

class Danger extends StatelessWidget {
  const Danger({super.key});

  @override
  Widget build(BuildContext context) => Note(
        t('ما تستناش ردنا. كلّم خط نجدة الطفل، شغال ٢٤ ساعة.', "Don't wait for us. Call the child helpline, open 24 hours."),
        title: context.session.me!.isPlayer ? t('إنت في خطر دلوقتي؟', 'Are you in danger now?') : t('فيه خطر على اللاعب دلوقتي؟', 'Is the player in danger now?'),
        tone: Tone.bad,
        action: Link(t('كلّم ${ltr(digits(_helpline))}', 'Call ${ltr(digits(_helpline))}'), () => call(context, _helpline), icon: Icons.call_outlined),
      );
}

/// Everyone signed in can report, also a player whose account isn't open.
List<Widget> reportButtons(BuildContext context) => [
      OutlinedButton.icon(
          onPressed: () => context.open<void>(const ReportScreen.general()), icon: const Icon(Icons.flag_outlined), label: Text(t('بلّغ عن مشكلة', 'Report a problem'))),
      TextButton(onPressed: () => context.open<void>(const MyReportsScreen()), child: Text(_myReports(context))),
    ];

/// A report about someone in an invitation, about its details, about a player's card, or about anything else.
class ReportScreen extends StatefulWidget {
  ReportScreen.invitation(Invitation i, {super.key})
      : target = {'invitation_id': i.id},
        abouts = [
          for (final side in ['coach', if (i.confirmedBy != null) 'officer', 'guardian']) // The officer is known after answering.
            if (side != i.as) side,
          'invitation',
        ],
        reasons = const ['money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'inappropriate_content', 'other'],
        mayBlock = i.as == 'guardian';

  ReportScreen.card(String player, {super.key})
      : target = {'player_id': player},
        abouts = const ['player_card'],
        reasons = const ['false_information', 'impersonation', 'inappropriate_content', 'other'],
        mayBlock = false;

  const ReportScreen.general({super.key})
      : target = const {},
        abouts = const ['general'],
        reasons = const ['behaviour', 'money', 'inappropriate_content', 'impersonation', 'false_information', 'other'],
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

  String? get _aboutError => _about == null ? t('اختار البلاغ عن إيه', 'Choose what the report is about') : null;
  String? get _reasonError => _reason == null ? t('اختار السبب', 'Choose the reason') : null;
  /// Without an invitation or a card, the reviewer has only these words.
  bool get _general => _about == 'general';
  bool get _noteNeeded => _general || _reason == 'other';
  String? get _noteError => _noteNeeded && _note.text.trim().isEmpty ? t('اكتب اللي حصل', 'Tell us what happened') : null;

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
        appBar: AppBar(title: Text(t('البلاغ وصل', 'We have your report'))),
        body: Screen(key: const ValueKey('sent'), children: [
          Text(t('المراجع هيقراه، ولما يخلّص هتلاقي البلاغ مقفول في «${_myReports(context)}».', 'The reviewer will read it. When they finish, it is marked closed in “${_myReports(context)}”.')),
          Text(_general ? _whoReads : _whoKnows),
          if (_block != null) Text(t('واتعمل الحظر كمان، والدعوات المفتوحة معاهم اتلغت.', 'They are blocked too, and open invitations with them are cancelled.')),
          const Danger(),
          OutlinedButton(onPressed: () => context.open<void>(const MyReportsScreen()), child: Text(_myReports(context))),
        ]),
      );
    }
    return KeepTyped(typed: () => _note.text.trim().isNotEmpty || _reason != null, child: Scaffold(
      appBar: AppBar(title: Text(t('بلّغ عن مشكلة', 'Report a problem'))),
      body: Screen(
        bottom: ActionButton(t('ابعت البلاغ', 'Send report'), _send),
        children: [
          const Danger(),
          Text(_general ? _whoReads : _whoKnows),
          Box(children: [
            if (widget.abouts.length > 1)
              Pick(
                  label: t('البلاغ عن إيه', 'What is the report about?'),
                  options: {for (final a in widget.abouts) a: reportAbout[a]!},
                  value: _about,
                  onChanged: (v) => setState(() => _about = v),
                  error: _tried ? _aboutError : null),
            Pick(
                label: t('السبب', 'Reason'),
                options: {for (final r in widget.reasons) r: reportReasons[r]!},
                value: _reason,
                onChanged: (v) => setState(() => _reason = v),
                error: _tried ? _reasonError : null),
            Labeled(_noteNeeded ? t('إيه اللي حصل', 'What happened') : t('إيه اللي حصل (اختياري)', 'What happened (optional)'),
                child: TextField(
                    controller: _note,
                    minLines: 3,
                    maxLines: 6,
                    maxLength: 1000,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                        hintText: t('اكتب اللي شفته أو اتقالك، وإمتى', 'What you saw or were told, and when'), counterText: '', errorText: _tried ? _noteError : null))),
          ]),
          if (widget.mayBlock)
            Box(children: [
              Pick(
                  label: t('وتحظر كمان؟', 'Block them too?'),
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
      appBar: AppBar(title: Text(t('حظر', 'Block'))),
      body: Screen(
        bottom: ActionButton(
            t('احظر', 'Block'),
            _who == null
                ? null
                : () async {
                    await context.api.block(i.id, _who!);
                    if (!context.mounted) return;
                    context.say(t('اتعمل الحظر. تقدر تشيله في أي وقت من حسابك.', 'Blocked. You can undo this at any time from your account.'));
                    Navigator.pop(context);
                  },
            danger: true),
        children: [
          Text(_whatBlockDoes),
          Box(children: [
            Pick(
                label: t('تحظر مين', 'Block who?'),
                options: {'coach': t('المدرب ${i.coachName}', 'The coach ${i.coachName}'), 'club': t('${i.clubName} وكل مدربينه', '${i.clubName} and all its coaches')},
                value: _who,
                onChanged: (v) => setState(() => _who = v)),
          ]),
          TextButton(
              onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute<void>(builder: (_) => ReportScreen.invitation(i))),
              child: Text(t('فيه مشكلة أكبر؟ بلّغ عنها', 'Is it more serious? Report it'))),
        ],
      ),
    );
  }
}

class MyReportsScreen extends StatelessWidget {
  const MyReportsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final player = context.session.me!.isPlayer;
    return Scaffold(
        appBar: AppBar(title: Text(_myReports(context))),
        body: Loader<(List<MyReport>, List<Block>)>(
          load: (api) async {
            final a = api.reports();
            if (player) return (await a, const <Block>[]); // Players don't block, and may not ask while their account isn't open.
            final b = api.blocks();
            await Future.wait([a, b]);
            return (await a, await b);
          },
          builder: (context, data, reload) {
            final (reports, blocks) = data;
            final more = OutlinedButton.icon(
                onPressed: () async {
                  await context.open<void>(const ReportScreen.general());
                  if (context.mounted) await reload();
                },
                icon: const Icon(Icons.flag_outlined),
                label: Text(t('بلّغ عن مشكلة', 'Report a problem')));
            if (reports.isEmpty && blocks.isEmpty) {
              return Screen(children: [const Danger(), Text(player ? t('مفيش بلاغات', 'No reports') : t('مفيش بلاغات ولا حظر', 'No reports or blocks'), style: context.text.titleMedium), if (!player || context.session.me!.playerAccount == 'open') Text(t('لو المشكلة في دعوة، بلّغ من صفحة الدعوة نفسها.', 'If the problem is about an invitation, report it from the invitation.')), more]);
            }
            return Screen(children: [
              const Danger(),
              more,
              if (reports.isNotEmpty) Text(t('بلاغاتي', 'My reports'), style: context.text.titleMedium),
              if (reports.isNotEmpty)
                LineBox(children: [
                  for (final r in reports)
                    LineRow(
                        icon: Icons.flag_outlined,
                        title: reportReasons[r.reason] ?? reportReasons['other']!,
                        note: t('${reportAbout[r.about] ?? 'بلاغ'}، ${day(r.createdAt)}، ${clock(r.createdAt)}', '${reportAbout[r.about] ?? 'Report'}, ${day(r.createdAt)}, ${clock(r.createdAt)}'),
                        end: r.open ? Tag(t('عند المراجع', 'In review'), tone: Tone.wait) : Tag(t('اتقفل', 'Closed'), tone: Tone.good)),
                ]),
              if (blocks.isNotEmpty) Text(t('محظورين', 'Blocked'), style: context.text.titleMedium),
              for (final b in blocks)
                Box(title: b.name, trailing: Tag(b.who == 'club' ? t('نادي', 'Club') : t('مدرب', 'Coach')), children: [
                  ActionButton(t('شيل الحظر', 'Unblock'), () async {
                    final yes = await sure(context,
                        title: t('تشيل الحظر عن ${b.name}؟', 'Unblock ${b.name}?'),
                        body: t('هيقدروا يشوفوا كروت لاعيبتك المنشورة ويبعتوا دعوات تاني.', "They will be able to see your players' visible cards and send invitations again."),
                        yes: t('شيل الحظر', 'Unblock'));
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
}
